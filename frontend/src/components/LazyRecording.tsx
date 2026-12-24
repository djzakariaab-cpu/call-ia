import React, { useState } from 'react';
import { Play } from 'lucide-react';
import RecordingPlayer from './RecordingPlayer';

// Downloads the recording only once asked for (lists can show many calls).
const LazyRecording: React.FC<{ url: string }> = ({ url }) => {
  const [open, setOpen] = useState(false);
  if (open) {
    return (
      <div className="mt-2">
        <RecordingPlayer url={url} />
      </div>
    );
  }
  return (
    <button
      type="button"
      onClick={() => setOpen(true)}
      className="mt-2 inline-flex items-center gap-1.5 text-xs text-indigo-300 hover:text-indigo-200"
    >
      <Play className="h-3.5 w-3.5" /> Audio
    </button>
  );
};

export default LazyRecording;
