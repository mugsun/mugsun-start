#!/usr/bin/env bash
# ============================================================
# prepare-archives.sh
# 为 mugsun-start 准备只读上游模板归档（mugsun-boot / mugsun-pc / mugsun-app）
# 校验完整批次后用 current 原子切换只读发布目录。兼容 macOS Bash 3.2 和 Linux Bash 5。
# ============================================================

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
PARENT_DIR="$(cd "${REPO_ROOT}/.." && pwd)"
CATALOG_FILE="${REPO_ROOT}/catalog/catalog.json"

SKILL_NAMES="${REPO_ROOT}/server/src/main/resources/app-skills.txt"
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
                               Requires MUGSUN_START_SOURCE_{BOOT,PC,APP}_TRUSTED_RELEASE
                               for selected repos, set to version:commit:sha256
  --out-dir <dir>              Publish under <dir>/.releases and atomically update <dir>/current
  --only <csv>                 Complete release selection (default: boot,pc,app)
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
      python3 -B - "${CATALOG_FILE}" "${key}" <<'PY'
import json, sys
data = json.load(open(sys.argv[1], encoding="utf-8"))
print((data if sys.argv[2] == "catalogVersion" else data["platform"])[sys.argv[2]])
PY
      return
    elif command -v node >/dev/null 2>&1; then
      node -e 'const d = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")); console.log((process.argv[2] === "catalogVersion" ? d : d.platform)[process.argv[2]]);' "${CATALOG_FILE}" "${key}"
      return
    fi
  fi
  echo "Error: catalog and python3 or node required" >&2
  return 1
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

normalize_only() {
  # 末尾补分隔符，保留原始 CSV 的空首项、空尾项和连续分隔符。
  local rest="$1," item
  ONLY=""
  while [ -n "$rest" ]; do
    item="${rest%%,*}"
    rest="${rest#*,}"
    item="${item#"${item%%[![:space:]]*}"}"
    item="${item%"${item##*[![:space:]]}"}"
    case "$item" in
      boot|pc|app) ;;
      *) echo "Error: --only expects a non-empty list of boot,pc,app" >&2; exit 2 ;;
    esac
    if ! contains_target "$item"; then
      ONLY="${ONLY:+$ONLY,}$item"
    fi
  done
}

while [ "$#" -gt 0 ]; do
  case "$1" in
    --mode)
      MODE="$2"; shift 2 ;;
    --out-dir)
      OUT_DIR="$2"; shift 2 ;;
    --only)
      normalize_only "${2-}"; shift 2 ;;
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

CATALOG_VERSION="$(read_catalog_version catalogVersion)"
if [ -z "${BOOT_VERSION}" ]; then
  BOOT_VERSION="$(read_catalog_version bootVersion)"
fi
if [ -z "${PC_VERSION}" ]; then
  PC_VERSION="$(read_catalog_version pcVersion)"
fi
if [ -z "${APP_VERSION}" ]; then
  APP_VERSION="$(read_catalog_version appVersion)"
fi

LOCK="${OUT_DIR}/.prepare.lock"
CURRENT="${OUT_DIR}/current"
WORK=""
STAGE=""
RELEASE=""
PREVIOUS=""
PUBLISHING=0

# Never use plain mv -f here: it can follow a directory symlink and move the link inside it.
swap_link() {
  if [ "$(uname -s)" = Darwin ]; then
    mv -fh "$1" "$CURRENT"
  else
    mv -Tf "$1" "$CURRENT"
  fi
}

cleanup() {
  local status=$?
  trap - EXIT
  trap '' HUP INT TERM
  if [ "$PUBLISHING" -eq 1 ] && [ -L "$CURRENT" ] && [ "$(readlink "$CURRENT")" = "$RELEASE" ]; then
    # A signal can arrive after rename(2) but before the shell records its success.
    # Retain the new directory for readers which may already have pinned it.
    if [ -n "$PREVIOUS" ]; then
      ln -s "$PREVIOUS" "$WORK/rollback"
      swap_link "$WORK/rollback"
    else
      rm -f -- "$CURRENT"
    fi
  fi
  if [ -n "$WORK" ]; then
    if [ -d "$STAGE" ]; then chmod u+w "$STAGE"; fi
    rm -rf -- "$WORK"
  fi
  rm -f -- "$LOCK/pid"
  rmdir "$LOCK"
  exit "$status"
}

