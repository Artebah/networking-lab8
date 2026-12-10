export function createAccessTokenProvider({
  issuer = process.env.OIDC_ISSUER ?? 'http://localhost:8080/realms/oidc-lab',
  secret = process.env.LAB_CONSOLE_CLIENT_SECRET,
} = {}) {
  if (!secret) throw new Error('Set LAB_CONSOLE_CLIENT_SECRET or run npm run client after setup');
  const endpoint = issuer + '/protocol/openid-connect/token';
  const authorization = 'Basic ' + Buffer.from('lab-console:' + secret).toString('base64');
  let accessToken;
  let expiresAt = 0;

  return async function getAccessToken() {
    if (Date.now() < expiresAt) return accessToken;
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { authorization, 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'client_credentials' }),
      signal: AbortSignal.timeout(10000),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(`Keycloak HTTP ${response.status}: ${data.error ?? 'token request failed'}`);
    if (typeof data.access_token !== 'string' || !Number.isFinite(data.expires_in)) {
      throw new Error('Unexpected Keycloak token response');
    }
    accessToken = data.access_token;
    expiresAt = Date.now() + Math.max(0, data.expires_in - 10) * 1000;
    return accessToken;
  };
}
