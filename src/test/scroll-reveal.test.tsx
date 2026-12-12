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

function RevealTestApp({ stage, page }: { stage: "welcome" | "main"; page: string }) {
  useScrollReveal();
  if (stage === "welcome") {
    return <main className="welcome-screen">Welcome</main>;
  }

  return (
    <main className="main-content" key={page}>
      <section className="panel" data-testid={`reveal-target-${page}`}>
        Reveal {page}
      </section>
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
});