if [ "$DRY_RUN" -eq 0 ]; then
  mkdir -p "$OUT_DIR"
  # Never steal a lock based solely on a PID (shared mounts, PID reuse).
  trap '' HUP INT TERM
  if ! mkdir "$LOCK" 2>/dev/null; then
    echo "Error: archive publisher busy or lock unavailable ($LOCK)" >&2
    exit 1
  fi
  trap cleanup EXIT
  trap 'exit 1' HUP INT TERM
  printf '%s\n' "$$" > "$LOCK/pid"
  if [ -L "$CURRENT" ]; then
    PREVIOUS="$(readlink "$CURRENT")"
  elif [ -e "$CURRENT" ]; then
    echo 'Error: current must be a symbolic link' >&2
    exit 1
  fi
  if [ -L "$OUT_DIR/.releases" ]; then
    echo 'Error: .releases must be a directory on the publication filesystem' >&2
    exit 1
  fi
  mkdir -p "$OUT_DIR/.releases"
  WORK="$(mktemp -d "$OUT_DIR/.prepare.XXXXXX")"
  STAGE="$WORK/release"
  mkdir "$STAGE"
  SUMS_TMP="$STAGE/SHA256SUMS"
  RELEASE=".releases/$(date -u +%Y%m%dT%H%M%SZ)-${WORK##*.}"
  if [ -e "$OUT_DIR/$RELEASE" ] || [ -L "$OUT_DIR/$RELEASE" ]; then
    echo 'Error: release already exists' >&2
    exit 1
  fi
fi

# 不解压任意归档路径到磁盘。每个技能和镜像必须各有一个非空的普通文件且字节相同。
verify_archived_skills() {
  local archive="$1" name root file mirror
  tar -tzf "$archive" > "$WORK/entries"
  root="$(head -n 1 "$WORK/entries" | cut -d/ -f1)"
  if [[ ! "$root" =~ ^[a-zA-Z0-9._+-]+$ ]] || [ "$root" = "." ] || [ "$root" = ".." ]; then
    echo "Error: invalid App archive prefix" >&2
    return 1
  fi
  while IFS= read -r name; do
    file="$root/.agents/skills/$name/SKILL.md"
    mirror="$root/.hbuilderx/uni-agent/skills/$name/SKILL.md"
    if [ "$(grep -Fxc "$file" "$WORK/entries")" != 1 ] ||
       [ "$(grep -Fxc "$mirror" "$WORK/entries")" != 1 ] ||
       ! tar -xOzf "$archive" "$file" > "$WORK/skill" ||
       ! tar -xOzf "$archive" "$mirror" > "$WORK/mirror" ||
       [ ! -s "$WORK/skill" ] || ! cmp -s "$WORK/skill" "$WORK/mirror"; then
      echo "Error: missing or inconsistent archived App skill: $name" >&2
      return 1
    fi
  done < "$SKILL_NAMES"
}

