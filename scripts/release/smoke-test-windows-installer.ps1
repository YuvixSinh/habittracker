[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [string]$InstallerPath,

    [Parameter(Mandatory = $true)]
    [string]$InstallerName
)

$ErrorActionPreference = "Stop"

if ($env:GITHUB_ACTIONS -ne "true" -or $env:RUNNER_ENVIRONMENT -ne "github-hosted") {
    throw "The installer smoke test, including app-data removal, must run on an ephemeral GitHub-hosted runner."
}

Add-Type -TypeDefinition @"
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Text;

public static class DaymarkSmokeCredentialStore
{
    private const uint GenericCredential = 1;
    private const uint LocalMachinePersistence = 2;
    private const int ErrorNotFound = 1168;

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct Credential
    {
        public uint Flags;
        public uint Type;
        [MarshalAs(UnmanagedType.LPWStr)] public string TargetName;
        [MarshalAs(UnmanagedType.LPWStr)] public string Comment;
        public long LastWritten;
        public uint CredentialBlobSize;
        public IntPtr CredentialBlob;
        public uint Persist;
        public uint AttributeCount;
        public IntPtr Attributes;
        [MarshalAs(UnmanagedType.LPWStr)] public string TargetAlias;
        [MarshalAs(UnmanagedType.LPWStr)] public string UserName;
    }

