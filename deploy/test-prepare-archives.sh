#!/usr/bin/env bash
# 离线验证发布映射、App 技能及失败清理。仅使用临时测试输入，无需真实 Git 远端。
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
work="$(mktemp -d "${TMPDIR:-/tmp}/start-archives.XXXXXX")"
cleanup() {
  if [ -n "${reader:-}" ]; then kill "$reader" 2>/dev/null || true; fi
  chmod -R u+w "$work"
  rm -rf -- "$work"
}
trap cleanup EXIT
mkdir -p "$work/bin" "$work/out" "$work/app" "$work/app/unpackage/res/icons" "$work/app/unpackage/dist"
printf '{}\n' > "$work/app/manifest.json"
printf 'REAL-1024' > "$work/app/unpackage/res/icons/1024x1024.png"
printf 'LEAK' > "$work/app/unpackage/dist/leak.js"
while IFS= read -r name; do
  for dir in .agents .hbuilderx/uni-agent; do
    mkdir -p "$work/app/$dir/skills/$name"
    printf '%s\n' "$name" > "$work/app/$dir/skills/$name/SKILL.md"
  done
done < "$here/../server/src/main/resources/app-skills.txt"

prepare() {
  "$BASH" "$here/prepare-archives.sh" --only app --app-dir "$work/app" --out-dir "$work/out" "$@"
}
expect_failure() {
  local before
  before="$(readlink "$work/out/current")"
  if prepare "$@" > "$work/failed.log" 2>&1; then
    echo "Unexpected success: $*" >&2
    exit 1
  fi
  test -z "$(find "$work/out" -name '.prepare.*' -o -name '*.raw' -o -name '*.tmp.*')"
  cmp "$work/original" "$archive"
  cmp "$work/manifest" "$archive.manifest"
  cmp "$work/sha256" "$archive.sha256"
  cmp "$work/sums" "$work/out/current/SHA256SUMS"
  test "$(readlink "$work/out/current")" = "$before"
  test ! -e "$work/out/.prepare.lock"
}

reject_only() {
  local status=0
  prepare --out-dir "$work/invalid" --only "$@" > "$work/invalid.log" 2>&1 || status=$?
  test "$status" -eq 2
  test ! -e "$work/invalid"
}
reject_only
for bad in '' '  ' ',boot' 'boot,' 'app,' 'pc,,app' 'boot,   ,app' 'unknown' 'app,other'; do
  reject_only "$bad"
done
echo 'PASS reject_only (10 invalid selections before staging)'

mkdir "$work/boot" "$work/pc"
printf 'v1\n' > "$work/boot/version"
printf 'v1\n' > "$work/pc/version"
prepare --mode local --out-dir "$work/subset" --boot-dir "$work/boot" --pc-dir "$work/pc" \
  --only $' boot ,\tpc , boot,pc ' > "$work/subset.log"
test "$(grep -c 'mugsun-boot-' "$work/subset/current/SHA256SUMS")" -eq 1
test "$(grep -c 'mugsun-pc-' "$work/subset/current/SHA256SUMS")" -eq 1
test "$(wc -l < "$work/subset/current/SHA256SUMS")" -eq 2
prepare --mode local --out-dir "$work/boot-only" --boot-dir "$work/boot" --only 'boot, boot' > "$work/boot.log"
test "$(wc -l < "$work/boot-only/current/SHA256SUMS")" -eq 1
grep -q 'mugsun-boot-' "$work/boot-only/current/SHA256SUMS"
echo 'PASS trimmed, deduplicated subset'

prepare --mode local
archive="$(echo "$work/out/current"/mugsun-app-*.tar.gz)"
tar -tzf "$archive" | grep -qx 'app/unpackage/res/icons/1024x1024.png'
if tar -tzf "$archive" | grep -q 'unpackage/dist'; then
  echo "Unexpected unpackage/dist leak in archive" >&2
  exit 1
