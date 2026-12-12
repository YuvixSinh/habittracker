import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { invokeMock, isTauriMock } = vi.hoisted(() => ({
  invokeMock: vi.fn(),
  isTauriMock: vi.fn(),
}));

vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock, isTauri: isTauriMock }));

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  isTauriMock.mockReturnValue(true);
});

afterEach(() => cleanup());

describe("database startup recovery gate", () => {
  it("holds back app data, shows diagnostics, and retries without resetting the database", async () => {
    let retryCount = 0;
    invokeMock.mockImplementation(async (command: string) => {
      if (command === "database_startup_status") {
        return {
          ready: false,
          problem: "This database was created by a newer version of Daymark.",
          details: "database schema version 13 is newer than the latest supported version 12",
        };
      }
      if (command === "database_retry_startup") {
        retryCount += 1;
        if (retryCount === 1) {
          return {
            ready: false,
            problem: "This database was created by a newer version of Daymark.",
            details: "database schema version 13 is newer than the latest supported version 12",
          };
        }
        return { ready: true, problem: null, details: null };
      }
      throw new Error(`Unexpected command: ${command}`);
    });

    const { DatabaseStartupGate } = await import("../components/DatabaseStartupGate");
    render(
      <DatabaseStartupGate>
        <p>Habit dashboard data</p>
      </DatabaseStartupGate>,
    );

    const recoveryRegion = await screen.findByRole("region", {
      name: "Daymark could not open your local data",
    });
    const recoveryAlert = within(recoveryRegion).getByRole("alert");
    expect(recoveryAlert.textContent).toContain(
      "This database was created by a newer version of Daymark.",
    );
    expect(within(recoveryAlert).queryByText(/schema version 13 is newer/)).toBeNull();
    expect(within(recoveryAlert).queryByRole("button")).toBeNull();
    expect(within(recoveryRegion).getByText(/schema version 13 is newer/)).toBeTruthy();
    expect(
      within(recoveryRegion).getByText(
        /This copy of Daymark is older than the one that last used this data\. Open that newer version to continue\./,
      ),
    ).toBeTruthy();
    expect(within(recoveryRegion).queryByText(/close any other Daymark windows/i)).toBeNull();
    expect(within(recoveryRegion).getByRole("button", { name: "Copy diagnostic" })).toBeTruthy();
    expect(
      within(recoveryRegion).getByRole("button", { name: "Retry database access" }),
    ).toBeTruthy();
    expect(screen.queryByText("Habit dashboard data")).toBeNull();
    expect(invokeMock.mock.calls.map(([command]) => command)).toEqual(["database_startup_status"]);

    fireEvent.click(screen.getByRole("button", { name: "Retry database access" }));
    await screen.findByText(/newer than the latest supported version 12/);
    expect(screen.queryByText("Habit dashboard data")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Retry database access" }));
    expect(await screen.findByText("Habit dashboard data")).toBeTruthy();
    await waitFor(() => {
      expect(invokeMock.mock.calls.map(([command]) => command)).toEqual([
        "database_startup_status",
        "database_retry_startup",
        "database_retry_startup",
      ]);
    });
  });

  it("gives concise retry steps for other database errors", async () => {
    invokeMock.mockResolvedValue({
      ready: false,
      problem: "Daymark could not open your local data. It was not reset or replaced.",
      details: "database is locked",
    });
    const { DatabaseStartupGate } = await import("../components/DatabaseStartupGate");
    render(
      <DatabaseStartupGate>
        <p>Habit dashboard data</p>
      </DatabaseStartupGate>,
    );

    const recoveryRegion = await screen.findByRole("region", {
      name: "Daymark could not open your local data",
    });
    expect(within(recoveryRegion).getByText(/Retry uses the same database/)).toBeTruthy();
    expect(
      within(recoveryRegion).getByText(
        /Close any other Daymark windows, check that your computer has free disk space, then retry\./,
      ),
    ).toBeTruthy();
    expect(within(recoveryRegion).queryByText(/app data folder/i)).toBeNull();
  });

  it("keeps the browser preview usable without requiring a native database startup command", async () => {
    isTauriMock.mockReturnValue(false);
    const { DatabaseStartupGate } = await import("../components/DatabaseStartupGate");
    render(
      <DatabaseStartupGate>
        <p>Browser preview</p>
      </DatabaseStartupGate>,
    );

    expect(screen.getByText("Browser preview")).toBeTruthy();
    expect(invokeMock).not.toHaveBeenCalled();
  });
});
