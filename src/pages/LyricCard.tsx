import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Download, Quote, Share2 } from 'lucide-react';
import { useEngine } from '../lib/engine';
import type { Lyrics } from '../lib/lyrics';
import { toast } from '../lib/store';
import { getLyrics } from '../lib/trackinfo';
import type { Track } from '../lib/types';
import { Empty, Spinner, TopBar } from '../components/ui';

/**
 * The lyric card: a few lines of a song set as a picture, 1080 by 1350, to save or share.
 * Pick up to five lines (they needn't be next to each other) and one of four looks. The card is drawn on a canvas,
 * so what is on the screen is what is saved. It carries the song's title and artist under the lines.
 */
const W = 1080;
const H = 1350;
const MAX = 5;
const LOOKS = [
  { id: 'sunset', name: 'Sunset', from: '#ff2d8a', to: '#ff8a3d', ink: '#ffffff', soft: 'rgba(255,255,255,0.78)', serif: false },
  { id: 'ocean', name: 'Ocean', from: '#2d5bff', to: '#22d3c5', ink: '#ffffff', soft: 'rgba(255,255,255,0.8)', serif: false },
  { id: 'ink', name: 'Ink', from: '#0b0b10', to: '#23232e', ink: '#ffffff', soft: 'rgba(255,255,255,0.62)', serif: true },
  { id: 'paper', name: 'Paper', from: '#f6f1e6', to: '#eadfcb', ink: '#15130f', soft: 'rgba(21,19,15,0.62)', serif: true },
] as const;
type Look = (typeof LOOKS)[number];

function wrap(c: CanvasRenderingContext2D, text: string, width: number): string[] {
  const out: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (c.measureText(next).width <= width || !line) line = next;
    else {
      out.push(line);
      line = word;
    }
  }
  if (line) out.push(line);
  return out;
}
function draw(c: CanvasRenderingContext2D, look: Look, lines: string[], track: Track) {
  const g = c.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, look.from);
  g.addColorStop(1, look.to);
  c.fillStyle = g;
  c.fillRect(0, 0, W, H);
  // A soft light in one corner, so the ground isn't flat.
  const glow = c.createRadialGradient(W * 0.85, H * 0.1, 0, W * 0.85, H * 0.1, 700);
  glow.addColorStop(0, 'rgba(255,255,255,0.22)');
  glow.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = glow;
  c.fillRect(0, 0, W, H);
  const face = look.serif ? '"Instrument Serif", Georgia, serif' : '"Figtree", "Inter", system-ui, sans-serif';
  c.textBaseline = 'alphabetic';
  c.fillStyle = look.soft;
  c.font = `400 220px ${'"Instrument Serif", Georgia, serif'}`;
  c.fillText('“', 78, 270);
  // The words: as large as lets them all fit between the quote mark and the foot.
  const room = { x: 90, y: 300, w: W - 180, h: 730 };
  let size = look.serif ? 96 : 84;
  let rows: string[][] = [];
  for (; size >= 40; size -= 4) {
    c.font = `${look.serif ? 400 : 800} ${size}px ${face}`;
    rows = (lines.length ? lines : ['Pick the lines you want on the card']).map((l) => wrap(c, l, room.w));
    const height = rows.reduce((a, r) => a + r.length * size * 1.16 + size * 0.42, 0);
    if (height <= room.h) break;
  }
  c.fillStyle = look.ink;
  let y = room.y + size;
  for (const r of rows) {
    for (const part of r) {
      c.fillText(part, room.x, y);
      y += size * 1.16;
    }
    y += size * 0.42;
  }
  // The foot: a rule, the song and who sings it, and where the card was made.
  c.fillStyle = look.soft;
  c.fillRect(90, H - 236, 120, 5);
  c.fillStyle = look.ink;
  c.font = `800 44px "Figtree", "Inter", system-ui, sans-serif`;
  const fitted = (t: string, w: number) => {
    let s = t;
    while (s.length > 1 && c.measureText(s).width > w) s = `${s.slice(0, -2)}…`;
    return s;
  };
  c.fillText(fitted(track.title, W - 180), 90, H - 160);
  c.font = `600 34px "Figtree", "Inter", system-ui, sans-serif`;
  c.fillStyle = look.soft;
  c.fillText(fitted(track.artist, W - 180), 90, H - 112);
  c.font = `500 22px "DM Mono", ui-monospace, monospace`;
  c.textAlign = 'right';
  c.fillText('PLEE MUSIC', W - 90, H - 60);
  c.textAlign = 'left';
}

