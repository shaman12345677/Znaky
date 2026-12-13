'use strict';

const { app, dialog, Menu, MenuItem, shell } = require('electron');
const https = require('https');
const http = require('http');
const { URL } = require('url');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const {
  RELEASES_API,
  RELEASES_URL,
  RELEASES_LATEST_HTML,
  UPDATE_REPO_FULL,
  EXPECTED_TEAM_ID,
  EXPECTED_BUNDLE_ID,
  releaseDownloadUrl,
  isRateLimitResponse,
  formatRateLimitMessage,
  resolveRedirectLocation,
  tagFromReleasesUrl,
  assertAllowedUrl,
  assertSafeAssetName,
  parseSHA256Sums,
  stripVersion,
  compareVersions,
  currentArch,
  pickMacAsset,
} = require('./update-allowlist');

const USER_AGENT = 'Znaky-UpdateCheck/1.0.5';
const CACHE_TTL_MS = 30 * 60 * 1000;

let configured = false;
let busy = false;
let memoryCache = null; // { at, offer|null, tag }

function publicHeaders(accept) {
  return {
    'User-Agent': USER_AGENT,
    Accept: accept,
  };
}

function cachePath() {
  try {
    return path.join(app.getPath('userData'), 'update-cache.json');
  } catch {
    return null;
  }
}

function loadDiskCache() {
  const p = cachePath();
  if (!p || !fs.existsSync(p)) return null;
  try {
    const raw = JSON.parse(fs.readFileSync(p, 'utf8'));
    if (!raw || !raw.at) return null;
    if (Date.now() - Number(raw.at) > CACHE_TTL_MS) return null;
    return raw;
  } catch {
    return null;
  }
}

function saveDiskCache(payload) {
  const p = cachePath();
  if (!p) return;
  try {
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, JSON.stringify({ ...payload, at: Date.now() }, null, 2), 'utf8');
  } catch {
    /* ignore */
  }
}

function requestOnce(rawUrl, { accept, method = 'GET' } = {}) {
  const url = assertAllowedUrl(rawUrl, 'request');
  const lib = url.protocol === 'https:' ? https : http;
  const headers = publicHeaders(accept || 'application/vnd.github+json');
  delete headers.Authorization;
  delete headers.authorization;

  return new Promise((resolve, reject) => {
    const req = lib.request(
      {
        protocol: url.protocol,
        hostname: url.hostname,
        port: url.port || undefined,
        path: `${url.pathname}${url.search}`,
        method,
        headers,
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          resolve({
            statusCode: res.statusCode || 0,
            headers: res.headers,
            body: Buffer.concat(chunks),
            url: rawUrl,
          });
        });
      },
    );
    req.on('error', reject);
    req.end();
  });
}

function rateLimitError(statusCode, headers) {
  const err = new Error(formatRateLimitMessage(statusCode, headers));
  err.code = 'RATE_LIMIT';
  err.statusCode = statusCode;
  err.headers = headers;
  return err;
}

/**
 * Veřejný GitHub fetch bez ambient tokenu.
 * Redirecty (301/302/…) se následují — nikdy je nehlásíme jako chybu.
 * 403/429 + remaining 0 → RATE_LIMIT (ne „auth“).
 * Jiný 401/403 → jedna anonymní retry, pak chyba.
 */
async function githubData(rawUrl, accept) {
  let current = rawUrl;
  for (let hop = 0; hop < 8; hop += 1) {
    assertAllowedUrl(current, 'request');
    let res = await requestOnce(current, { accept });
    const next = resolveRedirectLocation(res.statusCode, res.headers, current);
    if (next) {
      assertAllowedUrl(next, 'redirect');
      current = next;
      continue;
    }

    const bodyText = res.body.toString('utf8');
    if (isRateLimitResponse(res.statusCode, res.headers, bodyText)) {
      throw rateLimitError(res.statusCode, res.headers);
    }
    if (res.statusCode === 401 || res.statusCode === 403) {
      res = await requestOnce(current, { accept });
      const retryNext = resolveRedirectLocation(res.statusCode, res.headers, current);
      if (retryNext) {
        assertAllowedUrl(retryNext, 'redirect');
        current = retryNext;
        continue;
      }
      const retryText = res.body.toString('utf8');
      if (isRateLimitResponse(res.statusCode, res.headers, retryText)) {
        throw rateLimitError(res.statusCode, res.headers);
      }
      if (res.statusCode === 401 || res.statusCode === 403) {
        throw new Error(
          `GitHub odpověděl HTTP ${res.statusCode}. Repozitář je veřejný — updater nepoužívá token.`,
        );
      }
    }
    if (res.statusCode !== 200) {
      throw new Error(`GitHub odpověděl ${res.statusCode} při načítání release.`);
    }
    return res.body;
  }
  throw new Error('Příliš mnoho redirectů při načítání release.');
}

