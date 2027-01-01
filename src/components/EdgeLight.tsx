import { useEffect, useState } from 'react';
import { foldBpm } from '../lib/bpm';
import { useEngine } from '../lib/engine';
import { applyPalette, extractPalette } from '../lib/palette';
import { onInfo, peekInfo } from '../lib/trackinfo';

/**
 * Takes the app's accent colours from the playing song's cover art and its pulse from the song's tempo.
 * (It used to draw a light around the edges of the screen as well; that border is gone.)
 */
export default function EdgeLight() {
  const thumb = useEngine((s) => s.current?.thumb);
  const videoId = useEngine((s) => s.current?.videoId);
  const [, bump] = useState(0);
  useEffect(() => onInfo(() => bump((n) => n + 1)), []);

  useEffect(() => {
    let alive = true;
    void extractPalette(thumb || '').then((c) => alive && applyPalette(c));
    return () => {
      alive = false;
    };
  }, [thumb]);

  const bpm = videoId ? peekInfo(videoId)?.bpm : null;
  const beat = bpm ? 60 / foldBpm(bpm) : 2.2;
  useEffect(() => {
    document.documentElement.style.setProperty('--beat', `${beat.toFixed(3)}s`);
  }, [beat]);

  return null;
}
