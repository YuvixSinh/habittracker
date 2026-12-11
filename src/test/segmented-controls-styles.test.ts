// @ts-expect-error Vitest runs in Node; the application does not import this test file.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const styles = readFileSync("src/styles/globals.css", "utf8");
const themeStyles = readFileSync("src/styles/theme.css", "utf8");

function groupedRule(selector: string) {
  const escapedSelector = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = styles.match(new RegExp(`${escapedSelector}\\s*\\{([^}]*)\\}`));
  return match?.[1] ?? "";
}

describe("shared segmented control styles", () => {
  it("uses consistent wrapper spacing for all four controls", () => {
    const wrapperRule = groupedRule(
      ".summary-view-switch,\n.planner-view-switch,\n.focus-modes,\n.dashboard-section-switcher",
    );

    expect(wrapperRule).toMatch(/gap:\s*3px/);
    expect(wrapperRule).toMatch(/padding:\s*3px/);
  });

  it("uses consistent button sizing and typography for all four controls", () => {
    const buttonRule = groupedRule(
      ".summary-view-switch button,\n.planner-view-switch button,\n.focus-modes button,\n.dashboard-section-switcher button",
    );

    expect(buttonRule).toMatch(/min-height:\s*36px/);
    expect(buttonRule).toMatch(/padding:\s*0\s+12px/);
    expect(buttonRule).toMatch(/border-radius:\s*7px/);
    expect(buttonRule).toMatch(/font-size:\s*13px/);
    expect(buttonRule).toMatch(/font-weight:\s*550/);
  });
});

describe("dark theme palette", () => {
  it("uses a black canvas and neutral grayscale surfaces and accent", () => {
    const darkRoot = themeStyles.match(/:root\s*\{([^}]*)\}/)?.[1] ?? "";

    expect(darkRoot).toMatch(/--canvas:\s*#000000/);
    expect(darkRoot).toMatch(/--surface:\s*#0b0b0b/);
    expect(darkRoot).toMatch(/--surface-raised:\s*#141414/);
    expect(darkRoot).toMatch(/--accent:\s*#d0d0d0/);
    expect(darkRoot).toMatch(/--border:\s*#303030/);
  });
});
