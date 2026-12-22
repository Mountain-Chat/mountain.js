'use strict';

const { MountainError } = require('./errors');

// Mountain serves its API at https://api.<domain>/v1 or https://<domain>/api/v1.
// Pass whichever root you use.
function normalizeBaseUrl(baseUrl) {
  let url;
  try {
    url = new URL(String(baseUrl).trim());
  } catch {
    throw new MountainError('baseUrl must be an http:// or https:// address');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new MountainError('baseUrl must be an http:// or https:// address');
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new MountainError('baseUrl must not contain credentials, a query or a fragment');
  }
  return `${url.origin}${url.pathname.replace(/\/+$/, '')}`;
}

function httpUrl(baseUrl, path) {
  const tail = String(path).replace(/^\/+|\/+$/g, '');
  return `${baseUrl}/v1${tail ? `/${tail}` : ''}`;
}

function gatewayUrl(baseUrl) {
  return `${baseUrl.replace(/^http/, 'ws')}/v1/gateway`;
}

module.exports = { normalizeBaseUrl, httpUrl, gatewayUrl };
