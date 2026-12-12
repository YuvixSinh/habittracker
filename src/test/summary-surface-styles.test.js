import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const weeklyReview = readFileSync("src/styles/weeklyReview.css", "utf8");
const weeklyStudyGoal = readFileSync("src/styles/weeklyStudyGoal.css", "utf8");

function ruleFor(styles, selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return styles.match(new RegExp(`${escaped}\\s*\\{([^}]*)\\}`))?.[1] ?? "";
}

function expectNoCardChrome(rule) {
  expect(rule).not.toMatch(/^\s*border(?:-[\w-]+)?\s*:/m);
  expect(rule).not.toMatch(/^\s*border-radius\s*:/m);
  expect(rule).not.toMatch(/^\s*background\s*:/m);
}

describe("weekly summary surface styles", () => {
  it("uses flat transparent wrappers and avoids nested metric cards", () => {
    for (const rule of [
      ruleFor(weeklyReview, ".weekly-review"),
      ruleFor(weeklyStudyGoal, ".weekly-study-goal"),
    ]) {
      expect(rule).toMatch(/border:\s*0;/);
      expect(rule).toMatch(/border-radius:\s*0;/);
      expect(rule).toMatch(/background:\s*transparent;/);
      expect(rule).toMatch(/padding:\s*18px 0;/);
    }

    for (const rule of [
      ruleFor(weeklyReview, ".weekly-review-metric"),
      ruleFor(weeklyReview, ".weekly-review-rhythm"),
      ruleFor(weeklyReview, ".weekly-review-empty"),
      ruleFor(weeklyStudyGoal, ".weekly-study-goal-empty"),
    ]) {
      expect(rule).not.toBe("");
      expectNoCardChrome(rule);
    }
  });

  it("keeps responsive, focus, reduced-motion, and forced-colors treatments", () => {
    expect(weeklyReview).toContain("@container weekly-review (max-width: 640px)");
    expect(weeklyStudyGoal).toContain("@media (max-width: 480px)");
    expect(weeklyStudyGoal).toMatch(
      /\.weekly-study-goal button:focus-visible,[\s\S]*?outline: 3px solid var\(--focus\);/,
    );
    expect(weeklyReview).toMatch(
      /@media \(prefers-reduced-motion: reduce\)[\s\S]*?transition: none;/,
    );
    expect(weeklyStudyGoal).toMatch(
      /@media \(prefers-reduced-motion: reduce\)[\s\S]*?transition: none;/,
    );
    expect(weeklyReview).toContain("background: Highlight;");
    expect(weeklyStudyGoal).toContain("background: Highlight;");
  });
});
