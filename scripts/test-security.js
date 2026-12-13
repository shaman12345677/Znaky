'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { validateCharacters } = require('../characters-validate');
const {
  assertAllowedUrl,
  assertSafeAssetName,
  parseSHA256Sums,
  compareVersions,
  pickMacAsset,
  ALLOWED_UPDATE_HOSTS,
  stripVersion,
  isRateLimitResponse,
  formatRateLimitMessage,
  releaseDownloadUrl,
  resolveRedirectLocation,
  tagFromReleasesUrl,
} = require('../update-allowlist');
const { assertSafeZipEntry, listZipEntries } = require('./safe-unzip.cjs');

function expectThrow(fn, re) {
  let threw = false;
  try {
    fn();
  } catch (err) {
    threw = true;
    if (re && !re.test(String(err.message || err))) {
      throw new Error(`Očekávána chyba /${re}/, dostáno: ${err.message}`);
    }
  }
  assert.ok(threw, 'očekávána výjimka');
}

// --- characters-validate ---
const bundled = JSON.parse(
  fs.readFileSync(path.join(__dirname, '..', 'characters.json'), 'utf8'),
);
const sanitized = validateCharacters(bundled);
assert.ok(Array.isArray(sanitized) && sanitized.length > 0, 'characters.json musí projít validací');

expectThrow(() => validateCharacters({}), /pole/i);
expectThrow(() => validateCharacters([{ char: 'a' }]), /řetězec|neúpln|Pole/i);
expectThrow(
  () => validateCharacters([{ char: 'a', name: 'n', code: 'c', category: 'k', evil: 1 }]),
  /nepovolený/i,
);
expectThrow(
  () =>
    validateCharacters([
      JSON.parse(
        '{"char":"a","name":"n","code":"c","category":"k","__proto__":{"x":1}}',
      ),
    ]),
  /nepovolený/i,
);

// --- updater allowlist / SHA256 ---
assert.ok(ALLOWED_UPDATE_HOSTS.has('github.com'));
assertAllowedUrl('https://github.com/shaman12345677/Znaky/releases/latest', 'releases');
expectThrow(() => assertAllowedUrl('http://github.com/x', 'releases'), /HTTPS/i);
expectThrow(() => assertAllowedUrl('https://evil.example/x', 'releases'), /hostitel/i);
assertSafeAssetName('Znaky-1.0.2-macos-arm64-notarized.zip');
expectThrow(() => assertSafeAssetName('../evil.zip'), /Neplatný/);
expectThrow(() => assertSafeAssetName('evil.exe'), /Nepodporovaný/);

const sums = parseSHA256Sums(
  'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa  Znaky-1.0.2-macos-arm64-notarized.zip\n',
);
assert.equal(
  sums['Znaky-1.0.2-macos-arm64-notarized.zip'],
  'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
);

assert.equal(compareVersions('1.0.1', '1.0.2'), -1);
assert.equal(compareVersions('1.0.2', 'v1.0.2'), 0);
assert.equal(stripVersion('v1.0.2'), '1.0.2');

const picked = pickMacAsset(
  [
    { name: 'SHA256SUMS', browser_download_url: 'https://github.com/x' },
    { name: 'Znaky-1.0.2-macos-x64.zip', browser_download_url: 'https://github.com/x' },
    {
      name: 'Znaky-1.0.2-macos-arm64-notarized.zip',
      browser_download_url: 'https://github.com/x',
    },
    {
      name: 'Znaky-1.0.2-macos-arm64-notarized.dmg',
      browser_download_url: 'https://github.com/x',
    },
  ],
  'arm64',
);
assert.equal(picked.name, 'Znaky-1.0.2-macos-arm64-notarized.dmg');

// DMG má přednost před zip (framework symlinky)
const preferDmg = pickMacAsset(
  [
    { name: 'Znaky-1.0.5-macos-arm64-notarized.zip', browser_download_url: 'https://github.com/x' },
    { name: 'Znaky-1.0.5-macos-arm64-notarized.dmg', browser_download_url: 'https://github.com/x' },
  ],
  'arm64',
);
assert.equal(preferDmg.name, 'Znaky-1.0.5-macos-arm64-notarized.dmg');

assert.equal(
  releaseDownloadUrl('v1.0.2', 'SHA256SUMS'),
  'https://github.com/shaman12345677/Znaky/releases/download/v1.0.2/SHA256SUMS',
);
assert.ok(isRateLimitResponse(429, {}));
assert.ok(isRateLimitResponse(403, { 'x-ratelimit-remaining': '0' }));
assert.ok(!isRateLimitResponse(403, { 'x-ratelimit-remaining': '12' }));
assert.ok(isRateLimitResponse(403, {}, 'API rate limit exceeded'));
const rlMsg = formatRateLimitMessage(403, {
  'x-ratelimit-remaining': '0',
  'x-ratelimit-reset': String(Math.floor(Date.now() / 1000) + 3600),
});
assert.ok(/rate limit/i.test(rlMsg));
assert.ok(!/auth selhala/i.test(rlMsg));
assert.ok(/Europe\/Prague/.test(rlMsg));

// 302 Location z /releases/latest → tag (nesmí se brát jako chyba)
const redirected = resolveRedirectLocation(
  302,
  { location: 'https://github.com/shaman12345677/Znaky/releases/tag/v1.0.3' },
  'https://github.com/shaman12345677/Znaky/releases/latest',
);
assert.equal(
  redirected,
  'https://github.com/shaman12345677/Znaky/releases/tag/v1.0.3',
);
assert.equal(tagFromReleasesUrl(redirected), 'v1.0.3');
assert.equal(
  resolveRedirectLocation(200, { location: 'https://example.com' }, 'https://github.com/x'),
  null,
);
assert.equal(
  tagFromReleasesUrl(
    resolveRedirectLocation(
      302,
      { Location: '/shaman12345677/Znaky/releases/tag/v1.0.4' },
      'https://github.com/shaman12345677/Znaky/releases/latest',
    ),
  ),
  'v1.0.4',
);

// --- zip-slip ---
const dest = path.join(__dirname, '..', 'tmp-safe-unzip-test');
assertSafeZipEntry('icon_16x16.png', dest);
expectThrow(() => assertSafeZipEntry('../evil', dest), /\.\./);
expectThrow(() => assertSafeZipEntry('/tmp/evil', dest), /Absolutní/i);

const zipPath = path.join(__dirname, '..', 'znaky_iconset.zip');
if (fs.existsSync(zipPath)) {
  const entries = listZipEntries(zipPath);
  for (const name of entries) assertSafeZipEntry(name, dest);
  assert.ok(entries.length > 0, 'zip má entries');
}

// --- žádné tajné identifikátory v HEAD ---
const rooted = path.join(__dirname, '..');
const secrets = ['248C9LR3S4', 'F9C9720F7D55FE9E462E7BA31C988CC7F4AA72E1', 'ghp_', 'github_pat_'];
for (const file of [
  'notarize.cjs',
  'package.json',
  'sign_app.sh',
  'updater.js',
  'scripts/notarize.js',
  'scripts/mac-release-upload.sh',
]) {
  const full = path.join(rooted, file);
  if (!fs.existsSync(full)) continue;
  const text = fs.readFileSync(full, 'utf8');
  for (const s of secrets) {
    assert.ok(!text.includes(s), `${file} nesmí obsahovat ${s}`);
  }
}

console.log('test-security: OK');
