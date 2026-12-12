#!/bin/bash
# Mac worker: Electron build + notarizace + upload GitHub Release s SHA256SUMS.
# Spouštět na MacBooku s Xcode CLT + Developer ID + přihlášeným `gh`
# (uživatelský účet, NE ambient GITHUB_TOKEN z Cursoru).
#
# Použití:
#   cd /path/to/Znaky
#   git checkout cursor/security-fixes-znaky-0fcb && git pull
#   ./scripts/mac-release-upload.sh 1.0.2
#
# Volitelné env:
#   SKIP_NOTARIZE=1          — jen codesign; asset BEZ „-notarized“
#   CSC_NAME / CODESIGN_IDENTITY — Developer ID Application
#   APPLE_API_KEY + APPLE_API_KEY_ID + APPLE_API_ISSUER_ID — notarytool API key (.p8)
#   nebo keychain profil „znaky“ / „notarytool-profile“
#   TEAM_ID                  — default 5VL45NGMHA

set -euo pipefail

VERSION="${1:-}"
if [[ -z "${VERSION}" ]]; then
  echo "Usage: $0 <version>   např. $0 1.0.2" >&2
  exit 1
fi
VERSION="${VERSION#v}"
TAG="v${VERSION}"
REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "${REPO_ROOT}"

if [[ "$(uname -s)" != "Darwin" ]]; then
  echo "Tento skript musí běžet na macOS (Darwin)." >&2
  exit 1
fi

IDENTITY="${CODESIGN_IDENTITY:-${CSC_NAME:-Developer ID Application}}"
TEAM_ID="${TEAM_ID:-5VL45NGMHA}"
DIST_DIR="${REPO_ROOT}/dist/release-${VERSION}"
export CSC_IDENTITY_AUTO_DISCOVERY="${CSC_IDENTITY_AUTO_DISCOVERY:-true}"

NOTARIZED=1
if [[ "${SKIP_NOTARIZE:-0}" == "1" ]]; then
  NOTARIZED=0
fi
if [[ "${NOTARIZED}" -eq 1 ]]; then
  SUFFIX="macos-arm64-notarized"
else
  SUFFIX="macos-arm64"
fi
ZIP_NAME="Znaky-${VERSION}-${SUFFIX}.zip"
DMG_NAME="Znaky-${VERSION}-${SUFFIX}.dmg"

echo "==> Repo: ${REPO_ROOT}"
echo "==> Verze: ${VERSION} (tag ${TAG})"
echo "==> Asset suffix: ${SUFFIX}"
echo "==> Arch: $(uname -m) (očekává se arm64)"

PKG_VERSION="$(node -p "require('./package.json').version")"
if [[ "${PKG_VERSION}" != "${VERSION}" ]]; then
  echo "package.json version (${PKG_VERSION}) != ${VERSION}. Uprav package.json a commitni před release." >&2
  exit 1
fi

mkdir -p "${DIST_DIR}"
rm -rf /tmp/Znaky-dist
mkdir -p /tmp/Znaky-dist

echo "==> npm ci / install"
if [[ -f package-lock.json ]]; then
  npm ci
else
  npm install
fi

echo "==> electron-builder (mac arm64 dmg+zip)"
# Jen arm64 — updater preferuje arm64; x64 se dá doplnit ručně později.
npx electron-builder --mac --arm64

# electron-builder artifactName: Znaky-${version}-macos-${arch}.${ext}
BUILT_ZIP="$(ls -1 /tmp/Znaky-dist/Znaky-${VERSION}-macos-arm64.zip 2>/dev/null | head -1 || true)"
BUILT_DMG="$(ls -1 /tmp/Znaky-dist/Znaky-${VERSION}-macos-arm64.dmg 2>/dev/null | head -1 || true)"
# fallback starší pojmenování
if [[ -z "${BUILT_ZIP}" ]]; then
  BUILT_ZIP="$(ls -1 /tmp/Znaky-dist/Znaky-${VERSION}-arm64.zip 2>/dev/null | head -1 || true)"
fi
if [[ -z "${BUILT_DMG}" ]]; then
  BUILT_DMG="$(ls -1 /tmp/Znaky-dist/Znaky-${VERSION}-arm64.dmg 2>/dev/null | head -1 || true)"
fi

if [[ -z "${BUILT_ZIP}" && -z "${BUILT_DMG}" ]]; then
  echo "Chybí build artefakty v /tmp/Znaky-dist:" >&2
  ls -la /tmp/Znaky-dist >&2 || true
  exit 1
fi

APP_PATH="$(find /tmp/Znaky-dist -name 'Znaky.app' -type d | head -1 || true)"
if [[ -n "${APP_PATH}" ]]; then
  echo "==> codesign verify ${APP_PATH}"
  codesign --verify --deep --strict "${APP_PATH}" || true
fi

ZIP_PATH="${DIST_DIR}/${ZIP_NAME}"
DMG_PATH="${DIST_DIR}/${DMG_NAME}"
mkdir -p "${DIST_DIR}"

if [[ -n "${BUILT_ZIP}" ]]; then
  cp -f "${BUILT_ZIP}" "${ZIP_PATH}"
