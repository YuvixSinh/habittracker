import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TaskDatePicker } from "../components/TaskDatePicker";

describe("task date picker", () => {
  afterEach(cleanup);
  it("selects a date across a month boundary with the keyboard", () => {
    const onChange = vi.fn();
    render(<TaskDatePicker value="2028-02-29" onChange={onChange} />);
    const trigger = screen.getByRole("button", { name: "Task date" });
    fireEvent.click(trigger);
    const focused = document.activeElement as HTMLButtonElement;
    expect(focused.dataset.date).toBe("2028-02-29");
    fireEvent.keyDown(focused, { key: "ArrowRight" });
    expect((document.activeElement as HTMLButtonElement).dataset.date).toBe("2028-03-01");
    fireEvent.click(document.activeElement as HTMLButtonElement);
    expect(onChange).toHaveBeenCalledWith("2028-03-01");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("supports clearing and canceling without changing the date", () => {
    const onChange = vi.fn();
    render(<TaskDatePicker value="2026-12-21" onChange={onChange} allowClear />);
    const trigger = screen.getByRole("button", { name: "Task date" });
    fireEvent.click(trigger);
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: "Escape" });
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole("button", { name: "Clear date" }));
    expect(onChange).toHaveBeenCalledWith("");
  });
});
