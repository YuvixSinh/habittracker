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

export function nearestChartPoint<T extends { x: number; y: number }>(
  svg: SVGSVGElement | null,
  event: { clientX: number; clientY: number },
  points: T[],
): T | null {
  if (!svg || points.length === 0) return null;

  let pointer: { x: number; y: number } | null = null;
  const matrix = typeof svg.getScreenCTM === "function" ? svg.getScreenCTM() : null;
  if (matrix && typeof svg.createSVGPoint === "function") {
    const screenPoint = svg.createSVGPoint();
    screenPoint.x = event.clientX;
    screenPoint.y = event.clientY;
    const localPoint = screenPoint.matrixTransform(matrix.inverse());
    pointer = { x: localPoint.x, y: localPoint.y };
  } else {
    const rect = svg.getBoundingClientRect();
    const viewBox = svg
      .getAttribute("viewBox")
      ?.trim()
      .split(/[\s,]+/)
      .map(Number);
    if (rect.width > 0 && rect.height > 0 && viewBox?.length === 4) {
      pointer = {
        x: viewBox[0] + ((event.clientX - rect.left) / rect.width) * viewBox[2],
        y: viewBox[1] + ((event.clientY - rect.top) / rect.height) * viewBox[3],
      };
    }
  }

  if (!pointer) return null;
  let closest = points[0];
  let closestDistance = Number.POSITIVE_INFINITY;
  for (const point of points) {
    const distance = Math.hypot(point.x - pointer.x, point.y - pointer.y);
    if (distance < closestDistance) {
      closest = point;
      closestDistance = distance;
    }
  }
  return closest;
}
