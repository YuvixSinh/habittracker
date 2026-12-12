import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useScrollReveal } from "../hooks/useScrollReveal";

class FakeIntersectionObserver {
  static instances: FakeIntersectionObserver[] = [];
  readonly targets = new Set<Element>();
  readonly root = null;
  readonly rootMargin = "0px";
  readonly thresholds = [0];

  constructor(private readonly callback: IntersectionObserverCallback) {
    FakeIntersectionObserver.instances.push(this);
  }

  observe(target: Element) {
    this.targets.add(target);
  }

  unobserve(target: Element) {
    this.targets.delete(target);
  }

  disconnect() {
    this.targets.clear();
  }

  takeRecords() {
    return [];
  }

  trigger(target: Element, isIntersecting: boolean) {
    const entry = {
      target,
      isIntersecting,
      intersectionRatio: isIntersecting ? 1 : 0,
    } as IntersectionObserverEntry;
    this.callback([entry], this as unknown as IntersectionObserver);
  }
}

function RevealTestApp({
  stage,
  page,
  includeExtra = false,
}: {
  stage: "welcome" | "main";
  page: string;
  includeExtra?: boolean;
}) {
  useScrollReveal();
  if (stage === "welcome") {
    return <main className="welcome-screen">Welcome</main>;
  }

  return (
    <main className="main-content" key={page}>
      <section className="panel" data-testid={`reveal-target-${page}`}>
        Reveal {page}
      </section>
      {includeExtra && (
        <section data-scroll-reveal data-testid="reveal-target-added">
          Reveal added content
        </section>
      )}
    </main>
  );
}

describe("scroll reveal", () => {
  beforeEach(() => {
    FakeIntersectionObserver.instances = [];
    vi.stubGlobal("IntersectionObserver", FakeIntersectionObserver);
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("attaches after the welcome screen is replaced by the main page", async () => {
    const { rerender } = render(<RevealTestApp stage="welcome" page="dashboard" />);
    const observer = FakeIntersectionObserver.instances[0];
    expect(observer.targets.size).toBe(0);

    rerender(<RevealTestApp stage="main" page="dashboard" />);
    const target = await screen.findByTestId("reveal-target-dashboard");
    await waitFor(() => expect(observer.targets.has(target)).toBe(true));

    act(() => observer.trigger(target, true));
    expect(target.classList.contains("is-revealed")).toBe(true);
  });

  it("reattaches to a replacement page and replays in both scroll directions", async () => {
    const { rerender } = render(<RevealTestApp stage="main" page="habits" />);
    const oldTarget = await screen.findByTestId("reveal-target-habits");
    const observer = FakeIntersectionObserver.instances[0];
    await waitFor(() => expect(observer.targets.has(oldTarget)).toBe(true));

    act(() => observer.trigger(oldTarget, true));
    expect(oldTarget.classList.contains("is-revealed")).toBe(true);
    act(() => observer.trigger(oldTarget, false));
    expect(oldTarget.classList.contains("is-revealed")).toBe(false);

    rerender(<RevealTestApp stage="main" page="journal" />);
    const newTarget = await screen.findByTestId("reveal-target-journal");
    await waitFor(() => {
      expect(observer.targets.has(newTarget)).toBe(true);
      expect(observer.targets.has(oldTarget)).toBe(false);
    });

    act(() => observer.trigger(newTarget, true));
    expect(newTarget.classList.contains("is-revealed")).toBe(true);
    act(() => observer.trigger(newTarget, false));
    expect(newTarget.classList.contains("is-revealed")).toBe(false);
    act(() => observer.trigger(newTarget, true));
    expect(newTarget.classList.contains("is-revealed")).toBe(true);
  });

  it("observes data-marked content added inside the existing page root", async () => {
    const { rerender } = render(<RevealTestApp stage="main" page="dashboard" />);
    const observer = FakeIntersectionObserver.instances[0];
    const main = document.querySelector("main.main-content");
    expect(main).toBeTruthy();

    rerender(<RevealTestApp stage="main" page="dashboard" includeExtra />);
    const addedTarget = await screen.findByTestId("reveal-target-added");
    expect(document.querySelector("main.main-content")).toBe(main);
    await waitFor(() => expect(observer.targets.has(addedTarget)).toBe(true));

    act(() => observer.trigger(addedTarget, true));
    expect(addedTarget.classList.contains("is-revealed")).toBe(true);
  });

  it("skips observer setup and reveal classes when reduced motion is enabled", () => {
    vi.spyOn(window, "matchMedia").mockImplementation((query) => ({
      matches: query === "(prefers-reduced-motion: reduce)",
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));

    render(<RevealTestApp stage="main" page="dashboard" />);

    const target = screen.getByTestId("reveal-target-dashboard");
    expect(window.matchMedia).toHaveBeenCalledWith("(prefers-reduced-motion: reduce)");
    expect(FakeIntersectionObserver.instances).toHaveLength(0);
    expect(target.classList.contains("scroll-reveal")).toBe(false);
    expect(target.classList.contains("is-revealed")).toBe(false);
  });

  it("starts and stops reveal observers when the reduced-motion preference changes", async () => {
    let reducedMotion = true;
    let changeListener: ((event: MediaQueryListEvent) => void) | null = null;
    const mediaPreference = {
      get matches() {
        return reducedMotion;
      },
      media: "(prefers-reduced-motion: reduce)",
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(
        (_type: string, listener: EventListenerOrEventListenerObject | null) => {
          if (typeof listener === "function") {
            changeListener = listener as (event: MediaQueryListEvent) => void;
          }
        },
      ),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    } as unknown as MediaQueryList;
    vi.spyOn(window, "matchMedia").mockReturnValue(mediaPreference);

    render(<RevealTestApp stage="main" page="dashboard" />);
    const target = screen.getByTestId("reveal-target-dashboard");
    expect(FakeIntersectionObserver.instances).toHaveLength(0);
    expect(target.classList.contains("scroll-reveal")).toBe(false);

    act(() => {
      reducedMotion = false;
      changeListener?.({ matches: false } as MediaQueryListEvent);
    });
    const firstObserver = FakeIntersectionObserver.instances[0];
    await waitFor(() => expect(firstObserver.targets.has(target)).toBe(true));
    act(() => firstObserver.trigger(target, true));
    expect(target.classList.contains("is-revealed")).toBe(true);

    act(() => {
      reducedMotion = true;
      changeListener?.({ matches: true } as MediaQueryListEvent);
    });
    expect(firstObserver.targets.size).toBe(0);
    expect(target.classList.contains("scroll-reveal")).toBe(false);
    expect(target.classList.contains("is-revealed")).toBe(false);

    act(() => {
      reducedMotion = false;
      changeListener?.({ matches: false } as MediaQueryListEvent);
    });
    const resumedObserver = FakeIntersectionObserver.instances[1];
    await waitFor(() => expect(resumedObserver.targets.has(target)).toBe(true));
    act(() => resumedObserver.trigger(target, true));
    expect(target.classList.contains("is-revealed")).toBe(true);
    act(() => resumedObserver.trigger(target, false));
    expect(target.classList.contains("is-revealed")).toBe(false);
    act(() => resumedObserver.trigger(target, true));
    expect(target.classList.contains("is-revealed")).toBe(true);
  });
});
