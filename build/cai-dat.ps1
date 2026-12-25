$ElectronUrl = 'https://github.com/electron/electron/releases/download/v45.8.2/electron-v45.8.2-win32-x64.zip'
$ElectronHash = '995589212d0daceb6e37e828dcc565765c343aba9bf2b7acbc4f912c8b1be3b3'
$ElectronVersion = '45.8.2'
$FfmpegBase = 'https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/'
$FfmpegNames = 'ffmpeg-n8.1-latest-win64-gpl-shared-8.1.zip', 'ffmpeg-n9.1-latest-win64-gpl-shared-9.1.zip'

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
Add-Type -AssemblyName System.IO.Compression.FileSystem

function Get-Big($url, $out) {
  $curl = Get-Command curl.exe -ErrorAction SilentlyContinue
  if ($curl) {
    & $curl.Source -fL --retry 5 --progress-bar -o $out $url
    if ($LASTEXITCODE -ne 0) { throw "Không tải được $url" }
  } else { Invoke-WebRequest -Uri $url -OutFile $out -UseBasicParsing }
}

$programs = Join-Path $env:LOCALAPPDATA 'Programs'
$target = Join-Path $programs 'NView'
$work = Join-Path $programs ('NView-tam-' + [guid]::NewGuid().ToString('N').Substring(0, 8))
try {
  if (Get-Process NView -ErrorAction SilentlyContinue) { throw 'NView đang mở. Hãy đóng lại rồi chạy cài đặt lần nữa.' }
  New-Item -ItemType Directory -Force $work | Out-Null
  $verFile = Join-Path $target 'version'
  $ready = (Test-Path (Join-Path $target 'NView.exe')) -and (Test-Path (Join-Path $target 'resources/ffmpeg/ffmpeg.exe')) -and
    (Test-Path $verFile) -and ((Get-Content $verFile -Raw).Trim().TrimStart('v') -eq $ElectronVersion)
  if ($ready) {
    # Đã có NView: chỉ thay phần ứng dụng, không tải lại
    Write-Host 'Đang cập nhật NView...'
    $appNew = Join-Path $work 'app'
    Copy-Item (Join-Path $PSScriptRoot 'app') $appNew -Recurse
    $appDir = Join-Path $target 'resources/app'
    if (Test-Path $appDir) { Remove-Item $appDir -Recurse -Force }
    Move-Item $appNew $appDir
  } else {
    $new = Join-Path $work 'NView'

    Write-Host '[1/3] Đang tải phần khung ứng dụng (khoảng 150 MB)...'
    $zip = Join-Path $work 'electron.zip'
    Get-Big $ElectronUrl $zip
    if ((Get-FileHash $zip -Algorithm SHA256).Hash -ne $ElectronHash) { throw 'Tệp tải về bị lỗi. Hãy chạy cài đặt lần nữa.' }
    [IO.Compression.ZipFile]::ExtractToDirectory($zip, $new)
    Remove-Item $zip
    Rename-Item (Join-Path $new 'electron.exe') 'NView.exe'
    Remove-Item (Join-Path $new 'resources/default_app.asar') -ErrorAction SilentlyContinue

    Write-Host '[2/3] Đang tải bộ giải mã ảnh và video (khoảng 90 MB)...'
    $zip = Join-Path $work 'ffmpeg.zip'
    $ok = $false
    foreach ($n in $FfmpegNames) { try { Get-Big ($FfmpegBase + $n) $zip; $ok = $true; break } catch { $last = $_ } }
    if (-not $ok) { throw $last }
    $un = Join-Path $work 'ffmpeg'
    [IO.Compression.ZipFile]::ExtractToDirectory($zip, $un)
    $ff = Join-Path $new 'resources/ffmpeg'
    New-Item -ItemType Directory $ff | Out-Null
    $root = (Get-ChildItem $un -Directory | Select-Object -First 1).FullName
    Get-ChildItem (Join-Path $root 'bin') -File | Where-Object { $_.Name -ne 'ffplay.exe' } | Move-Item -Destination $ff
    Get-ChildItem $root -Filter 'LICENSE*' | Move-Item -Destination $ff

    Write-Host '[3/3] Đang cài đặt...'
    Copy-Item (Join-Path $PSScriptRoot 'app') (Join-Path $new 'resources/app') -Recurse
    if (Test-Path $target) { Remove-Item $target -Recurse -Force }
    Move-Item $new $target
  }
} catch {
  Write-Host ''
  Write-Host "Chưa cài được: $($_.Exception.Message)" -ForegroundColor Red
  exit 1
} finally { Remove-Item $work -Recurse -Force -ErrorAction SilentlyContinue }

$exe = Join-Path $target 'NView.exe'
$ico = [IO.Path]::GetFullPath((Join-Path $target 'resources/app/src/ui/icon.ico'))
try {
  $shell = New-Object -ComObject WScript.Shell
  foreach ($d in [Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('Programs')) {
    $s = $shell.CreateShortcut((Join-Path $d 'NView.lnk'))
    $s.TargetPath = $exe; $s.WorkingDirectory = $target; $s.IconLocation = $ico; $s.Save()
  }
  # Đưa NView vào danh sách "Mở bằng" của Windows
  $k = 'HKCU:\Software\Classes\Applications\NView.exe'
  New-Item "$k\shell\open\command" -Force | Out-Null
  Set-ItemProperty $k 'FriendlyAppName' 'NView'
  Set-Item "$k\shell\open\command" ('"' + $exe + '" "%1"')
  New-Item "$k\DefaultIcon" -Force | Out-Null
  Set-Item "$k\DefaultIcon" $ico
  # Hiện trong danh sách ứng dụng đã cài để gỡ được
  $u = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\NView'
  $un = [IO.Path]::GetFullPath((Join-Path $target 'resources/app/go-cai-dat.ps1'))
  $ver = (Get-Content (Join-Path $target 'resources/app/package.json') -Raw -Encoding UTF8 | ConvertFrom-Json).version
  New-Item $u -Force | Out-Null
  $info = @{ DisplayName = 'NView'; DisplayVersion = $ver; DisplayIcon = $ico; Publisher = 'NView'; InstallLocation = $target
    UninstallString = 'powershell.exe -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "' + $un + '"' }
  foreach ($n in $info.Keys) { Set-ItemProperty $u $n $info[$n] }
  foreach ($n in 'NoModify', 'NoRepair') { Set-ItemProperty $u $n 1 -Type DWord }
} catch { Write-Host "Đã cài nhưng chưa tạo được lối tắt: $($_.Exception.Message)" -ForegroundColor Yellow }

Write-Host ''
Write-Host "Đã cài xong NView vào $target" -ForegroundColor Green
Start-Process $exe
