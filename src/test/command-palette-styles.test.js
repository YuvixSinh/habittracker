import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const styles = readFileSync("src/styles/commandPalette.css", "utf8");

describe("quick command palette styling", () => {
  it("uses the shared theme and coordinated entrance and selection motion", () => {
    expect(styles).toContain("var(--surface)");
    expect(styles).toContain("var(--surface-raised)");
    expect(styles).toMatch(/border:\s*1px solid var\(--border\);/);
    expect(styles).toMatch(
      /outline:\s*2px solid color-mix\(in srgb, var\(--accent\) 12%, transparent\);/,
    );
    expect(styles).toMatch(/\.command-palette\s*\{[^}]*animation:\s*command-palette-in/);
    expect(styles).toMatch(/\.command-palette-item\s*\{[^}]*animation:\s*command-palette-item-in/);
    expect(styles).toContain(".command-palette-item.is-active::before");
    expect(styles).toContain("@keyframes command-palette-item-in");
  });

  it("respects reduced motion for the dropdown and its results", () => {
    const reducedMotion = styles.split("@media (prefers-reduced-motion: reduce)").at(-1) ?? "";
    expect(reducedMotion).toContain(".command-palette");
    expect(reducedMotion).toContain(".command-palette-item");
    expect(reducedMotion).toContain("animation: none;");
  });
});
