#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
SRC_DIR="${ROOT_DIR}/firmware-repo/software/src"
OUT_DIR="${ROOT_DIR}/studio/web/wasm"
BUILD_TMP="$(mktemp -d)"
trap 'rm -rf "$BUILD_TMP"' EXIT

mkdir -p "$OUT_DIR"

run_emcc() {
  if command -v emcc >/dev/null 2>&1; then
    emcc "$@"
  else
    docker run --rm \
      -v "${ROOT_DIR}:/work" \
      -v "${BUILD_TMP}:/tmp_obj" \
      -w /work \
      emscripten/emsdk:latest \
      emcc "$@"
  fi
}

OBJ_PREFIX="$BUILD_TMP"
WORK_ROOT="$ROOT_DIR"
if ! command -v emcc >/dev/null 2>&1; then
  OBJ_PREFIX="/tmp_obj"
  WORK_ROOT="/work"
fi

C_FILES=(
  "${WORK_ROOT}/firmware-repo/software/src/crapto1.c"
  "${WORK_ROOT}/firmware-repo/software/src/crypto1.c"
  "${WORK_ROOT}/firmware-repo/software/src/bucketsort.c"
  "${WORK_ROOT}/firmware-repo/software/src/mfkey.c"
  "${WORK_ROOT}/firmware-repo/software/src/parity.c"
  "${WORK_ROOT}/firmware-repo/software/src/common.c"
  "${WORK_ROOT}/studio/tools/wasm_solvers_wrapper.c"
)

OBJS=()
for idx in "${!C_FILES[@]}"; do
  cfile="${C_FILES[$idx]}"
  obj="${OBJ_PREFIX}/mod_${idx}.o"
  echo "Compiling $(basename "$cfile")..."
  run_emcc -c "$cfile" -o "$obj" \
    -I"${WORK_ROOT}/firmware-repo/software/src" \
    -O3 -flto -Wall -Wno-unused-function
  OBJS+=("$obj")
done

echo "Linking ES6 WASM module -> ${OUT_DIR}/mf_solvers.js + mf_solvers.wasm..."
run_emcc "${OBJS[@]}" -o "${WORK_ROOT}/studio/web/wasm/mf_solvers.js" \
  -O3 -flto \
  -sSTRICT \
  -sEXPORT_ES6 \
  -sENVIRONMENT=worker,node \
  -sALLOW_MEMORY_GROWTH \
  -sSTACK_SIZE=1MB \
  -sEXPORTED_FUNCTIONS=_solve_mfkey32v2,_solve_nested,_solve_staticnested,_solve_darkside,_solve_rf08s_filter,_solve_rf08s_1key,_malloc,_free \
  -sEXPORTED_RUNTIME_METHODS=HEAPU8,HEAPU32,HEAPU64

ls -lh "${OUT_DIR}/mf_solvers.js" "${OUT_DIR}/mf_solvers.wasm"
