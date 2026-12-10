import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { generateKeyPair, SignJWT } from 'jose';
import { createTokenVerifier } from '../auth.js';
import { once } from 'node:events';
import { RsaService, AesService, messageHash } from '../crypto.js';
import { createApp } from '../app.js';
import { openSession, createMessenger } from '../client.js';

const issuer = 'http://test.local/realms/oidc-lab';
const { privateKey, publicKey } = await generateKeyPair('RS256');
const verifyToken = createTokenVerifier({ issuer, key: publicKey });

function signToken({ sub = 'student', typ = 'Bearer', audience = 'lab-api', expiration = '5m', key = privateKey, tokenIssuer = issuer } = {}) {
  return new SignJWT({ typ }).setProtectedHeader({ alg: 'RS256' }).setSubject(sub)
    .setIssuer(tokenIssuer).setAudience(audience).setExpirationTime(expiration).sign(key);
}

const accessToken = await signToken();
const getAccessToken = async () => accessToken;
const authorization = { authorization: 'Bearer ' + accessToken };

test('RSA OAEP encrypts and decrypts UTF-8', () => {
  const rsa = new RsaService();
  const { publicKey, privateKey } = rsa.generateCryptoKeys();
  const encrypted = rsa.encrypt(publicKey, 'Вітаю');
  assert.equal(rsa.decrypt(privateKey, encrypted), 'Вітаю');
  assert.throws(() => rsa.decrypt(privateKey, 'AAAA'));
});

test('AES GCM round trip and tamper detection', () => {
  const aes = new AesService();
  const key = aes.generateSecretKey();
  const encrypted = aes.encrypt(key, 'Повідомлення 🔐');
  assert.equal(aes.decrypt(key, encrypted), 'Повідомлення 🔐');
  const tampered = Buffer.from(encrypted, 'base64');
  tampered[12] ^= 1;
  assert.throws(() => aes.decrypt(key, tampered.toString('base64')));
});

test('HTTP client establishes a session and exchanges two encrypted messages', async (t) => {
  const server = createApp({ verifyToken }).listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  const absent = await fetch(base + '/api/crypto-keys/rsa-public-key/999', { headers: authorization });
  assert.equal(absent.status, 404);
  const spec = await (await fetch(base + '/openapi.json')).json();
  assert.ok(spec.paths['/api/messages']);
  const session = await openSession(base, getAccessToken);
  for (const message of ['Перше повідомлення', 'Друге повідомлення']) {
    const reply = await session.send(message);
    assert.equal(reply.message, message);
    assert.ok(Number.isFinite(Date.parse(reply.receivedAt)));
  }
});


test('HTTP 440 renews the session and resends the same message', async (t) => {
  let time = Date.UTC(2026, 11, 11);
  const ttlMs = 60000;
  const base = await startServer(t, { now: () => time, ttlMs });
  const send = createMessenger(base, getAccessToken);
  const first = await send('Перше повідомлення');
  assert.equal(first.renewed, false);
  time += ttlMs;
  const second = await send('Повідомлення після завершення сесії');
  assert.equal(second.renewed, true);
  assert.equal(second.message, 'Повідомлення після завершення сесії');
  assert.notEqual(second.sessionId, first.sessionId);
  assert.deepEqual(await (await fetch(base + '/api/sessions', { headers: authorization })).json(), [
    { sessionId: first.sessionId, status: 'expired', expiresAt: new Date(time).toISOString() },
    { sessionId: second.sessionId, status: 'active', expiresAt: new Date(time + ttlMs).toISOString() },
  ]);
});

test('valid AES ciphertext with an incorrect or absent SHA-256 is rejected', async (t) => {
  const base = await startServer(t);
  const { id } = await (await fetch(base + '/api/crypto-keys/generate/rsa-keys', { method: 'POST', headers: authorization })).json();
  const publicKey = await (await fetch(base + '/api/crypto-keys/rsa-public-key/' + id, { headers: authorization })).json();
  const sessionId = randomUUID();
  const headers = { ...authorization, 'x-rsa-id': String(id), 'x-session-id': sessionId, 'content-type': 'application/json' };
  const aes = new AesService();
  const { key, iv } = aes.generateSecretKey();
  const parameters = JSON.stringify({ sessionId, key: key.toString('base64'), iv: iv.toString('base64') });
  const registered = await fetch(base + '/api/sessions', {
    method: 'POST', headers, body: JSON.stringify({
      ciphertext: new RsaService().encrypt(Buffer.from(publicKey, 'base64'), parameters),
    }),
  });
  assert.equal(registered.status, 201);
  const body = JSON.stringify({ ciphertext: aes.encrypt({ key, iv }, 'Оригінальний текст') });
  for (const extra of [{}, { 'x-hash': messageHash('Інший текст') }]) {
    const reply = await fetch(base + '/api/messages', {
      method: 'POST', headers: { ...headers, ...extra }, body,
    });
    assert.equal(reply.status, 400);
    assert.equal((await reply.json()).error, 'Message integrity check failed');
  }
});

async function startServer(t, options) {
  const server = createApp({ ...options, verifyToken }).listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await once(server, 'listening');
  return `http://127.0.0.1:${server.address().port}`;
}


test('all five application routes require a bearer access token', async (t) => {
  const base = await startServer(t);
  const routes = [
    ['POST', '/api/crypto-keys/generate/rsa-keys'],
    ['GET', '/api/crypto-keys/rsa-public-key/1'],
    ['POST', '/api/sessions'],
    ['POST', '/api/messages'],
    ['GET', '/api/sessions'],
  ];
  for (const [method, path] of routes) {
    const response = await fetch(base + path, { method });
    assert.equal(response.status, 401);
    assert.equal(response.headers.get('www-authenticate'), 'Bearer');
  }
  const other = await generateKeyPair('RS256');
  const invalidTokens = [
    'invalid-token',
    await signToken({ typ: 'ID' }),
    await signToken({ audience: 'lab-spa' }),
    await signToken({ expiration: 1 }),
    await signToken({ key: other.privateKey }),
    await signToken({ tokenIssuer: 'http://other.local/realms/oidc-lab' }),
  ];
  for (const token of invalidTokens) {
    const response = await fetch(base + '/api/sessions', { headers: { authorization: 'Bearer ' + token } });
    assert.equal(response.status, 401);
  }
});

test('authenticated users can only view their own sessions', async (t) => {
  const base = await startServer(t);
  await openSession(base, getAccessToken);
  const token = await signToken({ sub: 'other-student' });
  const response = await fetch(base + '/api/sessions', { headers: { authorization: 'Bearer ' + token } });
  assert.deepEqual(await response.json(), []);
});
