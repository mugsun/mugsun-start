#!/usr/bin/env bash
# ============================================================
# prepare-archives.sh
# 为 mugsun-start 准备只读上游模板归档（mugsun-boot / mugsun-pc / mugsun-app）
# 并生成 .sha256 与汇总 SHA256SUMS 校验文件。
# 兼容 macOS bash 3.2 与 Linux bash 4+。
# ============================================================

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
PARENT_DIR="$(cd "${REPO_ROOT}/.." && pwd)"
CATALOG_FILE="${REPO_ROOT}/catalog/catalog.json"

MODE="local"
OUT_DIR="${SCRIPT_DIR}/archives"
ONLY="boot,pc,app"
DRY_RUN=0
VERIFY_CHECKSUMS=""

BOOT_DIR="${PARENT_DIR}/mugsun-boot"
PC_DIR="${PARENT_DIR}/mugsun-pc"
APP_DIR="${PARENT_DIR}/mugsun-app"

BOOT_VERSION=""
PC_VERSION=""
APP_VERSION=""
GITHUB_BASE="https://github.com/mugsun"

usage() {
  cat <<'EOF'
Usage: ./prepare-archives.sh [options]

Options:
  --mode <local|release>       local: pack sibling local repos (default)
                               release: download GitHub Release tag tarballs
  --out-dir <dir>              Output directory (default: deploy/archives)
  --only <csv>                 Subset of boot,pc,app (default: boot,pc,app)
  --version <ver>              Override version for all three archives
  --boot-version <ver>         Override mugsun-boot version
  --pc-version <ver>           Override mugsun-pc version
  --app-version <ver>          Override mugsun-app version
  --boot-dir <dir>             Local mugsun-boot path (mode=local)
  --pc-dir <dir>               Local mugsun-pc path (mode=local)
  --app-dir <dir>              Local mugsun-app path (mode=local)
  --verify-checksums <file>    Verify generated/downloaded tarballs against SHA256SUMS file
  --dry-run                    Print actions without writing files
  -h, --help                   Show this help message
EOF
}

read_catalog_version() {
  local key="$1"
  if [ -f "${CATALOG_FILE}" ]; then
    if command -v python3 >/dev/null 2>&1; then
      python3 - "${CATALOG_FILE}" "${key}" <<'PY'
import json, sys
data = json.load(open(sys.argv[1], encoding="utf-8"))
print(data.get("platform", {}).get(sys.argv[2], "1.0.0"))
PY
      return
    elif command -v node >/dev/null 2>&1; then
      node -e 'const d = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")); console.log((d.platform && d.platform[process.argv[2]]) || "1.0.0");' "${CATALOG_FILE}" "${key}"
      return
    fi
  fi
  echo "1.0.0"
}

calc_sha256() {
  local file="$1"
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "${file}" | awk '{print $1}'
  elif command -v shasum >/dev/null 2>&1; then
    shasum -a 256 "${file}" | awk '{print $1}'
  else
    echo "Error: neither sha256sum nor shasum found" >&2
    exit 1
  fi
}

contains_target() {
  local target="$1"
  case ",${ONLY}," in
    *",${target},"*) return 0 ;;
    *) return 1 ;;
  esac
}

while [ "$#" -gt 0 ]; do
  case "$1" in
    --mode)
      MODE="$2"; shift 2 ;;
    --out-dir)
      OUT_DIR="$2"; shift 2 ;;
    --only)
      ONLY="$2"; shift 2 ;;
    --version)
      BOOT_VERSION="$2"; PC_VERSION="$2"; APP_VERSION="$2"; shift 2 ;;
    --boot-version)
      BOOT_VERSION="$2"; shift 2 ;;
    --pc-version)
      PC_VERSION="$2"; shift 2 ;;
    --app-version)
      APP_VERSION="$2"; shift 2 ;;
    --boot-dir)
      BOOT_DIR="$2"; shift 2 ;;
    --pc-dir)
      PC_DIR="$2"; shift 2 ;;
    --app-dir)
      APP_DIR="$2"; shift 2 ;;
    --verify-checksums)
      VERIFY_CHECKSUMS="$2"; shift 2 ;;
    --dry-run)
      DRY_RUN=1; shift ;;
    -h|--help)
      usage; exit 0 ;;
    *)
      echo "Unknown option: $1" >&2
      usage >&2
      exit 2 ;;
  esac
done

if [ "${MODE}" != "local" ] && [ "${MODE}" != "release" ]; then
  echo "Error: --mode must be 'local' or 'release' (got '${MODE}')" >&2
  exit 2
