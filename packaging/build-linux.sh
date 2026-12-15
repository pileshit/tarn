#!/usr/bin/env bash
# =============================================================================
# Tarn (Norn Lab) — Linux Zero-Dependency Build & Launcher Script
#
# Produces under dist-release/linux/:
#   1. tarn.sh                      (pure-stdlib Python launcher; zero pip deps)
#   2. 99-chameleon-ultra.rules     (udev rules for non-root USB CDC access)
#   3. Tarn-<ver>-linux-x86_64      (standalone single-file ELF binary
#      with PyInstaller + bundled studio/web + studio/bin native solvers)
#
# Usage:
#   ./packaging/build-linux.sh [--version 1.0.0] [--output-dir dist-release/linux]
#                              [--skip-pyinstaller]
# =============================================================================

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"

VERSION="${TARN_VERSION:-${CHAMELEON_VERSION:-1.0.0}}"
OUTPUT_DIR="${REPO_ROOT}/dist-release/linux"
SKIP_PYINSTALLER=0

while [[ $# -gt 0 ]]; do
  case "$1" in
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
    *)
      echo "Unknown argument: $1" >&2
      exit 2
      ;;
  esac
done

mkdir -p "${OUTPUT_DIR}"
cp "${SCRIPT_DIR}/99-chameleon-ultra.rules" "${OUTPUT_DIR}/99-chameleon-ultra.rules"

SH_LAUNCHER="${OUTPUT_DIR}/tarn.sh"
cat > "${SH_LAUNCHER}" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="${SCRIPT_DIR}"
if [[ ! -f "${REPO_DIR}/studio/server.py" && -f "${SCRIPT_DIR}/../../studio/server.py" ]]; then
  REPO_DIR="$(cd "${SCRIPT_DIR}/../.." && pwd)"
fi
if [[ ! -f "${REPO_DIR}/studio/server.py" ]]; then
  echo "[Tarn] Cannot locate studio/server.py next to this launcher." >&2
  exit 1
fi
PORT="${TARN_PORT:-${CHAMELEON_STUDIO_PORT:-8765}}"
exec python3 "${REPO_DIR}/packaging/launcher.py" --host 127.0.0.1 --port "${PORT}" "$@"
EOF
chmod +x "${SH_LAUNCHER}"
echo "[linux] Generated launcher: ${SH_LAUNCHER}"

if [[ "${SKIP_PYINSTALLER}" -eq 1 ]]; then
  exit 0
fi

SOLVER_BUILDER="${REPO_ROOT}/studio/tools/build_solvers.sh"
if [[ -x "${SOLVER_BUILDER}" && -d "${REPO_ROOT}/firmware-repo/software/src" ]]; then
  bash "${SOLVER_BUILDER}" || echo "[linux] Warning: native solver build skipped."
fi

PYINSTALLER_BIN="$(command -v pyinstaller || true)"
if [[ -z "${PYINSTALLER_BIN}" ]]; then
  VENV_DIR="${REPO_ROOT}/.build-venv-linux"
  if [[ ! -x "${VENV_DIR}/bin/pyinstaller" ]]; then
    python3 -m venv "${VENV_DIR}"
    "${VENV_DIR}/bin/python" -m pip install --upgrade pip >/dev/null
    "${VENV_DIR}/bin/python" -m pip install "pyinstaller>=6.10,<7" >/dev/null
  fi
  PYINSTALLER_BIN="${VENV_DIR}/bin/pyinstaller"
fi

ARCH="$(uname -m)"
BUILD_ROOT="${REPO_ROOT}/build-linux-${ARCH}"
rm -rf "${BUILD_ROOT}"
mkdir -p "${BUILD_ROOT}"

PYI_ARGS=(
  --noconfirm
  --clean
  --onefile
  --noupx
  --name "Tarn"
  --distpath "${OUTPUT_DIR}"
  --workpath "${BUILD_ROOT}/work"
  --specpath "${BUILD_ROOT}/spec"
  --paths "${REPO_ROOT}/studio"
  --add-data "${REPO_ROOT}/studio/web:studio/web"
  --hidden-import server
  --hidden-import serial_win
  --hidden-import card_intel
  --hidden-import auth
  --exclude-module tkinter
  --exclude-module unittest
  --exclude-module pydoc
  --exclude-module doctest
  --exclude-module test
  --exclude-module serial
)

if [[ -d "${REPO_ROOT}/studio/bin" ]] && compgen -G "${REPO_ROOT}/studio/bin/*" >/dev/null; then
  PYI_ARGS+=(--add-binary "${REPO_ROOT}/studio/bin/*:studio/bin")
fi

"${PYINSTALLER_BIN}" "${PYI_ARGS[@]}" "${REPO_ROOT}/packaging/launcher.py"

OUT_BIN="${OUTPUT_DIR}/Tarn-${VERSION}-linux-${ARCH}"
mv "${OUTPUT_DIR}/Tarn" "${OUT_BIN}"
chmod +x "${OUT_BIN}"
(cd "${OUTPUT_DIR}" && sha256sum "Tarn-${VERSION}-linux-${ARCH}" > "Tarn-${VERSION}-linux-${ARCH}.sha256")
rm -rf "${BUILD_ROOT}"
echo "[linux] Standalone binary complete: ${OUT_BIN}"
