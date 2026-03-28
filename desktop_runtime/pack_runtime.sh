#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
DIST_DIR="${SCRIPT_DIR}/dist"

ENV_NAME="desktop-runtime-test"
ENV_PREFIX=""
OUTPUT_PATH=""
CREATE_MISSING=0
SKIP_INSTALL=0

usage() {
  cat <<'EOF'
Usage:
  ./desktop_runtime/pack_runtime.sh [options]

Options:
  --env-name NAME       Conda environment name to pack. Default: desktop-runtime-test
  --env-prefix PATH     Conda environment prefix to pack
  --output PATH         Output bundle path. Default: desktop_runtime/dist/<generated>.tar.gz
  --create-missing      Create the environment from desktop_runtime/environment.yml when it is missing
  --skip-install        Skip running desktop_runtime/install_runtime.sh before packing
  --help                Show this help
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --env-name)
      ENV_NAME="$2"
      shift 2
      ;;
    --env-prefix)
      ENV_PREFIX="$2"
      shift 2
      ;;
    --output)
      OUTPUT_PATH="$2"
      shift 2
      ;;
    --create-missing)
      CREATE_MISSING=1
      shift
      ;;
    --skip-install)
      SKIP_INSTALL=1
      shift
      ;;
    --help|-h)
      usage
      exit 0
      ;;
    *)
      echo "Unknown argument: $1" >&2
      usage >&2
      exit 1
      ;;
  esac
done

if [[ -n "${ENV_PREFIX}" ]]; then
  CONDA_SELECTOR=( -p "${ENV_PREFIX}" )
  ENV_LABEL="${ENV_PREFIX}"
else
  CONDA_SELECTOR=( -n "${ENV_NAME}" )
  ENV_LABEL="${ENV_NAME}"
fi

if ! command -v conda >/dev/null 2>&1; then
  echo "conda is required but was not found in PATH" >&2
  exit 1
fi

if command -v conda-pack >/dev/null 2>&1; then
  CONDA_PACK_CMD=(conda-pack)
elif python -m conda_pack --help >/dev/null 2>&1; then
  CONDA_PACK_CMD=(python -m conda_pack)
else
  echo "conda-pack is required. Install it first, for example:" >&2
  echo "  python -m pip install conda-pack" >&2
  exit 1
fi

env_exists() {
  conda run "${CONDA_SELECTOR[@]}" python --version >/dev/null 2>&1
}

if ! env_exists; then
  if [[ "${CREATE_MISSING}" -ne 1 ]]; then
    echo "Conda environment '${ENV_LABEL}' was not found. Use --create-missing to create it." >&2
    exit 1
  fi

  echo "Creating environment '${ENV_LABEL}' from desktop_runtime/environment.yml"
  if [[ -n "${ENV_PREFIX}" ]]; then
    conda env create -f "${SCRIPT_DIR}/environment.yml" -p "${ENV_PREFIX}"
  else
    conda env create -f "${SCRIPT_DIR}/environment.yml" -n "${ENV_NAME}"
  fi
fi

if [[ "${SKIP_INSTALL}" -ne 1 ]]; then
  echo "Installing runtime dependencies into '${ENV_LABEL}'"
  conda run "${CONDA_SELECTOR[@]}" bash "${SCRIPT_DIR}/install_runtime.sh"
fi

mkdir -p "${DIST_DIR}"

TIMESTAMP="$(date +%Y%m%d%H%M%S)"
PLATFORM="$(uname -s | tr '[:upper:]' '[:lower:]')"
if [[ -z "${OUTPUT_PATH}" ]]; then
  OUTPUT_PATH="${DIST_DIR}/cosyvoice-desktop-runtime-${PLATFORM}-${TIMESTAMP}.tar.gz"
fi
mkdir -p "$(dirname "${OUTPUT_PATH}")"
OUTPUT_PATH="$(cd "$(dirname "${OUTPUT_PATH}")" && pwd)/$(basename "${OUTPUT_PATH}")"

