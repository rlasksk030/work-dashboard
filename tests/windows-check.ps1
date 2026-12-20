# GitHub의 일회용 Windows 시험기에서만 실행한다. 교직원 PC에서는 실행하지 않는다.
param([switch]$Published)
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or
    $env:GITHUB_REPOSITORY -ne 'rlasksk030/work-dashboard' -or !$IsWindows) { throw '격리된 Windows 검사 전용입니다.' }
if (Test-Path "$env:ProgramData\WorkDashboard\school-login.json") { throw '학교 설정이 있는 환경에서 중단합니다.' }
function Wait-DashboardCondition([scriptblock]$Check, [int]$Seconds, [string]$Label) {
  $until = [DateTime]::UtcNow.AddSeconds($Seconds)
  do {
    $result = & $Check
    if ($result) { return $result }
    Start-Sleep -Milliseconds 750
  } while ([DateTime]::UtcNow -lt $until)
  throw "기다린 시간 초과 $Label"
}
function Get-DashboardWindow {
  Get-Process -Name $script:processName -ErrorAction SilentlyContinue |
    Where-Object { $_.MainWindowHandle -ne 0 -and $_.Path -eq $script:exe } | Select-Object -First 1
}
function Get-DashboardVersion {
  if (Test-Path -LiteralPath $script:exe) { return (Get-Item -LiteralPath $script:exe).VersionInfo.ProductVersion -replace '^(\d+\.\d+\.\d+)\.0 }
}
if ($Published) {
  $version='0.1.14'
  $asset="work-dashboard-setup-$version.exe"
  $setup=Join-Path $env:RUNNER_TEMP $asset
  Invoke-WebRequest "https://github.com/rlasksk030/work-dashboard/releases/download/v$version/$asset" -OutFile $setup
  if ((Get-FileHash $setup -Algorithm SHA256).Hash -ne '0e92be43ee5acbac46b6d451f4dbf08490f761b85862288ee02fcff7ab6d9236') {throw '설치 파일 검증 실패'}
  $latest=(Invoke-RestMethod 'https://api.github.com/repos/rlasksk030/work-dashboard/releases/latest').tag_name.TrimStart('v')
  if ([version]$latest -le [version]$version) {throw '새 공개 버전 없음'}
} else {
  $version=(Get-Content package.json -Raw | ConvertFrom-Json).version
  $setup=(Resolve-Path "dist/work-dashboard-setup-$version.exe").Path
}
$proc=Start-Process -FilePath $setup -ArgumentList '/S' -PassThru -Wait
if ($proc.ExitCode -ne 0) {throw "설치 실패 $($proc.ExitCode)"}
$shortcut=Join-Path ([Environment]::GetFolderPath('Programs')) '업무 대시보드.lnk'
if (!(Test-Path $shortcut)) {throw '시작 메뉴 바로가기 없음'}
$programs=Join-Path $env:LOCALAPPDATA 'Programs'
# 비한국어 Windows에서 바로가기 COM이 반환하는 짧은 이름 대신 설치 폴더와 제품 버전을 대조한다.
$found=@(Get-ChildItem -LiteralPath $programs -File -Recurse -Filter '*.exe' |
  Where-Object { $_.Name -in @('업무 대시보드.exe','work-dashboard.exe') -and
    (Test-Path -LiteralPath (Join-Path $_.DirectoryName 'resources\app.asar')) })
if ($found.Count -ne 1) {
  Get-ChildItem -LiteralPath $programs -File -Filter '*.exe' -Depth 1 | Select-Object Name
  throw "앱 실행 파일 수 불일치 $($found.Count)"
}
$exe=$found[0].FullName
$processName=$found[0].BaseName
Write-Output "EXECUTABLE $processName"
if ((Get-DashboardVersion) -ne $version) {throw "설치 버전 불일치 $(Get-DashboardVersion)"}
Write-Output "INSTALL $version PASS | Authenticode $((Get-AuthenticodeSignature $exe).Status)"
Start-Process -FilePath $exe
$window=Wait-DashboardCondition { Get-DashboardWindow } 40 '프로그램 시작'
Write-Output "START $version PASS"
if ($Published) {
  Add-Type -AssemblyName UIAutomationClient
  Add-Type -AssemblyName UIAutomationTypes
  $button=Wait-DashboardCondition {
    $condition=[System.Windows.Automation.PropertyCondition]::new([System.Windows.Automation.AutomationElement]::ProcessIdProperty,[int]$window.Id)
    $wins=[System.Windows.Automation.AutomationElement]::RootElement.FindAll([System.Windows.Automation.TreeScope]::Children,$condition)
    foreach ($win in $wins) {
      if ($win.Current.Name -ne '업무 대시보드 업데이트') {continue}
      $match=[System.Windows.Automation.PropertyCondition]::new([System.Windows.Automation.AutomationElement]::NameProperty,'지금 업데이트')
      $action=$win.FindFirst([System.Windows.Automation.TreeScope]::Descendants,$match)
      if ($action) {return $action}
    }
  } 60 '업데이트 안내'
  $button.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke()
  $running=Wait-DashboardCondition {
    $new=Get-DashboardWindow
    if ($new -and $new.Id -ne $window.Id -and (Get-DashboardVersion) -eq $latest) {return $new}
  } 180 '자동 업데이트 후 재시작'
  $window=$running
  Write-Output "UPDATE $version -> $latest RESTART PASS"
} else {
  Start-Sleep -Seconds 6
  if ($window.HasExited) {throw '시작 직후 종료'}
  & .\node_modules\.bin\electron.cmd tests/windows-notice.cjs
  if ($LASTEXITCODE -ne 0) {throw '알림 호출 실패'}
}
if (!$window.CloseMainWindow() -or !$window.WaitForExit(20000)) {throw '프로그램 종료 실패'}
Write-Output 'CLOSE PASS'
, '$1' }
}
if ($Published) {
  $version='0.1.14'
  $asset="work-dashboard-setup-$version.exe"
  $setup=Join-Path $env:RUNNER_TEMP $asset
  Invoke-WebRequest "https://github.com/rlasksk030/work-dashboard/releases/download/v$version/$asset" -OutFile $setup
  if ((Get-FileHash $setup -Algorithm SHA256).Hash -ne '0e92be43ee5acbac46b6d451f4dbf08490f761b85862288ee02fcff7ab6d9236') {throw '설치 파일 검증 실패'}
  $latest=(Invoke-RestMethod 'https://api.github.com/repos/rlasksk030/work-dashboard/releases/latest').tag_name.TrimStart('v')
  if ([version]$latest -le [version]$version) {throw '새 공개 버전 없음'}
} else {
  $version=(Get-Content package.json -Raw | ConvertFrom-Json).version
  $setup=(Resolve-Path "dist/work-dashboard-setup-$version.exe").Path
}
$proc=Start-Process -FilePath $setup -ArgumentList '/S' -PassThru -Wait
if ($proc.ExitCode -ne 0) {throw "설치 실패 $($proc.ExitCode)"}
$shortcut=Join-Path ([Environment]::GetFolderPath('Programs')) '업무 대시보드.lnk'
if (!(Test-Path $shortcut)) {throw '시작 메뉴 바로가기 없음'}
$programs=Join-Path $env:LOCALAPPDATA 'Programs'
# 비한국어 Windows에서 바로가기 COM이 반환하는 짧은 이름 대신 설치 폴더와 제품 버전을 대조한다.
$found=@(Get-ChildItem -LiteralPath $programs -File -Recurse -Filter '*.exe' |
  Where-Object { $_.Name -in @('업무 대시보드.exe','work-dashboard.exe') -and
    (Test-Path -LiteralPath (Join-Path $_.DirectoryName 'resources\app.asar')) })
