$ErrorActionPreference='Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or
    $env:GITHUB_REPOSITORY -ne 'rlasksk030/work-dashboard' -or !$IsWindows) { throw '격리된 Windows 검사 전용입니다.' }
if (Test-Path "$env:ProgramData\WorkDashboard\school-login.json") { throw '기존 학교 설정이 있어 중단합니다.' }
$exe=(Resolve-Path 'wizard-dist/work-dashboard-school-wizard.exe').Path
$hash=(Get-FileHash -LiteralPath $exe -Algorithm SHA256).Hash
Write-Output "WIZARD SHA256 $hash"
Write-Output ('SIGNATURE '+(Get-AuthenticodeSignature -LiteralPath $exe).Status)
$proc=Start-Process -FilePath $exe -ArgumentList '--force-renderer-accessibility' -PassThru
$stop=(Get-Date).AddSeconds(90)
$w=$null
$seen=@{}
try {
  do {
    Start-Sleep -Seconds 2
    if($proc.HasExited){ throw "설치 마법사 시작 직후 종료 $($proc.ExitCode)" }
    # portable은 압축을 푼 뒤 별도 자식 프로세스가 창을 만든다. 일회용 검사기의 새 창만 확인한다.
    foreach($p in (Get-Process | Where-Object { $_.MainWindowHandle -ne 0 -and $_.StartTime -ge $proc.StartTime })) {
      if(!$seen[$p.Id] -or $seen[$p.Id] -ne $p.MainWindowTitle){
        $seen[$p.Id]=$p.MainWindowTitle
        Write-Output "WINDOW $($p.ProcessName) $($p.MainWindowTitle)"
      }
      if($p.MainWindowTitle -eq '학교 자동 설치 · 업무 대시보드' -and $p.Path -like '*\업무 대시보드 설치 마법사.exe'){
        $w=$p
        break
      }
    }
    if($w){break}
  } while((Get-Date) -lt $stop)
  if(!$w){throw '첫 화면에서 학교 자동 설치 항목을 확인하지 못했습니다.'}
  Write-Output 'PASS portable EXE + school wizard first screen'
} finally {
  if($w){[void]$w.CloseMainWindow()}
}
if(!$proc.WaitForExit(30000)){throw '설치 마법사 종료 지연'}
if($proc.ExitCode -ne 0){throw "설치 마법사 종료 코드 $($proc.ExitCode)"}