fi

if [ -z "${BOOT_VERSION}" ]; then
  BOOT_VERSION="$(read_catalog_version bootVersion)"
fi
if [ -z "${PC_VERSION}" ]; then
  PC_VERSION="$(read_catalog_version pcVersion)"
fi
if [ -z "${APP_VERSION}" ]; then
  APP_VERSION="$(read_catalog_version appVersion)"
fi

if [ "${DRY_RUN}" -eq 0 ]; then
  mkdir -p "${OUT_DIR}"
fi

SUMS_FILE="${OUT_DIR}/SHA256SUMS"
SUMS_TMP=""
if [ "${DRY_RUN}" -eq 0 ]; then
  SUMS_TMP="$(mktemp "${OUT_DIR}/.SHA256SUMS.XXXXXX")"
  trap 'rm -f "${SUMS_TMP}"' EXIT
fi

audit_archive() {
  local tar_file="$1"
  local repo_name="$2"
  local leaks
  leaks="$(tar -tzf "${tar_file}" | grep -iE '(^|/)(\.git|target|node_modules|oh_modules|dist|logs|unpackage|\.hvigor|\.vapor|\.codex|\.impeccable|\.gemini|\.agents|\.mugsun|\.stryker-tmp|__pycache__)(/|$)|(^|/)(\.jqwik-database|\.auto-import\.json|\.env\.local|\.env\.[^/]+\.local)$|^[^/]+/.+/\.env$|(^|/)harmony-configs/build-profile\.json5$|(^|/)harmony-configs/AppScope/app\.json5$|(^|/)config/application-local\.yml$|(^|/)config/application-[^/]+-lab\.yml$|(^|/)config/env\.local\.(ts|js|json)$|(^|/)\.hbuilderx/launch\.json$|(^|/)uni-config-center/uni-pay/config\.[^/]+$|\.(p12|pem|p8|crt|key|pfx|cer|der|jks|keystore|p7b|csr)$' || true)"
  if [ "${repo_name}" != "mugsun-pc" ]; then
    local root_env_leaks
    root_env_leaks="$(tar -tzf "${tar_file}" | grep -iE '^[^/]+/\.env$' || true)"
    if [ -n "${root_env_leaks}" ]; then
      leaks="${leaks:+${leaks}
}${root_env_leaks}"
    fi
  fi
  if [ -n "${leaks}" ]; then
    echo "Error: sensitive or forbidden files detected in ${tar_file}:" >&2
    printf '%s\n' "${leaks}" >&2
    rm -f "${tar_file}"
    exit 1
  fi
}

pack_local() {
  local repo_name="$1"
  local src_dir="$2"
  local ver="$3"
  local out_file="${OUT_DIR}/${repo_name}-${ver}.tar.gz"

  if [ ! -d "${src_dir}" ]; then
    echo "Error: local source directory not found: ${src_dir}" >&2
    exit 1
  fi

  local abs_src
  abs_src="$(cd "${src_dir}" && pwd)"
  local parent_src
  parent_src="$(dirname "${abs_src}")"
  local base_src
  base_src="$(basename "${abs_src}")"

  echo "[local] Packing ${abs_src} -> ${out_file}"
  if [ "${DRY_RUN}" -eq 1 ]; then
    return
  fi

  # mugsun-pc 根 .env 为上游 git 跟踪的公共 Vite 模块开关配置（PcFrontendSlicer 依赖）；
  # 其他仓库（boot/app）根 .env 以及任意仓库子目录 .env 均属于本地机密，一律排除。
  local env_root_exclude_arg=""
  if [ "${repo_name}" != "mugsun-pc" ]; then
    env_root_exclude_arg="--exclude=.env"
  fi

  local tmp_tar="${out_file}.tmp.$$"
  # shellcheck disable=SC2086
  COPYFILE_DISABLE=1 tar -C "${parent_src}" \
    --exclude='.git' \
    --exclude='target' \
    --exclude='node_modules' \
    --exclude='oh_modules' \
    --exclude='dist' \
    --exclude='logs' \
    --exclude='unpackage' \
    --exclude='.hvigor' \
    --exclude='.vapor' \
    --exclude='.codex' \
    --exclude='.impeccable' \
    --exclude='.gemini' \
    --exclude='.agents' \
    --exclude='.mugsun' \
    --exclude='.stryker-tmp' \
    --exclude='.idea' \
    --exclude='.vscode' \
    --exclude='.DS_Store' \
    --exclude='__pycache__' \
    --exclude='.jqwik-database' \
    --exclude='.auto-import.json' \
    --exclude='artifacts' \
    --exclude='e2e-ui-report' \
    --exclude='test-results' \
    --exclude='playwright-report' \
    --exclude='coverage' \
    --exclude='*.log' \
    ${env_root_exclude_arg} \
    --exclude='*/*/.env' \
    --exclude='.env.local' \
    --exclude='.env.*.local' \
    --exclude='*/config/application-local.yml' \
    --exclude='*/config/application-*-lab.yml' \
    --exclude='*/config/env.local.ts' \
    --exclude='*/config/env.local.js' \
    --exclude='*/config/env.local.json' \
    --exclude='*/.hbuilderx/launch.json' \
    --exclude='*/harmony-configs/build-profile.json5' \
    --exclude='*/harmony-configs/AppScope/app.json5' \
    --exclude='*/uni-config-center/uni-pay/config.*' \
    --exclude='*.[pP]12' \
    --exclude='*.[pP][eE][mM]' \
    --exclude='*.[pP]8' \
    --exclude='*.[cC][rR][tT]' \
    --exclude='*.[kK][eE][yY]' \
    --exclude='*.[pP][fF][xX]' \
    --exclude='*.[cC][eE][rR]' \
    --exclude='*.[dD][eE][rR]' \
    --exclude='*.[jJ][kK][sS]' \
    --exclude='*.[kK][eE][yY][sS][tT][oO][rR][eE]' \
    --exclude='*.[pP]7[bB]' \
    --exclude='*.[cC][sS][rR]' \
    -cf - "${base_src}" | gzip -n > "${tmp_tar}"
  audit_archive "${tmp_tar}" "${repo_name}"
  mv "${tmp_tar}" "${out_file}"
}

