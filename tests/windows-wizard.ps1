$ErrorActionPreference='Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or
    $env:GITHUB_REPOSITORY -ne 'rlasksk030/work-dashboard' -or !$IsWindows) { throw '격리된 Windows 검사 전용입니다.' }
if (Test-Path "$env:ProgramData\WorkDashboard\school-login.json") { throw '기존 학교 설정이 있어 중단합니다.' }
$exe=(Resolve-Path 'wizard-dist/work-dashboard-school-wizard.exe').Path
$hash=(Get-FileHash -LiteralPath $exe -Algorithm SHA256).Hash
Write-Output "WIZARD SHA256 $hash"
Write-Output ('SIGNATURE '+(Get-AuthenticodeSignature -LiteralPath $exe).Status)
$free=[Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback,0)
$free.Start()
$port=$free.LocalEndpoint.Port
$free.Stop()
$log=Join-Path $env:RUNNER_TEMP 'wd-first-start.log'
$proc=Start-Process -FilePath $exe -ArgumentList "--remote-debugging-port=$port","--remote-debugging-address=127.0.0.1","--enable-logging=file","--log-file=$log" -PassThru
$w=$null
try {
  node tests/windows-wizard-screen.cjs $port
  $code=$LASTEXITCODE
  $w=Get-Process | Where-Object { $_.MainWindowHandle -ne 0 -and $_.Path -like '*\업무 대시보드 설치 마법사.exe' -and $_.StartTime -ge $proc.StartTime } | Select-Object -First 1
  if($code -ne 0){
    if(Test-Path -LiteralPath $log){Get-Content -LiteralPath $log | Select-String -Pattern 'CONSOLE|Failed to load|Unable to load|preload'|Select-Object -Last 10}
    throw '자동 설치 시작 화면이나 2단계 인증 안내를 확인하지 못했습니다.'
  }
  if(!$w){throw '설치 마법사 창을 확인하지 못했습니다.'}
} finally {
  if($w){[void]$w.CloseMainWindow()}
}
if(!$proc.WaitForExit(30000)){throw '설치 마법사 종료 지연'}
if($proc.ExitCode -ne 0){throw "설치 마법사 종료 코드 $($proc.ExitCode)"}
