import { useEffect, useRef, useState } from "react";
import "./animated-number.css";

/** Animate changed values while exposing the final value to assistive technology. */
export function AnimatedNumber({
  value,
  suffix = "",
  emptyLabel = "—",
}: {
  value: number | null;
  suffix?: string;
  emptyLabel?: string;
}) {
  const [display, setDisplay] = useState(value ?? 0);
  const displayed = useRef(value ?? 0);

  useEffect(() => {
    if (value === null) {
      displayed.current = 0;
      setDisplay(0);
      return;
    }
    const motion = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    let frame = 0;
    const finish = () => {
      cancelAnimationFrame(frame);
      displayed.current = value;
      setDisplay(value);
    };
    if (motion?.matches || typeof requestAnimationFrame !== "function") {
      finish();
      return;
    }
    const start = displayed.current;
    if (start === value) return;
    let started: number | undefined;
    const tick = (now: number) => {
      started ??= now;
      const progress = Math.min(1, (now - started) / 420);
      const eased = 1 - (1 - progress) ** 3;
      const next = progress === 1 ? value : Math.round(start + (value - start) * eased);
      displayed.current = next;
      setDisplay(next);
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    const onMotionChange = () => {
      if (motion?.matches) finish();
    };
    motion?.addEventListener("change", onMotionChange);
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      motion?.removeEventListener("change", onMotionChange);
    };
  }, [value]);

  if (value === null) return <span>{emptyLabel}</span>;

  return (
    <span className="animated-number">
      <span aria-hidden="true">
        {display}
        {suffix}
      </span>
      <span className="sr-only">
        {value}
        {suffix}
      </span>
    </span>
  );
}
