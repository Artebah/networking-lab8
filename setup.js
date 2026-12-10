import { writeFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';

try {
  await writeFile(new URL('./.env', import.meta.url), [
    'KEYCLOAK_ADMIN_PASSWORD=' + randomBytes(24).toString('hex'),
    'LAB_CONSOLE_CLIENT_SECRET=' + randomBytes(32).toString('hex'),
    'SESSION_TTL_MS=60000',
    '',
  ].join('\n'), { flag: 'wx', mode: 0o600 });
  console.log('Local .env created.');
} catch (error) {
  if (error.code !== 'EEXIST') throw error;
  console.log('Existing .env retained.');
}
