import React from 'react';

/**
 * A thin ring of pulsing bars around an orb — the "live call" waveform look.
 * Decorative (CSS-animated, staggered). For genuine audio reactivity, drive an
 * orb's mic input instead; the dashboard has no call audio to react to.
 */
interface EqualizerRingProps {
  size: number;
  bars?: number;
  color?: string;
  /** Tints the bars to match an orb's hue rotation. */
  hue?: number;
}

const EqualizerRing: React.FC<EqualizerRingProps> = ({
  size,
  bars = 36,
  color,
  hue = 0,
}) => {
  const barColor = color || `hsla(${(280 + hue) % 360}, 90%, 78%, 0.95)`;
  const glow = `hsla(${(280 + hue) % 360}, 90%, 65%, 0.7)`;
  const radius = size * 0.5 + 4;
  return (
    <div className="absolute inset-0 pointer-events-none" aria-hidden="true">
      {Array.from({ length: bars }).map((_, i) => {
        const angle = (i / bars) * 360;
        // Stagger so the pulse travels around the ring like a waveform.
        const delay = ((i % 9) / 9) * 1.1;
        return (
          <span
            key={i}
            className="absolute left-1/2 top-1/2"
            style={{ transform: `translate(-50%, -50%) rotate(${angle}deg) translateY(-${radius}px)` }}
          >
            <span
              className="eq-bar"
              style={{
                background: barColor,
                boxShadow: `0 0 4px ${glow}`,
                animationDelay: `${delay}s`,
              }}
            />
          </span>
        );
      })}
    </div>
  );
};

export default EqualizerRing;