    [DllImport("advapi32.dll", EntryPoint = "CredReadW", CharSet = CharSet.Unicode, SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool CredRead(string target, uint type, uint flags, out IntPtr credential);

    [DllImport("advapi32.dll", EntryPoint = "CredWriteW", CharSet = CharSet.Unicode, SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool CredWrite(ref Credential credential, uint flags);

    [DllImport("advapi32.dll", EntryPoint = "CredDeleteW", CharSet = CharSet.Unicode, SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool CredDelete(string target, uint type, uint flags);

    [DllImport("advapi32.dll")]
    private static extern void CredFree(IntPtr buffer);

    public static bool Exists(string target)
    {
        if (!CredRead(target, GenericCredential, 0, out IntPtr pointer))
        {
            int error = Marshal.GetLastWin32Error();
            if (error == ErrorNotFound) return false;
            throw new Win32Exception(error, "Could not check the isolated smoke-test credential target.");
        }

        CredFree(pointer);
        return true;
    }

    public static string ReadMarker(string target)
    {
        if (!CredRead(target, GenericCredential, 0, out IntPtr pointer))
        {
            int error = Marshal.GetLastWin32Error();
            if (error == ErrorNotFound) return null;
            throw new Win32Exception(error, "Could not inspect the isolated smoke-test credential.");
        }

        try
        {
            Credential credential = Marshal.PtrToStructure<Credential>(pointer);
            if (credential.CredentialBlobSize > 5120)
                throw new InvalidOperationException("The smoke-test credential blob exceeded the Windows limit.");
            if (credential.CredentialBlobSize == 0) return string.Empty;
            byte[] blob = new byte[(int)credential.CredentialBlobSize];
            Marshal.Copy(credential.CredentialBlob, blob, 0, blob.Length);
            return Encoding.UTF8.GetString(blob);
        }
        finally
        {
            CredFree(pointer);
        }
    }

    public static void WriteMarker(string target, string marker)
    {
        byte[] blob = Encoding.UTF8.GetBytes(marker);
        IntPtr blobPointer = Marshal.AllocHGlobal(blob.Length);
        try
        {
            Marshal.Copy(blob, 0, blobPointer, blob.Length);
            Credential credential = new Credential
            {
                Type = GenericCredential,
                TargetName = target,
                Comment = "Temporary Daymark installer smoke-test marker",
                CredentialBlobSize = (uint)blob.Length,
                CredentialBlob = blobPointer,
                Persist = LocalMachinePersistence,
                UserName = "Daymark installer smoke test"
            };
            if (!CredWrite(ref credential, 0))
                throw new Win32Exception(Marshal.GetLastWin32Error(), "Could not create the isolated smoke-test credential.");
        }
        finally
        {
            Marshal.FreeHGlobal(blobPointer);
        }
    }

    public static void Delete(string target)
    {
        if (!CredDelete(target, GenericCredential, 0))
        {
            int error = Marshal.GetLastWin32Error();
            if (error != ErrorNotFound)
                throw new Win32Exception(error, "Could not remove the isolated smoke-test credential.");
        }
    }
}
"@

$daymarkCredentialTarget = "Daymark.GoogleCalendar.OAuth"
$testCredentialMarker = "daymark-installer-smoke:$([Guid]::NewGuid().ToString('N'))"
$testCredentialOwned = $false
$unrelatedCredentialTarget = "Daymark.InstallerSmoke.Unrelated.$([Guid]::NewGuid().ToString('N'))"
$unrelatedCredentialMarker = "daymark-installer-smoke-canary:$([Guid]::NewGuid().ToString('N'))"
$unrelatedCredentialOwned = $false

if ([DaymarkSmokeCredentialStore]::Exists($daymarkCredentialTarget)) {
    throw "Refusing to run credential cleanup smoke test because the Daymark credential target already exists."
}
if ([DaymarkSmokeCredentialStore]::Exists($unrelatedCredentialTarget)) {
    throw "Refusing to run credential cleanup smoke test because its unique canary target already exists."
}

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

function Close-SmokeApplication {
    if ($null -eq $script:applicationProcess) {
        return
    }

    $script:applicationProcess.Refresh()
    if (-not $script:applicationProcess.HasExited) {
        if (
            $script:applicationProcess.MainWindowHandle -eq [IntPtr]::Zero -or
            -not $script:applicationProcess.CloseMainWindow()
        ) {
            throw "Could not close the Daymark smoke-test window before uninstall."
        }
        if (-not $script:applicationProcess.WaitForExit(15000)) {
            throw "Daymark did not exit within 15 seconds after closing its window."
        }
    }

    $script:applicationProcess.Dispose()
    $script:applicationProcess = $null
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

    if ([DaymarkSmokeCredentialStore]::Exists($daymarkCredentialTarget)) {
        throw "Refusing to write the Daymark smoke-test marker because its credential target appeared during launch."
    }
    [DaymarkSmokeCredentialStore]::WriteMarker($daymarkCredentialTarget, $testCredentialMarker)
    $testCredentialOwned = $true
    [DaymarkSmokeCredentialStore]::WriteMarker($unrelatedCredentialTarget, $unrelatedCredentialMarker)
    $unrelatedCredentialOwned = $true

    Close-SmokeApplication
    $uninstallerExitCode = Invoke-ProcessWithTimeout `
        -Path $uninstallerPath `
        -Arguments "/S" `
        -TimeoutSeconds 120 `
        -Purpose "Silent uninstall without app-data opt-in"
    if ($uninstallerExitCode -ne 0) {
        throw "Silent uninstall without /DELETEAPPDATA failed with exit code $uninstallerExitCode."
    }
    if (Test-Path -LiteralPath $installDirectory) {
        throw "The preserving uninstall left the install directory behind: $installDirectory"
    }
    if ([DaymarkSmokeCredentialStore]::ReadMarker($daymarkCredentialTarget) -cne $testCredentialMarker) {
        throw "Silent uninstall without /DELETEAPPDATA did not preserve the Daymark smoke-test credential."
    }
    if ([DaymarkSmokeCredentialStore]::ReadMarker($unrelatedCredentialTarget) -cne $unrelatedCredentialMarker) {
        throw "The preserving uninstall changed the unrelated smoke-test credential canary."
    }

    $installerExitCode = Invoke-ProcessWithTimeout `
        -Path $installerFullPath `
        -Arguments "/S" `
        -TimeoutSeconds 180 `
        -Purpose "Reinstall before credential cleanup verification"
    if ($installerExitCode -ne 0) {
        throw "Reinstall before credential cleanup verification failed with exit code $installerExitCode."
    }
    if (-not (Test-Path -LiteralPath $uninstallerPath -PathType Leaf)) {
        throw "The reinstall did not create the expected uninstaller: $uninstallerPath"
    }
    if ([DaymarkSmokeCredentialStore]::ReadMarker($daymarkCredentialTarget) -cne $testCredentialMarker) {
        throw "Reinstall changed the Daymark smoke-test credential before uninstall."
    }

    # The app was not relaunched after reinstall; verify the process is absent
    # before the opt-in uninstall as well.
    if (Get-Process -Name "daymark" -ErrorAction SilentlyContinue) {
        throw "Daymark is still running before the opt-in uninstall."
    }
    $uninstallerExitCode = Invoke-ProcessWithTimeout `
        -Path $uninstallerPath `
        -Arguments "/S /DELETEAPPDATA" `
        -TimeoutSeconds 120 `
        -Purpose "Opt-in silent uninstall and app-data removal"
    if ($uninstallerExitCode -ne 0) {
        throw "Silent uninstall with /DELETEAPPDATA failed with exit code $uninstallerExitCode."
    }
    if (Test-Path -LiteralPath $installDirectory) {
        throw "The opt-in uninstall left the install directory behind: $installDirectory"
    }
    if ($null -ne [DaymarkSmokeCredentialStore]::ReadMarker($daymarkCredentialTarget)) {
        throw "Silent uninstall with /DELETEAPPDATA did not remove the Daymark smoke-test credential."
    }
    $testCredentialOwned = $false
    if ([DaymarkSmokeCredentialStore]::ReadMarker($unrelatedCredentialTarget) -cne $unrelatedCredentialMarker) {
        throw "The opt-in uninstall changed the unrelated smoke-test credential canary."
    }
    Write-Host "Verified silent uninstall preserves a dummy Daymark credential by default and /DELETEAPPDATA removes only that credential."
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
                -Purpose "Final silent uninstall cleanup"
            if ($uninstallerExitCode -ne 0) {
                throw "Final silent uninstall failed with exit code $uninstallerExitCode."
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

    foreach ($testCredential in @(
        @{ Target = $daymarkCredentialTarget; Marker = $testCredentialMarker; Owned = $testCredentialOwned },
        @{ Target = $unrelatedCredentialTarget; Marker = $unrelatedCredentialMarker; Owned = $unrelatedCredentialOwned }
    )) {
        if (-not $testCredential.Owned) {
            continue
        }
        try {
            $currentMarker = [DaymarkSmokeCredentialStore]::ReadMarker($testCredential.Target)
            if ($null -ne $currentMarker) {
                if ($currentMarker -cne $testCredential.Marker) {
                    throw "Refusing to remove a credential that no longer matches this smoke-test run."
                }
                [DaymarkSmokeCredentialStore]::Delete($testCredential.Target)
            }
        }
        catch {
            if ($null -eq $cleanupError) {
                $cleanupError = $_
            }
        }
    }

    if ($null -ne $cleanupError) {
        throw $cleanupError
    }
}
