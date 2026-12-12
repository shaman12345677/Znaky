'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { validateCharacters } = require('../characters-validate');
const {
  assertAllowedUrl,
  assertAllowedUpdateInfo,
  ALLOWED_UPDATE_HOSTS,
} = require('../update-allowlist');
const { assertSafeZipEntry } = require('./safe-unzip.cjs');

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

// --- updater allowlist ---
assert.ok(ALLOWED_UPDATE_HOSTS.has('github.com'));
assertAllowedUrl('https://github.com/shaman12345677/Znaky/releases/latest', 'releases');
expectThrow(() => assertAllowedUrl('http://github.com/x', 'releases'), /HTTPS/i);
expectThrow(() => assertAllowedUrl('https://evil.example/x', 'releases'), /hostitel/i);
assertAllowedUpdateInfo({
  files: [{ url: 'https://objects.githubusercontent.com/github-production-release-asset-2e65be/foo' }],
});
expectThrow(
  () => assertAllowedUpdateInfo({ files: [{ url: 'https://evil.example/update.zip' }] }),
  /hostitel/i,
);

// --- zip-slip ---
const dest = path.join(__dirname, '..', 'tmp-safe-unzip-test');
assertSafeZipEntry('icon_16x16.png', dest);
expectThrow(() => assertSafeZipEntry('../evil', dest), /\.\./);
expectThrow(() => assertSafeZipEntry('/tmp/evil', dest), /Absolutní/i);
expectThrow(() => assertSafeZipEntry('..\\evil', dest), /\.\./);

// Ověř bezpečný listing reálného iconset ZIPu
const { listZipEntries } = require('./safe-unzip.cjs');
const zipPath = path.join(__dirname, '..', 'znaky_iconset.zip');
if (fs.existsSync(zipPath)) {
  const entries = listZipEntries(zipPath);
  for (const name of entries) assertSafeZipEntry(name, dest);
  assert.ok(entries.length > 0, 'zip má entries');
}

console.log('test-security: OK');
