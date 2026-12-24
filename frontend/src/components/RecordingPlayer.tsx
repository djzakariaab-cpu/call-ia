import React, { useEffect, useRef, useState } from 'react';
import WaveSurfer from 'wavesurfer.js';
import { Play, Pause } from 'lucide-react';
import { fetchRecording } from '../lib/api';

// Waveform player for a single recording URL (powered by wavesurfer.js).
const RecordingPlayer: React.FC<{ url: string }> = ({ url }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const wsRef = useRef<WaveSurfer | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!containerRef.current) return;
    const abort = new AbortController();
    setReady(false);
    setError('');

    const ws = WaveSurfer.create({
      container: containerRef.current,
      height: 40,
      waveColor: 'rgba(148, 163, 184, 0.35)',
      progressColor: '#818cf8',
      cursorColor: '#e879f9',
      barWidth: 2,
      barGap: 1,
    });
    wsRef.current = ws;

    ws.on('ready', () => setReady(true));
    ws.on('play', () => setIsPlaying(true));
    ws.on('pause', () => setIsPlaying(false));
    ws.on('finish', () => setIsPlaying(false));
    ws.on('error', () => setError('Recording not available'));

    fetchRecording(url, abort.signal)
      .then((blob) => {
        if (!abort.signal.aborted) return ws.loadBlob(blob);
      })
      .catch(() => {
        if (!abort.signal.aborted) setError('Recording not available');
      });

    return () => {
      abort.abort();
      ws.destroy();
    };
  }, [url]);

  return (
    <div className="flex items-center space-x-3">
      <button
        type="button"
        onClick={() => wsRef.current?.playPause()}
        disabled={!ready}
        className="flex-shrink-0 h-9 w-9 rounded-full bg-gradient-to-r from-indigo-500 to-violet-500 shadow-lg shadow-indigo-500/30 text-white flex items-center justify-center hover:from-indigo-400 hover:to-violet-400 disabled:opacity-40"
      >
        {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
      </button>
      <div ref={containerRef} className="flex-1 min-w-0" />
      {error && <span className="text-xs text-rose-400 flex-shrink-0">{error}</span>}
    </div>
  );
};

export default RecordingPlayer;