download_release() {
  local repo_name="$1"
  local ver="$2"
  local out_file="${OUT_DIR}/${repo_name}-${ver}.tar.gz"
  local url="${GITHUB_BASE}/${repo_name}/archive/refs/tags/v${ver}.tar.gz"

  echo "[release] Downloading ${url} -> ${out_file}"
  if [ "${DRY_RUN}" -eq 1 ]; then
    return
  fi

  local tmp_tar="${out_file}.tmp.$$"
  curl -fsSL -o "${tmp_tar}" "${url}"
  mv "${tmp_tar}" "${out_file}"
}

write_checksum() {
  local out_file="$1"
  if [ "${DRY_RUN}" -eq 1 ]; then
    return
  fi
  local hash
  hash="$(calc_sha256 "${out_file}")"
  local filename
  filename="$(basename "${out_file}")"
  printf '%s  %s\n' "${hash}" "${filename}" > "${out_file}.sha256"
  printf '%s  %s\n' "${hash}" "${filename}" >> "${SUMS_TMP}"
  echo "  sha256: ${hash}  ${filename}"

  if [ -n "${VERIFY_CHECKSUMS}" ]; then
    local expected
    expected="$(awk -v f="${filename}" '$2 == f {print $1; exit}' "${VERIFY_CHECKSUMS}")"
    if [ -z "${expected}" ]; then
      echo "Error: checksum entry for ${filename} not found in ${VERIFY_CHECKSUMS}" >&2
      exit 1
    fi
    if [ "${hash}" != "${expected}" ]; then
      echo "Error: SHA-256 mismatch for ${filename}! expected=${expected} actual=${hash}" >&2
      exit 1
    fi
    echo "  verified OK against ${VERIFY_CHECKSUMS}"
  fi
}

process_one() {
  local key="$1"
  local repo_name="$2"
  local src_dir="$3"
  local ver="$4"

  if ! contains_target "${key}"; then
    return
  fi

  if [ "${MODE}" = "local" ]; then
    pack_local "${repo_name}" "${src_dir}" "${ver}"
  else
    download_release "${repo_name}" "${ver}"
  fi
  write_checksum "${OUT_DIR}/${repo_name}-${ver}.tar.gz"
}

process_one "boot" "mugsun-boot" "${BOOT_DIR}" "${BOOT_VERSION}"
process_one "pc"   "mugsun-pc"   "${PC_DIR}"   "${PC_VERSION}"
process_one "app"  "mugsun-app"  "${APP_DIR}"  "${APP_VERSION}"

if [ "${DRY_RUN}" -eq 0 ]; then
  chmod 644 "${SUMS_TMP}"
  mv "${SUMS_TMP}" "${SUMS_FILE}"
  trap - EXIT
  echo "Done. Archives & SHA256SUMS written to: ${OUT_DIR}"
fi