fi
save_reference() {
  cp -f "$archive" "$work/original"
  cp -f "$archive.manifest" "$work/manifest"
  cp -f "$archive.sha256" "$work/sha256"
  cp -f "$work/out/current/SHA256SUMS" "$work/sums"
}
save_reference
version="$(sed -n 's/^version=//p' "$archive.manifest")"
commit="$(printf '%040d' 1)"
digest="$(awk '{print $1}' "$archive.sha256")"
export STUB_ARCHIVE="$work/original" STUB_COMMIT="$commit"
export REAL_TAR="$(command -v tar)"
cat > "$work/bin/git" <<'STUB'
#!/usr/bin/env bash
printf '%040d\trefs/tags/test\n%s\trefs/tags/test^{}\n' 2 "$STUB_COMMIT"
STUB
cat > "$work/bin/curl" <<'STUB'
#!/usr/bin/env bash
set -eu
[[ "$4" == */archive/"$STUB_COMMIT".tar.gz ]]
cp "$STUB_ARCHIVE" "$3"
STUB
cat > "$work/bin/tar" <<'STUB'
#!/usr/bin/env bash
if [ "$1" = -rf ]; then exit 42; fi
exec "$REAL_TAR" "$@"
STUB
chmod +x "$work/bin/"*
export PATH="$work/bin:$PATH"
expect_failure --mode local
rm "$work/bin/tar"
printf '#!/bin/sh\nexit 43\n' > "$work/bin/gzip"
chmod +x "$work/bin/gzip"
expect_failure --mode local
rm "$work/bin/gzip"
# A second writer must fail without disturbing the lock or the published generation.
first="$(readlink "$work/out/current")"
mkdir "$work/out/.prepare.lock"
printf '%s\n' "$$" > "$work/out/.prepare.lock/pid"
if prepare --mode local > "$work/locked.log" 2>&1; then exit 1; fi
grep -qx "$$" "$work/out/.prepare.lock/pid"
test "$(readlink "$work/out/current")" = "$first"
rm "$work/out/.prepare.lock/pid"
rmdir "$work/out/.prepare.lock"
echo 'PASS lock ownership and contention'

# Fail before/after the real directory move and link replacement, including a pending TERM.
export REAL_MV="$(command -v mv)" MV_MARKER="$work/moved"
printf '%s\n' '#!/usr/bin/env bash' 'set -eu' \
  'case "$*" in' \
  '  *"/rollback "*) exec "$REAL_MV" "$@" ;;' \
  '  *"/next "*) point=link ;;' \
  '  *) point=directory ;;' \
  'esac' \
  'if [ "$point" != "$STOP_AT" ]; then exec "$REAL_MV" "$@"; fi' \
  'test -s "$PUBLISH_LOCK/pid"' \
  ': > "$MV_MARKER"' \
  'if [ "$INTERRUPT" = before ]; then exit 45; fi' \
  '"$REAL_MV" "$@"' \
  'if [ "$INTERRUPT" = signal ]; then kill -TERM "$PPID"; else exit 44; fi' > "$work/bin/mv"
chmod +x "$work/bin/mv"
export PUBLISH_LOCK="$work/out/.prepare.lock"
printf 'v2\n' > "$work/app/version"
for STOP_AT in directory link; do
  export STOP_AT
  for INTERRUPT in signal error before; do
    export INTERRUPT
    rm -f "$MV_MARKER"
    expect_failure --mode local --only app,boot --boot-dir "$work/boot"
    test -f "$MV_MARKER"
    test -z "$(find "$work/out/current/" -name 'mugsun-boot-*')"
  done
done
rm "$work/bin/mv" "$work/app/version"
echo 'PASS atomic rollback on six publication failures and interruptions'

# Corrupt a staged manifest while leaving the archive and its checksum intact.
export REAL_CP="$(command -v cp)"
printf '%s\n' '#!/usr/bin/env bash' 'set -eu' '"$REAL_CP" "$@"' \
  'case "$2" in *.tar.gz.manifest) echo drift >> "$2" ;; esac' > "$work/bin/cp"
