'use strict';

const UPDATE_OWNER = 'shaman12345677';
const UPDATE_REPO = 'Znaky';
const RELEASES_URL = `https://github.com/${UPDATE_OWNER}/${UPDATE_REPO}/releases`;

/** Povolení hostitelé pro stahování aktualizací (GitHub Releases CDN). */
const ALLOWED_UPDATE_HOSTS = new Set([
  'github.com',
  'api.github.com',
  'objects.githubusercontent.com',
  'github-releases.githubusercontent.com',
  'release-assets.githubusercontent.com',
  'cdn.github.com',
]);

function assertAllowedUrl(rawUrl, label) {
  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error(`Neplatná ${label} URL.`);
  }
  if (url.protocol !== 'https:') {
    throw new Error(`${label} musí používat HTTPS.`);
  }
  if (!ALLOWED_UPDATE_HOSTS.has(url.hostname)) {
    throw new Error(`Nepovolený hostitel aktualizace: ${url.hostname}`);
  }
  return url;
}

function assertAllowedUpdateInfo(info) {
  const files = Array.isArray(info?.files) ? info.files : [];
  for (const file of files) {
    const candidate = typeof file === 'string' ? file : file?.url;
    if (typeof candidate === 'string' && /:\/\//.test(candidate)) {
      assertAllowedUrl(candidate, 'update');
    }
  }
  if (typeof info?.path === 'string' && /:\/\//.test(info.path)) {
    assertAllowedUrl(info.path, 'update path');
  }
}

module.exports = {
  UPDATE_OWNER,
  UPDATE_REPO,
  RELEASES_URL,
  ALLOWED_UPDATE_HOSTS,
  assertAllowedUrl,
  assertAllowedUpdateInfo,
};