function downloadToFile(rawUrl, destPath) {
  return new Promise((resolve, reject) => {
    const start = (urlString, redirectsLeft) => {
      let url;
      try {
        url = assertAllowedUrl(urlString, 'download');
      } catch (err) {
        reject(err);
        return;
      }
      const lib = url.protocol === 'https:' ? https : http;
      const headers = publicHeaders('application/octet-stream');
      delete headers.Authorization;
      delete headers.authorization;
      const req = lib.get(
        {
          protocol: url.protocol,
          hostname: url.hostname,
          port: url.port || undefined,
          path: `${url.pathname}${url.search}`,
          headers,
        },
        (res) => {
          const code = res.statusCode || 0;
          if ([301, 302, 303, 307, 308].includes(code) && res.headers.location) {
            res.resume();
            if (redirectsLeft <= 0) {
              reject(new Error('Příliš mnoho redirectů při stahování.'));
              return;
            }
            const next = new URL(res.headers.location, urlString).href;
            start(next, redirectsLeft - 1);
            return;
          }
          if (isRateLimitResponse(code, res.headers)) {
            res.resume();
            reject(rateLimitError(code, res.headers));
            return;
          }
          if (code === 401 || code === 403) {
            res.resume();
            if (redirectsLeft >= 5) {
              start(rawUrl, 4);
              return;
            }
            reject(new Error(`Stažení selhalo (HTTP ${code}).`));
            return;
          }
          if (code < 200 || code >= 300) {
            res.resume();
            reject(new Error(`Stažení selhalo (HTTP ${code}).`));
            return;
          }
          const out = fs.createWriteStream(destPath);
          res.pipe(out);
          out.on('finish', () => resolve(destPath));
          out.on('error', reject);
        },
      );
      req.on('error', reject);
    };
    start(rawUrl, 8);
  });
}

function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex');
}

async function fetchSHA256SumsText(url) {
  assertAllowedUrl(url, 'SHA256SUMS');
  // Prefer download přes github.com (ne API) — nebere API kvótu.
  const tmp = path.join(
    app.getPath('temp'),
    `znaky-sha256sums-${Date.now()}-${Math.random().toString(16).slice(2)}.txt`,
  );
  try {
    await downloadToFile(url, tmp);
    const text = fs.readFileSync(tmp, 'utf8');
    const parsed = parseSHA256Sums(text);
    if (!Object.keys(parsed).length) {
      throw new Error('SHA256SUMS je prázdný nebo ve špatném formátu.');
    }
    return { text, parsed };
  } finally {
    try {
      fs.unlinkSync(tmp);
    } catch {
      /* ignore */
    }
  }
}

/**
 * Bez API: /releases/latest → 302 Location …/releases/tag/vX.Y.Z
 * 302 se NIKDY nehlásí jako chyba — čte se Location (nebo se redirect následuje).
 */
async function resolveLatestTagViaHtml() {
  let current = RELEASES_LATEST_HTML;
  for (let i = 0; i < 8; i += 1) {
    assertAllowedUrl(current, 'releases/latest');

    let res = await requestOnce(current, { method: 'HEAD', accept: 'text/html' });
    let next = resolveRedirectLocation(res.statusCode, res.headers, current);

    // HEAD někdy Location nevrátí / 405 — zkus GET.
    if (
      !next &&
      (res.statusCode === 405 ||
        res.statusCode === 403 ||
        res.statusCode === 302 ||
        res.statusCode === 301)
    ) {
      res = await requestOnce(current, { method: 'GET', accept: 'text/html' });
      next = resolveRedirectLocation(res.statusCode, res.headers, current);
    }

    if (next) {
      assertAllowedUrl(next, 'redirect');
      // Typický případ: Location už je /releases/tag/v1.0.x — hotovo bez dalšího hopu.
      try {
        return tagFromReleasesUrl(next);
      } catch {
        current = next;
        continue;
      }
    }

    if (res.statusCode === 200) {
      return tagFromReleasesUrl(current);
    }
    throw new Error(`Nelze načíst releases/latest (HTTP ${res.statusCode}).`);
  }
  throw new Error('Příliš mnoho redirectů při zjišťování latest tagu.');
}