chmod +x "$work/bin/cp"
expect_failure --mode local
rm "$work/bin/cp"
printf 'bad  %s\n' "${archive##*/}" > "$work/bad-sums"
expect_failure --mode local --verify-checksums "$work/bad-sums"
echo 'PASS staged manifest and checksum rejection'

# Pin current once per observation just like the server. Repeated publication must never
# expose a missing link or a directory containing only part of a generation.
observe() {
  local pinned file
  while [ ! -f "$work/stop" ]; do
    pinned="$(cd -P "$work/out/current" && pwd -P)"
    (
      cd "$pinned"
      if command -v sha256sum >/dev/null; then sha256sum -c SHA256SUMS > /dev/null
      else shasum -a 256 -c SHA256SUMS > /dev/null; fi
      for file in mugsun-*.tar.gz; do
        test -s "$file.manifest"
        grep -Fxq "sha256=$(awk '{print $1}' "$file.sha256")" "$file.manifest"
      done
    )
    printf '%s\n' "$pinned" >> "$work/seen"
    sleep 0.02
  done
}
observe &
reader=$!
for generation in 2 3 4; do
  printf 'v%s\n' "$generation" > "$work/app/version"
  prepare --mode local --only boot,pc,app --boot-dir "$work/boot" --pc-dir "$work/pc" > "$work/publish.log"
  test "$(wc -l < "$work/out/current/SHA256SUMS")" -eq 3
  test "$(readlink "$work/out/current")" != "$first"
  test "$(tar -xOzf "$archive" app/version)" = "v$generation"
done
touch "$work/stop"
wait "$reader"
reader=''
test "$(sort -u "$work/seen" | wc -l)" -ge 2
cmp "$work/original" "$work/out/$first/${archive##*/}"
rm "$work/app/version"
# Refresh the reference for subsequent failure checks.
prepare --mode local > "$work/publish.log"
cp "$work/original" "$work/release-input"
export STUB_ARCHIVE="$work/release-input"
save_reference
echo 'PASS repeated publication with concurrent pinned readers and retained previous release'

unset MUGSUN_START_SOURCE_APP_TRUSTED_RELEASE
expect_failure --mode release
export MUGSUN_START_SOURCE_APP_TRUSTED_RELEASE="$version:$(printf '%040d' 3):$digest"
expect_failure --mode release
export MUGSUN_START_SOURCE_APP_TRUSTED_RELEASE="$version:$commit:$(printf '%064d' 4)"
expect_failure --mode release
export MUGSUN_START_SOURCE_APP_TRUSTED_RELEASE="$version:$commit:$digest"
prepare --mode release
grep -qx "commit=$commit" "$archive.manifest"
grep -qx 'origin=release' "$archive.manifest"
save_reference
name="$(head -n 1 "$here/../server/src/main/resources/app-skills.txt")"
mirror="$work/app/.hbuilderx/uni-agent/skills/$name/SKILL.md"
for defect in drift missing; do
  if [ "$defect" = drift ]; then echo drift > "$mirror"; else rm "$mirror"; fi
  export STUB_ARCHIVE="$work/$defect.tar.gz"
  COPYFILE_DISABLE=1 tar -czf "$STUB_ARCHIVE" -C "$work" app
  if command -v sha256sum >/dev/null; then
    digest="$(sha256sum "$STUB_ARCHIVE" | awk '{print $1}')"
  else
    digest="$(shasum -a 256 "$STUB_ARCHIVE" | awk '{print $1}')"
  fi
  export MUGSUN_START_SOURCE_APP_TRUSTED_RELEASE="$version:$commit:$digest"
  expect_failure --mode release
  grep -q 'inconsistent archived App skill' "$work/failed.log"
  expect_failure --mode local
done
echo 'PASS archive preparation, independent pins, skill pairs and failure cleanup'
