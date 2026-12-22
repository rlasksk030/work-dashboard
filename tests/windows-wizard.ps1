$ErrorActionPreference='Stop'
$exe=(Resolve-Path 'wizard-dist/work-dashboard-school-wizard.exe').Path
$hash=(Get-FileHash -LiteralPath $exe -Algorithm SHA256).Hash
Write-Output "WIZARD SHA256 $hash"
Write-Output ('SIGNATURE '+(Get-AuthenticodeSignature -LiteralPath $exe).Status)
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
$proc=Start-Process -FilePath $exe -ArgumentList '--force-renderer-accessibility' -PassThru
$stop=(Get-Date).AddSeconds(115)
$w=$null
$found=$false
try {
  do {
    Start-Sleep -Seconds 2
    if($proc.HasExited){ throw '설치 마법사 시작 직후 종료' }
    $w=Get-Process | Where-Object {
      $_.MainWindowHandle -ne 0 -and $_.ProcessName -eq '업무 대시보드 설치 마법사'
    } | Select-Object -First 1
    if(!$w){continue}
    $root=[System.Windows.Automation.AutomationElement]::FromHandle($w.MainWindowHandle)
    $all=$root.FindAll([System.Windows.Automation.TreeScope]::Descendants,[System.Windows.Automation.Condition]::TrueCondition)
    foreach($x in $all){
      if($x.Current.Name -like '*학교 자동 설치*' -and $x.Current.IsEnabled){$found=$true;break}
    }
    if($found){break}
  } while((Get-Date) -lt $stop)
  if(!$found){throw '첫 화면에서 학교 자동 설치 항목을 확인하지 못했습니다.'}
  Write-Output 'PASS portable EXE + school wizard first screen'
} finally {
  if($w){[void]$w.CloseMainWindow()}
}
if(!$proc.WaitForExit(30000)){throw '설치 마법사 종료 지연'}