function offerFromHashes(tag, hashes) {
  const tagVersion = stripVersion(tag);
  const current = app.getVersion();
  if (compareVersions(current, tagVersion) >= 0) return null;

  const assets = Object.keys(hashes)
    .filter((name) => name.toUpperCase() !== 'SHA256SUMS')
    .filter((name, i, arr) => arr.indexOf(name) === i)
    .map((name) => ({
      name,
      browser_download_url: releaseDownloadUrl(tag, name),
    }));
  const asset = pickMacAsset(assets, currentArch());
  if (!asset) {
    throw new Error(
      `Je dostupná verze ${tagVersion}, ale release nemá vhodný macOS asset (notarizovaný .zip/.dmg, ideálně arm64).`,
    );
  }
  assertSafeAssetName(asset.name);
  const expected = hashes[asset.name] || hashes[String(asset.name).toLowerCase()];
  if (!expected) {
    throw new Error(`Je dostupná verze ${tagVersion}, ale chybí SHA256SUMS pro ${asset.name}.`);
  }
  assertAllowedUrl(asset.browser_download_url, 'asset');
  return {
    version: tagVersion,
    name: asset.name,
    url: asset.browser_download_url,
    sha256: expected,
    tag: String(tag).startsWith('v') ? String(tag) : `v${tag}`,
  };
}

async function lookupOfferViaApi() {
  const body = await githubData(RELEASES_API, 'application/vnd.github+json');
  const release = JSON.parse(body.toString('utf8'));
  const tag = release.tag_name;
  const tagVersion = stripVersion(tag);
  const current = app.getVersion();
  if (compareVersions(current, tagVersion) >= 0) return null;

  const sumsAsset = (release.assets || []).find(
    (a) => String(a.name || '').toUpperCase() === 'SHA256SUMS',
  );
  if (!sumsAsset?.browser_download_url) {
    throw new Error('Release postrádá soubor SHA256SUMS. Bez něj update odmítám.');
  }
  // Stahuj SHA256SUMS přes github.com download URL (ne API blob) — šetří kvótu.
  const sumsUrl = releaseDownloadUrl(tag, 'SHA256SUMS');
  let hashes;
  try {
    hashes = (await fetchSHA256SumsText(sumsUrl)).parsed;
  } catch {
    hashes = (await fetchSHA256SumsText(sumsAsset.browser_download_url)).parsed;
  }

  const asset = pickMacAsset(release.assets || [], currentArch());
  if (!asset) {
    throw new Error(
      `Je dostupná verze ${tagVersion}, ale release nemá vhodný macOS asset (notarizovaný .zip/.dmg, ideálně arm64).`,
    );
  }
  assertSafeAssetName(asset.name);
  const expected = hashes[asset.name] || hashes[String(asset.name).toLowerCase()];
  if (!expected) {
    throw new Error(`Je dostupná verze ${tagVersion}, ale chybí SHA256SUMS pro ${asset.name}.`);
  }
  // Preferuj stabilní github.com/…/releases/download/… (fallback-friendly).
  const url = releaseDownloadUrl(tag, asset.name);
  assertAllowedUrl(url, 'asset');
  return {
    version: tagVersion,
    name: asset.name,
    url,
    sha256: expected,
    tag: String(tag).startsWith('v') ? String(tag) : `v${tag}`,
  };
}

async function lookupOfferViaHtmlFallback() {
  const tag = await resolveLatestTagViaHtml();
  const sumsUrl = releaseDownloadUrl(tag, 'SHA256SUMS');
  const { parsed } = await fetchSHA256SumsText(sumsUrl);
  return offerFromHashes(tag, parsed);
}

