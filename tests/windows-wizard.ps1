$ErrorActionPreference='Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or
    $env:GITHUB_REPOSITORY -ne 'rlasksk030/work-dashboard' -or !$IsWindows) { throw '격리된 Windows 검사 전용입니다.' }
if (Test-Path "$env:ProgramData\WorkDashboard\school-login.json") { throw '기존 학교 설정이 있어 중단합니다.' }
$exe=(Resolve-Path 'wizard-dist/work-dashboard-school-wizard.exe').Path
$hash=(Get-FileHash -LiteralPath $exe -Algorithm SHA256).Hash
Write-Output "WIZARD SHA256 $hash"
Write-Output ('SIGNATURE '+(Get-AuthenticodeSignature -LiteralPath $exe).Status)
$token=$env:GITHUB_TOKEN
$env:GITHUB_TOKEN=$null
function Check-SchoolStart([string]$file,[string]$mode) {
$free=[Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback,0)
$free.Start()
$port=$free.LocalEndpoint.Port
$free.Stop()
$log=Join-Path $env:RUNNER_TEMP 'wd-first-start.log'
$proc=Start-Process -FilePath $file -ArgumentList "--remote-debugging-port=$port","--remote-debugging-address=127.0.0.1","--enable-logging=file","--log-file=$log" -PassThru
$w=$null
try {
  node tests/windows-wizard-screen.cjs $port $mode
  $code=$LASTEXITCODE
  $w=Get-Process | Where-Object { $_.MainWindowHandle -ne 0 -and ($_.Path -like '*\업무 대시보드 설치 마법사.exe' -or $_.Path -eq $file) -and $_.StartTime -ge $proc.StartTime } | Select-Object -First 1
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

}
function Test-Link([string]$stage){
  Write-Output "PROFILE start $stage"
  $run=Start-Process -FilePath '.\node_modules\electron\dist\electron.exe' -ArgumentList 'tests/windows-link.cjs',$stage -NoNewWindow -PassThru
  if(!$run.WaitForExit(150000)){throw "PROFILE timeout $stage"}
  if($run.ExitCode -ne 0){throw "PROFILE failed $stage $($run.ExitCode)"}
  Write-Output "PROFILE end $stage"
}
Check-SchoolStart $exe 'new'
$old=Join-Path $env:RUNNER_TEMP 'work-dashboard-setup-0.1.47.exe'
Invoke-WebRequest 'https://github.com/rlasksk030/work-dashboard/releases/download/v0.1.47/work-dashboard-setup-0.1.47.exe' -OutFile $old
if((Get-FileHash $old -Algorithm SHA256).Hash -ne '15959c7de8b6bc455ff53c2671a09967d97ba667b71a61919073e8c33cbd807d'){throw '기존 정식판 해시 불일치'}
$setup=Start-Process $old -ArgumentList '/S' -PassThru
if(!$setup.WaitForExit(120000) -or $setup.ExitCode -ne 0){throw '이전 버전 설치 실패'}
function Get-OfficialExe {
 $paths=@(Get-ChildItem -LiteralPath (Join-Path $env:LOCALAPPDATA 'Programs') -Recurse -File -Filter '*.exe' |
   Where-Object { $_.Name -in @('업무 대시보드.exe','work-dashboard.exe') -and (Test-Path -LiteralPath (Join-Path $_.DirectoryName 'resources\app.asar')) })
 if($paths.Count -ne 1){throw '정식판 경로 확인 실패'}
 return $paths[0].FullName
}
Test-Link 'prepare'
Check-SchoolStart (Get-OfficialExe) 'official'
$env:GITHUB_TOKEN=$token
try{Test-Link 'update'}finally{$env:GITHUB_TOKEN=$null}
Check-SchoolStart (Get-OfficialExe) 'official'
Check-SchoolStart $exe 'existing'
