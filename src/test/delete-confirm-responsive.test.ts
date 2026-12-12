// @ts-expect-error Vitest runs in Node; the application does not import this test file.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const styles = readFileSync("src/styles/globals.css", "utf8");

describe("habit delete confirmation short-window layout", () => {
  it("keeps the alert within the viewport and scrollable when needed", () => {
    const dialogRule = styles.match(/\.delete-confirm-dialog\s*\{([^}]*)\}/)?.[1] ?? "";

    expect(dialogRule).toMatch(/max-height:\s*calc\(100dvh\s*-\s*40px\)/);
    expect(dialogRule).toMatch(/overflow-y:\s*auto/);
    expect(dialogRule).toMatch(/overscroll-behavior:\s*contain/);
  });
});
