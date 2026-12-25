param([string]$StatusFile) # NView-Setup.exe đọc tiến trình từ tệp này
$ElectronUrl = 'https://github.com/electron/electron/releases/download/v45.8.2/electron-v45.8.2-win32-x64.zip'
$ElectronHash = '995589212d0daceb6e37e828dcc565765c343aba9bf2b7acbc4f912c8b1be3b3'
$ElectronVersion = '45.8.2'
$FfmpegBase = 'https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/'
$FfmpegNames = 'ffmpeg-n8.1-latest-win64-gpl-shared-8.1.zip', 'ffmpeg-n9.1-latest-win64-gpl-shared-9.1.zip'

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
Add-Type -AssemblyName System.IO.Compression.FileSystem

function Say($pct, $text) {
  if (-not $StatusFile) { Write-Host $text; return }
  # Bên kia có thể đang đọc tệp, nên thử lại vài lần
  foreach ($i in 1..10) {
    try { [IO.File]::WriteAllText($StatusFile, "[s]`r`np=$pct`r`nt=$($text -replace '\s+', ' ')`r`n", [Text.Encoding]::Unicode); return } catch { Start-Sleep -Milliseconds 50 }
  }
}

function Get-Big($url, $out, $mb, $from, $to, $text) {
  Say $from $text
  $curl = Get-Command curl.exe -ErrorAction SilentlyContinue
  if (-not $curl) { Invoke-WebRequest -Uri $url -OutFile $out -UseBasicParsing; return }
  if (-not $StatusFile) {
    & $curl.Source -fL --retry 5 --progress-bar -o $out $url
    if ($LASTEXITCODE -ne 0) { throw 'Không tải được. Hãy kiểm tra mạng rồi thử lại.' }
    return
  }
  $i = New-Object Diagnostics.ProcessStartInfo $curl.Source, "-fsL --retry 5 --connect-timeout 30 --speed-limit 1000 --speed-time 60 -o `"$out`" `"$url`""
  $i.UseShellExecute = $false; $i.CreateNoWindow = $true
  $p = [Diagnostics.Process]::Start($i)
  while (-not $p.WaitForExit(400)) {
    $f = New-Object IO.FileInfo $out
    $done = if ($f.Exists) { $f.Length / 1MB } else { 0 }
    Say ([int]($from + ($to - $from) * [Math]::Min(1, $done / $mb))) ("{0}: {1:0} / {2} MB" -f $text, [Math]::Min($done, $mb), $mb)
  }
  if ($p.ExitCode -ne 0) { throw 'Không tải được. Hãy kiểm tra mạng rồi thử lại.' }
}

$programs = Join-Path $env:LOCALAPPDATA 'Programs'
$target = Join-Path $programs 'NView'
$work = Join-Path $programs ('NView-tam-' + [guid]::NewGuid().ToString('N').Substring(0, 8))
try {
  if (Get-Process NView -ErrorAction SilentlyContinue) { throw 'NView đang mở. Hãy đóng lại rồi thử lại.' }
  New-Item -ItemType Directory -Force $work | Out-Null
  $verFile = Join-Path $target 'version'
  $ready = (Test-Path (Join-Path $target 'NView.exe')) -and (Test-Path (Join-Path $target 'resources/ffmpeg/ffmpeg.exe')) -and
    (Test-Path $verFile) -and ((Get-Content $verFile -Raw).Trim().TrimStart('v') -eq $ElectronVersion)
  $full = Join-Path $PSScriptRoot 'day-du' # chỉ có trong bản đầy đủ
  if ($ready) {
    # Đã có NView: chỉ thay phần ứng dụng, không tải lại
    Say 50 'Đang cập nhật NView'
    $appNew = Join-Path $work 'app'
    Copy-Item (Join-Path $PSScriptRoot 'app') $appNew -Recurse
    $appDir = Join-Path $target 'resources/app'
    if (Test-Path $appDir) { Remove-Item $appDir -Recurse -Force }
    Move-Item $appNew $appDir
  } elseif (Test-Path $full) {
    Say 30 'Đang chép tệp'
    $new = Join-Path $work 'NView'
    Copy-Item $full $new -Recurse
    Say 80 'Đang cài đặt'
    Copy-Item (Join-Path $PSScriptRoot 'app') (Join-Path $new 'resources/app') -Recurse
    if (Test-Path $target) { Remove-Item $target -Recurse -Force }
    Move-Item $new $target
  } else {
    $new = Join-Path $work 'NView'

    $zip = Join-Path $work 'electron.zip'
    Get-Big $ElectronUrl $zip 151 0 55 'Bước 1/3, tải phần khung ứng dụng'
    Say 56 'Đang giải nén'
    if ((Get-FileHash $zip -Algorithm SHA256).Hash -ne $ElectronHash) { throw 'Tệp tải về bị lỗi. Hãy thử lại.' }
    [IO.Compression.ZipFile]::ExtractToDirectory($zip, $new)
    Remove-Item $zip
    Rename-Item (Join-Path $new 'electron.exe') 'NView.exe'
    Remove-Item (Join-Path $new 'resources/default_app.asar') -ErrorAction SilentlyContinue

    $zip = Join-Path $work 'ffmpeg.zip'
    $ok = $false
    foreach ($n in $FfmpegNames) { try { Get-Big ($FfmpegBase + $n) $zip 89 60 90 'Bước 2/3, tải bộ giải mã ảnh và video'; $ok = $true; break } catch { $last = $_ } }
    if (-not $ok) { throw $last }
    Say 92 'Đang giải nén'
    $un = Join-Path $work 'ffmpeg'
    [IO.Compression.ZipFile]::ExtractToDirectory($zip, $un)
    $ff = Join-Path $new 'resources/ffmpeg'
    New-Item -ItemType Directory $ff | Out-Null
    $root = (Get-ChildItem $un -Directory | Select-Object -First 1).FullName
    Get-ChildItem (Join-Path $root 'bin') -File | Where-Object { $_.Name -ne 'ffplay.exe' } | Move-Item -Destination $ff
    Get-ChildItem $root -Filter 'LICENSE*' | Move-Item -Destination $ff

    Say 97 'Bước 3/3, đang cài đặt'
    Copy-Item (Join-Path $PSScriptRoot 'app') (Join-Path $new 'resources/app') -Recurse
    if (Test-Path $target) { Remove-Item $target -Recurse -Force }
    Move-Item $new $target
  }
} catch {
  if ($StatusFile) { Say 0 $_.Exception.Message } else { Write-Host "`nChưa cài được: $($_.Exception.Message)" -ForegroundColor Red }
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

Say 100 "Đã cài xong NView vào $target"
try { Start-Process $exe } catch { Say 100 "Đã cài xong. Hãy mở NView từ màn hình nền." }
