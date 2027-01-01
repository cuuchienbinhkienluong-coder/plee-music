import { useState, type CSSProperties } from 'react';
import { Music2 } from 'lucide-react';
import { eff, settings, useStore } from '../lib/store';

interface Props {
  src: string;
  alt?: string;
  /** Size the box here (e.g. "aspect-square w-full"). */
  className?: string;
  radius?: string;
  /** Skip the change animation (tiny thumbnails in long lists). */
  still?: boolean;
}

/**
 * Artwork that changes the way Apple Music's does: the old cover dissolves
 * while the new one comes into focus and settles to size underneath it.
 */
export default function CoverArt({ src, alt = '', className = '', radius = 'rounded-2xl', still }: Props) {
  const animate = useStore(settings, (s) => eff(s).coverFx);
  const [cur, setCur] = useState(src);
  const [old, setOld] = useState<string | null>(null);
  const [gen, setGen] = useState(0);

  if (src !== cur) {
    setOld(cur && !still && animate ? cur : null);
    setCur(src);
    setGen((g) => g + 1);
  }

  const bg = old ? ({ backgroundImage: `url("${old}")` } as CSSProperties) : undefined;

  return (
    <div className={`relative isolate overflow-hidden ${radius} ${className}`}>
      {cur ? (
        <img key={gen} referrerPolicy="no-referrer" src={cur} alt={alt} draggable={false} loading="lazy" className={`absolute inset-0 h-full w-full object-cover ${radius} ${old ? 'cover-new' : ''}`} />
      ) : (
        <div className={`absolute inset-0 grid place-items-center bg-raise text-faint ${radius}`}>
          <Music2 className="h-1/3 w-1/3" />
        </div>
      )}
      {old && <div key={`old-${gen}`} className={`cover-old ${radius}`} style={bg} onAnimationEnd={(e) => e.target === e.currentTarget && setOld(null)} />}
    </div>
  );
}

/** Shared SVG filters (the rough edge of the sung lyric line in the Sketch style). Rendered once at the app root. */
export function CoverFxDefs() {
  return (
    <svg width="0" height="0" className="pointer-events-none absolute" aria-hidden>
      <filter id="fx-warp" x="-10%" y="-10%" width="120%" height="120%">
        <feTurbulence type="fractalNoise" baseFrequency="0.028" numOctaves="3" seed="7" result="n" />
        <feDisplacementMap in="SourceGraphic" in2="n" scale="26" xChannelSelector="R" yChannelSelector="G" />
      </filter>
      {/* Roughens the edges of the sung lyric line in the Sketch style. */}
      <filter id="fx-rough" x="-4%" y="-25%" width="108%" height="150%">
        <feTurbulence type="fractalNoise" baseFrequency="0.11" numOctaves="2" seed="4" result="n" />
        <feDisplacementMap in="SourceGraphic" in2="n" scale="4.5" xChannelSelector="R" yChannelSelector="G" />
      </filter>
    </svg>
  );
}
