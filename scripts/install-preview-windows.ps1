param(
    [Parameter(Mandatory)][ValidateSet('ChooseFolder', 'SaveConfig')][string]$Action,
    [Parameter(Mandatory)][string]$Path
)

$ErrorActionPreference = 'Stop'
$Path = [IO.Path]::GetFullPath($Path)
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;

public static class InstallPreviewWindows {
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern IntPtr FindWindow(string className, string windowName);

    [DllImport("user32.dll")]
    public static extern IntPtr GetForegroundWindow();

    [DllImport("user32.dll")]
    public static extern bool SetForegroundWindow(IntPtr window);

    [DllImport("user32.dll")]
    public static extern IntPtr GetDlgItem(IntPtr dialog, int controlId);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern bool PostMessage(IntPtr window, uint message, IntPtr wParam, IntPtr lParam);
}
'@

function Wait-ForResult([scriptblock]$Find, [string]$ErrorText) {
    $timer = [Diagnostics.Stopwatch]::StartNew()
    do {
        $result = & $Find
        if ($result) { return $result }
        Start-Sleep -Milliseconds 200
    } while ($timer.Elapsed.TotalSeconds -lt 18)
    throw $ErrorText
}

Add-Type -AssemblyName System.Windows.Forms
$shell = New-Object -ComObject WScript.Shell

if ($Action -eq 'ChooseFolder') {
    if (!(Test-Path -LiteralPath (Join-Path $Path 'manifest.json') -PathType Leaf)) {
        throw 'The extension folder must contain manifest.json.'
    }

    Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
    $handle = Wait-ForResult {
        $window = [InstallPreviewWindows]::FindWindow('#32770', 'Select the extension directory.')
        if ($window -ne [IntPtr]::Zero) { $window }
    } 'Chrome did not open its native extension folder chooser.'
    $dialog = [Windows.Automation.AutomationElement]::FromHandle($handle)
    $findSelect = [Windows.Automation.AndCondition]::new(
        [Windows.Automation.PropertyCondition]::new(
            [Windows.Automation.AutomationElement]::ControlTypeProperty, [Windows.Automation.ControlType]::Button
        ),
        [Windows.Automation.OrCondition]::new(
            [Windows.Automation.PropertyCondition]::new(
                [Windows.Automation.AutomationElement]::NameProperty, 'Select Folder'
            ),
            [Windows.Automation.PropertyCondition]::new(
                [Windows.Automation.AutomationElement]::AutomationIdProperty, '1'
            )
        )
    )
    $null = Wait-ForResult {
        [void][InstallPreviewWindows]::SetForegroundWindow($handle)
        [InstallPreviewWindows]::GetForegroundWindow() -eq $handle
    } 'Chrome folder chooser could not be brought to the foreground.'
    try {
        # A folder-only dialog can omit the filename field. Use its Explorer address bar.
        [Windows.Forms.Clipboard]::SetText($Path)
        $shell.SendKeys('%d')
        $null = Wait-ForResult {
            $field = [Windows.Automation.AutomationElement]::FocusedElement
            $field.Current.ControlType -eq [Windows.Automation.ControlType]::Edit -and [InstallPreviewWindows]::GetForegroundWindow() -eq $handle
        } 'Chrome folder chooser did not focus its address bar.'
        $shell.SendKeys('^a^v{ENTER}')
        Start-Sleep -Milliseconds 900
    } finally {
        [Windows.Forms.Clipboard]::Clear()
    }

    $select = $dialog.FindFirst([Windows.Automation.TreeScope]::Descendants, $findSelect)
    if ($select) {
        $select.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke()
    } else {
        $button = [InstallPreviewWindows]::GetDlgItem($handle, 1)
        if ($button -eq [IntPtr]::Zero -or ![InstallPreviewWindows]::PostMessage($button, 0x00F5, [IntPtr]::Zero, [IntPtr]::Zero)) {
            throw 'Chrome folder chooser has no Select Folder button.'
        }
    }
    return
}

$inputReader = [IO.StreamReader]::new([Console]::OpenStandardInput(), [Text.Encoding]::UTF8)
try { $content = $inputReader.ReadToEnd() }
finally { $inputReader.Dispose() }
if (!$content) { throw 'Provide the expected Codex configuration on standard input.' }

$directory = Split-Path -Parent $Path
New-Item -ItemType Directory -Path $directory -Force | Out-Null
if (!(Test-Path -LiteralPath $Path)) {
    New-Item -ItemType File -Path $Path | Out-Null
}
Start-Process notepad.exe -ArgumentList ('"{0}"' -f $Path)
$fileName = Split-Path -Leaf $Path
try {
    $window = Wait-ForResult {
        foreach ($process in @(Get-Process -Name notepad -ErrorAction SilentlyContinue)) {
            if ($process.MainWindowTitle -like "*$fileName*") {
                $null = $shell.AppActivate($process.Id)
                if ([InstallPreviewWindows]::GetForegroundWindow() -eq $process.MainWindowHandle) {
                    $process.MainWindowHandle
                    break
                }
            }
        }
    } 'Notepad could not bring the Codex configuration file to the foreground.'

    [Windows.Forms.Clipboard]::SetText($content)
    if ([InstallPreviewWindows]::GetForegroundWindow() -ne $window) {
        throw 'Notepad lost focus before the configuration could be pasted.'
    }
    $shell.SendKeys('^a^v')
    Start-Sleep -Milliseconds 350
    if ([InstallPreviewWindows]::GetForegroundWindow() -ne $window) {
        throw 'Notepad lost focus before the file could be saved.'
    }
    $shell.SendKeys('^s')
    $expected = $content.Replace("`r`n", "`n")
    $null = Wait-ForResult {
        [IO.File]::ReadAllText($Path).Replace("`r`n", "`n") -ceq $expected
    } 'Notepad did not save the expected content to the exact config path.'
} finally {
    [Windows.Forms.Clipboard]::Clear()
}
