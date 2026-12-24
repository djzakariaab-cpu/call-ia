import React, { useEffect, useRef } from 'react';

/**
 * Scroll-driven 3D reveal. Wrap a block and, as it scrolls through the
 * viewport, the inner layer "stands up" out of a tilted plane — rotateX eases
 * from `rotate`→0, it lifts up by `lift`px and fades in. The transform is
 * recomputed from the element's distance to the viewport centre on every scroll
 * frame (rAF-throttled, and only while intersecting), so it tracks the scroll
 * position rather than firing a one-shot animation. Disabled under
 * prefers-reduced-motion.
 */
interface Reveal3DProps {
  children: React.ReactNode;
  className?: string;
  /** Starting rotateX (deg) when the block sits low in the viewport. */
  rotate?: number;
  /** Vertical travel (px) consumed during the reveal. */
  lift?: number;
  /** Perspective depth of the 3D stage. */
  perspective?: number;
  style?: React.CSSProperties;
}

const Reveal3D: React.FC<Reveal3DProps> = ({
  children,
  className = '',
  rotate = 12,
  lift = 56,
  perspective = 1100,
  style,
}) => {
  const wrapRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const wrap = wrapRef.current;
    const inner = innerRef.current;
    if (!wrap || !inner) return;

    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      inner.style.transform = 'none';
      inner.style.opacity = '1';
      return;
    }

    let raf = 0;
    let inView = false;

    const update = () => {
      raf = 0;
      const r = wrap.getBoundingClientRect();
      const vh = window.innerHeight || 1;
      // 0 when the block's centre has reached ~45% up the viewport (settled),
      // 1 when its centre is still a full viewport-height below that point.
      const center = r.top + r.height / 2;
      const p = Math.max(0, Math.min(1, (center - vh * 0.45) / (vh * 0.55)));
      const eased = p * p; // ease-in so it locks crisply as it settles
      inner.style.transform = `rotateX(${(eased * rotate).toFixed(2)}deg) translateY(${(
        eased * lift
      ).toFixed(1)}px)`;
      inner.style.opacity = (1 - eased * 0.9).toFixed(3);
    };

    const onScroll = () => {
      if (inView && !raf) raf = requestAnimationFrame(update);
    };

    const io = new IntersectionObserver(
      (entries) => {
        inView = entries[0].isIntersecting;
        if (inView && !raf) raf = requestAnimationFrame(update);
      },
      { threshold: 0 }
    );
    io.observe(wrap);
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    update();

    return () => {
      io.disconnect();
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [rotate, lift]);

  return (
    <div ref={wrapRef} className={className} style={{ perspective, ...style }}>
      <div
        ref={innerRef}
        style={{
          transformStyle: 'preserve-3d',
          willChange: 'transform, opacity',
          transform: `rotateX(${rotate}deg) translateY(${lift}px)`,
          opacity: 0.1,
        }}
      >
        {children}
      </div>
    </div>
  );
};

export default Reveal3D;
