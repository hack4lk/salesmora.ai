import 'server-only';
import { createLocalJWKSet, jwtVerify, type JSONWebKeySet } from 'jose';
import { aiAccessClaimsSchema, type AIReadAuthority } from '@salesmora/contracts';

// Cache public keys only. A missing key can trigger one early reload per minute,
// so invalid bearer tokens cannot force a storage lookup on every request.
export function accessVerifier(resource: string, readKeys: () => Promise<JSONWebKeySet>) {
  let keys: ReturnType<typeof createLocalJWKSet> | undefined;
  let loading: Promise<void> | undefined;
  let loadedAt = 0,
    attemptedAt = 0;
  async function load() {
    if (loading) return loading;
    if (Date.now() - attemptedAt < 60000) return;
    attemptedAt = Date.now();
    loading = readKeys()
      .then((jwks) => {
        keys = createLocalJWKSet(jwks);
        loadedAt = Date.now();
      })
      .finally(() => {
        loading = undefined;
      });
    await loading;
  }
  return async (token: string, currentDate = new Date()): Promise<AIReadAuthority> => {
    if (!token || token.length > 8192) throw Error('Invalid token');
    const verify = async () => {
      if (!keys || Date.now() - loadedAt >= 900000) await load();
      if (!keys || Date.now() - loadedAt >= 900000) throw Error('Signing keys unavailable');
      return jwtVerify(token, keys, {
        algorithms: ['EdDSA'],
        typ: 'at+jwt',
        issuer: new URL(resource).origin,
        audience: resource,
        currentDate,
        maxTokenAge: 900,
      });
    };
    const { payload, protectedHeader } = await verify().catch(async (error) => {
      if (error.code !== 'ERR_JWKS_NO_MATCHING_KEY') throw error;
      await load();
      return verify();
    });
    const audiences = [payload.aud].flat();
    if (
      !protectedHeader.kid ||
      audiences.length !== 1 ||
      audiences[0] !== resource ||
      payload.cnf !== undefined
    )
      throw Error('Invalid access token');
    const { sub, workspace, grants } = aiAccessClaimsSchema.parse(payload);
    return { sub, workspace, grants };
  };
}
