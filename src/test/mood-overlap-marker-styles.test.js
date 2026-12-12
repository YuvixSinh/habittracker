import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const styles = readFileSync("src/styles/globals.css", "utf8");

function ruleFor(selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return styles.match(new RegExp(`${escaped}\\s*\\{([^}]*)\\}`))?.[1] ?? "";
}

describe("equal mood and energy marker styles", () => {
  it("uses distinct danger and success colors for overlapping daily and monthly scores", () => {
    expect(ruleFor(".mood-point-overlap-ring")).toMatch(
      /fill:\s*var\(--surface\);[\s\S]*stroke:\s*var\(--danger\);/,
    );
    expect(ruleFor(".mood-point-overlap-core")).toMatch(
      /fill:\s*var\(--success\);[\s\S]*stroke:\s*var\(--surface\);/,
    );
    expect(ruleFor(".monthly-mood-overlap")).toMatch(
      /fill:\s*var\(--success\);[\s\S]*stroke:\s*var\(--danger\);/,
    );
    expect(ruleFor(".mood-chart-legend i.monthly-overlap-key")).toMatch(
      /border:\s*2px solid var\(--danger\);[\s\S]*background:\s*var\(--success\);/,
    );
  });
});
