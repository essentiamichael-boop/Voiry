
import { createPublicKey, verify as verifySignature } from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';

const DATABASE = process.env.VOIRY_DATABASE_ID || 'voiry_main';
const TABLES = ['vaults','devices','items','entry_parts','reminders','pairing_codes','sync_changes'];
const MAX_BODY = 1024 * 1024;
const MAX_BATCH = 50;
const executionContext = new AsyncLocalStorage();
const now = () => new Date().toISOString();
const json = (res, status, data) => res.json(data, status);
const fail = (res, status, code, message) => json(res, status, { ok:false, error:{code,message} });
const validId = v => typeof v === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,35}$/.test(v);
const b64 = v => typeof v === 'string' && v.length <= 2_000_000 && /^[A-Za-z0-9+/_-]+={0,2}$/.test(v);
const bounded = (v,n) => typeof v === 'string' && v.length > 0 && v.length <= n;
const api = async (method,path,body) => {
  const endpoint = process.env.APPWRITE_FUNCTION_API_ENDPOINT;
  const project = process.env.APPWRITE_FUNCTION_PROJECT_ID;
  const key = executionContext.getStore();
  if (!endpoint || !project || !key) throw new Error('Function configuration missing');
  const response = await fetch(`${endpoint.replace(/\/$/,'')}${path}`, {
    method,
    headers:{'Content-Type':'application/json','X-Appwrite-Project':project,'X-Appwrite-Key':key},
    ...(body === undefined ? {} : {body:JSON.stringify(body)})
  });
  const data = await response.json().catch(()=>({}));
  if (!response.ok) {
    const e = new Error(data.message || `Appwrite request failed (${response.status})`);
    e.code=response.status; throw e;
  }
  return data;
};
const tablePath = (tableId,rowId='') => `/databases/${DATABASE}/tables/${tableId}/rows${rowId?`/${encodeURIComponent(rowId)}`:''}`;
async function getRow(tableId,rowId) {
  try { return await api('GET',tablePath(tableId,rowId)); }
  catch (e) { if (e.code === 404) return null; throw e; }
}
async function createRow(tableId,rowId,data) {
  return api('POST',tablePath(tableId),{rowId,data,permissions:[]});
}
async function updateRow(tableId,rowId,data) {
  return api('PATCH',tablePath(tableId,rowId),{data});
}
async function deleteRow(tableId,rowId) {
  return api('DELETE',tablePath(tableId,rowId));
}
async function rows(tableId,vaultId,limit=100,offset=0) {
  const qs=new URLSearchParams();
  qs.append('queries',JSON.stringify([`equal("vault_id",["${vaultId}"])`,`orderAsc("created_at")`,`limit(${limit})`,`offset(${offset})`]));
  const result=await api('GET',`${tablePath(tableId)}?${qs.toString()}`);
  return {rows:result.rows || [],total:result.total || 0};
}
export function verifyRequest(headers, rawBody, publicKeyDer) {
  const ts = Number(headers['x-voiry-timestamp']);
  const signature = headers['x-voiry-signature'];
  if (!Number.isSafeInteger(ts) || Math.abs(Date.now()-ts) > 5*60*1000 || !b64(signature)) return false;
  try {
    const key = createPublicKey({key:Buffer.from(publicKeyDer,'base64'),format:'der',type:'spki'});
    return verifySignature(null, Buffer.from(`${ts}.${rawBody}`), key, Buffer.from(signature,'base64'));
  } catch { return false; }
}
async function authorised(deviceId, vaultId, headers, rawBody) {
  if (!validId(deviceId) || !validId(vaultId)) return null;
  const device = await getRow('devices',deviceId);
  if (!device || device.vault_id !== vaultId || device.status !== 'active') return null;
  if (!verifyRequest(headers,rawBody,device.public_key)) return null;
  return device;
}
async function handle({req,res,log,error}) {
  const headers = Object.fromEntries(Object.entries(req.headers || {}).map(([k,v])=>[k.toLowerCase(),v]));
  if (req.method === 'GET') return json(res,200,{ok:true,service:'voiry-api',version:1});
  if (req.method !== 'POST') return fail(res,405,'method_not_allowed','Use POST.');
  const raw = typeof req.bodyRaw === 'string' ? req.bodyRaw : (typeof req.body === 'string' ? req.body : JSON.stringify(req.body || {}));
  if (raw.length > MAX_BODY) return fail(res,413,'payload_too_large','Request is too large.');
  let body;
  try { body = typeof req.body === 'object' && req.body ? req.body : JSON.parse(raw); }
  catch { return fail(res,400,'invalid_json','Request body must be valid JSON.'); }
  const action = body.action;
  try {
    if (action === 'vault.create') {
      const {vaultId,deviceId,deviceLabel,platform,publicKey} = body;
      if (![vaultId,deviceId].every(validId) || !bounded(deviceLabel,100) || !bounded(platform,40) || !b64(publicKey)) return fail(res,400,'invalid_request','Invalid vault or device details.');
      if (!verifyRequest(headers,raw,publicKey)) return fail(res,401,'invalid_signature','Device proof was not valid.');
      if (await getRow('vaults',vaultId) || await getRow('devices',deviceId)) return fail(res,409,'already_exists','Vault or device already exists.');
      const stamp=now();
      await createRow('vaults',vaultId,{vault_version:1,crypto_suite:'AES-256-GCM/HKDF-SHA-256',key_version:1,created_at:stamp,updated_at:stamp});
      try {
        await createRow('devices',deviceId,{vault_id:vaultId,device_label:deviceLabel,platform,public_key:publicKey,status:'active',created_at:stamp,last_seen_at:stamp});
      } catch(e) {
        try { await deleteRow('vaults',vaultId); } catch {}
        throw e;
      }
      return json(res,201,{ok:true,vaultId,deviceId,keyVersion:1});
    }
    const vaultId=body.vaultId, deviceId=body.deviceId;
    const device=await authorised(deviceId,vaultId,headers,raw);
    if (!device) return fail(res,401,'unauthorised_device','Device is not authorised or signature is invalid.');
    if (action === 'sync.push') {
      if (!Array.isArray(body.changes) || body.changes.length<1 || body.changes.length>MAX_BATCH) return fail(res,400,'invalid_batch',`Send 1 to ${MAX_BATCH} changes.`);
      const accepted=[], conflicts=[];
      for (const c of body.changes) {
        if (!c || !validId(c.entityId) || !validId(c.changeId) || !['item','entry_part','reminder'].includes(c.entityType) || !['upsert','delete'].includes(c.operation) || !Number.isSafeInteger(c.revision) || c.revision<1) return fail(res,400,'invalid_change','A change has invalid metadata.');
        if (c.operation==='upsert' && (!b64(c.nonce) || !b64(c.encryptedPayload) || !Number.isSafeInteger(c.cryptoVersion))) return fail(res,400,'invalid_ciphertext','Encrypted payload is missing or invalid.');
        if (c.entityType !== 'item' && !validId(c.itemId)) return fail(res,400,'invalid_parent','Entry parts and reminders require a valid parent item ID.');
        if (c.entityType === 'item' && c.operation === 'upsert' && !['diary','note'].includes(c.itemType || 'diary')) return fail(res,400,'invalid_item_type','Item type must be diary or note.');
        if (c.entityType !== 'item') {
          const parent = await getRow('items',c.itemId);
          if (!parent || parent.vault_id !== vaultId) return fail(res,403,'invalid_parent','Parent item does not belong to this vault.');
        }
        const existingChange=await getRow('sync_changes',c.changeId);
        if (existingChange) { accepted.push(c.changeId); continue; }
        const tableId=c.entityType==='item'?'items':c.entityType==='entry_part'?'entry_parts':'reminders';
        const current=await getRow(tableId,c.entityId);
        if (current && current.vault_id!==vaultId) return fail(res,403,'cross_vault','Entity belongs to another vault.');
        if (current && current.revision>=c.revision) { conflicts.push({entityId:c.entityId,serverRevision:current.revision,clientRevision:c.revision}); continue; }
        const stamp=now();
        if (c.operation==='delete') {
          if (current) await updateRow(tableId,c.entityId,{deleted_at:stamp,updated_at:stamp,revision:c.revision});
        } else {
          const data=tableId==='items'
            ? {vault_id:vaultId,item_type:c.itemType||'diary',encrypted_payload:c.encryptedPayload,nonce:c.nonce,crypto_version:c.cryptoVersion,revision:c.revision,client_change_id:c.changeId,created_at:c.createdAt||stamp,updated_at:stamp}
            : tableId==='entry_parts'
            ? {vault_id:vaultId,item_id:c.itemId,part_type:c.partType||'transcript',encrypted_payload:c.encryptedPayload,nonce:c.nonce,crypto_version:c.cryptoVersion,revision:c.revision,created_at:c.createdAt||stamp,updated_at:stamp}
            : {vault_id:vaultId,item_id:c.itemId,encrypted_payload:c.encryptedPayload,nonce:c.nonce,status:'detected',idempotency_key:c.changeId,created_at:c.createdAt||stamp,updated_at:stamp};
          if (current) await updateRow(tableId,c.entityId,data);
          else await createRow(tableId,c.entityId,data);
        }
        await createRow('sync_changes',c.changeId,{vault_id:vaultId,device_id:deviceId,entity_type:c.entityType,entity_id:c.entityId,operation:c.operation,revision:c.revision,change_id:c.changeId,is_tombstone:c.operation==='delete',created_at:stamp});
        accepted.push(c.changeId);
      }
      await updateRow('devices',deviceId,{last_seen_at:now()});
      return json(res,200,{ok:true,accepted,conflicts});
    }
    if (action === 'sync.pull') {
      const cursor=Number.isSafeInteger(body.after) && body.after>=0 ? body.after : 0;
      const page=await rows('sync_changes',vaultId,100,cursor);
      const ordered=page.rows;
      const result=[];
      for (const c of ordered) {
        const tableId=c.entity_type==='item'?'items':c.entity_type==='entry_part'?'entry_parts':c.entity_type==='reminder'?'reminders':null;
        if (!tableId) continue;
        const entity=await getRow(tableId,c.entity_id);
        if (entity && entity.vault_id===vaultId) result.push({change:c,entity});
        else result.push({change:c,entity:null});
      }
      await updateRow('devices',deviceId,{last_seen_at:now()});
      return json(res,200,{ok:true,changes:result,next:cursor+ordered.length,hasMore:cursor+ordered.length<page.total});
    }
    return fail(res,400,'unknown_action','Unsupported API action.');
  } catch (e) {
    error(`Voiry API error: ${e?.message || 'unknown'}`);
    const code=e?.code===409?409:500;
    return fail(res,code,'backend_error',code===409?'A conflicting record already exists.':'The request could not be completed.');
  }
}

export default async args => {
  const headers = Object.fromEntries(Object.entries(args.req.headers || {}).map(([k,v])=>[k.toLowerCase(),v]));
  return executionContext.run(headers['x-appwrite-key'] || '', () => handle(args));
};
