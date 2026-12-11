// @ts-expect-error Vitest runs in Node; the application does not import this test file.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const styles = readFileSync("src/styles/globals.css", "utf8");

function ruleFor(selector: string) {
  const selectorIndex = styles.indexOf(selector);
  if (selectorIndex < 0) return "";
  const bodyStart = styles.indexOf("{", selectorIndex);
  const bodyEnd = styles.indexOf("}", bodyStart);
  return bodyStart < 0 || bodyEnd < 0 ? "" : styles.slice(bodyStart + 1, bodyEnd);
}

describe("Planner calendar period toolbar layout", () => {
  it("keeps previous and next arrows in fixed columns around the period label", () => {
    const navigationRule = ruleFor(".planner-calendar-toolbar .planner-month-nav");
    const labelRule = ruleFor(".planner-calendar-toolbar .planner-month-nav > strong");

    expect(navigationRule).toMatch(/display:\s*grid/);
    expect(navigationRule).toMatch(/grid-template-columns:\s*38px\s+minmax\(0,\s*1fr\)\s+38px/);
    expect(navigationRule).toMatch(/flex:\s*0\s+1\s+360px/);
    expect(labelRule).toMatch(/overflow:\s*hidden/);
    expect(labelRule).toMatch(/text-overflow:\s*ellipsis/);
    expect(labelRule).toMatch(/white-space:\s*nowrap/);
  });
});