WORK_DIR="$(mktemp -d "${TMPDIR:-/tmp}/cosyvoice-desktop-runtime-pack.XXXXXX")"
trap 'rm -rf "${WORK_DIR}"' EXIT

BUNDLE_ROOT="${WORK_DIR}/cosyvoice-desktop-runtime"
REPO_SNAPSHOT="${BUNDLE_ROOT}/repo"

mkdir -p "${REPO_SNAPSHOT}/desktop_runtime"
mkdir -p "${REPO_SNAPSHOT}/third_party"
mkdir -p "${REPO_SNAPSHOT}/asset"

copy_file() {
  local source_path="$1"
  local relative_path="$2"
  mkdir -p "$(dirname "${REPO_SNAPSHOT}/${relative_path}")"
  cp "${source_path}" "${REPO_SNAPSHOT}/${relative_path}"
}

copy_dir() {
  local source_path="$1"
  local relative_path="$2"
  mkdir -p "$(dirname "${REPO_SNAPSHOT}/${relative_path}")"
  cp -R "${source_path}" "${REPO_SNAPSHOT}/${relative_path}"
}

copy_file "${REPO_ROOT}/LICENSE" "LICENSE"
copy_file "${REPO_ROOT}/desktop_runtime/README.md" "desktop_runtime/README.md"
copy_file "${REPO_ROOT}/desktop_runtime/environment.yml" "desktop_runtime/environment.yml"
copy_file "${REPO_ROOT}/desktop_runtime/install_runtime.sh" "desktop_runtime/install_runtime.sh"
copy_file "${REPO_ROOT}/desktop_runtime/requirements.runtime.txt" "desktop_runtime/requirements.runtime.txt"
copy_file "${REPO_ROOT}/desktop_runtime/run_once.py" "desktop_runtime/run_once.py"
copy_file "${REPO_ROOT}/desktop_runtime/run_worker.py" "desktop_runtime/run_worker.py"
copy_file "${REPO_ROOT}/desktop_runtime/healthcheck_runtime.py" "desktop_runtime/healthcheck_runtime.py"
copy_file "${REPO_ROOT}/desktop_runtime/unpack_runtime.sh" "desktop_runtime/unpack_runtime.sh"
copy_dir "${REPO_ROOT}/desktop_runtime/docs" "desktop_runtime/docs"
copy_dir "${REPO_ROOT}/desktop_runtime/specs" "desktop_runtime/specs"
copy_dir "${REPO_ROOT}/desktop_runtime/src" "desktop_runtime/src"
copy_dir "${REPO_ROOT}/cosyvoice" "cosyvoice"
copy_dir "${REPO_ROOT}/third_party/Matcha-TTS" "third_party/Matcha-TTS"
copy_file "${REPO_ROOT}/asset/zero_shot_prompt.wav" "asset/zero_shot_prompt.wav"

ENV_ARCHIVE_PATH="${BUNDLE_ROOT}/conda-env.tar.gz"
echo "Packing conda environment '${ENV_LABEL}'"
"${CONDA_PACK_CMD[@]}" "${CONDA_SELECTOR[@]}" --ignore-missing-files -o "${ENV_ARCHIVE_PATH}"

PYTHON_VERSION="$(conda run "${CONDA_SELECTOR[@]}" python --version 2>&1 | tr -d '\r' | tail -n 1)"
cat > "${BUNDLE_ROOT}/manifest.json" <<EOF
{
  "bundle_name": "cosyvoice-desktop-runtime",
  "created_at": "${TIMESTAMP}",
  "platform": "${PLATFORM}",
  "python_version": "${PYTHON_VERSION}",
  "environment": "${ENV_LABEL}",
  "env_archive": "conda-env.tar.gz",
  "repo_root": "repo"
}
EOF

tar -C "${WORK_DIR}" -czf "${OUTPUT_PATH}" "cosyvoice-desktop-runtime"

echo "Bundle created:"
echo "  ${OUTPUT_PATH}"
echo
echo "Next step:"
echo "  ./desktop_runtime/unpack_runtime.sh --bundle ${OUTPUT_PATH} --target /path/to/unpacked/runtime"