if ($found.Count -ne 1) {
  Get-ChildItem -LiteralPath $programs -File -Filter '*.exe' -Depth 1 | Select-Object Name
  throw "앱 실행 파일 수 불일치 $($found.Count)"
}
$exe=$found[0].FullName
$processName=$found[0].BaseName
Write-Output "EXECUTABLE $processName"
if ((Get-DashboardVersion) -ne $version) {throw "설치 버전 불일치 $(Get-DashboardVersion)"}
Write-Output "INSTALL $version PASS | Authenticode $((Get-AuthenticodeSignature $exe).Status)"
Start-Process -FilePath $exe
$window=Wait-DashboardCondition { Get-DashboardWindow } 40 '프로그램 시작'
Write-Output "START $version PASS"
if ($Published) {
  Add-Type -AssemblyName UIAutomationClient
  Add-Type -AssemblyName UIAutomationTypes
  $button=Wait-DashboardCondition {
    $condition=[System.Windows.Automation.PropertyCondition]::new([System.Windows.Automation.AutomationElement]::ProcessIdProperty,[int]$window.Id)
    $wins=[System.Windows.Automation.AutomationElement]::RootElement.FindAll([System.Windows.Automation.TreeScope]::Children,$condition)
    foreach ($win in $wins) {
      if ($win.Current.Name -ne '업무 대시보드 업데이트') {continue}
      $match=[System.Windows.Automation.PropertyCondition]::new([System.Windows.Automation.AutomationElement]::NameProperty,'지금 업데이트')
      $action=$win.FindFirst([System.Windows.Automation.TreeScope]::Descendants,$match)
      if ($action) {return $action}
    }
  } 60 '업데이트 안내'
  $button.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke()
  $running=Wait-DashboardCondition {
    $new=Get-DashboardWindow
    if ($new -and $new.Id -ne $window.Id -and (Get-DashboardVersion) -eq $latest) {return $new}
  } 180 '자동 업데이트 후 재시작'
  $window=$running
  Write-Output "UPDATE $version -> $latest RESTART PASS"
} else {
  Start-Sleep -Seconds 6
  if ($window.HasExited) {throw '시작 직후 종료'}
  & .\node_modules\.bin\electron.cmd tests/windows-notice.cjs
  if ($LASTEXITCODE -ne 0) {throw '알림 호출 실패'}
}
if (!$window.CloseMainWindow() -or !$window.WaitForExit(20000)) {throw '프로그램 종료 실패'}
Write-Output 'CLOSE PASS'
