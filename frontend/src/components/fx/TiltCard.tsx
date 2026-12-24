import React, { useRef } from 'react';

/**
 * True-3D tilt card: rotates in perspective toward the cursor and tracks a
 * glare highlight under it. DOM-only (CSS variables + transforms), no
 * re-renders while moving.
 */
interface TiltCardProps extends React.HTMLAttributes<HTMLDivElement> {
  maxTilt?: number; // degrees
  glare?: boolean;
  lift?: boolean; // translateZ pop on hover
  children: React.ReactNode;
}

const TiltCard: React.FC<TiltCardProps> = ({
  maxTilt = 8,
  glare = true,
  lift = true,
  children,
  className = '',
  style,
  ...rest
}) => {
  const ref = useRef<HTMLDivElement>(null);

  const onMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width; // 0..1
    const py = (e.clientY - rect.top) / rect.height;
    const rx = (0.5 - py) * maxTilt * 2;
    const ry = (px - 0.5) * maxTilt * 2;
    el.style.transform = `perspective(900px) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg)${
      lift ? ' translateZ(10px)' : ''
    }`;
    el.style.setProperty('--glare-x', `${(px * 100).toFixed(1)}%`);
    el.style.setProperty('--glare-y', `${(py * 100).toFixed(1)}%`);
    el.style.setProperty('--glare-o', '1');
  };

  const onLeave = () => {
    const el = ref.current;
    if (!el) return;
    el.style.transform = 'perspective(900px) rotateX(0deg) rotateY(0deg) translateZ(0)';
    el.style.setProperty('--glare-o', '0');
  };

  return (
    <div
      ref={ref}
      onMouseMove={onMove}
      onMouseLeave={onLeave}
      className={`tilt-card relative ${className}`}
      style={style}
      {...rest}
    >
      {children}
      {glare && <div className="tilt-glare" aria-hidden="true" />}
    </div>
  );
};

export default TiltCard;
