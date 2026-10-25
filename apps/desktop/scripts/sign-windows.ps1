# Signs one file for the KeySutra installer (Authenticode, SHA-256, RFC 3161 timestamp).
# Tauri calls it for the app exe and the installer when building with tauri.signing.conf.json:
#   npx tauri build --config src-tauri/tauri.signing.conf.json
# Your certificate, from ONE of (never commit these):
#   $env:WINDOWS_CERT_PFX + $env:WINDOWS_CERT_PASSWORD   a .pfx file (OV / EV exported key)
#   $env:WINDOWS_CERT_THUMBPRINT                        a certificate installed in your store
#                                                       (EV tokens / hardware keys work this way)
#   $env:WINDOWS_SIGN_CMD                               any other signer (Azure Trusted Signing,
#                                                       a cloud HSM): run with the file path appended
param([Parameter(Mandatory = $true)][string]$File)
$ErrorActionPreference = 'Stop'
$timestamp = if ($env:WINDOWS_TIMESTAMP_URL) { $env:WINDOWS_TIMESTAMP_URL } else { 'http://timestamp.digicert.com' }

if ($env:WINDOWS_SIGN_CMD) {
  & cmd /c "$($env:WINDOWS_SIGN_CMD) `"$File`""
  if ($LASTEXITCODE -ne 0) { throw "signing command failed ($LASTEXITCODE)" }
  exit 0
}

# signtool comes with the Windows SDK (installed with the Visual Studio C++ Build Tools)
$signtool = Get-ChildItem "${env:ProgramFiles(x86)}\Windows Kits\10\bin\*\x64\signtool.exe" -ErrorAction SilentlyContinue | Sort-Object FullName -Descending | Select-Object -First 1
if (-not $signtool) { throw 'signtool.exe not found: install the Windows 10/11 SDK (Visual Studio Installer -> Individual components)' }

$common = @('sign', '/fd', 'sha256', '/tr', $timestamp, '/td', 'sha256', '/d', 'KeySutra')
if ($env:WINDOWS_CERT_PFX) {
  if (-not (Test-Path $env:WINDOWS_CERT_PFX)) { throw "certificate not found: $($env:WINDOWS_CERT_PFX)" }
  & $signtool.FullName @common /f $env:WINDOWS_CERT_PFX /p $env:WINDOWS_CERT_PASSWORD $File
} elseif ($env:WINDOWS_CERT_THUMBPRINT) {
  & $signtool.FullName @common /sha1 $env:WINDOWS_CERT_THUMBPRINT $File
} else {
  throw 'No certificate: set WINDOWS_CERT_PFX + WINDOWS_CERT_PASSWORD, or WINDOWS_CERT_THUMBPRINT, or WINDOWS_SIGN_CMD'
}
if ($LASTEXITCODE -ne 0) { throw "signtool failed ($LASTEXITCODE)" }
& $signtool.FullName verify /pa /q $File
if ($LASTEXITCODE -ne 0) { throw "the signature does not verify" }
