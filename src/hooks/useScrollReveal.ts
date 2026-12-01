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
export function useScrollReveal(page: string, dashboardSection: string, welcomeStage: string) {
  useEffect(() => {
    const root = document.querySelector<HTMLElement>("main.main-content");
    if (!root || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (!("IntersectionObserver" in window) || !("MutationObserver" in window)) return;

    const revealedTargets = new Set<Element>();
    const intersectionObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          entry.target.classList.add("is-revealed");
          intersectionObserver.unobserve(entry.target);
        }
      },
      { rootMargin: "0px 0px -44px 0px", threshold: 0 },
    );

    const observeTarget = (element: Element) => {
      if (revealedTargets.has(element)) return;
      revealedTargets.add(element);
      element.classList.add("scroll-reveal");
      intersectionObserver.observe(element);
    };

    const observeWithin = (node: Node) => {
      if (!(node instanceof Element)) return;
      if (node.matches(REVEAL_TARGETS)) observeTarget(node);
      node.querySelectorAll(REVEAL_TARGETS).forEach(observeTarget);
    };

    observeWithin(root);

    const mutationObserver = new MutationObserver((records) => {
      for (const record of records) {
        record.addedNodes.forEach(observeWithin);
      }
    });
    mutationObserver.observe(root, { childList: true, subtree: true });

    return () => {
      mutationObserver.disconnect();
      intersectionObserver.disconnect();
      for (const target of revealedTargets) {
        target.classList.remove("scroll-reveal", "is-revealed");
      }
    };
  }, [page, dashboardSection, welcomeStage]);
}
