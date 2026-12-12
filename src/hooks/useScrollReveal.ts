import { useEffect } from "react";

const REVEAL_TARGETS = [
  "main.main-content .panel:not(.habit-form):not(.mood-form):not(.delete-confirm-dialog):not(.study-session-details)",
  "main.main-content .dashboard-heading",
  "main.main-content .quick-journal",
  "main.main-content .dashboard-welcome",
  "main.main-content .daily-progress-strip",
  "[data-scroll-reveal]",
].join(",");

/** Reveal major content blocks as they enter the viewport, including later mounts. */
export function useScrollReveal() {
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (!("IntersectionObserver" in window) || !("MutationObserver" in window)) return;

    const observedTargets = new Set<Element>();
    const intersectionObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!observedTargets.has(entry.target)) continue;
          entry.target.classList.toggle("is-revealed", entry.isIntersecting);
        }
      },
      { rootMargin: "0px 0px -44px 0px", threshold: 0 },
    );

    const observeTarget = (element: Element) => {
      if (observedTargets.has(element)) return;
      observedTargets.add(element);
      element.classList.add("scroll-reveal");
      intersectionObserver.observe(element);
    };

    const observeWithin = (node: Node) => {
      if (!(node instanceof Element)) return;
      if (node.matches(REVEAL_TARGETS)) observeTarget(node);
      node.querySelectorAll(REVEAL_TARGETS).forEach(observeTarget);
    };

    const forgetWithin = (node: Node) => {
      if (!(node instanceof Element)) return;
      for (const target of observedTargets) {
        if (node !== target && !node.contains(target)) continue;
        intersectionObserver.unobserve(target);
        target.classList.remove("scroll-reveal", "is-revealed");
        observedTargets.delete(target);
      }
    };

    let currentRoot: HTMLElement | null = null;
    let rootMutationObserver: MutationObserver | null = null;

    const setRoot = (nextRoot: HTMLElement | null) => {
      if (nextRoot === currentRoot) return;
      rootMutationObserver?.disconnect();
      rootMutationObserver = null;
      if (currentRoot) forgetWithin(currentRoot);
      currentRoot = nextRoot;
      if (!currentRoot) return;

      observeWithin(currentRoot);
      rootMutationObserver = new MutationObserver((records) => {
        for (const record of records) {
          record.removedNodes.forEach(forgetWithin);
          record.addedNodes.forEach(observeWithin);
        }
      });
      rootMutationObserver.observe(currentRoot, { childList: true, subtree: true });
    };

    const syncRoot = () => {
      setRoot(document.querySelector<HTMLElement>("main.main-content"));
    };

    // The main page is absent during the welcome flow and is replaced on page
    // navigation, so watch the stable React mount point for root changes.
    syncRoot();
    const appMount = document.getElementById("root") ?? document.body;
    const appMutationObserver = new MutationObserver(() => syncRoot());
    appMutationObserver.observe(appMount, { childList: true, subtree: true });

    return () => {
      appMutationObserver.disconnect();
      rootMutationObserver?.disconnect();
      for (const target of observedTargets) {
        intersectionObserver.unobserve(target);
        target.classList.remove("scroll-reveal", "is-revealed");
      }
      intersectionObserver.disconnect();
    };
  }, []);
}
