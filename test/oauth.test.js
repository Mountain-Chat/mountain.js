'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { OAuth2Client } = require('..');

test('OAuth2 authorization URL uses root-domain consent and S256 PKCE', () => {
  const oauth = new OAuth2Client('client_123', 'secret');
  const result = oauth.authorizationUrl('https://example.com/callback', {
    state: 'state-value-that-is-long-enough',
    scopes: ['identify'],
  });
  const url = new URL(result.url);
  assert.equal(url.origin, 'https://mountain.rustdactyl.tech');
  assert.equal(url.pathname, '/oauth2/authorize');
  assert.equal(url.searchParams.get('scope'), 'identify');
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
  assert.ok(result.codeVerifier.length >= 43);
  assert.equal(url.searchParams.get('code_challenge').length, 43);
});

test('OAuth2 client rejects unsupported user scopes', () => {
  const oauth = new OAuth2Client('client_123', 'secret');
  assert.throws(() => oauth.authorizationUrl('https://example.com/callback', {
    state: 'state-value-that-is-long-enough',
    scopes: ['identify', 'messages:read'],
  }), /identify/);
});
