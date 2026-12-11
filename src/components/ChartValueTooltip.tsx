type ChartValueTooltipProps = {
  centerPercent: number;
  topPercent: number;
  width: number;
  lines: string[];
};

export default function ChartValueTooltip({
  centerPercent,
  topPercent,
  width,
  lines,
}: ChartValueTooltipProps) {
  const halfWidth = width / 2;

  return (
    <div
      className="chart-value-tooltip-html"
      aria-hidden="true"
      style={{
        left: `clamp(${halfWidth}px, ${centerPercent}%, calc(100% - ${halfWidth}px))`,
        top: `${topPercent}%`,
        width: `${width}px`,
      }}
    >
      {lines.map((line, index) =>
        index === 0 ? <span key={line}>{line}</span> : <small key={line}>{line}</small>,
      )}
    </div>
  );
}