async function lookupOffer({ bypassCache = false } = {}) {
  // Krátká cache (paměť + disk), ať opakované kontroly nespálí API kvótu.
  // Manuální kontrola cache obejde.
  if (!bypassCache) {
    if (memoryCache && Date.now() - memoryCache.at < CACHE_TTL_MS) {
      return memoryCache.offer;
    }
    const disk = loadDiskCache();
    if (disk && Object.prototype.hasOwnProperty.call(disk, 'offer')) {
      memoryCache = { at: disk.at, offer: disk.offer };
      return disk.offer;
    }
  }

  // Primárně bez API (HTML redirect + releases/download) — nebere rate limit 60/h.
  let htmlError = null;
  try {
    const offer = await lookupOfferViaHtmlFallback();
    memoryCache = { at: Date.now(), offer };
    saveDiskCache({ offer });
    return offer;
  } catch (err) {
    htmlError = err;
    console.warn('[updater] HTML/download selhalo, zkouším API:', err.message || err);
  }

  try {
    const offer = await lookupOfferViaApi();
    memoryCache = { at: Date.now(), offer };
    saveDiskCache({ offer });
    return offer;
  } catch (apiErr) {
    throw new Error(
      `Kontrola aktualizace selhala.\nBez API: ${htmlError?.message || htmlError}\nAPI: ${apiErr.message || apiErr}`,
    );
  }
}

function rmrf(p) {
  fs.rmSync(p, { recursive: true, force: true });
}

