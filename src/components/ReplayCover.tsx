import type { CollectionId } from '../lib/recap';

/**
 * The covers of the Replay collection: one drawn for each playlist, in the same hand. Every one has the Plee Music
 * line across the top, the playlist's name set large in capitals, the year, and an object of its own: a record,
 * a cassette, a compass star, a moon, a rising sun, the rewind sign, a spotlight.
 * They are drawings (SVG), not pictures, so they are sharp at any size.
 */
const LOOK: Record<CollectionId, { from: string; to: string; ink: string }> = {
  top: { from: '#ff2d8a', to: '#ff8a3d', ink: '#fff' },
  repeat: { from: '#6f5bff', to: '#2d9bff', ink: '#fff' },
  discoveries: { from: '#00d2b4', to: '#d2ff3d', ink: '#06140f' },
  afterdark: { from: '#070b2e', to: '#5a2dff', ink: '#fff' },
  morning: { from: '#ffd83d', to: '#ff6a5e', ink: '#1a0d05' },
  rewind: { from: '#ff3d57', to: '#b02dff', ink: '#fff' },
  artist: { from: '#141414', to: '#3a2a08', ink: '#ffd166' },
};
/** A name set in capitals over at most three lines of about twelve letters. */
function lines(title: string): string[] {
  const out: string[] = [];
  for (const w of title.toUpperCase().split(/\s+/)) {
    if (out.length && (out[out.length - 1] + ' ' + w).length <= 12) out[out.length - 1] += ` ${w}`;
    else out.push(w);
  }
  return out.length > 3 ? [...out.slice(0, 2), out.slice(2).join(' ')] : out;
}

function Motif({ id, ink }: { id: CollectionId; ink: string }) {
  switch (id) {
    case 'top': // a record, sliding in from the corner
      return (
        <g>
          <circle cx="300" cy="150" r="150" fill="#0b0b0d" />
          {[130, 112, 94, 76].map((r) => (
            <circle key={r} cx="300" cy="150" r={r} fill="none" stroke="#ffffff" strokeOpacity="0.13" strokeWidth="1.5" />
          ))}
          <circle cx="300" cy="150" r="52" fill="#ffe14d" />
          <circle cx="300" cy="150" r="8" fill="#0b0b0d" />
        </g>
      );
    case 'repeat': // a cassette, and the arrow that goes round
      return (
        <g>
          <rect x="170" y="58" width="250" height="158" rx="18" fill="#0b0b0d" />
          <rect x="196" y="82" width="198" height="78" rx="10" fill="#f4f1e8" />
          {[250, 340].map((x) => (
            <g key={x}>
              <circle cx={x} cy="121" r="24" fill="#0b0b0d" />
              <circle cx={x} cy="121" r="9" fill="#f4f1e8" />
            </g>
          ))}
          <rect x="278" y="110" width="34" height="22" rx="4" fill="#0b0b0d" fillOpacity="0.22" />
          <path d="M214 216 l14 -26 h134 l14 26z" fill="#ffffff" fillOpacity="0.16" />
        </g>
      );
    case 'discoveries': // a compass star, and a few small ones
      return (
        <g fill={ink}>
          <path d="M300 30 L318 122 L410 140 L318 158 L300 250 L282 158 L190 140 L282 122Z" />
          <path d="M196 44 l6 22 l22 6 l-22 6 l-6 22 l-6 -22 l-22 -6 l22 -6z" opacity="0.6" />
          <circle cx="366" cy="226" r="7" opacity="0.6" />
        </g>
      );
    case 'afterdark': // a crescent moon and stars
      return (
        <g>
          <mask id="rc-moon">
            <rect width="400" height="400" fill="#fff" />
            <circle cx="338" cy="96" r="78" fill="#000" />
          </mask>
          <circle cx="290" cy="124" r="92" fill="#ffe9a8" mask="url(#rc-moon)" />
          {[
            [70, 60, 3],
            [150, 110, 2],
            [110, 190, 2.5],
            [356, 236, 3],
            [220, 40, 2],
          ].map(([x, y, r]) => (
            <circle key={`${x}-${y}`} cx={x} cy={y} r={r} fill="#fff" />
          ))}
        </g>
      );
    case 'morning': // the sun coming up, with its rays
      return (
        <g>
          {Array.from({ length: 9 }, (_, i) => {
            const a = Math.PI + (i * Math.PI) / 8;
            return <line key={i} x1={290 + Math.cos(a) * 118} y1={230 + Math.sin(a) * 118} x2={290 + Math.cos(a) * 168} y2={230 + Math.sin(a) * 168} stroke={ink} strokeWidth="10" strokeLinecap="round" />;
          })}
          <path d="M194 230 a96 96 0 0 1 192 0z" fill="#fff8e0" />
          <rect x="150" y="230" width="280" height="10" rx="5" fill={ink} />
        </g>
      );
    case 'rewind': // the rewind sign over a reel of tape
      return (
        <g>
          <circle cx="300" cy="140" r="118" fill="#0b0b0d" />
          <circle cx="300" cy="140" r="96" fill="none" stroke="#fff" strokeOpacity="0.2" strokeWidth="14" strokeDasharray="6 12" />
          <path d="M296 96 v88 l-62 -44z M362 96 v88 l-62 -44z" fill="#fff" />
        </g>
      );
    default: // a spotlight on a stage
      return (
        <g>
          <path d="M300 0 L420 300 H180Z" fill={ink} fillOpacity="0.2" />
          <ellipse cx="300" cy="300" rx="120" ry="22" fill={ink} fillOpacity="0.32" />
          <circle cx="300" cy="170" r="46" fill={ink} />
          <rect x="286" y="210" width="28" height="78" rx="12" fill={ink} />
        </g>
      );
  }
}

export default function ReplayCover({ id, title, year, className = '' }: { id: CollectionId; title: string; year: number; className?: string }) {
  const look = LOOK[id];
  const rows = lines(title);
  const longest = Math.max(...rows.map((r) => r.length));
  // Anton's capitals are about half as wide as they are tall: the size that lets the longest line fit.
  const size = Math.max(38, Math.min(92, Math.floor(344 / (longest * 0.5))));
  const g = `rc-g-${id}`;
  return (
    <svg viewBox="0 0 400 400" className={className} role="img" aria-label={`Cover of ${title}, Replay ${year}`} preserveAspectRatio="xMidYMid slice">
      <defs>
        <linearGradient id={g} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={look.from} />
          <stop offset="1" stopColor={look.to} />
        </linearGradient>
      </defs>
      <rect width="400" height="400" fill={`url(#${g})`} />
      <Motif id={id} ink={look.ink} />
      <text x="28" y="44" fill={look.ink} fontFamily='"DM Mono", ui-monospace, monospace' fontSize="13" fontWeight="500" letterSpacing="2.4">
        PLEE MUSIC · REPLAY
      </text>
      <text fill={look.ink} fontFamily='"Anton", "Archivo", "Arial Narrow", sans-serif' fontSize={size} letterSpacing="0.5">
        {rows.map((r, i) => (
          <tspan key={i} x="26" y={372 - (rows.length - 1 - i) * size * 1.04}>
            {r}
          </tspan>
        ))}
      </text>
      <text x="374" y="44" textAnchor="end" fill={look.ink} fontFamily='"Anton", "Archivo", sans-serif' fontSize="26">
        ’{String(year).slice(2)}
      </text>
    </svg>
  );
}
