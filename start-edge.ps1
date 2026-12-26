param(
  [int]$Port = 9222,
  [string]$BrowserPath = '',
  [string]$StartUrl = 'https://weiban.mycourse.cn/#@command:course?projectId=b1db400c-29cb-46e6-9161-97ea28673f5c&projectType=special'
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

function Find-Browser {
  param([string]$Preferred)

  if ($Preferred -and (Test-Path -LiteralPath $Preferred)) { return $Preferred }
  if ($env:WEIBAN_BROWSER -and (Test-Path -LiteralPath $env:WEIBAN_BROWSER)) { return $env:WEIBAN_BROWSER }

  $candidates = @(
    'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe',
    'C:\Program Files\Microsoft\Edge\Application\msedge.exe',
    'C:\Program Files\Google\Chrome\Application\chrome.exe',
    'C:\Program Files (x86)\Google\Chrome\Application\chrome.exe'
  )
  foreach ($p in $candidates) {
    if (Test-Path -LiteralPath $p) { return $p }
  }
  throw '没有找到 Edge 或 Chrome，请用 -BrowserPath 指定浏览器可执行文件路径。'
}

function Test-DebugPort {
  param([int]$P)
  try {
    $resp = Invoke-RestMethod -Uri "http://127.0.0.1:$P/json/version" -TimeoutSec 2
    return $resp
  } catch {
    return $null
  }
}

$browser = Find-Browser -Preferred $BrowserPath
$profileDir = Join-Path $PSScriptRoot '.weiban-profile'
New-Item -ItemType Directory -Force -Path $profileDir | Out-Null

$existing = Test-DebugPort -P $Port
if ($existing) {
  Write-Host "调试浏览器已经在运行：http://127.0.0.1:$Port" -ForegroundColor Green
  Write-Host "请在已打开的浏览器窗口中登录，并确认课程列表页面已加载。" -ForegroundColor Yellow
  Write-Host "然后运行：npm start"
  exit 0
}

$argLine = @(
  "--remote-debugging-port=$Port",
  '--remote-allow-origins=*',
  "`"--user-data-dir=$profileDir`"",
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-session-crashed-bubble',
  '--hide-crash-restore-bubble',
  '--disable-background-mode',
  '--disable-features=msEdgeFirstRunExperience',
  '--lang=zh-CN',
  '--start-maximized',
  '--new-window',
  "`"$StartUrl`""
) -join ' '

Write-Host "启动浏览器：$browser" -ForegroundColor Cyan
Write-Host "独立配置目录：$profileDir" -ForegroundColor DarkGray
Write-Host "调试端口：$Port" -ForegroundColor DarkGray
Start-Process -FilePath $browser -ArgumentList $argLine

$version = $null
for ($i = 0; $i -lt 60; $i++) {
  Start-Sleep -Milliseconds 500
  $version = Test-DebugPort -P $Port
  if ($version) { break }
}

if (-not $version) {
  Write-Host '调试端口没有启动。请确认浏览器没有被安全软件拦截，或改用 -Port 9223 再试。' -ForegroundColor Red
  exit 1
}

Write-Host "浏览器已启动：$($version.Browser)" -ForegroundColor Green
Write-Host ''
Write-Host '接下来：' -ForegroundColor Cyan
Write-Host '  1. 在弹出的浏览器里手动登录，并完成登录验证码/拼图。'
Write-Host '  2. 确认能看到安全微伴的课程列表。'
Write-Host '  3. 新开一个终端执行：npm start'
Write-Host ''
Write-Host '注意：本窗口/浏览器请保持在前台，不要最小化。' -ForegroundColor Yellow
