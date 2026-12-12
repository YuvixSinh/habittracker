// @ts-expect-error Vitest runs in Node; the application does not import this test file.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const styles = readFileSync("src/styles/globals.css", "utf8");
const forcedColorsIndex = styles.lastIndexOf("@media (forced-colors: active)");
const forcedColorsStyles = forcedColorsIndex < 0 ? "" : styles.slice(forcedColorsIndex);
const forcedColorsRule =
  forcedColorsStyles.match(
    /\.todo-add-form input:focus-visible,\s*\.numeric-cell:focus-visible\s*\{([^}]*)\}/,
  )?.[1] ?? "";

function ruleFor(selector: string, source = styles) {
  const escapedSelector = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = source.match(new RegExp(`${escapedSelector}\\s*\\{([^}]*)\\}`));
  return match?.[1] ?? "";
}

describe("keyboard focus styles", () => {
  it("gives numeric habit inputs a distinct focus-visible outline", () => {
    const numericCellRule = ruleFor(".numeric-cell:focus-visible");

    expect(numericCellRule).toMatch(/outline:\s*3px solid var\(--focus\)/);
    expect(numericCellRule).toMatch(/outline-offset:\s*2px/);
  });

  it("uses system focus colors for task inputs in forced-colors mode", () => {
    expect(forcedColorsStyles).not.toBe("");
    expect(forcedColorsStyles).toMatch(
      /\.todo-add-form input:focus-visible,\s*\.numeric-cell:focus-visible/,
    );
    expect(forcedColorsRule).toMatch(/outline:\s*2px solid Highlight/);
    expect(forcedColorsRule).toMatch(/border-color:\s*Highlight/);
    expect(forcedColorsRule).toMatch(/box-shadow:\s*none/);
  });
});
