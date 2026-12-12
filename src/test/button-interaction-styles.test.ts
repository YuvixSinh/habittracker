// @ts-expect-error Vitest runs in Node; the application does not import this test file.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const styles = readFileSync("src/styles/globals.css", "utf8");

describe("shared button interaction styles", () => {
  it("gives every button a visible focus ring and pointer hover/press feedback", () => {
    expect(styles).toMatch(
      /button:focus-visible,\s*\[tabindex\]:focus-visible\s*\{[^}]*outline:\s*3px solid var\(--focus\);[^}]*outline-offset:\s*3px;/,
    );
    expect(styles).toMatch(/button:not\(:disabled\):hover\s*\{[^}]*translate:\s*0 -1px;/);
    expect(styles).toMatch(/button:not\(:disabled\):active\s*\{[^}]*translate:\s*0 1px;/);
    expect(styles).toMatch(/button:not\(:disabled\):active\s*\{[^}]*transform:\s*scale\(0\.985\);/);
  });

  it("removes shared hover and press motion when reduced motion is requested", () => {
    expect(styles).toMatch(
      /@media \(prefers-reduced-motion: reduce\)\s*\{\s*button:not\(:disabled\)\s*\{\s*translate:\s*none;\s*\}\s*button:not\(:disabled\):hover,\s*button:not\(:disabled\):active\s*\{\s*translate:\s*none;\s*\}\s*\}/,
    );
    expect(styles).toMatch(
      /button:not\(:disabled\):active,\s*\.primary-button:hover:not\(:disabled\),[\s\S]*?transform:\s*none;/,
    );
  });
});