audit_archive() {
  local tar_file="$1"
  local repo_name="$2"
  local leaks
  local allowed_app_assets='^$'
  if [ "${repo_name}" = "mugsun-app" ]; then
    allowed_app_assets='^[^/]+/((\.agents|\.hbuilderx/uni-agent)/skills/('"$(paste -sd '|' "${SKILL_NAMES}")"')/SKILL\.md|unpackage/res/icons/(72x72|96x96|144x144|192x192|1024x1024)\.png)$'
  fi
  leaks="$(tar -tzf "${tar_file}" | grep -iE '(^|/)(\.git|target|node_modules|oh_modules|dist|logs|unpackage|\.hvigor|\.vapor|\.codex|\.impeccable|\.gemini|\.agents|uni-agent|\.mugsun|\.stryker-tmp|__pycache__)(/|$)|(^|/)(\.jqwik-database|\.auto-import\.json|\.env\.local|\.env\.[^/]+\.local)$|^[^/]+/.+/\.env$|(^|/)harmony-configs/build-profile\.json5$|(^|/)harmony-configs/AppScope/app\.json5$|(^|/)config/application-local\.yml$|(^|/)config/application-[^/]+-lab\.yml$|(^|/)config/env\.local\.(ts|js|json)$|(^|/)\.hbuilderx/launch\.json$|(^|/)uni-config-center/uni-pay/config\.[^/]+$|\.(p12|pem|p8|crt|key|pfx|cer|der|jks|keystore|p7b|csr)$' | grep -Ev "$allowed_app_assets" || true)"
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

# 先排除所有助手配置，再只追加仓内核准的普通文件，不跟随技能目录的符号链接。
include_app_skills() {
  local repo="$1" parent="$2" base="$3" raw="$4" name file mirror
  if [ "$repo" != "mugsun-app" ]; then
    cat
    return
  fi
  cat > "$raw"
  while IFS= read -r name; do
    file="$base/.agents/skills/$name/SKILL.md"
    mirror="$base/.hbuilderx/uni-agent/skills/$name/SKILL.md"
    if [ -L "$parent/$base/.agents" ] || [ -L "$parent/$base/.agents/skills" ] ||
       [ -L "$parent/${file%/*}" ] || [ -L "$parent/$file" ] || [ ! -f "$parent/$file" ] ||
       [ -L "$parent/$base/.hbuilderx" ] || [ -L "$parent/$base/.hbuilderx/uni-agent" ] ||
       [ -L "$parent/$base/.hbuilderx/uni-agent/skills" ] || [ -L "$parent/${mirror%/*}" ] ||
       [ -L "$parent/$mirror" ] || [ ! -f "$parent/$mirror" ] || ! cmp -s "$parent/$file" "$parent/$mirror"; then
      echo "Error: missing or inconsistent App skill: $name" >&2
      rm -f "$raw"
      return 1
    fi
    COPYFILE_DISABLE=1 tar -rf "$raw" -C "$parent" "$file" "$mirror"
  done < "$SKILL_NAMES"
  # 白名单放行已提交的 5 尺寸纯 RGB 原生应用图标（跳过 unpackage 下其余构建产物，且不跟随符号链接）。
  if [ ! -L "$parent/$base/unpackage" ] && [ ! -L "$parent/$base/unpackage/res" ] &&
     [ ! -L "$parent/$base/unpackage/res/icons" ] && [ -d "$parent/$base/unpackage/res/icons" ]; then
    local icon_size icon_rel
    for icon_size in 72x72 96x96 144x144 192x192 1024x1024; do
      icon_rel="$base/unpackage/res/icons/${icon_size}.png"
      if [ ! -L "$parent/$icon_rel" ] && [ -f "$parent/$icon_rel" ]; then
        COPYFILE_DISABLE=1 tar -rf "$raw" -C "$parent" "$icon_rel"
      fi
    done
  fi
  cat "$raw"
  rm -f "$raw"
}

pack_local() {
  local repo_name="$1"
  local src_dir="$2"
  local ver="$3"
  local out_file="${OUT_DIR}/current/${repo_name}-${ver}.tar.gz"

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

  local tmp_tar="${STAGE}/${repo_name}-${ver}.tar.gz"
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
    --exclude='uni-agent' \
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
    -cf - "${base_src}" | include_app_skills "$repo_name" "$parent_src" "$base_src" "${tmp_tar}.raw" | gzip -n > "${tmp_tar}"
  audit_archive "${tmp_tar}" "${repo_name}"
}

download_release() {
  local repo_name="$1"
  local ver="$2"
  local out_file="${OUT_DIR}/current/${repo_name}-${ver}.tar.gz"
  local url="${GITHUB_BASE}/${repo_name}/archive/$3.tar.gz"

  echo "[release] Downloading ${url} -> ${out_file}"
  if [ "${DRY_RUN}" -eq 1 ]; then
    return
  fi

  local tmp_tar="${STAGE}/${repo_name}-${ver}.tar.gz"
  curl -fsSL -o "${tmp_tar}" "${url}"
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

  local commit=unknown tag="" archive="${STAGE}/${repo_name}-${ver}.tar.gz"
  local trust=""
  if [[ ! "$ver" =~ ^[A-Za-z0-9][A-Za-z0-9._+-]*$ ]]; then
    echo "Invalid source version" >&2
    exit 1
  fi
  if [ "${MODE}" = "local" ]; then
    # 开发工作树可能有未提交改动，HEAD 只作线索，不能据此断言发布标签。
    if [ -e "$src_dir/.git" ]; then
      commit="$(git -C "$src_dir" rev-parse --verify HEAD)"
    fi
    pack_local "${repo_name}" "${src_dir}" "${ver}"
  else
    tag="v$ver"
    commit="refs/tags/$tag"
    if [ "$DRY_RUN" -eq 0 ]; then
      case "$key" in
        boot) trust="${MUGSUN_START_SOURCE_BOOT_TRUSTED_RELEASE:-}" ;;
        pc)   trust="${MUGSUN_START_SOURCE_PC_TRUSTED_RELEASE:-}" ;;
        app)  trust="${MUGSUN_START_SOURCE_APP_TRUSTED_RELEASE:-}" ;;
      esac
      if [ -z "$trust" ]; then
        echo "Error: missing independent trusted release for $repo_name" >&2
        exit 1
      fi
      # 同时兼容轻量和附注标签。解析后按提交下载，避免标签移动造成记录与内容分叉。
      commit="$(git ls-remote --tags "$GITHUB_BASE/$repo_name.git" "refs/tags/$tag" "refs/tags/$tag^{}" |
        awk 'NR==1 || /\^\{\}$/ { sha=$1 } END { print sha }')"
      if [[ ! "$commit" =~ ^[0-9a-f]{40}([0-9a-f]{24})?$ ]] || [ "${trust%:*}" != "$ver:$commit" ]; then
        echo "Error: unresolved or untrusted release tag for $repo_name" >&2
        exit 1
      fi
    fi
    download_release "${repo_name}" "${ver}" "$commit"
  fi
  write_checksum "$archive"
  if [ "$DRY_RUN" -eq 0 ]; then
    local hash
    hash="$(awk 'NR==1 {print $1}' "$archive.sha256")"
    if [ "$MODE" = release ] && [ "$trust" != "$ver:$commit:$hash" ]; then
      echo "Error: untrusted release digest for $repo_name" >&2
      exit 1
    fi
    if [ "$key" = app ]; then
      verify_archived_skills "$archive"
    fi
    printf 'repo=%s\ncatalogVersion=%s\nversion=%s\norigin=%s\ncommit=%s\ntag=%s\nsha256=%s\n' \
      "$key" "$CATALOG_VERSION" "$ver" "$MODE" "$commit" "$tag" "$hash" > "$WORK/$key.manifest"
    cp "$WORK/$key.manifest" "$archive.manifest"
  fi
}

