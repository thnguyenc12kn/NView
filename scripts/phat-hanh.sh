#!/bin/bash
# Tạo bản phát hành trong tai-ve/. Dùng: scripts/phat-hanh.sh "Nội dung thay đổi"
set -e
cd "$(dirname "$0")/.."
W=$(mktemp -d); A=$W/NView/app
mkdir -p "$A/node_modules" tai-ve
cp -r src package.json "$A/"
cp -r node_modules/exifr node_modules/libheif-js "$A/node_modules/"
rm -rf "$A/node_modules/exifr/src" "$A/node_modules/libheif-js/libheif"
bom() { printf '\xef\xbb\xbf'; sed 's/$/\r/' "$1"; } # PowerShell cũ cần BOM để đọc tiếng Việt
bom build/go-cai-dat.ps1 > "$A/go-cai-dat.ps1"
bom build/cai-dat.ps1 > "$W/NView/cai-dat.ps1"
sed 's/$/\r/' build/CAI-DAT.bat > "$W/NView/CAI-DAT.bat"
rm -f tai-ve/NView.zip
(cd "$W" && zip -qr -9 -X "$OLDPWD/tai-ve/NView.zip" NView)
# Bộ cài một tệp, dùng NSIS đi kèm electron-builder
NSIS=$(dirname "$(dirname "$(find ~/.cache/electron-builder -path '*/linux/makensis' | head -1)")")
VER=$(node -p "require('./package.json').version")
setup() { NSISDIR=$NSIS "$NSIS/linux/makensis" -V2 -INPUTCHARSET UTF8 "-DSRC=$W/NView" "-DICON=$PWD/src/ui/icon.ico" "-DVER=$VER" "$@" build/setup.nsi; }
setup "-DOUT=$PWD/tai-ve/NView-Setup.exe"
# FULL=1: thêm bản đầy đủ vào dist/ (cần dist/win-unpacked từ: npx electron-builder --win dir --x64)
if [ -n "$FULL" ]; then
  cp -r dist/win-unpacked "$W/NView/day-du"
  rm -rf "$W/NView/day-du/resources/app" "$W/NView/day-du/resources/elevate.exe"
  node -p "require('electron/package.json').version" > "$W/NView/day-du/version"
  setup -DFULL "-DOUT=$PWD/dist/NView-Setup-day-du.exe"
fi
rm -rf "$W"
NOTES="$1" node -e "
const fs=require('fs'),c=require('crypto');
fs.writeFileSync('tai-ve/cap-nhat.json',JSON.stringify({version:require('./package.json').version,electron:require('electron/package.json').version,sha256:c.createHash('sha256').update(fs.readFileSync('tai-ve/NView.zip')).digest('hex'),notes:process.env.NOTES||''},null,2)+'\n')"
cat tai-ve/cap-nhat.json
