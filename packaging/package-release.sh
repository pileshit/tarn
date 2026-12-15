#!/usr/bin/env bash
# Build complete local release bundles under dist-release/ (macOS app, static web zip, portable source zip).
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
VERSION="${1:-1.0.0}"
OUT_ROOT="${REPO_ROOT}/dist-release"

rm -rf "${OUT_ROOT}"
mkdir -p "${OUT_ROOT}"

echo "=== 1/4 Building macOS standalone .app + .zip ==="
bash "${REPO_ROOT}/packaging/build-macos.sh" \
  --mode onedir \
  --arch native \
  --version "${VERSION}" \
  --output-dir "${OUT_ROOT}/macos"

echo "=== 2/4 Smoke-testing packaged macOS binary ==="
APP_BIN="${OUT_ROOT}/macos/Tarn.app/Contents/MacOS/Tarn"
"${APP_BIN}" --help >/dev/null
TMP_DATA="$(mktemp -d)"
printf '{"enabled":true}\n' > "${TMP_DATA}/.studio-auth.json"
"${APP_BIN}" --reset-auth --data-dir "${TMP_DATA}" >/dev/null
if [[ -f "${TMP_DATA}/.studio-auth.json" ]]; then
  rm -rf "${TMP_DATA}"
  echo "Error: packaged --reset-auth did not remove .studio-auth.json" >&2
  exit 1
fi
rm -rf "${TMP_DATA}"
echo "[release] macOS binary --help and --reset-auth smoke checks passed."

echo "=== 3/4 Building Static Web Edition zip (Cloudflare Pages / GitHub Pages / Nginx) ==="
WEB_STAGE="$(mktemp -d)"
cp -R "${REPO_ROOT}/studio/web" "${WEB_STAGE}/web"
find "${WEB_STAGE}" -name ".DS_Store" -delete
(cd "${WEB_STAGE}/web" && zip -qr "${OUT_ROOT}/Tarn-${VERSION}-static-web.zip" .)
rm -rf "${WEB_STAGE}"

echo "=== 4/4 Building Cross-Platform Portable Python Source zip (zero pip dependencies) ==="
PORT_STAGE="$(mktemp -d)"
DEST="${PORT_STAGE}/Tarn-${VERSION}-portable"
mkdir -p "${DEST}/studio" "${DEST}/packaging" "${DEST}/tools" "${DEST}/docs"
cp "${REPO_ROOT}/studio/"*.py "${DEST}/studio/"
cp -R "${REPO_ROOT}/studio/web" "${DEST}/studio/web"
cp -R "${REPO_ROOT}/studio/tools" "${DEST}/studio/tools"
cp "${REPO_ROOT}/packaging/launcher.py" "${DEST}/packaging/"
cp "${REPO_ROOT}/packaging/Tarn.bat" "${DEST}/Tarn.bat"
cp "${OUT_ROOT}/macos/Tarn.command" "${DEST}/Tarn.command"
cp "${REPO_ROOT}/packaging/99-chameleon-ultra.rules" "${DEST}/packaging/"
cp "${REPO_ROOT}/tools/dfu_flash.py" "${DEST}/tools/"
cp "${REPO_ROOT}/tools/apply_firmware_patch.sh" "${DEST}/tools/" 2>/dev/null || true
cp "${REPO_ROOT}/start-studio.sh" "${DEST}/"
cp "${REPO_ROOT}/LICENSE" "${DEST}/" 2>/dev/null || true
cp "${REPO_ROOT}/README.md" "${DEST}/" 2>/dev/null || true
cp "${REPO_ROOT}/README.zh-CN.md" "${DEST}/" 2>/dev/null || true
cp "${REPO_ROOT}/docs/DEPLOYMENT.zh-CN.md" "${DEST}/docs/" 2>/dev/null || true
cp "${REPO_ROOT}/docs/DEPLOYMENT.en.md" "${DEST}/docs/" 2>/dev/null || true
find "${DEST}" -name "__pycache__" -prune -exec rm -rf {} +
find "${DEST}" -name ".DS_Store" -delete
(cd "${PORT_STAGE}" && zip -qr "${OUT_ROOT}/Tarn-${VERSION}-portable-source.zip" "Tarn-${VERSION}-portable")
rm -rf "${PORT_STAGE}"

echo "=== Cleaning temporary PyInstaller venv & generating SHA256SUMS.txt ==="
rm -rf "${REPO_ROOT}/.build-venv-macos"
(
  cd "${OUT_ROOT}"
  shasum -a 256 \
    "macos/Tarn-${VERSION}-macos-"*.zip \
    "Tarn-${VERSION}-static-web.zip" \
    "Tarn-${VERSION}-portable-source.zip" > SHA256SUMS.txt
  cat SHA256SUMS.txt
)
