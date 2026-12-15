#!/usr/bin/env bash
# =============================================================================
# Tarn (Norn Lab) — macOS Zero-Dependency Build Script
#
# Produces two distribution artifacts under dist-release/macos/:
#   1. Tarn.app (and .zip + .sha256):
#      Standalone macOS double-click app built with PyInstaller bundling Python,
#      studio/web, optional studio/bin native solvers, studio/server.py, and
#      studio/auth.py. Requires ZERO Python or pip install on target Macs.
#   2. Tarn.command:
#      Pure-stdlib zero-build double-click launcher fallback for developers or
#      source-tree users who already have Python 3.10+ installed.
#
# Usage:
#   ./packaging/build-macos.sh [--mode onedir|onefile] [--arch arm64|x86_64|native]
#                              [--version 1.0.0] [--output-dir dist-release/macos]
#                              [--skip-pyinstaller]
#
# Optional signing / notarization environment variables:
#   CODESIGN_IDENTITY="Developer ID Application: Your Name (TEAMID)"
#   NOTARY_PROFILE="tarn-notary"
# =============================================================================

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"

MODE="onedir"
TARGET_ARCH="native"
VERSION="${TARN_VERSION:-${CHAMELEON_VERSION:-1.0.0}}"
OUTPUT_DIR="${REPO_ROOT}/dist-release/macos"
SKIP_PYINSTALLER=0
BUNDLE_ID="lab.norn.tarn"
APP_NAME="Tarn"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --mode)
      MODE="${2:-}"
      shift 2
      ;;
    --arch)
      TARGET_ARCH="${2:-}"
      shift 2
      ;;
    --version)
      VERSION="${2:-}"
      shift 2
      ;;
    --output-dir)
      OUTPUT_DIR="${2:-}"
      shift 2
      ;;
    --skip-pyinstaller)
      SKIP_PYINSTALLER=1
      shift
      ;;
    -h|--help)
      sed -n '2,25p' "$0" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    *)
      echo "Unknown argument: $1" >&2
      exit 2
      ;;
  esac
done

if [[ "${MODE}" != "onedir" && "${MODE}" != "onefile" ]]; then
  echo "Invalid --mode '${MODE}': expected 'onedir' or 'onefile'." >&2
  exit 2
fi

HOST_ARCH="$(uname -m)"
if [[ "${TARGET_ARCH}" == "native" ]]; then
  TARGET_ARCH="${HOST_ARCH}"
fi

mkdir -p "${OUTPUT_DIR}"

# ---------------------------------------------------------------------------
# 1. Always emit the pure-stdlib zero-build double-click fallback launcher
# ---------------------------------------------------------------------------
COMMAND_LAUNCHER="${OUTPUT_DIR}/Tarn.command"
cat > "${COMMAND_LAUNCHER}" <<'EOF'
#!/usr/bin/env bash
# Tarn (Norn Lab) — Pure-Stdlib Zero-Build macOS Double-Click Launcher
# Place this file in the repository root (or keep repo alongside it) and double-click.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
REPO_DIR="${SCRIPT_DIR}"
if [[ ! -f "${REPO_DIR}/studio/server.py" && -f "${SCRIPT_DIR}/../../studio/server.py" ]]; then
  REPO_DIR="$(cd "${SCRIPT_DIR}/../.." && pwd)"
fi

if [[ ! -f "${REPO_DIR}/studio/server.py" ]]; then
  echo "[Tarn] Cannot locate studio/server.py next to this launcher."
  echo "Please keep 'Tarn.command' inside the repository root directory."
  read -r -p "Press Enter to close..."
  exit 1
fi

PYTHON_BIN=""
for candidate in python3 /opt/homebrew/bin/python3 /usr/local/bin/python3 /usr/bin/python3; do
  if command -v "${candidate}" >/dev/null 2>&1; then
    PYTHON_BIN="$(command -v "${candidate}")"
    break
  fi
done

if [[ -z "${PYTHON_BIN}" ]]; then
  echo "[Tarn] Python 3 not found. Please download Tarn.app from Releases."
  read -r -p "Press Enter to close..."
  exit 1
fi

