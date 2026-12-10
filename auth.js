import { createRemoteJWKSet, jwtVerify } from 'jose';

const defaultIssuer = 'http://localhost:8080/realms/oidc-lab';

export function createTokenVerifier({
  issuer = process.env.OIDC_ISSUER ?? defaultIssuer,
  jwksUrl = process.env.OIDC_JWKS_URL ?? issuer + '/protocol/openid-connect/certs',
  key = createRemoteJWKSet(new URL(jwksUrl)),
} = {}) {
  return async function verifyToken(header) {
    const token = typeof header === 'string' && /^Bearer (\S+)$/i.exec(header);
    if (!token) throw new Error('Expected bearer token');
    const { payload } = await jwtVerify(token[1], key, {
      issuer,
      audience: 'lab-api',
      algorithms: ['RS256'],
      requiredClaims: ['exp', 'sub', 'typ'],
    });
    if (payload.typ !== 'Bearer') throw new Error('Expected access token');
    return payload;
  };
}
