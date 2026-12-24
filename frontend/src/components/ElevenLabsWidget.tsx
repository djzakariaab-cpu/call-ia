import React, { useEffect } from 'react';

interface ElevenLabsWidgetProps {
  agentId: string;
}

const ElevenLabsWidget: React.FC<ElevenLabsWidgetProps> = ({ agentId }) => {
  useEffect(() => {
    // Create script element
    const script = document.createElement('script');
    script.src = 'https://elevenlabs.io/convai-widget/index.js';
    script.async = true;
    script.type = 'text/javascript';
    
    // Create widget element
    const widget = document.createElement('elevenlabs-convai');
    widget.setAttribute('agent-id', agentId);
    widget.setAttribute('style', `
      width: 100%;
      height: 100%;
      display: block;
      border-radius: 50%;
      overflow: hidden;
      box-shadow: 0 0 50px rgba(0, 102, 255, 0.3);
    `);
    
    // Find the container and append the widget
    const container = document.getElementById('elevenlabs-widget-container');
    if (container) {
      container.innerHTML = ''; // Clear any existing content
      container.appendChild(widget);
    }
    
    // Append script to document
    document.body.appendChild(script);

    // Cleanup
    return () => {
      if (document.body.contains(script)) {
        document.body.removeChild(script);
      }
      if (container) {
        container.innerHTML = '';
      }
    };
  }, [agentId]);

  return (
    <div 
      id="elevenlabs-widget-container" 
      className="w-full h-full rounded-full overflow-hidden"
      style={{
        background: 'radial-gradient(circle at center, #0066ff, #00ccff)',
        position: 'relative',
        transform: 'translateZ(0)', // Force GPU acceleration
      }}
    >
      <div 
        className="absolute inset-0 animate-pulse"
        style={{
          background: 'radial-gradient(circle at center, rgba(0, 102, 255, 0.2), rgba(0, 204, 255, 0.2))',
          animation: 'pulse 2s cubic-bezier(0.4, 0, 0.6, 1) infinite',
        }}
      />
    </div>
  );
};

export default ElevenLabsWidget;