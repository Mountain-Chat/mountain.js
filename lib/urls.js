'use strict';

const { MountainError } = require('./errors');

const DEFAULT_BASE_URL = 'https://mountain.rustdactyl.tech';

function normalizeBaseUrl(baseUrl = DEFAULT_BASE_URL) {
  let url;
  try { url = new URL(String(baseUrl).trim()); }
  catch { throw new MountainError('baseUrl must be an http:// or https:// address'); }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new MountainError('baseUrl must be an http:// or https:// address');
  if (url.username || url.password || url.search || url.hash) throw new MountainError('baseUrl must not contain credentials, a query or a fragment');
  let path = url.pathname.replace(/\/+$/, '');
  if (url.hostname === 'mountain.rustdactyl.tech' && !path) path = '/api';
  return `${url.origin}${path}`;
}

function httpUrl(baseUrl, path) {
  const tail = String(path).replace(/^\/+|\/+$/g, '');
  return `${baseUrl}/v1${tail ? `/${tail}` : ''}`;
}

function gatewayUrl(baseUrl) {
  return `${baseUrl.replace(/^http/, 'ws')}/v1/gateway`;
}

module.exports = { DEFAULT_BASE_URL, normalizeBaseUrl, httpUrl, gatewayUrl };