PORT="${TARN_PORT:-${CHAMELEON_STUDIO_PORT:-8765}}"
echo "Starting Tarn (Norn Lab stdlib zero-dep mode) on http://127.0.0.1:${PORT} ..."
if [[ -f "${REPO_DIR}/packaging/launcher.py" ]]; then
  exec "${PYTHON_BIN}" "${REPO_DIR}/packaging/launcher.py" --host 127.0.0.1 --port "${PORT}" "$@"
else
  (sleep 1 && open "http://127.0.0.1:${PORT}" >/dev/null 2>&1 || true) &
  exec "${PYTHON_BIN}" "${REPO_DIR}/studio/server.py" --host 127.0.0.1 --port "${PORT}" "$@"
fi
EOF
chmod +x "${COMMAND_LAUNCHER}"
echo "[macos] Generated zero-build fallback launcher: ${COMMAND_LAUNCHER}"

if [[ "${SKIP_PYINSTALLER}" -eq 1 ]]; then
  echo "[macos] --skip-pyinstaller specified; finished."
  exit 0
fi

# ---------------------------------------------------------------------------
# 2. Build native MIFARE C solvers if compiler & firmware sources exist
# ---------------------------------------------------------------------------
SOLVER_BUILDER="${REPO_ROOT}/studio/tools/build_solvers.sh"
if [[ -x "${SOLVER_BUILDER}" && -d "${REPO_ROOT}/firmware-repo/software/src" ]]; then
  if [[ ! -x "${REPO_ROOT}/studio/bin/nested" || ! -x "${REPO_ROOT}/studio/bin/mfkey32v2" ]]; then
    echo "[macos] Building native MIFARE solvers..."
    bash "${SOLVER_BUILDER}" || echo "[macos] Warning: solver build skipped; continuing without native solvers."
  fi
fi

# ---------------------------------------------------------------------------
# 3. Locate or bootstrap an isolated build-only venv with PyInstaller
# ---------------------------------------------------------------------------
BUILD_ROOT="${REPO_ROOT}/build-macos-${TARGET_ARCH}"
rm -rf "${BUILD_ROOT}"
mkdir -p "${BUILD_ROOT}"

PYINSTALLER_BIN="${PYINSTALLER_BIN:-}"
if [[ -z "${PYINSTALLER_BIN}" ]]; then
  if command -v pyinstaller >/dev/null 2>&1; then
    PYINSTALLER_BIN="$(command -v pyinstaller)"
  else
    VENV_DIR="${REPO_ROOT}/.build-venv-macos"
    if [[ ! -x "${VENV_DIR}/bin/pyinstaller" ]]; then
      echo "[macos] Creating isolated build venv at ${VENV_DIR}..."
      python3 -m venv "${VENV_DIR}"
      "${VENV_DIR}/bin/python" -m pip install --upgrade pip >/dev/null
      "${VENV_DIR}/bin/python" -m pip install "pyinstaller>=6.10,<7" >/dev/null
    fi
    PYINSTALLER_BIN="${VENV_DIR}/bin/pyinstaller"
  fi
fi

# ---------------------------------------------------------------------------
# 4. Run PyInstaller to build standalone ChameleonStudio.app
# ---------------------------------------------------------------------------
PYI_ARGS=(
  --noconfirm
  --clean
  --windowed
  --noupx
  --name "${APP_NAME}"
  --osx-bundle-identifier "${BUNDLE_ID}"
  --distpath "${OUTPUT_DIR}"
  --workpath "${BUILD_ROOT}/work"
  --specpath "${BUILD_ROOT}/spec"
  --paths "${REPO_ROOT}/studio"
  --add-data "${REPO_ROOT}/studio/web:studio/web"
  --hidden-import server
  --hidden-import serial_win
  --hidden-import card_intel
  --exclude-module tkinter
  --exclude-module unittest
  --exclude-module pydoc
  --exclude-module doctest
  --exclude-module test
  --exclude-module serial
)

if [[ "${MODE}" == "onefile" ]]; then
  PYI_ARGS+=(--onefile)
else
  PYI_ARGS+=(--onedir)
fi

if [[ -f "${REPO_ROOT}/studio/auth.py" ]]; then
  PYI_ARGS+=(--hidden-import auth)
fi

if [[ -d "${REPO_ROOT}/studio/bin" ]] && compgen -G "${REPO_ROOT}/studio/bin/*" >/dev/null; then
  echo "[macos] Bundling native solvers from studio/bin/"
  PYI_ARGS+=(--add-binary "${REPO_ROOT}/studio/bin/*:studio/bin")
