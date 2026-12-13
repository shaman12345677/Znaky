'use strict';

const UPDATE_OWNER = 'shaman12345677';
const UPDATE_REPO = 'Znaky';
const UPDATE_REPO_FULL = `${UPDATE_OWNER}/${UPDATE_REPO}`;
const RELEASES_API = `https://api.github.com/repos/${UPDATE_REPO_FULL}/releases/latest`;
const RELEASES_URL = `https://github.com/${UPDATE_REPO_FULL}/releases`;
const RELEASES_LATEST_HTML = `${RELEASES_URL}/latest`;

function releaseDownloadUrl(tag, fileName) {
  const t = String(tag || '').startsWith('v') ? String(tag) : `v${tag}`;
  return `${RELEASES_URL}/download/${t}/${fileName}`;
}

function remainingFromHeaders(headers) {
  const raw = headers?.['x-ratelimit-remaining'] ?? headers?.['X-RateLimit-Remaining'];
  if (raw === undefined || raw === null || raw === '') return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

function resetFromHeaders(headers) {
  const raw = headers?.['x-ratelimit-reset'] ?? headers?.['X-RateLimit-Reset'];
  if (!raw) return null;
  const sec = Number(raw);
  if (!Number.isFinite(sec)) return null;
  return new Date(sec * 1000);
}

/** 429, nebo 403 s `x-ratelimit-remaining: 0` (anonymní API kvóta 60/h). */
function isRateLimitResponse(statusCode, headers, bodyText = '') {
  if (statusCode === 429) return true;
  if (statusCode !== 403) return false;
  if (remainingFromHeaders(headers) === 0) return true;
  const text = String(bodyText || '').toLowerCase();
  return text.includes('rate limit') || text.includes('api rate limit exceeded');
}

function formatRateLimitMessage(statusCode, headers) {
  const reset = resetFromHeaders(headers);
  let when = '';
  if (reset && !Number.isNaN(reset.getTime())) {
    when = ` Limit se obnoví kolem ${reset.toLocaleString('cs-CZ', {
      timeZone: 'Europe/Prague',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      day: 'numeric',
      month: 'numeric',
      year: 'numeric',
    })} (Europe/Prague).`;
  }
  return `GitHub API rate limit (HTTP ${statusCode}, anonymně max 60/h na IP).${when} Zkusím fallback bez API.`;
}

const REDIRECT_CODES = new Set([301, 302, 303, 307, 308]);

function headerLocation(headers) {
  if (!headers) return null;
  const raw = headers.location ?? headers.Location;
  if (Array.isArray(raw)) return raw[0] || null;
  return raw || null;
}

/** Vrátí absolutní URL dalšího hopu, nebo null když to není redirect. */
function resolveRedirectLocation(statusCode, headers, currentUrl) {
  if (!REDIRECT_CODES.has(Number(statusCode))) return null;
  const loc = headerLocation(headers);
  if (!loc) return null;
  try {
    return new URL(loc, currentUrl).href;
  } catch {
    return null;
  }
}

/** Tag z URL typu …/releases/tag/v1.0.3 nebo přímo z Location redirectu. */
function tagFromReleasesUrl(rawUrl) {
  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error(`Neplatná release URL: ${rawUrl}`);
  }
  const m = url.pathname.match(/\/releases\/tag\/([^/]+)\/?$/);
  if (!m) {
    throw new Error(`Nepodařilo se zjistit tag z ${url.href}`);
  }
  return decodeURIComponent(m[1]);
}

/** Povolení hostitelé pro stahování aktualizací (GitHub Releases CDN). */
const ALLOWED_UPDATE_HOSTS = new Set([
  'github.com',
  'api.github.com',
  'objects.githubusercontent.com',
  'github-releases.githubusercontent.com',
  'release-assets.githubusercontent.com',
]);

const EXPECTED_TEAM_ID = '5VL45NGMHA';
const EXPECTED_BUNDLE_ID = 'com.samek.znaky';

function assertAllowedUrl(rawUrl, label = 'update') {
  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error(`Neplatná ${label} URL.`);
  }
  if (url.protocol !== 'https:') {
    throw new Error(`${label} musí používat HTTPS.`);
  }
  if (!ALLOWED_UPDATE_HOSTS.has(url.hostname.toLowerCase())) {
    throw new Error(`Nepovolený hostitel aktualizace: ${url.hostname}`);
  }
  return url;
}

