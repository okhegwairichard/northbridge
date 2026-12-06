param(
  [Parameter(Mandatory = $true)]
  [ValidateSet("backup", "verify")]
  [string]$Action
)

$ErrorActionPreference = "Stop"
$repositoryRoot = Split-Path -Parent $PSScriptRoot
Set-Location $repositoryRoot

& node "scripts\backupMongo.js" $Action
exit $LASTEXITCODE
