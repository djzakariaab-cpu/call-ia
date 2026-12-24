import React from 'react';

/**
 * A voice-AI "orb" — a glossy, animated 3D sphere used as a calling agent's
 * avatar/logo: a rotating plasma swirl under glass, a specular highlight, a rim
 * light, and a pulsing energy halo. Evokes the ElevenLabs conversational orb
 * while staying on the app's aurora palette (their mark is trademarked, so this
 * is an original take). Styles live in index.css (.orb*).
 */
interface VoiceOrbProps {
  size?: number;
  className?: string;
  /** Breathing/spin/glow animation — on by default; off for dense lists. */
  live?: boolean;
}

const VoiceOrb: React.FC<VoiceOrbProps> = ({ size = 48, className = '', live = true }) => {
  const s = `${size}px`;
  return (
    <div
      className={`orb ${live ? '' : 'orb--static'} ${className}`}
      style={{ width: s, height: s }}
      aria-hidden="true"
    >
      <div className="orb-glow" />
      <div className="orb-body">
        <div className="orb-swirl" />
        <div className="orb-gloss" />
        <div className="orb-sheen" />
      </div>
      <div className="orb-rim" />
    </div>
  );
};

export default VoiceOrb;
