import { describe, expect, it } from 'vitest';
import { estimateSharingAvailable, invoiceSharingAvailable } from './rollout';

describe('estimate sharing rollout', () => {
  it.each(['http://localhost:3000', 'http://127.0.0.1:3002', 'http://[::1]:3000'])('retains local sharing: %s', origin => {
    expect(estimateSharingAvailable(origin)).toBe(true);
  });

  describe('invoice sharing rollout', () => {
    it('uses the same fail-closed origin rules without sharing the estimate switch', () => {
      expect(invoiceSharingAvailable('http://localhost:3000')).toBe(true);
      expect(invoiceSharingAvailable('https://staging.example.test', {
        environment: 'staging', enabled: true,
      })).toBe(true);
      expect(invoiceSharingAvailable('https://staging.example.test', {
        environment: 'staging', enabled: false,
      })).toBe(false);
      expect(invoiceSharingAvailable('https://salesmora.example', {
        environment: 'production', enabled: true,
      })).toBe(true);
    });
  });
  it.each(['staging', 'production'])('requires an explicit switch for external HTTPS in %s', environment => {
    const origin = 'https://web-staging.example.test';
    expect(estimateSharingAvailable(origin, { environment, enabled: true })).toBe(true);
    for (const rollout of [{}, { environment }, { environment, enabled: false }, { environment: 'preview', enabled: true }, { enabled: true }]) {
      expect(estimateSharingAvailable(origin, rollout)).toBe(false);
    }
  });
  it.each(['', 'invalid', 'http://staging.example.test', 'ftp://localhost', 'https://user:pw@staging.example.test', 'https://staging.example.test/path', 'https://staging.example.test/?key=private', 'https://staging.example.test/#private'])('fails closed for invalid origins: %s', origin => {
    for (const environment of ['staging', 'production']) {
      expect(estimateSharingAvailable(origin, { environment, enabled: true })).toBe(false);
    }
  });
});
