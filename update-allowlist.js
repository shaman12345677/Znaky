'use strict';

const UPDATE_OWNER = 'shaman12345677';
const UPDATE_REPO = 'Znaky';
const UPDATE_REPO_FULL = `${UPDATE_OWNER}/${UPDATE_REPO}`;
const RELEASES_API = `https://api.github.com/repos/${UPDATE_REPO_FULL}/releases/latest`;
const RELEASES_URL = `https://github.com/${UPDATE_REPO_FULL}/releases`;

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
  if (lower.endsWith('.zip')) score += 30;
  if (lower.endsWith('.dmg')) score += 20;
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
