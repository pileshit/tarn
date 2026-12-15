#!/usr/bin/env bash
# Idempotently apply the custom firmware patch onto the clean upstream firmware-repo submodule.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
FW_DIR="${REPO_ROOT}/firmware-repo"
PATCH_FILE="${1:-${REPO_ROOT}/dist/firmware-ux-v5.patch}"

if [[ ! -d "${FW_DIR}/.git" && ! -f "${FW_DIR}/.git" ]]; then
  echo "[firmware-patch] firmware-repo submodule is missing or uninitialized." >&2
  echo "Run: git submodule update --init --recursive" >&2
  exit 1
fi

if [[ ! -f "${PATCH_FILE}" ]]; then
  echo "[firmware-patch] Patch file not found: ${PATCH_FILE}" >&2
  exit 1
fi

if git -C "${FW_DIR}" apply --reverse --check "${PATCH_FILE}" >/dev/null 2>&1; then
  echo "[firmware-patch] Patch is already applied cleanly in firmware-repo/."
  exit 0
fi

git -C "${FW_DIR}" apply --check "${PATCH_FILE}"
git -C "${FW_DIR}" apply "${PATCH_FILE}"
echo "[firmware-patch] Applied $(basename "${PATCH_FILE}") to firmware-repo/ successfully."
