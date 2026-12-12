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
    const motionPreference = window.matchMedia("(prefers-reduced-motion: reduce)");
    let reducedMotion = motionPreference.matches;
    const canObserve = "IntersectionObserver" in window && "MutationObserver" in window;
    const observedTargets = new Set<Element>();
    let intersectionObserver: IntersectionObserver | null = null;
    let currentRoot: HTMLElement | null = null;
    let rootMutationObserver: MutationObserver | null = null;
    let appMutationObserver: MutationObserver | null = null;

    const observeTarget = (element: Element) => {
      if (!intersectionObserver || observedTargets.has(element)) return;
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
        intersectionObserver?.unobserve(target);
        target.classList.remove("scroll-reveal", "is-revealed");
        observedTargets.delete(target);
      }
    };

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

    const stopObserving = () => {
      appMutationObserver?.disconnect();
      appMutationObserver = null;
      rootMutationObserver?.disconnect();
      rootMutationObserver = null;
      if (currentRoot) forgetWithin(currentRoot);
      currentRoot = null;
      for (const target of observedTargets) {
        intersectionObserver?.unobserve(target);
        target.classList.remove("scroll-reveal", "is-revealed");
      }
      observedTargets.clear();
      intersectionObserver?.disconnect();
      intersectionObserver = null;
    };

    const startObserving = () => {
      if (reducedMotion || !canObserve || intersectionObserver) return;
      intersectionObserver = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (!observedTargets.has(entry.target)) continue;
            entry.target.classList.toggle("is-revealed", entry.isIntersecting);
          }
        },
        { rootMargin: "0px 0px -44px 0px", threshold: 0 },
      );

      // The main page is absent during the welcome flow and is replaced on page
      // navigation, so watch the stable React mount point for root changes.
      syncRoot();
      const appMount = document.getElementById("root") ?? document.body;
      appMutationObserver = new MutationObserver(() => syncRoot());
      appMutationObserver.observe(appMount, { childList: true, subtree: true });
    };

    const onMotionPreferenceChange = (event: MediaQueryListEvent) => {
      reducedMotion = event.matches;
      if (reducedMotion) stopObserving();
      else startObserving();
    };
    motionPreference.addEventListener("change", onMotionPreferenceChange);
    startObserving();

    return () => {
      motionPreference.removeEventListener("change", onMotionPreferenceChange);
      stopObserving();
    };
  }, []);
}
