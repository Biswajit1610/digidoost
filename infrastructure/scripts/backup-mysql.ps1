param(
  [string]$MysqlHost = "127.0.0.1",
  [int]$MysqlPort = 3307,
  [string]$Database = "digidoost",
  [string]$User = "root",
  [string]$BackupDir = ".\backups"
)

New-Item -ItemType Directory -Force -Path $BackupDir | Out-Null
$timestamp = Get-Date -Format "yyyyMMdd-HHmmss"
$outFile = Join-Path $BackupDir "digidoost-$timestamp.sql"

Write-Host "Creating consistent InnoDB backup -> $outFile"
& "C:\Program Files\MySQL\MySQL Server 8.0\bin\mysqldump.exe" `
  --host=$MysqlHost `
  --port=$MysqlPort `
  --user=$User `
  --single-transaction `
  --routines `
  --triggers `
  --default-character-set=utf8mb4 `
  --result-file=$outFile `
  $Database

Write-Host "Backup complete: $outFile"