fi
if [[ -n "${BUILT_DMG}" ]]; then
  cp -f "${BUILT_DMG}" "${DMG_PATH}"
fi

if [[ "${NOTARIZED}" -eq 1 ]]; then
  echo "==> Notarizace (afterSign už mohla proběhnout přes notarize.cjs)"
  # Pokud afterSign přeskočil, zkus notarytool na DMG/ZIP.
  TARGET_FOR_NOTARY="${DMG_PATH}"
  [[ -f "${TARGET_FOR_NOTARY}" ]] || TARGET_FOR_NOTARY="${ZIP_PATH}"
  if [[ -f "${TARGET_FOR_NOTARY}" ]]; then
    if xcrun notarytool history --keychain-profile "znaky" >/dev/null 2>&1; then
      xcrun notarytool submit "${TARGET_FOR_NOTARY}" --keychain-profile "znaky" --wait
      if [[ "${TARGET_FOR_NOTARY}" == *.dmg ]]; then
        xcrun stapler staple "${TARGET_FOR_NOTARY}" || true
      fi
    elif xcrun notarytool history --keychain-profile "notarytool-profile" >/dev/null 2>&1; then
      xcrun notarytool submit "${TARGET_FOR_NOTARY}" --keychain-profile "notarytool-profile" --wait
      if [[ "${TARGET_FOR_NOTARY}" == *.dmg ]]; then
        xcrun stapler staple "${TARGET_FOR_NOTARY}" || true
      fi
    elif [[ -n "${APPLE_API_KEY:-}" && -n "${APPLE_API_KEY_ID:-}" && -n "${APPLE_API_ISSUER_ID:-${APPLE_API_ISSUER:-}}" ]]; then
      ISSUER="${APPLE_API_ISSUER_ID:-${APPLE_API_ISSUER}}"
      xcrun notarytool submit "${TARGET_FOR_NOTARY}" \
        --key "${APPLE_API_KEY}" \
        --key-id "${APPLE_API_KEY_ID}" \
        --issuer "${ISSUER}" \
        --wait
      if [[ "${TARGET_FOR_NOTARY}" == *.dmg ]]; then
        xcrun stapler staple "${TARGET_FOR_NOTARY}" || true
      fi
    else
      echo "Varování: chybí notarytool credentials. Pokud afterSign už notarizoval, OK." >&2
      echo "Jinak nastav keychain profil „znaky“ / APPLE_API_KEY* nebo SKIP_NOTARIZE=1." >&2
    fi
  fi
fi

echo "==> SHA256SUMS"
(
  cd "${DIST_DIR}"
  : > SHA256SUMS
  if [[ -f "${ZIP_NAME}" ]]; then
    shasum -a 256 "${ZIP_NAME}" >> SHA256SUMS
  fi
  if [[ -f "${DMG_NAME}" ]]; then
    shasum -a 256 "${DMG_NAME}" >> SHA256SUMS
  fi
  if [[ ! -s SHA256SUMS ]]; then
    echo "SHA256SUMS je prázdný — chybí zip/dmg." >&2
    exit 1
  fi
  cat SHA256SUMS
)

echo "==> GitHub release ${TAG}"
if ! command -v gh >/dev/null; then
  echo "gh CLI chybí — nainstaluj GitHub CLI a přihlas se: gh auth login" >&2
  exit 1
fi

if [[ -n "${GITHUB_TOKEN:-}" ]]; then
  echo "Varování: GITHUB_TOKEN je v env — pro upload použij: gh auth login && unset GITHUB_TOKEN" >&2
  unset GITHUB_TOKEN
fi
unset GH_TOKEN || true

# Tag už musí existovat na finálním commitu (agent tag nepřesouvá po buildu).
if ! git rev-parse "${TAG}" >/dev/null 2>&1; then
  echo "Tag ${TAG} lokálně chybí. Po finálním commitu vytvoř annotated tag a pushni ho PŘED buildem:" >&2
  echo "  git tag -a ${TAG} -m 'Znaky ${VERSION}' && git push origin ${TAG}" >&2
  exit 1
fi

if ! gh release view "${TAG}" --repo shaman12345677/Znaky >/dev/null 2>&1; then
  gh release create "${TAG}" \
    --repo shaman12345677/Znaky \
    --title "Znaky ${VERSION}" \
    --notes "Autoupdate: macOS arm64 + povinný SHA256SUMS (Gatekeeper: preferuj -notarized)."
fi

UPLOAD_FILES=("${DIST_DIR}/SHA256SUMS")
[[ -f "${ZIP_PATH}" ]] && UPLOAD_FILES+=("${ZIP_PATH}")
[[ -f "${DMG_PATH}" ]] && UPLOAD_FILES+=("${DMG_PATH}")

gh release upload "${TAG}" "${UPLOAD_FILES[@]}" \
  --repo shaman12345677/Znaky \
  --clobber

echo "Hotovo. Release: https://github.com/shaman12345677/Znaky/releases/tag/${TAG}"
echo "Ověř v appce: menu → Zkontrolovat aktualizace… (běžící app musí být < ${VERSION})."
