import { expect, it } from 'vitest';
import { aiApplicationForRedirect, aiAuthorizationRequest } from './clients';

const resource = 'https://example.test/api/mcp';
const request = {
  client_id: 'fixture',
  response_type: 'code',
  state: 'fixture',
  resource,
  code_challenge_method: 'S256',
  code_challenge: 'a'.repeat(43),
  redirect_uri: 'https://claude.ai/api/mcp/auth_callback',
};

it('binds hosted callbacks independently of self-declared client metadata', () => {
  expect(
    aiAuthorizationRequest(new URLSearchParams({ ...request, client_name: 'Codex' }), resource)?.application,
  ).toBe('claude');
  expect(aiApplicationForRedirect('https://chatgpt.com/connector_platform_oauth_redirect')).toBe('chatgpt');
  for (const uri of [
    request.redirect_uri + '?extra',
    request.redirect_uri + '#fragment',
    'https://claude.ai.example.test/api/mcp/auth_callback',
    'https://claude.ai@evil.test/api/mcp/auth_callback',
  ]) {
    expect(aiApplicationForRedirect(uri)).toBeUndefined();
  }
});

it('requires one audience, state and S256 PKCE', () => {
  for (const extra of [
    { resource: 'https://other.test' },
    { state: '' },
    { code_challenge_method: 'plain' },
    { code_challenge: 'x' },
  ]) {
    expect(aiAuthorizationRequest(new URLSearchParams({ ...request, ...extra }), resource)).toBeUndefined();
  }
  const query = new URLSearchParams(request);
  query.append('resource', resource);
  expect(aiAuthorizationRequest(query, resource)).toBeUndefined();
});

it('accepts only the observed Codex loopback shape as a local candidate', () => {
  const local = 'http://127.0.0.1:49215/callback/abc123_DEF-4';
  expect(aiApplicationForRedirect(local)).toBe('codex');
  expect(aiApplicationForRedirect('http://127.0.0.1:49215/callback')).toBe('codex');
  for (const url of [
    local.replace('127.0.0.1', 'localhost'),
    local.replace('127.0.0.1', '127.0.0.1.example.org'),
    local.replace('127.0.0.1', '127.1'),
    local.replace('49215', '65536'),
    local.replace('49215', '0'),
    local.replace(':49215', ''),
    local.replace('http:', 'https:'),
    local + '/extra',
    local + '?next=x',
    local + '#fragment',
    local + '%2Fextra',
    'http://127.0.0.1:49215/callback/',
  ])
    expect(aiApplicationForRedirect(url)).toBeUndefined();
});
