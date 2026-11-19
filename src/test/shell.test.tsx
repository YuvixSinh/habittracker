import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import App from "../App";

afterEach(cleanup);

describe("Daymark shell", () => {
  it("opens on the monthly dashboard and allows collapsing the sidebar", () => {
    render(<App />);
    const monthTitle = new Intl.DateTimeFormat(undefined, {
      month: "long",
      year: "numeric",
    }).format(new Date());
    expect(screen.getByRole("heading", { name: monthTitle })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Dashboard" })).toBeNull();
    const summary = screen.getByLabelText("Month summary");
    const journal = document.querySelector(".quick-journal");
    const habitCalendar = document.querySelector(".dashboard-workspace");
    expect(summary.compareDocumentPosition(journal!)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(journal?.compareDocumentPosition(habitCalendar!)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    const toggle = screen.getByRole("button", { name: "Collapse sidebar" });
    fireEvent.click(toggle);
    expect(
      screen.getByRole("button", { name: "Expand sidebar" }).getAttribute("aria-expanded"),
    ).toBe("false");
  });

  it("opens Settings and changes the selected theme", () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    expect(screen.getByRole("heading", { name: "Settings" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Light" }));
    expect(document.documentElement.dataset.theme).toBe("light");
  });

  it("opens the habit form from the dashboard calendar", () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Add habit" }));
    expect(screen.getByRole("heading", { name: "Add a habit" })).toBeTruthy();
  });
});
