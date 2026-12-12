param(
    [ValidateSet('initial','review','done')][string]$Mode,
    [int]$Turn,
    [string]$ProjectRoot = (Split-Path $PSScriptRoot),
    [string]$SoundPath = (Join-Path $PSScriptRoot 'Sound/Everything_Aligned.mp3')
)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName PresentationFramework,PresentationCore
$title=Split-Path $ProjectRoot -Leaf
if ($Mode -eq 'done') {
    try {
        if ($SoundPath -eq 'system') {
            [System.Media.SystemSounds]::Exclamation.Play()
        } else {
            $audioFile=Get-Item -LiteralPath $SoundPath
            $player=New-Object System.Windows.Media.MediaPlayer
            $player.add_MediaFailed({[System.Media.SystemSounds]::Exclamation.Play()})
            $player.Open([uri]$audioFile.FullName)
            $player.Play()
        }
    } catch { [System.Media.SystemSounds]::Exclamation.Play() }
    [void][System.Windows.MessageBox]::Show("작업 $Turn 응답이 끝났습니다.",$title,'OK')
    if($player){$player.Close()}
    return
}

[xml]$layout = @"
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation"
        SizeToContent="WidthAndHeight" WindowStartupLocation="CenterScreen"
        ResizeMode="NoResize" Topmost="True">
  <StackPanel MinWidth="260" Margin="18">
    <Label Name="Prompt" Target="{Binding ElementName=Minutes}" Padding="0,0,0,6"/>
    <TextBox Name="Minutes" Padding="4"/>
    <TextBlock Name="ErrorText" Foreground="DarkRed" Margin="0,4"/>
    <StackPanel Orientation="Horizontal" HorizontalAlignment="Right">
      <Button Name="Confirm" Content="확인" IsDefault="True" MinWidth="65" Margin="0,0,6,0"/>
      <Button Content="취소" IsCancel="True" MinWidth="65"/>
    </StackPanel>
  </StackPanel>
</Window>
"@
$window = [Windows.Markup.XamlReader]::Load((New-Object System.Xml.XmlNodeReader $layout))
$window.Title = $title
$prompt = $window.FindName('Prompt')
$inputBox = $window.FindName('Minutes')
if ($Mode -eq 'review') {
    $window.Title = "$title · 작업 $Turn"
    $prompt.Content = '검토 시간. 단위 -분'
    $inputBox.Text = '1'
} else {
    $prompt.Content = '준비 소요 시간: 단위 -분'
}
$window.Add_ContentRendered({ [void]$inputBox.Focus(); $inputBox.SelectAll() })
$window.FindName('Confirm').Add_Click({
    if ($inputBox.Text.Trim() -match '^[0-9]+(\.[0-9]+)?$') {
        $window.DialogResult = $true
    } else {
        $window.FindName('ErrorText').Text = '0 이상의 숫자를 입력하세요.'
        [void]$inputBox.Focus()
    }
})
if ($window.ShowDialog() -eq $true) { Write-Output $inputBox.Text.Trim() } else { exit 1 }
