param([Parameter(Mandatory)][string]$Installer, [switch]$TestUpdate)
$ErrorActionPreference = 'Stop'
if ($TestUpdate -and $env:GITHUB_ACTIONS -ne 'true') {
    throw 'Run the registry-based update check only on an isolated CI runner.'
}
$testRoot = Join-Path $env:RUNNER_TEMP ("velo-install-" + [guid]::NewGuid())
$installDir = Join-Path $testRoot 'Thai ทดสอบ'
New-Item -ItemType Directory -Force $testRoot | Out-Null
$process = Start-Process -FilePath $Installer -ArgumentList @('/S', "/D=$installDir") -Wait -PassThru
if ($process.ExitCode -ne 0) { throw "Installer failed: $($process.ExitCode)" }
$exe = Join-Path $installDir 'velo.exe'
foreach ($file in @($exe, "$installDir/libmpv-2.dll", "$installDir/vulkan-1.dll", "$installDir/libmpv-provenance.json")) {
    if (!(Test-Path $file)) { throw "Installed file missing: $file" }
}
# A development PATH would mask a missing packaged dependency.
$savedPath = $env:PATH
$app = $null
try {
    $env:PATH = "$env:SystemRoot/System32;$env:SystemRoot"
    $app = Start-Process -FilePath $exe -WorkingDirectory $testRoot -PassThru
    $deadline = [DateTime]::UtcNow.AddSeconds(30)
    do {
        Start-Sleep -Milliseconds 500
        $app.Refresh()
        if ($app.HasExited) { throw "Installed app exited: $($app.ExitCode)" }
    } while ($app.MainWindowHandle -eq 0 -and [DateTime]::UtcNow -lt $deadline)
    if ($app.MainWindowHandle -eq 0) { throw 'Installed app did not create a window' }
    Start-Sleep -Seconds 5
    $app.Refresh()
    if ($app.HasExited) { throw 'Installed app crashed after window creation' }
    Write-Host 'Installed app launched with a clean PATH and created a window.'
} finally {
    $env:PATH = $savedPath
    if ($app -and !$app.HasExited) {
        $app.CloseMainWindow() | Out-Null
        if (!$app.WaitForExit(5000)) { $app.Kill() }
    }
}
if ($TestUpdate) {
    # Exercise the same passive NSIS handoff as the Tauri updater. Do not use
    # Start-Process -Wait here: it would also wait for the relaunched player.
    $setup = Start-Process -FilePath $Installer -ArgumentList @('/P', '/UPDATE', '/R', '/ARGS') -PassThru
    if (!$setup.WaitForExit(90000) -or $setup.ExitCode -ne 0) { throw 'NSIS update failed or timed out' }
    $deadline = [DateTime]::UtcNow.AddSeconds(30)
    $reopened = $null
    try {
        do {
            $reopened = Get-Process -Name velo -ErrorAction SilentlyContinue |
                Where-Object { $_.Path -eq $exe -and $_.MainWindowHandle -ne 0 } |
                Select-Object -First 1
            if ($reopened) { break }
            Start-Sleep -Milliseconds 500
        } while ([DateTime]::UtcNow -lt $deadline)
        if (!$reopened) { throw 'NSIS did not reopen the installed Velo window' }
        Write-Host 'NSIS updated and reopened the installed app.'
    } finally {
        if ($reopened -and !$reopened.HasExited) {
            $reopened.CloseMainWindow() | Out-Null
            if (!$reopened.WaitForExit(5000)) { $reopened.Kill() }
        }
    }
}
# Leave the isolated installation for runner diagnostics; the ephemeral runner
# is discarded. Never invoke an uninstaller against a user's installation.
