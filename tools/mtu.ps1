<#
.SYNOPSIS
  检查并修正「线路悄悄丢大包」的问题（Path MTU 黑洞）。

.DESCRIPTION
  症状：某个国外网站在浏览器里一直转圈打不开，换个网络或走代理又正常；
  扩展里对应的平台一直显示「网络或网站暂时有问题」。
  原因：线路中间有一段能过的包比电脑以为的小，超出的包被直接丢掉，也不回通知。
  浏览器建立加密连接时发的第一个包正好很大，于是连接卡死。
  办法：把网卡的 MTU 调小，让电脑不再发线路过不去的包。

  .\mtu.ps1              只检查，不改任何东西
  .\mtu.ps1 set          把正在用的网卡改成建议值（要管理员终端）
  .\mtu.ps1 set 1400     改成指定的值
  .\mtu.ps1 restore      改回原来的值（要管理员终端）
#>
param(
  [ValidateSet('check', 'set', 'restore')] [string]$Action = 'check',
  [int]$Mtu = 0,
  # 用来探测的地址：一个国内的，两个国外的。要能回应 ping。
  [string[]]$Targets = @('223.5.5.5', '8.8.8.8', '9.9.9.9')
)

$ErrorActionPreference = 'Stop'
$Backup = Join-Path $env:LOCALAPPDATA 'Litchi\mtu-backup.json'
$Lowest = 1280   # IPv6 要求的下限，再小有的程序会出问题

function Get-Adapters {
  Get-NetAdapter -Physical | Where-Object Status -eq 'Up' | ForEach-Object {
    $ip = Get-NetIPInterface -InterfaceIndex $_.ifIndex -AddressFamily IPv4 -ErrorAction SilentlyContinue
    if ($ip) { [pscustomobject]@{ Name = $_.Name; Mtu = [int]$ip.NlMtu } }
  }
}

# 发一个不许分片的包，$Size 是整个 IP 包的字节数。返回 Success、PacketTooBig、TimedOut 等。
function Test-Size([string]$Target, [int]$Size) {
  $ping = New-Object System.Net.NetworkInformation.Ping
  $options = New-Object System.Net.NetworkInformation.PingOptions 64, $true
  $data = New-Object byte[] ($Size - 28)
  $status = 'TimedOut'
  foreach ($try in 1..2) {
    try { $status = [string]$ping.Send($Target, 1500, $data, $options).Status } catch { $status = 'Error' }
    if ($status -ne 'TimedOut') { break }
  }
  $ping.Dispose()
  $status
}

# 到 $Target 一路上不分片能通过的最大包。
function Find-PathMtu([string]$Target, [int]$Ceiling) {
  if ((Test-Size $Target 100) -ne 'Success') { return [pscustomobject]@{ Target = $Target; Mtu = 0; Above = 'no-reply' } }
  if ((Test-Size $Target $Ceiling) -eq 'Success') { return [pscustomobject]@{ Target = $Target; Mtu = $Ceiling; Above = 'none' } }
  $low = 576; $high = $Ceiling          # $low 能过，$high 不能过
  while ($high - $low -gt 1) {
    $middle = [int](($low + $high) / 2)
    if ((Test-Size $Target $middle) -eq 'Success') { $low = $middle } else { $high = $middle }
  }
  $above = if ((Test-Size $Target $high) -eq 'PacketTooBig') { 'told' } else { 'silent' }
  [pscustomobject]@{ Target = $Target; Mtu = $low; Above = $above }
}

