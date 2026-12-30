// Voiry client-side cryptography. Uses Web Crypto; never send plaintext keys to the API.
const enc = new TextEncoder();
const dec = new TextDecoder();
const b64 = bytes => {
  let s = ''; for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
};
const un64 = value => {
  const s = value.replace(/-/g,'+').replace(/_/g,'/');
  return Uint8Array.from(atob(s + '='.repeat((4-s.length%4)%4)), c=>c.charCodeAt(0));
};
const random = n => crypto.getRandomValues(new Uint8Array(n));

export async function createVaultKey() {
  const raw = random(32);
  return crypto.subtle.importKey('raw',raw,{name:'AES-GCM'},true,['encrypt','decrypt']);
}
export function createRecoveryKey() { return b64(random(32)); }

async function recoveryWrappingKey(recoveryKey,salt) {
  const material = await crypto.subtle.importKey('raw',un64(recoveryKey),'HKDF',false,['deriveKey']);
  return crypto.subtle.deriveKey(
    {name:'HKDF',hash:'SHA-256',salt,info:enc.encode('Voiry vault recovery key v1')},
    material,{name:'AES-GCM',length:256},false,['encrypt','decrypt']
  );
}
export async function wrapVaultKey(vaultKey,recoveryKey) {
  const salt=random(16), nonce=random(12), wrapping=await recoveryWrappingKey(recoveryKey,salt);
  const raw=await crypto.subtle.exportKey('raw',vaultKey);
  const ciphertext=await crypto.subtle.encrypt({name:'AES-GCM',iv:nonce,additionalData:enc.encode('voiry:vault-key:v1')},wrapping,raw);
  return {version:1,algorithm:'HKDF-SHA-256/AES-256-GCM',salt:b64(salt),nonce:b64(nonce),ciphertext:b64(ciphertext)};
}
export async function unwrapVaultKey(envelope,recoveryKey) {
  if(envelope?.version!==1 || envelope.algorithm!=='HKDF-SHA-256/AES-256-GCM') throw new Error('Unsupported recovery envelope');
  const wrapping=await recoveryWrappingKey(recoveryKey,un64(envelope.salt));
  const raw=await crypto.subtle.decrypt({name:'AES-GCM',iv:un64(envelope.nonce),additionalData:enc.encode('voiry:vault-key:v1')},wrapping,un64(envelope.ciphertext));
  return crypto.subtle.importKey('raw',raw,{name:'AES-GCM'},false,['encrypt','decrypt']);
}
export async function encryptBytes(key,bytes,aad='voiry:content:v1') {
  const nonce=random(12);
  const ciphertext=await crypto.subtle.encrypt({name:'AES-GCM',iv:nonce,additionalData:enc.encode(aad)},key,bytes);
  return {nonce:b64(nonce),ciphertext:b64(ciphertext),cryptoVersion:1};
}
export async function decryptBytes(key,payload,aad='voiry:content:v1') {
  if(payload?.cryptoVersion!==1) throw new Error('Unsupported encrypted content version');
  return crypto.subtle.decrypt({name:'AES-GCM',iv:un64(payload.nonce),additionalData:enc.encode(aad)},key,un64(payload.ciphertext));
}
export async function encryptJson(key,value,aad='voiry:content:v1') {
  const result=await encryptBytes(key,enc.encode(JSON.stringify(value)),aad);
  return {...result,encryptedPayload:result.ciphertext};
}
export async function decryptJson(key,payload,aad='voiry:content:v1') {
  return JSON.parse(dec.decode(await decryptBytes(key,payload,aad)));
}
export async function createDeviceIdentity() {
  const pair=await crypto.subtle.generateKey({name:'Ed25519'},true,['sign','verify']);
  return {
    publicKey:b64(await crypto.subtle.exportKey('spki',pair.publicKey)),
    privateKey:b64(await crypto.subtle.exportKey('pkcs8',pair.privateKey))
  };
}
export async function signRequest(privateKeyBase64,bodyObject,timestamp=Date.now()) {
  const raw=JSON.stringify(bodyObject);
  const key=await crypto.subtle.importKey('pkcs8',un64(privateKeyBase64),{name:'Ed25519'},false,['sign']);
  const signature=await crypto.subtle.sign('Ed25519',key,enc.encode(`${timestamp}.${raw}`));
  return {body:raw,headers:{'content-type':'application/json','x-voiry-timestamp':String(timestamp),'x-voiry-signature':b64(signature)}};
}
