import React, { useRef } from "react";

/**
 * A card that tilts toward the pointer in 3D with a soft moving highlight.
 * Pure CSS transforms; disabled automatically for touch input and for users
 * who prefer reduced motion (see `.tilt-card` in index.css).
 */
export default function TiltCard({
  className = "",
  children,
  maxTilt = 10,
  as: Tag = "div",
  ...rest
}: React.HTMLAttributes<HTMLElement> & {
  maxTilt?: number;
  as?: React.ElementType;
}) {
  const ref = useRef<HTMLElement>(null);

  const onPointerMove = (e: React.PointerEvent<HTMLElement>) => {
    if (e.pointerType !== "mouse") return;
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width;
    const py = (e.clientY - r.top) / r.height;
    el.style.setProperty("--tilt-x", `${(0.5 - py) * maxTilt}deg`);
    el.style.setProperty("--tilt-y", `${(px - 0.5) * maxTilt}deg`);
    el.style.setProperty("--glare-x", `${px * 100}%`);
    el.style.setProperty("--glare-y", `${py * 100}%`);
  };

  const onPointerLeave = () => {
    const el = ref.current;
    if (!el) return;
    el.style.setProperty("--tilt-x", "0deg");
    el.style.setProperty("--tilt-y", "0deg");
  };

  return (
    <Tag
      ref={ref}
      className={`tilt-card ${className}`}
      onPointerMove={onPointerMove}
      onPointerLeave={onPointerLeave}
      {...rest}
    >
      {children}
    </Tag>
  );
}
