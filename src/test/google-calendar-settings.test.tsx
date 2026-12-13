import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { invokeMock, isTauriMock } = vi.hoisted(() => ({
  invokeMock: vi.fn(),
  isTauriMock: vi.fn(),
}));

vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock, isTauri: isTauriMock }));

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv("VITE_GOOGLE_CALENDAR_CLIENT_ID", "daymark-public-client-id");
  vi.clearAllMocks();
  isTauriMock.mockReturnValue(true);
  invokeMock.mockImplementation(async (command: string) => {
    switch (command) {
      case "google_calendar_auth_status":
      case "google_calendar_disconnect":
        return { connected: false, expiresAt: null, needsReconnect: false };
      case "google_calendar_connect":
        return { connected: true, expiresAt: Date.now() + 60_000, needsReconnect: false };
      default:
        return undefined;
    }
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
});

describe("Google Calendar connection settings", () => {
  it("shows a checking state instead of claiming disconnected while loading", async () => {
    let resolveStatus:
      | ((value: { connected: boolean; expiresAt: number | null; needsReconnect: boolean }) => void)
      | undefined;
    invokeMock.mockImplementation((command: string) => {
      if (command === "google_calendar_auth_status")
        return new Promise((resolve) => {
          resolveStatus = resolve;
        });
      return Promise.resolve(undefined);
    });
    const { GoogleCalendarSettings } = await import("../components/GoogleCalendarSettings");
    render(<GoogleCalendarSettings />);

    expect(screen.getByRole("status").textContent).toBe("Checking…");
    expect(screen.queryByText("Not connected")).toBeNull();
    expect(screen.getByRole("button", { name: "Checking status…" }).hasAttribute("disabled")).toBe(
      true,
    );

    await act(async () => {
      resolveStatus?.({ connected: false, expiresAt: null, needsReconnect: false });
    });
    expect(screen.getByRole("status").textContent).toBe("Not connected");
  });

  it("shows status lookup failure and permits retry before declaring disconnected", async () => {
    let statusAttempts = 0;
    invokeMock.mockImplementation(async (command: string) => {
      if (command !== "google_calendar_auth_status") return undefined;
      statusAttempts += 1;
      if (statusAttempts === 1) throw "credential-store-read-failed";
      return { connected: false, expiresAt: null, needsReconnect: false };
    });
    const { GoogleCalendarSettings } = await import("../components/GoogleCalendarSettings");
    render(<GoogleCalendarSettings />);

    expect((await screen.findByRole("alert")).textContent).toContain(
      "Could not check Google Calendar sign-in status. Retry the status check.",
    );
    expect(screen.getByRole("status").textContent).toBe("Status unavailable");
    expect(screen.queryByText("Not connected")).toBeNull();
    expect(
      screen.getByRole("button", { name: "Status unavailable" }).hasAttribute("disabled"),
    ).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "Retry status check" }));
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe("Not connected"));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(
      screen.getByRole("button", { name: "Connect Google Calendar" }).hasAttribute("disabled"),
    ).toBe(false);
  });

  it("connects and disconnects through the configured public client id", async () => {
    const { GoogleCalendarSettings } = await import("../components/GoogleCalendarSettings");
    render(<GoogleCalendarSettings />);

    expect(await screen.findByText("Not connected")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Connect Google Calendar" }));
    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith("google_calendar_connect", {
        clientId: "daymark-public-client-id",
      }),
    );
    expect(await screen.findByText("Connected")).toBeTruthy();
    expect(
      screen.getByText(
        /Primary calendar events appear read-only in Planner\. Events you create and timed task blocks sync to the dedicated Daymark calendar\./,
      ),
    ).toBeTruthy();
    expect(
      screen.getByText(
        /reads events from your primary calendar and keeps app-created events on a separate Daymark calendar/i,
      ),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Disconnect Google Calendar" }));
    await waitFor(() => expect(invokeMock).toHaveBeenCalledWith("google_calendar_disconnect"));
    expect(await screen.findByText("Not connected")).toBeTruthy();
  });

  it("prompts a connected account to refresh permissions when event access is missing", async () => {
    invokeMock.mockImplementation(async (command: string) => {
      if (command === "google_calendar_auth_status")
        return {
          connected: true,
          expiresAt: Date.now() + 60_000,
          needsReconnect: true,
          notice:
            "Your saved Google connection is missing permission to read calendar events. Refresh permissions and reconnect Google Calendar.",
        };
      if (command === "google_calendar_connect")
        return { connected: true, expiresAt: Date.now() + 60_000, needsReconnect: false };
      return undefined;
    });
    const { GoogleCalendarSettings } = await import("../components/GoogleCalendarSettings");
    render(<GoogleCalendarSettings />);

    expect(await screen.findByText("Reconnect required")).toBeTruthy();
    expect(screen.getByText(/missing permission to read calendar events/i)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Reconnect Google Calendar" }));

    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith("google_calendar_connect", {
        clientId: "daymark-public-client-id",
      }),
    );
  });

  it("labels a pending disconnect as Disconnecting", async () => {
    let finishDisconnect: (() => void) | undefined;
    invokeMock.mockImplementation((command: string) => {
      if (command === "google_calendar_auth_status")
        return Promise.resolve({
          connected: true,
          expiresAt: Date.now() + 60_000,
          needsReconnect: false,
        });
      if (command === "google_calendar_disconnect")
        return new Promise((resolve) => {
          finishDisconnect = () =>
            resolve({ connected: false, expiresAt: null, needsReconnect: false });
        });
      return Promise.resolve(undefined);
    });
    const { GoogleCalendarSettings } = await import("../components/GoogleCalendarSettings");
    render(<GoogleCalendarSettings />);

    fireEvent.click(await screen.findByRole("button", { name: "Disconnect Google Calendar" }));
    expect(screen.getByRole("button", { name: "Disconnecting…" }).hasAttribute("disabled")).toBe(
      true,
    );

    await act(async () => {
      finishDisconnect?.();
    });
    expect(screen.getByRole("button", { name: "Connect Google Calendar" })).toBeTruthy();
  });

  it("surfaces connection failures and leaves the connection unavailable", async () => {
    invokeMock.mockImplementation(async (command: string) => {
      if (command === "google_calendar_auth_status")
        return { connected: false, expiresAt: null, needsReconnect: false };
      if (command === "google_calendar_connect") throw new Error("Browser sign-in was cancelled.");
      return undefined;
    });
    const { GoogleCalendarSettings } = await import("../components/GoogleCalendarSettings");
    render(<GoogleCalendarSettings />);
    fireEvent.click(await screen.findByRole("button", { name: "Connect Google Calendar" }));
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Could not connect to Google Calendar.",
    );
    expect(screen.getByText("Not connected")).toBeTruthy();
  });
});