process_one "boot" "mugsun-boot" "${BOOT_DIR}" "${BOOT_VERSION}"
process_one "pc"   "mugsun-pc"   "${PC_DIR}"   "${PC_VERSION}"
process_one "app"  "mugsun-app"  "${APP_DIR}"  "${APP_VERSION}"

if [ "$DRY_RUN" -eq 0 ]; then
  # Re-read every staged artifact; tar listing alone does not check the gzip trailer.
  for key in boot pc app; do
    if ! contains_target "$key"; then continue; fi
    case "$key" in
      boot) ver="$BOOT_VERSION" ;;
      pc) ver="$PC_VERSION" ;;
      app) ver="$APP_VERSION" ;;
    esac
    file="mugsun-$key-$ver.tar.gz"
    archive="$STAGE/$file"
    for item in "$archive" "$archive.manifest" "$archive.sha256" "$SUMS_TMP"; do
      if [ ! -s "$item" ] || [ -L "$item" ]; then
        echo 'Error: missing or invalid staged artifact' >&2
        exit 1
      fi
    done
    gzip -t "$archive"
    tar -tzf "$archive" > /dev/null
    hash="$(calc_sha256 "$archive")"
    printf '%s  %s\n' "$hash" "$file" > "$WORK/check"
    cmp -s "$WORK/check" "$archive.sha256"
    cmp -s "$WORK/$key.manifest" "$archive.manifest"
    grep -Fxq "sha256=$hash" "$archive.manifest"
    printf '%s  %s\n' "$hash" "$file" >> "$WORK/sums"
  done
  cmp -s "$WORK/sums" "$SUMS_TMP"
  chmod 444 "$STAGE"/*
  mv "$STAGE" "$OUT_DIR/$RELEASE"
  chmod 555 "$OUT_DIR/$RELEASE"
  ln -s "$RELEASE" "$WORK/next"
  PUBLISHING=1
  swap_link "$WORK/next"
  PUBLISHING=0
  echo "Done. Published $CURRENT -> $RELEASE"
fi