function Test-Admin {
  ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

function Set-Mtu([string]$Name, [int]$Value) {
  $out = netsh interface ipv4 set subinterface "$Name" "mtu=$Value" store=persistent 2>&1
  if ($LASTEXITCODE -ne 0) { throw "netsh 没改成：$out" }
}

# 检查一遍，返回建议值；不需要改时返回 0。
function Invoke-Check {
  $adapters = @(Get-Adapters)
  if (-not $adapters) { throw '没找到正在使用的网卡。' }
  Write-Host '正在使用的网卡：'
  $adapters | ForEach-Object { Write-Host ("  {0}  MTU {1}" -f $_.Name, $_.Mtu) }
  $ceiling = ($adapters | Measure-Object Mtu -Minimum).Minimum
  Write-Host ''
  Write-Host "探测线路上能通过的最大包（上限是网卡现在的 $ceiling）："
  $results = foreach ($target in $Targets) {
    $r = Find-PathMtu $target $ceiling
    $note = switch ($r.Above) {
      'no-reply' { '不回应 ping，测不了' }
      'none'     { "$ceiling 字节的包能通过" }
      'told'     { "最大 $($r.Mtu) 字节；更大的包会被退回并通知，系统能自动适应" }
      'silent'   { "最大 $($r.Mtu) 字节；更大的包被悄悄丢掉，没有通知  <-- 问题在这" }
    }
    Write-Host ("  {0,-16} {1}" -f $target, $note)
    $r
  }
  $measured = @($results | Where-Object { $_.Mtu -gt 0 })
  Write-Host ''
  if (-not $measured) { Write-Host '探测地址都不回应，没法判断。可以用 -Targets 换几个地址。'; return 0 }
  $narrowest = ($measured | Measure-Object Mtu -Minimum).Minimum
  $silent = @($results | Where-Object Above -eq 'silent')
  if ($narrowest -ge $ceiling) {
    if ($ceiling -lt 1500) { Write-Host "结论：网卡已经设成 $ceiling，发出去的包都能通过。不用再改。" }
    else { Write-Host '结论：线路没有问题，不用改。' }
    return 0
  }
  # 留 40 字节以上的余量（以后再套一层代理或 VPN 也不会超），取整到 20
  $suggest = [Math]::Max($Lowest, [int]([Math]::Floor(($narrowest - 40) / 20) * 20))
  if ($silent) { Write-Host "结论：线路最窄处只能过 $narrowest 字节，而且超出的包没有通知。建议把 MTU 改成 $suggest。" }
  else { Write-Host "结论：线路最窄处是 $narrowest 字节，但系统收得到通知，一般不会出问题。想保险可以改成 $suggest。" }
  Write-Host '        在管理员终端里运行：  .\mtu.ps1 set'
  return $suggest
}

switch ($Action) {
  'check' { [void](Invoke-Check) }

  'set' {
    if ($Mtu -eq 0) {
      $Mtu = Invoke-Check
      if ($Mtu -eq 0) { return }
      Write-Host ''
    }
    if ($Mtu -lt $Lowest -or $Mtu -gt 1500) { throw "MTU 要在 $Lowest 到 1500 之间。" }
    if (-not (Test-Admin)) { throw '改网卡设置要管理员权限：右键点「开始」，选「终端(管理员)」，在那里再运行一次。' }
    $adapters = @(Get-Adapters)
    # 只在第一次改的时候记下原值，免得改两次以后把「原值」也盖掉
    if (-not (Test-Path $Backup)) {
      New-Item -ItemType Directory -Force -Path (Split-Path $Backup) | Out-Null
      ConvertTo-Json @($adapters) | Set-Content -Path $Backup -Encoding UTF8
    }
    foreach ($adapter in $adapters) {
      Set-Mtu $adapter.Name $Mtu
      Write-Host ("{0}：MTU {1} -> {2}" -f $adapter.Name, $adapter.Mtu, $Mtu)
    }
    Write-Host '已生效，不用重启。想改回去：  .\mtu.ps1 restore'
  }

  'restore' {
    if (-not (Test-Admin)) { throw '改网卡设置要管理员权限：右键点「开始」，选「终端(管理员)」，在那里再运行一次。' }
    $saved = @{}
    if (Test-Path $Backup) { @(Get-Content -Raw -Path $Backup | ConvertFrom-Json) | ForEach-Object { $saved[$_.Name] = [int]$_.Mtu } }
    foreach ($adapter in @(Get-Adapters)) {
      $value = if ($saved.ContainsKey($adapter.Name)) { $saved[$adapter.Name] } else { 1500 }
      Set-Mtu $adapter.Name $value
      Write-Host ("{0}：MTU {1} -> {2}" -f $adapter.Name, $adapter.Mtu, $value)
    }
    if (Test-Path $Backup) { Remove-Item -Path $Backup }
    Write-Host '已恢复。'
  }
}