function assertSafeAssetName(name) {
  if (!name || typeof name !== 'string') {
    throw new Error('Neplatný název balíčku aktualizace.');
  }
  if (name.includes('..') || /[\\/\0]/.test(name) || /[\r\n]/.test(name)) {
    throw new Error('Neplatný název balíčku aktualizace.');
  }
  const lower = name.toLowerCase();
  if (!(lower.endsWith('.zip') || lower.endsWith('.dmg'))) {
    throw new Error('Nepodporovaný typ balíčku aktualizace.');
  }
}

function parseSHA256Sums(text) {
  const result = {};
  for (const raw of String(text || '').split(/\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const parts = line.split(/\s+/);
    if (parts.length < 2) continue;
    const hash = parts[0].toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(hash)) continue;
    let name = parts[1];
    if (name.startsWith('*') || name.startsWith('?')) name = name.slice(1);
    name = name.split(/[/\\]/).pop();
    if (!name) continue;
    result[name] = hash;
    result[name.toLowerCase()] = hash;
  }
  return result;
}

function stripVersion(tag) {
  let text = String(tag || '').trim();
  if (text.toLowerCase().startsWith('v')) text = text.slice(1);
  return text;
}

function compareVersions(lhs, rhs) {
  const parts = (raw) =>
    stripVersion(raw)
      .split('.')
      .map((p) => parseInt(String(p).replace(/\D.*/, ''), 10) || 0);
  const a = parts(lhs);
  const b = parts(rhs);
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i += 1) {
    const left = a[i] || 0;
    const right = b[i] || 0;
    if (left < right) return -1;
    if (left > right) return 1;
  }
  return 0;
}

function currentArch() {
  if (process.arch === 'arm64') return 'arm64';
  return 'x64';
}

function rankAsset(name, arch) {
  const lower = String(name).toLowerCase();
  let score = 0;
  // DMG přes hdiutil+ditto zvládá framework symlinky; zip vyžaduje safeExtractZip.
  // Preferuj DMG, ať starší klienty s přísným zip extractem nepadají.
  if (lower.endsWith('.dmg')) score += 30;
  if (lower.endsWith('.zip')) score += 20;
  if (lower.includes('notarized') || lower.includes('notarised')) score += 15;
  if (arch === 'arm64' && (lower.includes('arm64') || lower.includes('aarch64'))) score += 40;
  if (arch === 'x64' && (lower.includes('x64') || lower.includes('x86_64') || lower.includes('intel'))) {
    score += 40;
  }
  if (lower.includes('macos') || lower.includes('darwin')) score += 5;
  return score;
}

function pickMacAsset(assets, arch = currentArch()) {
  const usable = (assets || []).filter((asset) => {
    const name = String(asset.name || '').toLowerCase();
    if (!name || name === 'sha256sums') return false;
    if (name.includes('ci-smoke')) return false;
    if (name.endsWith('.blockmap') || name.endsWith('.yml') || name.endsWith('.yaml')) return false;
    if (name.includes('win') || name.endsWith('.exe') || name.endsWith('.msi')) return false;
    if (arch === 'arm64' && (name.includes('x64') || name.includes('x86_64') || name.includes('intel'))) {
      return false;
    }
    if (arch === 'x64' && (name.includes('arm64') || name.includes('aarch64'))) return false;
    return name.endsWith('.zip') || name.endsWith('.dmg');
  });
  if (!usable.length) return null;
  return usable.reduce((best, cur) =>
    rankAsset(cur.name, arch) > rankAsset(best.name, arch) ? cur : best,
  );
}

module.exports = {
  UPDATE_OWNER,
  UPDATE_REPO,
  UPDATE_REPO_FULL,
  RELEASES_API,
  RELEASES_URL,
  RELEASES_LATEST_HTML,
  releaseDownloadUrl,
  remainingFromHeaders,
  resetFromHeaders,
  isRateLimitResponse,
  formatRateLimitMessage,
  REDIRECT_CODES,
  headerLocation,
  resolveRedirectLocation,
  tagFromReleasesUrl,
  ALLOWED_UPDATE_HOSTS,
  EXPECTED_TEAM_ID,
  EXPECTED_BUNDLE_ID,
  assertAllowedUrl,
  assertSafeAssetName,
  parseSHA256Sums,
  stripVersion,
  compareVersions,
  currentArch,
  rankAsset,
  pickMacAsset,
};
