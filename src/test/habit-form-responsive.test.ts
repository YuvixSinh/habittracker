// @ts-expect-error Vitest runs in Node; the application does not import this test file.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const styles = readFileSync("src/styles/globals.css", "utf8");

describe("habit form short-window layout", () => {
  it("keeps the form within the viewport and lets its contents scroll", () => {
    const habitFormRule = styles.match(/\.habit-form\s*\{([^}]*)\}/)?.[1] ?? "";

    expect(habitFormRule).toMatch(/max-height:\s*calc\(100dvh\s*-\s*40px\)/);
    expect(habitFormRule).toMatch(/overflow-y:\s*auto/);
    expect(habitFormRule).toMatch(/overscroll-behavior:\s*contain/);
  });
});
