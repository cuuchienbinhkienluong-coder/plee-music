import { useEffect, useState } from 'react';
import { useEngine } from '../lib/engine';
import { chipTexts, exts } from '../lib/extensions';
import { useStore } from '../lib/store';
import { onInfo } from '../lib/trackinfo';

/** The small labels some extensions put above the player: the clock, the volume, the time left in the queue, the tempo, a note written on the song. */
export default function ExtChips() {
  const any = useStore(exts, (s) => !!(s.on.playbarClock || s.on.volumePercentage || s.on.queueTime || s.on.songStats || s.on.writeify));
  useStore(exts, (s) => s.on);
  useStore(exts, (s) => s.notes);
  useEngine((s) => `${s.current?.videoId}|${s.volume}|${s.index}|${s.queue.length}`);
  const [, tick] = useState(0);
  useEffect(() => {
    if (!any) return;
    const t = window.setInterval(() => tick((n) => n + 1), 1000);
    const un = onInfo(() => tick((n) => n + 1));
    return () => {
      clearInterval(t);
      un();
    };
  }, [any]);
  if (!any) return null;
  const texts = chipTexts();
  if (!texts.length) return null;
  return (
    <div className="ext-chips" aria-label="From your extensions">
      {texts.map((t, i) => (
        <span key={i}>{t}</span>
      ))}
    </div>
  );
}
