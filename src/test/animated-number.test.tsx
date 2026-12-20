import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AnimatedNumber } from "../components/AnimatedNumber";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("AnimatedNumber", () => {
  it("animates changes and settles on the latest value after a rapid update", () => {
    const frames = new Map<number, FrameRequestCallback>();
    let nextId = 0;
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
      frames.set(++nextId, callback);
      return nextId;
    });
    vi.stubGlobal("cancelAnimationFrame", (id: number) => frames.delete(id));
    vi.stubGlobal("matchMedia", () => ({
      matches: false,
      addEventListener() {},
      removeEventListener() {},
    }));
    function advance(time: number) {
      const callbacks = [...frames.values()];
      frames.clear();
      act(() => {
        for (const callback of callbacks) callback(time);
      });
    }
    const { container, rerender } = render(<AnimatedNumber value={null} />);
    const visual = () => container.querySelector('[aria-hidden="true"]')?.textContent;
    rerender(<AnimatedNumber value={100} />);
    advance(0);
    advance(210);
    expect(Number(visual())).toBeGreaterThan(0);
    expect(Number(visual())).toBeLessThan(100);
    rerender(<AnimatedNumber value={20} />);
    advance(220);
    advance(640);
    expect(visual()).toBe("20");
    expect(container.querySelector(".sr-only")?.textContent).toBe("20");
  });

  it("updates immediately when reduced motion is requested", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    const { container, rerender } = render(<AnimatedNumber value={0} />);
    rerender(<AnimatedNumber value={75} />);
    expect(container.querySelector('[aria-hidden="true"]')?.textContent).toBe("75");
  });
});
