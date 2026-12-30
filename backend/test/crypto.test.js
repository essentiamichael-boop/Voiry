import test from 'node:test';
import assert from 'node:assert/strict';
import { verifyRequest } from '../src/main.js';
import { createVaultKey, createRecoveryKey, wrapVaultKey, unwrapVaultKey, encryptJson, decryptJson, createDeviceIdentity, signRequest } from '../../voiry_work/voiry/js/crypto.js';

test('recovery envelope restores the vault key and rejects wrong recovery key', async () => {
  const vault = await createVaultKey();
  const recovery = createRecoveryKey();
  const envelope = await wrapVaultKey(vault,recovery);
  const restored = await unwrapVaultKey(envelope,recovery);
  const payload = await encryptJson(vault,{message:'private diary text'});
  assert.deepEqual(await decryptJson(restored,payload),{message:'private diary text'});
  await assert.rejects(() => unwrapVaultKey(envelope,createRecoveryKey()));
});
test('device identity signs exact request body', async () => {
  const identity = await createDeviceIdentity();
  const request = await signRequest(identity.privateKey,{action:'test',value:1},123456789);
  assert.equal(request.body,'{"action":"test","value":1}');
  assert.ok(request.headers['x-voiry-signature']);
});

test('server accepts valid device signature and rejects modified body', async () => {
  const identity = await createDeviceIdentity();
  const body = {action:'vault.create',vaultId:'vault_123',deviceId:'device_123'};
  const request = await signRequest(identity.privateKey,body,Date.now());
  const headers = {'x-voiry-timestamp':request.headers['x-voiry-timestamp'],'x-voiry-signature':request.headers['x-voiry-signature']};
  assert.equal(verifyRequest(headers,request.body,identity.publicKey),true);
  assert.equal(verifyRequest(headers,request.body+' ',identity.publicKey),false);
});