fi

if [[ "${TARGET_ARCH}" == "arm64" || "${TARGET_ARCH}" == "x86_64" ]]; then
  PYI_ARGS+=(--target-arch "${TARGET_ARCH}")
fi

echo "[macos] Running PyInstaller (${MODE}, arch=${TARGET_ARCH})..."
"${PYINSTALLER_BIN}" "${PYI_ARGS[@]}" "${REPO_ROOT}/packaging/launcher.py"

APP_BUNDLE="${OUTPUT_DIR}/${APP_NAME}.app"
if [[ ! -d "${APP_BUNDLE}" ]]; then
  echo "[macos] Error: expected ${APP_BUNDLE} was not produced." >&2
  exit 1
fi

# Patch Info.plist metadata cleanly
PLIST="${APP_BUNDLE}/Contents/Info.plist"
if [[ -f "${PLIST}" && -x /usr/libexec/PlistBuddy ]]; then
  /usr/libexec/PlistBuddy -c "Set :CFBundleShortVersionString ${VERSION}" "${PLIST}" 2>/dev/null || \
    /usr/libexec/PlistBuddy -c "Add :CFBundleShortVersionString string ${VERSION}" "${PLIST}"
  /usr/libexec/PlistBuddy -c "Set :CFBundleVersion ${VERSION}" "${PLIST}" 2>/dev/null || \
    /usr/libexec/PlistBuddy -c "Add :CFBundleVersion string ${VERSION}" "${PLIST}"
  /usr/libexec/PlistBuddy -c "Set :CFBundleDisplayName Tarn" "${PLIST}" 2>/dev/null || \
    /usr/libexec/PlistBuddy -c "Add :CFBundleDisplayName string Tarn" "${PLIST}"
  /usr/libexec/PlistBuddy -c "Set :NSHighResolutionCapable true" "${PLIST}" 2>/dev/null || \
    /usr/libexec/PlistBuddy -c "Add :NSHighResolutionCapable bool true" "${PLIST}"
fi

# ---------------------------------------------------------------------------
# 5. Optional Developer ID codesign & notarization
# ---------------------------------------------------------------------------
if [[ -n "${CODESIGN_IDENTITY:-}" ]]; then
  echo "[macos] Signing ${APP_BUNDLE} with '${CODESIGN_IDENTITY}'..."
  codesign --force --deep --options runtime --timestamp \
    --sign "${CODESIGN_IDENTITY}" "${APP_BUNDLE}"
  codesign --verify --deep --strict --verbose=2 "${APP_BUNDLE}"
fi

ARCHIVE_NAME="Tarn-${VERSION}-macos-${TARGET_ARCH}.zip"
ARCHIVE_PATH="${OUTPUT_DIR}/${ARCHIVE_NAME}"
rm -f "${ARCHIVE_PATH}" "${ARCHIVE_PATH}.sha256"

echo "[macos] Archiving ${ARCHIVE_PATH}..."
ditto -c -k --sequesterRsrc --keepParent "${APP_BUNDLE}" "${ARCHIVE_PATH}"

if [[ -n "${CODESIGN_IDENTITY:-}" && -n "${NOTARY_PROFILE:-}" ]]; then
  echo "[macos] Submitting ${ARCHIVE_PATH} to Apple Notary Service..."
  xcrun notarytool submit "${ARCHIVE_PATH}" --keychain-profile "${NOTARY_PROFILE}" --wait
  xcrun stapler staple "${APP_BUNDLE}"
  rm -f "${ARCHIVE_PATH}"
  ditto -c -k --sequesterRsrc --keepParent "${APP_BUNDLE}" "${ARCHIVE_PATH}"
fi

(cd "${OUTPUT_DIR}" && shasum -a 256 "${ARCHIVE_NAME}" > "${ARCHIVE_NAME}.sha256")

rm -rf "${BUILD_ROOT}"
echo "[macos] Build complete:"
echo "  App bundle : ${APP_BUNDLE}"
echo "  Zip archive: ${ARCHIVE_PATH}"
echo "  SHA256     : $(cat "${ARCHIVE_PATH}.sha256")"
echo "  Fallback   : ${COMMAND_LAUNCHER}"
