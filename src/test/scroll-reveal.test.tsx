import { act, cleanup, render, screen } from "@testing-library/react";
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

function RevealedPage() {
  useScrollReveal();
  return (
    <main className="main-content">
      <section className="panel" data-testid="reveal-target">
        Reveal me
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

  it("replays on re-entry and reverses when a section leaves view", () => {
    render(<RevealedPage />);
    const target = screen.getByTestId("reveal-target");
    const observer = FakeIntersectionObserver.instances[0];

    expect(target.classList.contains("scroll-reveal")).toBe(true);
    expect(target.classList.contains("is-revealed")).toBe(false);

    act(() => observer.trigger(target, true));
    expect(target.classList.contains("is-revealed")).toBe(true);

    act(() => observer.trigger(target, false));
    expect(target.classList.contains("is-revealed")).toBe(false);

    act(() => observer.trigger(target, true));
    expect(target.classList.contains("is-revealed")).toBe(true);
  });
});
