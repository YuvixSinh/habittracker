[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [string]$InstallerPath,

    [Parameter(Mandatory = $true)]
    [string]$InstallerName
)

$ErrorActionPreference = "Stop"

$installerFullPath = (Resolve-Path -LiteralPath $InstallerPath).Path
if ([System.IO.Path]::GetFileName($installerFullPath) -cne $InstallerName) {
    throw "Installer path does not match the expected artifact name '$InstallerName'."
}

$manifestPath = "$installerFullPath.sha256"
if (-not (Test-Path -LiteralPath $manifestPath -PathType Leaf)) {
    throw "Installer checksum manifest is missing: $manifestPath"
}

$manifestLine = (Get-Content -LiteralPath $manifestPath -Raw).Trim()
if ($manifestLine -notmatch '^(?<hash>[A-Fa-f0-9]{64})\s+(?<name>.+)$') {
    throw "Installer checksum manifest is malformed: $manifestPath"
}
$expectedHash = $Matches.hash.ToLowerInvariant()
$manifestName = $Matches.name
if ($manifestName -cne $InstallerName) {
    throw "Checksum manifest names '$manifestName', expected '$InstallerName'."
}

$actualHash = (Get-FileHash -LiteralPath $installerFullPath -Algorithm SHA256).Hash.ToLowerInvariant()
if ($actualHash -ne $expectedHash) {
    throw "Installer checksum mismatch for '$InstallerName'."
}

$localAppDataRoot = [System.IO.Path]::GetFullPath($env:LOCALAPPDATA)
$installDirectory = [System.IO.Path]::GetFullPath((Join-Path $localAppDataRoot "Daymark"))
if (Test-Path -LiteralPath $installDirectory) {
    throw "Refusing to overwrite a pre-existing Daymark install at '$installDirectory'."
}

$applicationPath = Join-Path $installDirectory "daymark.exe"
$uninstallerPath = Join-Path $installDirectory "uninstall.exe"
$applicationProcess = $null

function Invoke-ProcessWithTimeout {
    param(
        [Parameter(Mandatory = $true)]
        [string]$Path,

        [Parameter(Mandatory = $true)]
        [string]$Arguments,

        [Parameter(Mandatory = $true)]
        [int]$TimeoutSeconds,

        [Parameter(Mandatory = $true)]
        [string]$Purpose
    )

    $process = Start-Process -FilePath $Path -ArgumentList $Arguments -PassThru
    try {
        if (-not $process.WaitForExit($TimeoutSeconds * 1000)) {
            try {
                $process.Kill($true)
                [void]$process.WaitForExit(10000)
            }
            catch {
                Stop-Process -Id $process.Id -Force -ErrorAction SilentlyContinue
            }
            throw "$Purpose timed out after $TimeoutSeconds seconds."
        }
        return $process.ExitCode
    }
    finally {
        $process.Dispose()
    }
}

function Remove-TestInstallDirectory {
    if (-not (Test-Path -LiteralPath $installDirectory)) {
        return
    }

    $resolvedInstallDirectory = (Resolve-Path -LiteralPath $installDirectory).Path
    $parentDirectory = Split-Path -Parent $resolvedInstallDirectory
    $directoryName = Split-Path -Leaf $resolvedInstallDirectory
    if (-not [string]::Equals($parentDirectory, $localAppDataRoot, [System.StringComparison]::OrdinalIgnoreCase) -or $directoryName -cne "Daymark") {
        throw "Refusing to remove unexpected test install path: $resolvedInstallDirectory"
    }

    Remove-Item -LiteralPath $resolvedInstallDirectory -Recurse -Force
}

try {
    $installerExitCode = Invoke-ProcessWithTimeout `
        -Path $installerFullPath `
        -Arguments "/S" `
        -TimeoutSeconds 180 `
        -Purpose "Silent current-user installation"
    if ($installerExitCode -ne 0) {
        throw "Silent current-user installation failed with exit code $installerExitCode."
    }

    foreach ($requiredPath in @($applicationPath, $uninstallerPath, (Join-Path $installDirectory "THIRD-PARTY-NOTICES.md"))) {
        if (-not (Test-Path -LiteralPath $requiredPath -PathType Leaf)) {
            throw "Expected installed file is missing: $requiredPath"
        }
    }

    $applicationProcess = Start-Process -FilePath $applicationPath -WorkingDirectory $installDirectory -PassThru
    $windowDeadline = [DateTime]::UtcNow.AddSeconds(45)
    $windowReady = $false
    do {
        $applicationProcess.Refresh()
        if ($applicationProcess.HasExited) {
            throw "Installed Daymark exited during its launch smoke test (exit code $($applicationProcess.ExitCode))."
        }
        if (
            $applicationProcess.MainWindowHandle -ne [IntPtr]::Zero -and
            $applicationProcess.MainWindowTitle -ceq "Daymark"
        ) {
            $windowReady = $true
            break
        }
        Start-Sleep -Milliseconds 500
    } while ([DateTime]::UtcNow -lt $windowDeadline)

    if (-not $windowReady) {
        $applicationProcess.Refresh()
        throw "Daymark remained running but did not show a main window titled 'Daymark' within 45 seconds (handle: $($applicationProcess.MainWindowHandle); title: '$($applicationProcess.MainWindowTitle)')."
    }

    Start-Sleep -Seconds 10
    $applicationProcess.Refresh()
    if ($applicationProcess.HasExited) {
        throw "Installed Daymark exited after showing its main window (exit code $($applicationProcess.ExitCode))."
    }

    Write-Host "Verified checksum, current-user install, visible Daymark main window, continued process, and installed notice file."
}
finally {
    if ($null -ne $applicationProcess) {
        try {
            $applicationProcess.Refresh()
            if (-not $applicationProcess.HasExited) {
                $applicationProcess.Kill($true)
                [void]$applicationProcess.WaitForExit(10000)
            }
        }
        catch {
            Stop-Process -Id $applicationProcess.Id -Force -ErrorAction SilentlyContinue
        }
    }

    $cleanupError = $null
    if (Test-Path -LiteralPath $uninstallerPath -PathType Leaf) {
        try {
            $uninstallerExitCode = Invoke-ProcessWithTimeout `
                -Path $uninstallerPath `
                -Arguments "/S" `
                -TimeoutSeconds 120 `
                -Purpose "Silent uninstall"
            if ($uninstallerExitCode -ne 0) {
                throw "Silent uninstall failed with exit code $uninstallerExitCode."
            }
        }
        catch {
            $cleanupError = $_
        }
    }

    if (Test-Path -LiteralPath $installDirectory) {
        try {
            Remove-TestInstallDirectory
        }
        catch {
            if ($null -eq $cleanupError) {
                $cleanupError = $_
            }
        }
        if ($null -eq $cleanupError) {
            $cleanupError = "The uninstall left the install directory behind: $installDirectory"
        }
    }

    if ($null -ne $cleanupError) {
        throw $cleanupError
    }
}
