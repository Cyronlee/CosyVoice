#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

BUNDLE_PATH=""
TARGET_DIR=""
RUN_HEALTHCHECK=0
MODEL_DIR=""
PROMPT_WAV=""

usage() {
  cat <<'EOF'
Usage:
  ./desktop_runtime/unpack_runtime.sh --bundle <bundle.tar.gz> --target <target-dir> [options]

Options:
  --bundle PATH          Path to the bundle created by pack_runtime.sh
  --target PATH          Directory where the runtime should be unpacked
  --run-healthcheck      Run desktop_runtime/healthcheck_runtime.py after unpack
  --model-dir PATH       Model directory used with --run-healthcheck
  --prompt-wav PATH      Optional prompt wav override for --run-healthcheck
  --help                 Show this help
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --bundle)
      BUNDLE_PATH="$2"
      shift 2
      ;;
    --target)
      TARGET_DIR="$2"
      shift 2
      ;;
    --run-healthcheck)
      RUN_HEALTHCHECK=1
      shift
      ;;
    --model-dir)
      MODEL_DIR="$2"
      shift 2
      ;;
    --prompt-wav)
      PROMPT_WAV="$2"
      shift 2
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

if [[ -z "${BUNDLE_PATH}" || -z "${TARGET_DIR}" ]]; then
  usage >&2
  exit 1
fi

BUNDLE_PATH="$(cd "$(dirname "${BUNDLE_PATH}")" && pwd)/$(basename "${BUNDLE_PATH}")"
TARGET_DIR="$(mkdir -p "${TARGET_DIR}" && cd "${TARGET_DIR}" && pwd)"

if [[ -n "$(find "${TARGET_DIR}" -mindepth 1 -maxdepth 1 -print -quit)" ]]; then
  echo "Target directory must be empty: ${TARGET_DIR}" >&2
  exit 1
fi

echo "Extracting bundle into ${TARGET_DIR}"
tar -xzf "${BUNDLE_PATH}" -C "${TARGET_DIR}" --strip-components=1

ENV_DIR="${TARGET_DIR}/env"
ENV_ARCHIVE="${TARGET_DIR}/conda-env.tar.gz"

if [[ ! -f "${ENV_ARCHIVE}" ]]; then
  echo "Missing environment archive after extraction: ${ENV_ARCHIVE}" >&2
  exit 1
fi

mkdir -p "${ENV_DIR}"
echo "Unpacking conda environment into ${ENV_DIR}"
tar -xzf "${ENV_ARCHIVE}" -C "${ENV_DIR}"
"${ENV_DIR}/bin/conda-unpack"

mkdir -p "${TARGET_DIR}/bin"

cat > "${TARGET_DIR}/bin/run_once" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
RUNTIME_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
exec "${RUNTIME_ROOT}/env/bin/python" "${RUNTIME_ROOT}/repo/desktop_runtime/run_once.py" "$@"
EOF

cat > "${TARGET_DIR}/bin/run_worker" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
RUNTIME_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
exec "${RUNTIME_ROOT}/env/bin/python" "${RUNTIME_ROOT}/repo/desktop_runtime/run_worker.py" "$@"
EOF

cat > "${TARGET_DIR}/bin/healthcheck" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
RUNTIME_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
exec "${RUNTIME_ROOT}/env/bin/python" "${RUNTIME_ROOT}/repo/desktop_runtime/healthcheck_runtime.py" \
  --python "${RUNTIME_ROOT}/env/bin/python" \
  --repo-root "${RUNTIME_ROOT}/repo" \
  "$@"
EOF

chmod +x "${TARGET_DIR}/bin/run_once" "${TARGET_DIR}/bin/run_worker" "${TARGET_DIR}/bin/healthcheck"

echo "Runtime unpacked successfully."
echo "Wrappers:"
echo "  ${TARGET_DIR}/bin/run_once"
echo "  ${TARGET_DIR}/bin/run_worker"
echo "  ${TARGET_DIR}/bin/healthcheck"

if [[ "${RUN_HEALTHCHECK}" -eq 1 ]]; then
  if [[ -z "${MODEL_DIR}" ]]; then
    echo "--model-dir is required when --run-healthcheck is set" >&2
    exit 1
  fi

  HEALTHCHECK_CMD=( "${TARGET_DIR}/bin/healthcheck" --model-dir "${MODEL_DIR}" )
  if [[ -n "${PROMPT_WAV}" ]]; then
    HEALTHCHECK_CMD+=( --prompt-wav "${PROMPT_WAV}" )
  fi
  "${HEALTHCHECK_CMD[@]}"
fi
