// @ts-expect-error Vitest runs in Node; the application does not import this test file.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const hook = readFileSync("src-tauri/windows/installer-hooks.nsh", "utf8");
const authSource = readFileSync("src-tauri/src/commands/google_auth.rs", "utf8");

describe("Windows uninstaller Google credential cleanup", () => {
  it("only removes the fixed Daymark credential when Delete app data is checked", () => {
    const gatePosition = hook.indexOf("$DeleteAppDataCheckboxState = 1");
    const updateGuardPosition = hook.indexOf("$UpdateMode <> 1");
    const deletePosition = hook.indexOf("CredDeleteW");

    expect(gatePosition).toBeGreaterThanOrEqual(0);
    expect(updateGuardPosition).toBeGreaterThan(gatePosition);
    expect(deletePosition).toBeGreaterThan(updateGuardPosition);
    expect(hook).toContain('w "Daymark.GoogleCalendar.OAuth"');
    expect(hook).toContain("CRED_TYPE_GENERIC");
    expect(hook).not.toMatch(/access_token|refresh_token/i);
  });

  it("uses the same fixed credential target as the Windows auth backend", () => {
    const backendTarget = authSource.match(/const CREDENTIAL_TARGET: &str = "([^"]+)";/)?.[1];
    expect(backendTarget).toBeTruthy();
    expect(hook).toContain(`w "${backendTarget}"`);
  });

  it("treats an absent credential as success and surfaces other cleanup failures", () => {
    expect(hook).toContain("$1 != 1168");
    expect(hook).toContain("SetErrorLevel 1");
    expect(hook).toContain("IfSilent CredentialCleanupSilentFailure CredentialCleanupShowWarning");
    expect(hook).toMatch(/MessageBox[^\r\n]*could not remove its saved Google Calendar sign-in/i);
  });
});
