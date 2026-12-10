import { randomBytes, randomUUID } from 'node:crypto';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';
import { RsaService, AesService, messageHash } from './crypto.js';

import { createAccessTokenProvider } from './console-auth.js';

const rsa = new RsaService();
const aes = new AesService();

async function request(base, path, method = 'GET', headers = {}, body) {
  const response = await fetch(new URL(path, base), {
    method,
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10000),
  });
  const data = await response.json();
  if (!response.ok) {
    const error = new Error(`HTTP ${response.status}: ${data.error}`);
    error.status = response.status;
    throw error;
  }
  return data;
}

export async function openSession(base, getAccessToken) {
  async function authorizedRequest(path, method, headers, body) {
    return request(base, path, method, { ...headers, authorization: 'Bearer ' + await getAccessToken() }, body);
  }
  const { id } = await authorizedRequest('/api/crypto-keys/generate/rsa-keys', 'POST');
  const publicKey = await authorizedRequest(`/api/crypto-keys/rsa-public-key/${id}`);
  const { key, iv } = aes.generateSecretKey();
  const sessionId = randomUUID();
  const headers = { 'x-rsa-id': String(id), 'x-session-id': sessionId };
  const data = JSON.stringify({
    sessionId, key: key.toString('base64'), iv: iv.toString('base64'),
  });
  await authorizedRequest('/api/sessions', 'POST', headers, {
    ciphertext: rsa.encrypt(Buffer.from(publicKey, 'base64'), data),
  });

  let nextIv = iv;
  return {
    sessionId,
    async send(message) {
      const messageIv = nextIv;
      nextIv = randomBytes(12);
      const reply = await authorizedRequest('/api/messages', 'POST', { ...headers, 'x-hash': messageHash(message) }, {
        ciphertext: aes.encrypt({ key, iv: messageIv }, message),
      });
      return JSON.parse(aes.decrypt({ key }, reply.ciphertext));
    },
  };
}

export function createMessenger(base, getAccessToken) {
  let session;
  return async function send(message) {
    session ??= await openSession(base, getAccessToken);
    let renewed = false;
    try {
      const reply = await session.send(message);
      return { ...reply, sessionId: session.sessionId, renewed };
    } catch (error) {
      if (error.status !== 440) throw error;
      session = undefined;
    }
    session = await openSession(base, getAccessToken);
    renewed = true;
    const reply = await session.send(message);
    return { ...reply, sessionId: session.sessionId, renewed };
  };
}

async function main() {
  const base = process.argv.slice(2).find((value) => value !== '--sessions') ?? 'http://localhost:4200';
  const getAccessToken = createAccessTokenProvider();
  if (process.argv.includes('--sessions')) {
    const sessions = await request(base, '/api/sessions', 'GET', {
      authorization: 'Bearer ' + await getAccessToken(),
    });
    console.log('HTTP 200 GET /api/sessions');
    console.log(JSON.stringify(sessions, null, 2));
    return;
  }
  const input = createInterface({ input: process.stdin, output: process.stdout });
  const send = createMessenger(base, getAccessToken);
  input.setPrompt('Повідомлення (/exit для виходу): ');
  input.prompt();
  for await (const line of input) {
    if (line.trim() === '/exit') {
      input.close();
      break;
    }
    try {
      const reply = await send(line);
      if (reply.renewed) console.log('HTTP 440: створено нову сесію, повідомлення надіслано повторно.');
      const localTime = new Date(reply.receivedAt).toLocaleString('uk-UA');
      console.log(`Сесія ${reply.sessionId} | ${localTime} | ${reply.message}`);
    } catch (error) {
      console.error(error.message);
      process.exitCode = 1;
    }
    if (process.stdin.isTTY) input.prompt();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await main();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
