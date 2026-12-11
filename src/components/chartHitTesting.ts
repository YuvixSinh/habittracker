export function nearestChartHitTarget(
  svg: SVGSVGElement | null,
  event: { clientX: number; clientY: number; target: EventTarget | null },
): SVGElement | null {
  if (!svg) return null;
  const matrix = typeof svg.getScreenCTM === "function" ? svg.getScreenCTM() : null;
  if (!matrix) {
    return event.target instanceof Element
      ? event.target.closest<SVGElement>(".chart-hit-target")
      : null;
  }

  let closest: SVGElement | null = null;
  let closestDistance = Number.POSITIVE_INFINITY;
  const point = svg.createSVGPoint();
  for (const target of svg.querySelectorAll<SVGElement>(
    ".chart-hit-target[data-chart-x][data-chart-y]",
  )) {
    point.x = Number(target.dataset.chartX);
    point.y = Number(target.dataset.chartY);
    const screenPoint = point.matrixTransform(matrix);
    const distance = Math.hypot(screenPoint.x - event.clientX, screenPoint.y - event.clientY);
    if (distance < closestDistance) {
      closest = target;
      closestDistance = distance;
    }
  }

  return closestDistance <= 16 ? closest : null;
}
