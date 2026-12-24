import React, { useEffect, useRef } from 'react';
import { Check } from 'lucide-react';

/**
 * Lightweight CSS-3D feature icons that describe each capability and tilt
 * toward the cursor (parallax), matching the WebGL OrbGL avatar's vibe without
 * a second GL context per card.
 *
 *  - globe  → multilingual (a rotating wireframe sphere)
 *  - shield → security (a layered, extruded shield with a check)
 *  - chart  → analytics (an isometric 3D bar chart)
 *
 * Each scene has its own perspective; the inner layer rotates to "look at" the
 * pointer. Continuous spin/float/pulse lives on nested elements so it never
 * fights the mouse transform. All motion is disabled under prefers-reduced-motion
 * (see index.css).
 */
export type Feature3DKind = 'globe' | 'shield' | 'chart';

const Globe: React.FC<{ size: number }> = ({ size }) => {
  const d = size * 0.84;
  const meridians = 6;
  return (
    <div className="absolute inset-0 grid place-items-center" style={{ transformStyle: 'preserve-3d' }}>
      <div
        className="absolute rounded-full"
        aria-hidden="true"
        style={{
          inset: '6%',
          background:
            'radial-gradient(circle at 50% 45%, rgba(56,189,248,0.6), rgba(34,211,238,0.25) 55%, transparent 72%)',
          filter: 'blur(8px)',
        }}
      />
      <div
        className="feature3d-spin relative"
        style={{ width: d, height: d, transformStyle: 'preserve-3d' }}
      >
        {/* Translucent glassy core */}
        <div
          className="absolute inset-0 rounded-full"
          style={{
            background:
              'radial-gradient(circle at 34% 28%, rgba(125,211,252,0.5), rgba(14,116,144,0.18) 60%, transparent 76%)',
            boxShadow: 'inset 0 0 14px rgba(34,211,238,0.45)',
          }}
        />
        {/* Meridians */}
        {Array.from({ length: meridians }).map((_, i) => (
          <div
            key={i}
            className="absolute inset-0 rounded-full"
            style={{
              border: '1.5px solid rgba(125,211,252,0.55)',
              transform: `rotateY(${(i * 180) / meridians}deg)`,
            }}
          />
        ))}
        {/* Equator */}
        <div
          className="absolute inset-0 rounded-full"
          style={{ border: '1.5px solid rgba(165,243,252,0.6)', transform: 'rotateX(82deg)' }}
        />
      </div>
    </div>
  );
};

const Shield: React.FC<{ size: number }> = ({ size }) => {
  const w = size * 0.6;
  const h = size * 0.72;
  const clip = 'polygon(50% 0%, 100% 16%, 100% 52%, 50% 100%, 0% 52%, 0% 16%)';
  // Stacked layers fake a solid extruded body; the first (front) is bright.
  const depths = [9, 5, 1, -3, -7, -9];
  return (
    <div
      className="feature3d-float absolute inset-0 grid place-items-center"
      style={{ transformStyle: 'preserve-3d' }}
    >
      <div
        className="absolute rounded-full"
        aria-hidden="true"
        style={{
          inset: '10%',
          background:
            'radial-gradient(circle at 50% 45%, rgba(16,185,129,0.55), rgba(45,212,191,0.2) 55%, transparent 72%)',
          filter: 'blur(8px)',
        }}
      />
      {depths.map((z, i) => (
        <div
          key={z}
          className="absolute"
          style={{
            width: w,
            height: h,
            clipPath: clip,
            background:
              i === 0
                ? 'linear-gradient(155deg,#6ee7b7,#14b8a6)'
                : 'linear-gradient(155deg,#0f766e,#064e3b)',
            transform: `translateZ(${z}px)`,
            boxShadow: i === 0 ? 'inset 0 2px 7px rgba(255,255,255,0.45)' : 'none',
          }}
        />
      ))}
      <Check
        className="relative text-white"
        strokeWidth={3.2}
        size={size * 0.3}
        style={{ transform: 'translateZ(22px)', filter: 'drop-shadow(0 1px 2px rgba(0,0,0,0.35))' }}
      />
    </div>
  );
};

