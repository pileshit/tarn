#!/usr/bin/env bash
# Build the MIFARE Classic key solvers that Chameleon Studio runs on the computer.
#
# They are the very same sources the official CLI uses (firmware-repo/software/src): the
# device only collects nonces, the actual key search needs more memory and CPU than the
# nRF52840 has. Binaries land in studio/bin/.
set -euo pipefail

STUDIO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SRC_DIR="${CHAMELEON_SOLVER_SRC:-$STUDIO_DIR/../firmware-repo/software/src}"
BIN_DIR="$STUDIO_DIR/bin"
CC="${CC:-cc}"

if [[ ! -f "$SRC_DIR/crapto1.c" ]]; then
  echo "Solver sources not found at $SRC_DIR" >&2
  echo "Set CHAMELEON_SOLVER_SRC to the directory holding crapto1.c, nested_util.c, ..." >&2
  exit 1
fi

mkdir -p "$BIN_DIR"
COMMON=("$SRC_DIR/crypto1.c" "$SRC_DIR/crapto1.c" "$SRC_DIR/parity.c" "$SRC_DIR/common.c" "$SRC_DIR/bucketsort.c")
CFLAGS=(-O2 -DLOWMEM -pthread -I"$SRC_DIR")

build() {  # build <name> <sources...>
  local name="$1"; shift
  "$CC" "${CFLAGS[@]}" "$@" -o "$BIN_DIR/$name"
  echo "built $BIN_DIR/$name"
}

build nested       "$SRC_DIR/nested.c" "$SRC_DIR/nested_util.c" "${COMMON[@]}"
build staticnested "$SRC_DIR/staticnested.c" "$SRC_DIR/nested_util.c" "${COMMON[@]}"
build darkside     "$SRC_DIR/darkside.c" "$SRC_DIR/mfkey.c" "${COMMON[@]}"
build mfkey32v2    "$SRC_DIR/mfkey32v2.c" "${COMMON[@]}"
build rf08s        "$STUDIO_DIR/tools/rf08s_solver.c" "${COMMON[@]}"

# HardNested recovery (PRNG = 2 / EV1), compiled from HardnestedRecovery with liblzma.
HN_DIR="$SRC_DIR/HardnestedRecovery"
if [[ -d "$HN_DIR" ]]; then
  LZMA_CFLAGS=()
  LZMA_LIBS=()
  if [[ "$(uname -s)" == "Darwin" ]] && command -v brew >/dev/null 2>&1 && [[ -f "$(brew --prefix xz 2>/dev/null)/lib/liblzma.a" ]]; then
    XZ_PREFIX="$(brew --prefix xz)"
    LZMA_CFLAGS=("-I${XZ_PREFIX}/include")
    LZMA_LIBS=("${XZ_PREFIX}/lib/liblzma.a")
  elif command -v pkg-config >/dev/null 2>&1 && pkg-config --exists liblzma; then
    read -r -a LZMA_CFLAGS <<<"$(pkg-config --cflags liblzma)"
    read -r -a LZMA_LIBS <<<"$(pkg-config --libs liblzma)"
  elif command -v brew >/dev/null 2>&1 && [[ -d "$(brew --prefix xz 2>/dev/null)/include" ]]; then
    XZ_PREFIX="$(brew --prefix xz)"
    LZMA_CFLAGS=("-I${XZ_PREFIX}/include")
    LZMA_LIBS=("-L${XZ_PREFIX}/lib" "-llzma")
  elif [[ -f "/usr/include/lzma.h" ]]; then
    LZMA_LIBS=("-llzma")
  elif [[ -f "/usr/local/include/lzma.h" ]]; then
    LZMA_CFLAGS=("-I/usr/local/include")
    LZMA_LIBS=("-L/usr/local/lib" "-llzma")
  fi

  if [[ ${#LZMA_LIBS[@]} -gt 0 ]]; then
    "$CC" -O3 -pthread -fPIC -Wno-unused-function -Wno-deprecated-declarations \
      -I"$HN_DIR" -I"$HN_DIR/pm3" -I"$HN_DIR/hardnested" "${LZMA_CFLAGS[@]}" \
      "$HN_DIR/hardnested_main.c" \
      "$HN_DIR/pm3/ui.c" \
      "$HN_DIR/pm3/util.c" \
      "$HN_DIR/pm3/commonutil.c" \
      "$HN_DIR/pm3/util_posix.c" \
      "$HN_DIR/cmdhfmfhard.c" \
      "$HN_DIR/crapto1.c" \
      "$HN_DIR/crypto1.c" \
      "$HN_DIR/hardnested/hardnested_bf_core.c" \
      "$HN_DIR/hardnested/hardnested_bruteforce.c" \
      "$HN_DIR/hardnested/hardnested_bitarray_core.c" \
      "$HN_DIR/hardnested/tables.c" \
      "${LZMA_LIBS[@]}" -lm -o "$BIN_DIR/hardnested"
    echo "built $BIN_DIR/hardnested"
  else
    echo "warning: liblzma not found; skipped building $BIN_DIR/hardnested (install xz / liblzma-dev)" >&2
  fi
fi