function findApp(dir, expectedName = 'Znaky.app') {
  const stack = [dir];
  while (stack.length) {
    const cur = stack.pop();
    let entries = [];
    try {
      entries = fs.readdirSync(cur, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const ent of entries) {
      const full = path.join(cur, ent.name);
      if (ent.isDirectory()) {
        if (ent.name === expectedName) return full;
        stack.push(full);
      }
    }
  }
  return null;
}

function assertPathInside(target, workspace) {
  const resolvedTarget = fs.realpathSync(target);
  const resolvedWorkspace = fs.realpathSync(workspace);
  if (
    resolvedTarget !== resolvedWorkspace &&
    !resolvedTarget.startsWith(resolvedWorkspace + path.sep)
  ) {
    throw new Error('Cesta aktualizace opouští pracovní adresář.');
  }
}

function safeExtractZip(zipPath, destDir) {
  // Electron .app má framework symlinky (Versions/Current atd.) — povolit jen
  // ty, jejichž target zůstane uvnitř dest (žádný absolute / .. escape).
  execFileSync(
    'python3',
    [
      '-c',
      `
import os, sys, zipfile, stat
src, dest = sys.argv[1], sys.argv[2]
os.makedirs(dest, exist_ok=True)
root = os.path.realpath(dest)

def safe_join(base, name):
    name = name.replace('\\\\', '/')
    parts = [p for p in name.split('/') if p not in ('', '.')]
    if name.startswith('/') or any(p == '..' for p in parts):
        raise SystemExit('unsafe path: ' + name)
    joined = os.path.realpath(os.path.join(base, *parts)) if parts else os.path.realpath(base)
    if not (joined == root or joined.startswith(root + os.sep)):
        raise SystemExit('escape: ' + name)
    return joined, parts

with zipfile.ZipFile(src) as zf:
    # 1) validace všech entries (včetně symlink targetů)
    for info in zf.infolist():
        name = info.filename.replace('\\\\', '/')
        safe_join(dest, name)
        mode = (info.external_attr >> 16) & 0o170000
        if mode == 0o120000:
            link = zf.read(info).decode('utf-8', 'surrogateescape')
            if link.startswith('/') or link.startswith('\\\\') or any(
                p == '..' for p in link.replace('\\\\', '/').split('/')
            ):
                raise SystemExit('symlink escape: ' + name + ' -> ' + link)
            parent_parts = [p for p in name.split('/') if p not in ('', '.')][:-1]
            parent = os.path.join(dest, *parent_parts) if parent_parts else dest
            resolved = os.path.realpath(os.path.join(parent, link))
            if not (resolved == root or resolved.startswith(root + os.sep)):
                raise SystemExit('symlink escape: ' + name + ' -> ' + link)

    # 2) extract: nejdřív adresáře/soubory, pak symlinky (target musí existovat)
    files = []
    links = []
    for info in zf.infolist():
        mode = (info.external_attr >> 16) & 0o170000
        if mode == 0o120000:
            links.append(info)
        else:
            files.append(info)

    for info in files:
        name = info.filename.replace('\\\\', '/')
        target, parts = safe_join(dest, name)
        if info.is_dir() or name.endswith('/'):
            os.makedirs(target, exist_ok=True)
            continue
        os.makedirs(os.path.dirname(target), exist_ok=True)
        with zf.open(info, 'r') as src_f, open(target, 'wb') as out_f:
            out_f.write(src_f.read())
        mode = (info.external_attr >> 16) & 0o777
        if mode:
            try:
                os.chmod(target, mode)
            except OSError:
                pass

    for info in links:
        name = info.filename.replace('\\\\', '/')
        link = zf.read(info).decode('utf-8', 'surrogateescape')
        parts = [p for p in name.split('/') if p not in ('', '.')]
        parent = os.path.join(dest, *parts[:-1]) if len(parts) > 1 else dest
        os.makedirs(parent, exist_ok=True)
        dest_link = os.path.join(parent, parts[-1])
        if os.path.lexists(dest_link):
            os.unlink(dest_link)
        os.symlink(link, dest_link)
`,
      zipPath,
      destDir,
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );
}

function verifyCodeSignature(appPath) {
  execFileSync('codesign', ['--verify', '--deep', '--strict', appPath], { stdio: 'pipe' });
  let details = '';
  try {
    details = execFileSync('codesign', ['-dv', '--verbose=2', appPath], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (err) {
    details = `${err.stderr || ''}${err.stdout || ''}`;
  }
  if (!details.includes(`TeamIdentifier=${EXPECTED_TEAM_ID}`)) {
    throw new Error('Aktualizace nemá očekávaný Team ID.');
  }
  const infoPlist = path.join(appPath, 'Contents', 'Info.plist');
  if (fs.existsSync(infoPlist)) {
    const plist = fs.readFileSync(infoPlist, 'utf8');
    if (!plist.includes(`<string>${EXPECTED_BUNDLE_ID}</string>`)) {
      throw new Error('Aktualizace má neočekávané bundle ID.');
    }
  }
  try {
    execFileSync('spctl', ['--assess', '--type', 'execute', '--verbose', appPath], {
      stdio: 'pipe',
    });
  } catch {
    throw new Error(
      'Gatekeeper odmítl aktualizaci (chybí notarizace nebo důvěryhodný podpis).',
    );
  }
}

function unpackedApp(packagePath, workDir) {
  const lower = packagePath.toLowerCase();
  if (lower.endsWith('.zip')) {
    const dest = path.join(workDir, 'unzipped');
    fs.mkdirSync(dest, { recursive: true });
    safeExtractZip(packagePath, dest);
    const appPath = findApp(dest);
    if (!appPath) throw new Error('V zipu není Znaky.app.');
    assertPathInside(appPath, dest);
    return appPath;
  }
  if (lower.endsWith('.dmg')) {
    const mount = path.join(workDir, 'mnt');
    fs.mkdirSync(mount, { recursive: true });
    execFileSync(
      'hdiutil',
      ['attach', packagePath, '-nobrowse', '-readonly', '-mountpoint', mount],
      { stdio: 'pipe' },
    );
    try {
      const appPath = findApp(mount);
      if (!appPath) throw new Error('V balíčku není Znaky.app.');
      assertPathInside(appPath, mount);
      const copy = path.join(workDir, 'Znaky.app');
      execFileSync('ditto', [appPath, copy], { stdio: 'pipe' });
      return copy;
    } finally {
      try {
        execFileSync('hdiutil', ['detach', mount, '-force'], { stdio: 'pipe' });
      } catch {
        /* ignore */
      }
    }
  }
  throw new Error('Nepodporovaný typ balíčku.');
}

async function installOffer(offer) {
  if (process.platform !== 'darwin') {
    throw new Error('Automatická instalace je jen na macOS. Otevři stránku se stažením.');
  }
  assertAllowedUrl(offer.url, 'asset');
  assertSafeAssetName(offer.name);

  const work = path.join(
    app.getPath('temp'),
    `znaky-update-${Date.now()}-${Math.random().toString(16).slice(2)}`,
  );
  fs.mkdirSync(work, { recursive: true });
  try {
    const packagePath = path.join(work, offer.name);
    await downloadToFile(offer.url, packagePath);
    const actual = sha256File(packagePath);
    if (actual.toLowerCase() !== offer.sha256.toLowerCase()) {
      throw new Error(`SHA-256 nesedí.\nOčekáváno: ${offer.sha256}\nSpočteno: ${actual}`);
    }
    const source = unpackedApp(packagePath, work);
    verifyCodeSignature(source);

    const downloads = app.getPath('downloads');
    const dest = path.join(downloads, `Znaky-${offer.version}.app`);
    rmrf(dest);
    execFileSync('ditto', [source, dest], { stdio: 'pipe' });
    verifyCodeSignature(dest);
    return dest;
  } finally {
    rmrf(work);
  }
}

async function runCheck({ interactive }) {
  if (busy) return;
  busy = true;
  try {
    if (!app.isPackaged && interactive) {
      dialog.showMessageBox({
        type: 'info',
        title: 'Aktualizace',
        message: 'Kontrola funguje jen v nainstalované aplikaci.',
        buttons: ['OK'],
      });
      return;
    }
    if (!app.isPackaged) return;

    let offer;
    try {
      offer = await lookupOffer({ bypassCache: interactive });
    } catch (err) {
      dialog.showErrorBox('Chyba aktualizace', err.message || String(err));
      return;
    }

    if (!offer) {
      if (interactive) {
        dialog.showMessageBox({
          type: 'info',
          title: 'Aktualizace',
          message: 'Máš nejnovější verzi.',
          detail: `Aktuální verze: ${app.getVersion()}`,
          buttons: ['OK'],
        });
      }
      return;
    }

    if (process.platform !== 'darwin') {
      const result = await dialog.showMessageBox({
        type: 'info',
        title: 'Dostupná aktualizace',
        message: `Je dostupná nová verze ${offer.version}.`,
        detail: 'Automatická instalace je jen na macOS. Otevři stránku se stažením.',
        buttons: ['Otevřít stahování', 'Později'],
        defaultId: 0,
        cancelId: 1,
      });
      if (result.response === 0) {
        const url = `${RELEASES_URL}/latest`;
        assertAllowedUrl(url, 'releases');
        await shell.openExternal(url);
      }
      return;
    }

    const result = await dialog.showMessageBox({
      type: 'info',
      title: 'Dostupná aktualizace',
      message: `Je dostupná verze ${offer.version} (${offer.name}).`,
      detail: 'Stáhnu balíček, ověřím SHA-256 + podpis/Gatekeeper a uložím .app do Downloads.',
      buttons: ['Stáhnout', 'Později'],
      defaultId: 0,
      cancelId: 1,
    });
    if (result.response !== 0) return;

    try {
      const delivered = await installOffer(offer);
      shell.showItemInFolder(delivered);
      dialog.showMessageBox({
        type: 'info',
        title: 'Aktualizace připravena',
        message: `Verze ${offer.version} ověřena (SHA-256 + codesign/Gatekeeper).`,
        detail: `Přetáhněte ${path.basename(delivered)} do Applications.`,
        buttons: ['OK'],
      });
    } catch (err) {
      dialog.showErrorBox('Chyba aktualizace', err.message || String(err));
    }
  } finally {
    busy = false;
  }
}

function setupAutoUpdater() {
  if (configured) return;
  configured = true;
}

function scheduleUpdateCheck(delayMs = 5000) {
  if (!app.isPackaged) return;
  setTimeout(() => {
    runCheck({ interactive: false }).catch((err) => console.error('[updater]', err));
  }, delayMs);
}

function checkForUpdatesManual() {
  runCheck({ interactive: true }).catch((err) => {
    dialog.showErrorBox('Chyba aktualizace', err.message || String(err));
  });
}

function addUpdateMenu() {
  if (process.platform !== 'darwin') return;
  const menu = Menu.getApplicationMenu();
  const submenu = menu?.items?.[0]?.submenu;
  if (!submenu) return;
  submenu.insert(
    1,
    new MenuItem({
      label: 'Zkontrolovat aktualizace…',
      click: () => checkForUpdatesManual(),
    }),
  );
  Menu.setApplicationMenu(menu);
}

module.exports = {
  setupAutoUpdater,
  scheduleUpdateCheck,
  checkForUpdatesManual,
  addUpdateMenu,
  lookupOffer,
  lookupOfferViaHtmlFallback,
  githubData,
  isRateLimitResponse,
  UPDATE_REPO_FULL,
};
