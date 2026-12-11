import { describe, expect, it } from "vitest";
import { nearestChartPoint } from "../components/chartHitTesting";

type AffineTransform = {
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
};

function installScreenTransform(svg: SVGSVGElement, transform: AffineTransform) {
  Object.defineProperty(svg, "getScreenCTM", {
    configurable: true,
    value: () => ({
      inverse: () => ({
        a: 1 / transform.a,
        b: 0,
        c: 0,
        d: 1 / transform.d,
        e: -transform.e / transform.a,
        f: -transform.f / transform.d,
      }),
    }),
  });
  Object.defineProperty(svg, "createSVGPoint", {
    configurable: true,
    value: () => ({
      x: 0,
      y: 0,
      matrixTransform(inverse: AffineTransform) {
        return {
          x: this.x * inverse.a + this.y * inverse.c + inverse.e,
          y: this.x * inverse.b + this.y * inverse.d + inverse.f,
        };
      },
    }),
  });
}

describe("nearestChartPoint coordinate conversion", () => {
  it("maps a scaled and offset screen point back into SVG data coordinates", () => {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    installScreenTransform(svg, { a: 2.5, b: 0, c: 0, d: 0.5, e: 100, f: 40 });
    const points = [
      { date: "2026-12-01", x: 20, y: 30 },
      { date: "2026-12-02", x: 80, y: 90 },
    ];

    const nearest = nearestChartPoint(svg, { clientX: 155, clientY: 56 }, points);

    expect(nearest).toBe(points[0]);
  });
});