export default function LyricCardPage() {
  const [sp] = useSearchParams();
  const current = useEngine((s) => s.current);
  const asked = useMemo<Track | null>(() => {
    const id = sp.get('id');
    return id ? { videoId: id, title: (sp.get('t') || '').slice(0, 300), artist: (sp.get('a') || '').slice(0, 300), duration: Number(sp.get('d')) || 0, thumb: sp.get('th') || '' } : null;
  }, [sp]);
  const track = asked || current;
  const id = track?.videoId || '';
  const [state, setState] = useState<{ id: string; ly: Lyrics | null; error: string }>({ id: '', ly: null, error: '' });
  const [picked, setPicked] = useState<number[]>([]);
  const [look, setLook] = useState<Look>(LOOKS[0]);
  const [fonts, setFonts] = useState(0);
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!track) return;
    let alive = true;
    setState({ id, ly: null, error: '' });
    setPicked([]);
    getLyrics(track).then(
      (ly) => alive && setState({ id, ly, error: '' }),
      (e: Error) => alive && setState({ id, ly: null, error: e.message || 'The lyrics couldn’t be fetched' }),
    );
    return () => {
      alive = false;
    };
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  const ly = state.id === id ? state.ly : null;
  const all = useMemo(() => (ly?.found ? (ly.synced ? ly.lines.filter((l) => l.kind === 'line' && !l.bg).map((l) => l.text.trim()) : ly.plain.map((l) => l.trim())).filter(Boolean) : []), [ly]);
  const chosen = picked.map((i) => all[i]).filter(Boolean);
  useEffect(() => {
    let alive = true;
    void Promise.all(['800 60px Figtree', '600 34px Figtree', '400 90px "Instrument Serif"', '500 22px "DM Mono"'].map((f) => document.fonts.load(f).catch(() => null))).then(() => alive && setFonts((n) => n + 1));
    return () => {
      alive = false;
    };
  }, []);
  useEffect(() => {
    const c = ref.current?.getContext('2d');
    if (c && track) draw(c, look, chosen, track);
  }, [look, picked, all, fonts, id]); // eslint-disable-line react-hooks/exhaustive-deps
  const toggle = (i: number) => setPicked((p) => (p.includes(i) ? p.filter((x) => x !== i) : p.length >= MAX ? (toast(`A card holds up to ${MAX} lines`, 'info'), p) : [...p, i].sort((a, b) => a - b)));
  const name = track ? `${`${track.artist} - ${track.title}`.replace(/[\\/:*?"<>|]+/g, ' ').slice(0, 80)} - lyric card.png` : 'lyric card.png';
  const picture = () => new Promise<Blob | null>((ok) => (ref.current ? ref.current.toBlob(ok, 'image/png') : ok(null)));
  const save = async () => {
    const blob = await picture();
    if (!blob) return toast('The picture couldn’t be made', 'error');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    toast('Saved as a picture, 1080 × 1350', 'ok');
  };
  const send = async () => {
    const blob = await picture();
    if (!blob) return toast('The picture couldn’t be made', 'error');
    const file = new File([blob], name, { type: 'image/png' });
    if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], title: track?.title }).catch(() => {});
    else void save();
  };
  return (
    <>
      <TopBar kicker="Lyrics" title="Lyric card" />
      {!track ? (
        <Empty icon={<Quote className="h-6 w-6" />} title="Play a song first">
          A card is made from the lyrics of the song that is playing, or of any song from its menu.
        </Empty>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,24rem)_minmax(0,1fr)]">
          <div className="mx-auto w-full max-w-[24rem]">
            <canvas ref={ref} width={W} height={H} role="img" aria-label={chosen.length ? `Lyric card for ${track.title} by ${track.artist}: ${chosen.join(' / ')}` : `Lyric card for ${track.title}: no lines picked yet`} className="block aspect-[4/5] w-full rounded-[24px] shadow-2xl" />
            <div className="mt-3 flex flex-wrap gap-2" role="radiogroup" aria-label="The look of the card">
              {LOOKS.map((l) => (
                <button key={l.id} role="radio" aria-checked={look.id === l.id} onClick={() => setLook(l)} className={`flex h-10 items-center gap-2 rounded-full px-3.5 text-[13px] font-bold transition ${look.id === l.id ? 'bg-white text-black' : 'bg-white/10 hover:bg-white/20'}`}>
                  <span className="h-4 w-4 rounded-full ring-1 ring-black/20" style={{ background: `linear-gradient(135deg, ${l.from}, ${l.to})` }} /> {l.name}
                </button>
              ))}
            </div>
            <div className="mt-3 flex gap-2.5">
              <button onClick={() => void save()} disabled={!chosen.length} className="flex h-12 flex-1 items-center justify-center gap-2 rounded-full bg-white text-[15px] font-extrabold text-black disabled:opacity-50">
                <Download className="h-4 w-4" /> Save picture
              </button>
              <button onClick={() => void send()} disabled={!chosen.length} className="glass-soft flex h-12 flex-1 items-center justify-center gap-2 rounded-full text-[15px] font-bold disabled:opacity-50">
                <Share2 className="h-4 w-4" /> Share
              </button>
            </div>
          </div>
          <section aria-labelledby="lc-lines" className="min-w-0">
            <h2 id="lc-lines" className="text-[17px] font-extrabold">
              {track.title} <span className="font-semibold text-dim">· {track.artist}</span>
            </h2>
            <p className="mb-2 text-[13px] text-dim" role="status">
              {picked.length} of {MAX} lines picked. Press a line to put it on the card, and again to take it off.
            </p>
            {state.error && state.id === id ? (
              <p role="alert" className="text-[14px]">
                The lyrics couldn’t be fetched: {state.error}
              </p>
            ) : !ly ? (
              <div className="grid place-items-center py-14" role="status" aria-label="Fetching the lyrics">
                <Spinner className="h-7 w-7" />
              </div>
            ) : !all.length ? (
              <p className="text-[14px] text-dim">{ly.instrumental ? 'This one is an instrumental.' : 'No lyrics were found for this song.'}</p>
            ) : (
              <ol className="max-h-[70vh] overflow-y-auto rounded-2xl bg-white/[0.05] p-1.5">
                {all.map((l, i) => (
                  <li key={i}>
                    <button onClick={() => toggle(i)} aria-pressed={picked.includes(i)} className={`block w-full rounded-lg px-3 py-1.5 text-left text-[15px] leading-snug transition ${picked.includes(i) ? 'bg-white font-bold text-black' : 'hover:bg-white/[0.08]'}`}>
                      {l}
                    </button>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>
      )}
    </>
  );
}
