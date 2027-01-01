# Gỡ NView. Không đụng tới ảnh và video của người dùng.
$ErrorActionPreference = 'SilentlyContinue'
Add-Type -AssemblyName System.Windows.Forms
$text = "Gỡ NView khỏi máy này?`n`nẢnh, video và các tệp bạn đã tải về vẫn được giữ nguyên."
if ([Windows.Forms.MessageBox]::Show($text, 'Gỡ NView', 'YesNo', 'Question') -ne 'Yes') { exit }
$target = Join-Path $env:LOCALAPPDATA 'Programs\NView'
Set-Location $env:TEMP
Get-Process NView | Where-Object { $_.Path -like "$target\*" } | Stop-Process -Force
Start-Sleep 2
foreach ($d in [Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('Programs')) { Remove-Item (Join-Path $d 'NView.lnk') -Force }
Remove-Item 'HKCU:\Software\Classes\Applications\NView.exe' -Recurse -Force
# Bỏ menu chuột phải và phần đăng ký ứng dụng mặc định
$reg = Join-Path $env:APPDATA 'NView\go-dang-ky.reg'
if (Test-Path $reg) { Start-Process reg.exe -ArgumentList 'import', ('"' + $reg + '"') -WindowStyle Hidden -Wait }
Remove-Item $target -Recurse -Force
Remove-Item (Join-Path $env:APPDATA 'NView') -Recurse -Force
if (Test-Path (Join-Path $target 'NView.exe')) {
  [void][Windows.Forms.MessageBox]::Show('Chưa gỡ hết vì NView còn đang chạy. Hãy đóng NView rồi gỡ lại.', 'Gỡ NView')
} else {
  Remove-Item 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\NView' -Recurse -Force
  [void][Windows.Forms.MessageBox]::Show('Đã gỡ NView.', 'Gỡ NView')
}
