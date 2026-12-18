// components/camera/ImouCameraViewer.tsx
import React, { useEffect, useRef, useState } from 'react';
import videojs from 'video.js';
import 'video.js/dist/video-js.css';
import { AlertCircle, RefreshCw } from 'lucide-react';
import { Card } from '../ui/card';
import { Button } from '../ui/Button';

interface ImouCameraViewerProps {
  deviceId: string;
  protocol?: 'hls' | 'rtmp' | 'flv';
  autoplay?: boolean;
  className?: string;
}

export const API_BASE = 'http://127.0.0.1:8000';

export const ImouCameraViewer: React.FC<ImouCameraViewerProps> = ({
  deviceId,
  protocol = 'hls',
  autoplay = true,
  className = ''
}) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const playerRef = useRef<ReturnType<typeof videojs> | null>(null);
  const [streamUrl, setStreamUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);

  const fetchStreamUrl = async () => {
    try {
      setLoading(true);
      setError(null);
      
      const response = await fetch(`${API_BASE}/api/stream/${deviceId}/?protocol=${protocol}`);
      const data = await response.json();
      
      if (data.success && data.data.stream_url) {
        setStreamUrl(data.data.stream_url);
      } else {
        throw new Error(data.error || 'Failed to get stream URL');
      }
    } catch (err) {
      console.error('Stream fetch error:', err);
      setError('Unable to connect to camera stream');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchStreamUrl();
  }, [deviceId, protocol]);

  useEffect(() => {
    if (!streamUrl || !videoRef.current || playerRef.current) {
      return;
    }

    // Initialize Video.js player for HLS
    const player = videojs(videoRef.current, {
      autoplay: autoplay,
      controls: true,
      responsive: true,
      fluid: true,
      sources: [{
        src: streamUrl,
        type: protocol === 'hls' ? 'application/x-mpegURL' : 'video/mp4'
      }]
    });

    playerRef.current = player;

    // Error handling
    player.on('error', () => {
      console.error('Video.js player error');
      setError('Stream playback error');
    });

    return () => {
      if (playerRef.current) {
        playerRef.current.dispose();
        playerRef.current = null;
      }
    };
  }, [streamUrl, autoplay, protocol]);

  // Loading state
  if (loading) {
    return (
      <Card className={`p-8 text-center ${className}`}>
        <div className="flex flex-col items-center gap-3">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-[#0F3D2E]"></div>
          <p className="text-sm text-[#64748B]">Connecting to camera...</p>
        </div>
      </Card>
    );
  }

  // Error state with retry
  if (error || !streamUrl) {
    return (
      <Card className={`p-8 text-center ${className}`}>
        <div className="flex flex-col items-center gap-4">
          <div className="w-12 h-12 bg-red-50 rounded-full flex items-center justify-center">
            <AlertCircle size={24} className="text-red-500" />
          </div>
          <div>
            <p className="text-sm font-medium text-[#0F172A] mb-1">Camera Unavailable</p>
            <p className="text-xs text-[#64748B]">{error || 'Stream URL not available'}</p>
          </div>
          <Button 
            variant="secondary" 
            size="sm" 
            onClick={() => {
              setRetryCount(retryCount + 1);
              fetchStreamUrl();
            }}
          >
            <RefreshCw size={14} className="mr-1" />
            Retry Connection
          </Button>
        </div>
      </Card>
    );
  }

  // Success state - show video player
  return (
    <div className={`relative bg-black rounded-2xl overflow-hidden ${className}`}>
      <div data-vjs-player>
        <video
          ref={videoRef}
          className="video-js vjs-big-play-centered vjs-fluid"
          playsInline
        />
      </div>
      
      {/* Live badge */}
      <div className="absolute top-3 left-3 z-10">
        <span className="flex items-center gap-1.5 bg-red-500 text-white text-[10px] font-semibold px-2 py-1 rounded-full">
          <span className="relative flex h-1.5 w-1.5">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-white opacity-75"></span>
            <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-white"></span>
          </span>
          LIVE
        </span>
      </div>
      
      {/* Device info */}
      <div className="absolute bottom-3 left-3 z-10">
        <span className="bg-black/50 backdrop-blur text-white text-[10px] px-2 py-1 rounded-lg">
          Camera {deviceId}
        </span>
      </div>
    </div>
  );
};