const Chart: React.FC<{ size: number }> = ({ size }) => {
  const bars = [0.5, 0.78, 0.6, 1]; // height fractions, left→right
  const bw = size * 0.13;
  const gap = size * 0.07;
  const maxH = size * 0.62;
  // Isometric extrusion to the upper-right → reads as a solid 3D column.
  const extrude = Array.from({ length: 5 }, (_, k) => {
    const o = (k + 1) * 1.4;
    return `${o}px ${-o}px 0 ${k < 3 ? '#9d174d' : '#831843'}`;
  }).join(',');
  return (
    <div className="absolute inset-0 grid place-items-center" style={{ transformStyle: 'preserve-3d' }}>
      <div
        className="absolute rounded-full"
        aria-hidden="true"
        style={{
          inset: '8%',
          background:
            'radial-gradient(circle at 50% 60%, rgba(217,70,239,0.5), rgba(236,72,153,0.2) 55%, transparent 72%)',
          filter: 'blur(8px)',
        }}
      />
      <div className="relative" style={{ transformStyle: 'preserve-3d', transform: 'rotateX(14deg)' }}>
        {/* Grid floor for depth reference */}
        <div
          aria-hidden="true"
          style={{
            position: 'absolute',
            left: '50%',
            bottom: 0,
            width: size * 0.72,
            height: size * 0.48,
            transform: 'translateX(-50%) rotateX(90deg)',
            transformOrigin: 'bottom',
            backgroundImage:
              'linear-gradient(rgba(236,72,153,0.22) 1px,transparent 1px),linear-gradient(90deg,rgba(236,72,153,0.22) 1px,transparent 1px)',
            backgroundSize: '9px 9px',
            opacity: 0.55,
          }}
        />
        <div className="flex items-end" style={{ gap, transformStyle: 'preserve-3d' }}>
          {bars.map((f, i) => (
            <div
              key={i}
              className="feature3d-bar rounded-t-[2px]"
              style={{
                width: bw,
                height: maxH * f,
                background: 'linear-gradient(to top,#db2777,#f9a8d4)',
                boxShadow: extrude,
                transformOrigin: 'bottom',
                animationDelay: `${i * 0.18}s`,
              }}
            />
          ))}
        </div>
      </div>
    </div>
  );
};

const Feature3D: React.FC<{ kind: Feature3DKind; size?: number }> = ({ kind, size = 72 }) => {
  const tiltRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const el = tiltRef.current;
    if (!el) return;
    let raf = 0;
    const onMove = (e: MouseEvent) => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const r = el.getBoundingClientRect();
        const cx = r.left + r.width / 2;
        const cy = r.top + r.height / 2;
        const dx = (e.clientX - cx) / Math.max(window.innerWidth, 1);
        const dy = (e.clientY - cy) / Math.max(window.innerHeight, 1);
        const ry = Math.max(-22, Math.min(22, dx * 75));
        const rx = Math.max(-22, Math.min(22, -dy * 75));
        el.style.setProperty('--rx', `${rx.toFixed(2)}deg`);
        el.style.setProperty('--ry', `${ry.toFixed(2)}deg`);
      });
    };
    window.addEventListener('mousemove', onMove);
    return () => {
      window.removeEventListener('mousemove', onMove);
      cancelAnimationFrame(raf);
    };
  }, []);

  return (
    <div className="relative" style={{ width: size, height: size, perspective: 600 }}>
      <div
        ref={tiltRef}
        className="feature3d-tilt absolute inset-0"
        style={{
          transformStyle: 'preserve-3d',
          transform: 'rotateX(var(--rx,0deg)) rotateY(var(--ry,0deg))',
        }}
      >
        {kind === 'globe' && <Globe size={size} />}
        {kind === 'shield' && <Shield size={size} />}
        {kind === 'chart' && <Chart size={size} />}
      </div>
    </div>
  );
};

export default Feature3D;
