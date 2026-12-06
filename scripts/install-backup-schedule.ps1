$ErrorActionPreference = "Stop"
$repositoryRoot = Split-Path -Parent $PSScriptRoot
$envFile = Join-Path $repositoryRoot ".env"

if (-not (Test-Path $envFile)) {
  throw "Create .env and configure MONGODB_URI before installing backup tasks."
}
if (-not (Select-String -Path $envFile -Pattern '^\s*MONGODB_URI\s*=\s*.+\S' -Quiet)) {
  throw "MONGODB_URI is not configured in .env."
}
foreach ($tool in @("mongodump", "mongorestore")) {
  if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) {
    throw "$tool is missing from PATH. Install MongoDB Database Tools before scheduling backups."
  }
}

$keyLine = Get-Content $envFile | Where-Object { $_ -match '^\s*BACKUP_ENCRYPTION_KEY\s*=' } | Select-Object -Last 1
if ($keyLine) {
  if ($keyLine -notmatch '^\s*BACKUP_ENCRYPTION_KEY\s*=\s*[a-fA-F0-9]{64}\s*$') {
    throw "BACKUP_ENCRYPTION_KEY in .env must contain exactly 64 hexadecimal characters."
  }
} else {
  $key = & node -p "require('node:crypto').randomBytes(32).toString('hex')"
  if ($LASTEXITCODE -ne 0 -or $key -notmatch '^[a-fA-F0-9]{64}$') {
    throw "Could not generate the local backup encryption key."
  }
  Add-Content -Path $envFile -Value "`nBACKUP_ENCRYPTION_KEY=$key"
  Remove-Variable key
}

$powershellPath = Join-Path $env:SystemRoot "System32\WindowsPowerShell\v1.0\powershell.exe"
$runnerPath = Join-Path $repositoryRoot "scripts\run-backup.ps1"
$backupCommand = '\"{0}\" -NoProfile -ExecutionPolicy Bypass -File \"{1}\" backup' -f $powershellPath, $runnerPath
$verifyCommand = '\"{0}\" -NoProfile -ExecutionPolicy Bypass -File \"{1}\" verify' -f $powershellPath, $runnerPath

& schtasks.exe /Create /TN "Northbridge MongoDB Backup" /TR $backupCommand /SC WEEKLY /D SUN /ST 02:15 /F /IT
if ($LASTEXITCODE -ne 0) {
  throw "Could not create the weekly backup task. Check Windows Task Scheduler permissions."
}

& schtasks.exe /Create /TN "Northbridge MongoDB Restore Verification" /TR $verifyCommand /SC MONTHLY /D 1 /ST 03:15 /F /IT
if ($LASTEXITCODE -ne 0) {
  throw "Could not create the monthly restore verification task. Check Windows Task Scheduler permissions."
}

Write-Output "Installed weekly encrypted backups and monthly isolated restore verification for the current Windows user."
Write-Output "Tasks run only while this user is signed in. Review Task Scheduler history and the backup log after each run."
