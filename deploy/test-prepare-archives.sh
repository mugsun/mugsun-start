#!/usr/bin/env bash
# 离线验证发布映射、App 技能及失败清理。仅使用临时测试输入，无需真实 Git 远端。
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
work="$(mktemp -d "${TMPDIR:-/tmp}/start-archives.XXXXXX")"
trap 'rm -rf -- "$work"' EXIT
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
  bash "$here/prepare-archives.sh" --only app --app-dir "$work/app" --out-dir "$work/out" "$@"
}
expect_failure() {
  if prepare "$@" > "$work/failed.log" 2>&1; then
    echo "Unexpected success: $*" >&2
    exit 1
  fi
  test -z "$(find "$work/out" -name '.prepare.*' -o -name '*.raw' -o -name '*.tmp.*')"
  cmp "$work/original" "$archive"
  cmp "$work/manifest" "$archive.manifest"
  cmp "$work/sums" "$work/out/SHA256SUMS"
}

prepare --mode local
archive="$(echo "$work/out"/mugsun-app-*.tar.gz)"
tar -tzf "$archive" | grep -qx 'app/unpackage/res/icons/1024x1024.png'
if tar -tzf "$archive" | grep -q 'unpackage/dist'; then
  echo "Unexpected unpackage/dist leak in archive" >&2
  exit 1
fi
cp "$archive" "$work/original"
cp "$archive.manifest" "$work/manifest"
cp "$work/out/SHA256SUMS" "$work/sums"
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
cp "$archive.manifest" "$work/manifest"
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
