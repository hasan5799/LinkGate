# LinkGate LAN Cable Auto-Monitor Agent (Windows PowerShell)
# Automatically detects this PC's Ethernet MAC, IP, and live Download/Upload bandwidth
# and reports to your LinkGate VPS every 15 seconds (no need to enable Captive Portal on Happy Family).

param(
  [string]$ServerUrl = "https://linkgate.hexerit.com",
  [string]$Secret = "linkgate-rad-2026",
  [int]$IntervalSeconds = 15
)

Write-Host "LinkGate LAN Agent started -> $ServerUrl (every ${IntervalSeconds}s)" -ForegroundColor Cyan

$prevRx = $null
$prevTx = $null
$prevTime = $null

while ($true) {
  try {
    $adapter = Get-NetAdapter | Where-Object { $_.Status -eq 'Up' -and ($_.PhysicalMediaType -like '*802.3*' -or $_.Name -like '*Ethernet*') } | Select-Object -First 1
    if (-not $adapter) {
      $adapter = Get-NetAdapter | Where-Object { $_.Status -eq 'Up' -and $_.Virtual -eq $false } | Select-Object -First 1
    }

    if ($adapter) {
      $stats = Get-NetAdapterStatistics -Name $adapter.Name
      $ipObj = Get-NetIPAddress -InterfaceIndex $adapter.ifIndex -AddressFamily IPv4 -ErrorAction SilentlyContinue | Select-Object -First 1
      $mac = ($adapter.MacAddress -replace '-', ':').ToUpper()
      $ip = if ($ipObj) { $ipObj.IPAddress } else { "LAN" }
      $rx = [int64]$stats.ReceivedBytes
      $tx = [int64]$stats.SentBytes
      $now = Get-Date

      $downBps = 0
      $upBps = 0
      if ($null -ne $prevRx -and $null -ne $prevTime) {
        $elapsed = [Math]::Max(1, ($now - $prevTime).TotalSeconds)
        $downBps = [int64][Math]::Max(0, (($rx - $prevRx) * 8) / $elapsed)
        $upBps = [int64][Math]::Max(0, (($tx - $prevTx) * 8) / $elapsed)
      }
      $prevRx = $rx
      $prevTx = $tx
      $prevTime = $now

      $body = @{
        secret   = $Secret
        hostname = $env:COMPUTERNAME
        mac      = $mac
        ip       = $ip
        bytesOut = $rx
        bytesIn  = $tx
        downBps  = $downBps
        upBps    = $upBps
      } | ConvertTo-Json -Compress

      Invoke-RestMethod -Uri "$ServerUrl/api/agent/lan-report" -Method Post -ContentType "application/json" -Body $body -TimeoutSec 8 | Out-Null
      $mbps = [Math]::Round($downBps / 1000000, 2)
      Write-Host "[$(Get-Date -Format 'HH:mm:ss')] Reported $mac ($ip) | Down: ${mbps} Mbps" -ForegroundColor Green
    }
  } catch {
    Write-Host "[$(Get-Date -Format 'HH:mm:ss')] Report failed: $($_.Exception.Message)" -ForegroundColor Yellow
  }
  Start-Sleep -Seconds $IntervalSeconds
}
