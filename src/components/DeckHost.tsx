import { useEffect, useRef, type CSSProperties } from 'react';
import { engine, useEngine } from '../lib/engine';
import { ui, useStore } from '../lib/store';

/**
 * Owns the two players. They stay mounted for the life of the app (moving an iframe reloads it),
 * so this box is simply repositioned over the video area of the Now Playing screen when video is showing.
 */
export default function DeckHost() {
  const ref = useRef<HTMLDivElement>(null);
  const slot = useStore(ui, (s) => s.videoSlot);
  const active = useEngine((s) => s.active);

  useEffect(() => {
    const host = ref.current;
    if (!host || host.childElementCount) return;
    const mounts = [0, 1].map(() => {
      const wrap = document.createElement('div');
      wrap.className = 'deck';
      const inner = document.createElement('div');
      wrap.appendChild(inner);
      host.appendChild(wrap);
      return inner;
    });
    engine.attach(mounts);
  }, []);

  useEffect(() => {
    ref.current?.querySelectorAll('.deck').forEach((el, i) => el.toggleAttribute('data-active', i === active));
  }, [active]);

  const style: CSSProperties = slot
    ? { left: slot.x, top: slot.y, width: slot.w, height: slot.h, opacity: 1, zIndex: 70 }
    : { left: 0, bottom: 0, width: 320, height: 180, opacity: 0.001, pointerEvents: 'none', zIndex: -1 };

  return <div ref={ref} className="deck-host" style={style} aria-hidden={!slot} />;
}
