import React, { useEffect, useRef } from 'react';

/**
 * Soft spotlight that follows the cursor across the whole page.
 * Writes the position straight to the element style inside rAF — zero
 * React re-renders.
 */
const CursorGlow: React.FC = () => {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let raf = 0;
    let x = window.innerWidth / 2;
    let y = window.innerHeight / 3;
    let tx = x;
    let ty = y;

    const onMove = (e: MouseEvent) => {
      tx = e.clientX;
      ty = e.clientY;
    };

    const step = () => {
      // Ease toward the cursor for a trailing, liquid feel.
      x += (tx - x) * 0.12;
      y += (ty - y) * 0.12;
      const el = ref.current;
      if (el) {
        el.style.background = `radial-gradient(600px circle at ${x}px ${y}px, rgba(99, 102, 241, 0.10), rgba(168, 85, 247, 0.04) 40%, transparent 65%)`;
      }
      raf = requestAnimationFrame(step);
    };

    window.addEventListener('mousemove', onMove);
    raf = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('mousemove', onMove);
    };
  }, []);

  return <div ref={ref} className="pointer-events-none fixed inset-0 z-0" aria-hidden="true" />;
};

export default CursorGlow;
