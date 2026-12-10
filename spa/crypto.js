const encoder = new TextEncoder();
const decoder = new TextDecoder();

function toBase64(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function fromBase64(value) {
  return Uint8Array.from(atob(value), (character) => character.charCodeAt(0));
}

async function openSession(request) {
  const { id } = await request('/api/crypto-keys/generate/rsa-keys', 'POST');
  const publicKey = await request('/api/crypto-keys/rsa-public-key/' + id);
  const rsa = await crypto.subtle.importKey(
    'spki', fromBase64(publicKey), { name: 'RSA-OAEP', hash: 'SHA-256' }, false, ['encrypt'],
  );
  const rawKey = crypto.getRandomValues(new Uint8Array(32));
  const key = await crypto.subtle.importKey('raw', rawKey, 'AES-GCM', false, ['encrypt', 'decrypt']);
  const sessionId = crypto.randomUUID();
  let nextIv = crypto.getRandomValues(new Uint8Array(12));
  const parameters = { sessionId, key: toBase64(rawKey), iv: toBase64(nextIv) };
  const headers = { 'x-rsa-id': String(id), 'x-session-id': sessionId };
  const encryptedParameters = await crypto.subtle.encrypt('RSA-OAEP', rsa, encoder.encode(JSON.stringify(parameters)));
  await request('/api/sessions', 'POST', headers, { ciphertext: toBase64(new Uint8Array(encryptedParameters)) });

  return async function send(message) {
    const iv = nextIv;
    nextIv = crypto.getRandomValues(new Uint8Array(12));
    const plaintext = encoder.encode(message);
    const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintext));
    // Web Crypto appends the GCM tag. The lab API uses IV, tag, then ciphertext.
    const packet = new Uint8Array(12 + sealed.length);
    packet.set(iv);
    packet.set(sealed.subarray(-16), 12);
    packet.set(sealed.subarray(0, -16), 28);
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', plaintext));
    const hash = Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
    const reply = await request('/api/messages', 'POST', { ...headers, 'x-hash': hash }, {
      ciphertext: toBase64(packet),
    });
    const response = fromBase64(reply.ciphertext);
    if (response.length < 28) throw new Error('Некоректна зашифрована відповідь');
    const responseData = new Uint8Array(response.length - 12);
    responseData.set(response.subarray(28));
    responseData.set(response.subarray(12, 28), response.length - 28);
    const decoded = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: response.subarray(0, 12) }, key, responseData);
    return { ...JSON.parse(decoder.decode(decoded)), sessionId };
  };
}

export function createMessenger(request) {
  let send;
  return async function exchange(message) {
    send ??= await openSession(request);
    try {
      return { ...await send(message), renewed: false };
    } catch (error) {
      if (error.status !== 440) throw error;
      send = undefined;
    }
    send = await openSession(request);
    return { ...await send(message), renewed: true };
  };
}
