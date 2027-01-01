import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Blocks, Search } from 'lucide-react';
import AppSwitch from '../components/AppSwitch';
import { useStore } from '../lib/store';
import { LIST, setOn, setOpt, x100, type X } from '../lib/x100';

/** The hundred extensions: what each does, said plainly, with its switch, its setting and its buttons. */
const SIDES: [X['side'] | '', string][] = [
  ['', 'All'],
  ['tube', 'Pleetube'],
  ['pins', 'Pleeterest'],
  ['plee', 'Plee'],
  ['all', 'All three'],
];
const COLOUR: Record<X['side'], string> = { tube: '#ff1f44', pins: '#ff6a1f', plee: '#ff2d8a', all: '#8b6dff' };
const NAME: Record<X['side'], string> = { tube: 'Pleetube', pins: 'Pleeterest', plee: 'Plee', all: 'All three' };

function Row({ x }: { x: X }) {
  const on = useStore(x100, (s) => !!s.on[x.id]);
  const value = useStore(x100, (s) => s.opt[x.id] ?? x.opt?.def);
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState('');
  const commit = () => {
    if (draft === null || !x.opt) return;
    if (x.opt.kind === 'number') {
      const n = Number(draft);
      if (!Number.isFinite(n) || n < (x.opt.min ?? -Infinity) || n > (x.opt.max ?? Infinity)) return setError(`A number from ${x.opt.min} to ${x.opt.max}.`);
      setOpt(x.id, n);
    } else setOpt(x.id, draft.slice(0, 400));
    setError('');
    setDraft(null);
  };
  return (
    <li className="border-b border-white/[0.08] py-4 last:border-0" data-x={x.id} data-side={x.side}>
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h3 className="flex flex-wrap items-center gap-x-2 text-[15px] font-extrabold leading-snug">
            {x.name}
            <span className="rounded-full px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-white" style={{ background: COLOUR[x.side] }}>
              {NAME[x.side]}
            </span>
          </h3>
          <p className="mt-1 text-[13px] leading-snug text-dim">{x.about}</p>
          {x.keys && (
            <p className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-[12px] text-faint">
              {x.keys.map(([k, what]) => (
                <span key={k}>
                  <kbd className="rounded-md bg-white/12 px-1.5 py-0.5 font-mono text-[11px] font-bold text-fg">{k}</kbd> {what}
                </span>
              ))}
            </p>
          )}
        </div>
        {(x.start || x.css) && (
          <button role="switch" aria-checked={on} aria-label={x.name} onClick={() => setOn(x.id, !on)} className={`relative mt-0.5 h-8 w-[54px] shrink-0 rounded-full transition ${on ? 'bg-[#30d158]' : 'bg-white/25'}`}>
            <span className={`absolute top-1 h-6 w-6 rounded-full bg-[#fff] shadow transition-all ${on ? 'left-[26px]' : 'left-1'}`} />
          </button>
        )}
      </div>
      {(x.opt || x.actions) && (
        <div className="mt-2.5 flex flex-wrap items-center gap-2">
          {x.opt && (
            <label className="flex min-w-0 flex-1 items-center gap-2 text-[12px] font-semibold text-dim">
              <span className="shrink-0">{x.opt.label}</span>
              <input
                type={x.opt.kind === 'number' ? 'number' : 'text'}
                inputMode={x.opt.kind === 'number' ? 'numeric' : undefined}
                min={x.opt.min}
                max={x.opt.max}
                value={draft ?? String(value ?? '')}
                onChange={(e) => setDraft(e.target.value)}
                onBlur={commit}
                onKeyDown={(e) => e.key === 'Enter' && commit()}
                aria-label={`${x.name}: ${x.opt.label}`}
                aria-invalid={!!error}
                className={`h-9 min-w-0 rounded-full bg-white/10 px-3 text-[13px] font-bold text-fg outline-none focus:bg-white/[0.16] ${x.opt.kind === 'number' ? 'w-20' : 'flex-1'}`}
              />
              {x.opt.unit && <span className="shrink-0">{x.opt.unit}</span>}
            </label>
          )}
          {x.actions?.map((a) => (
            <button key={a.label} onClick={a.run} className="h-9 shrink-0 rounded-full bg-white/12 px-3.5 text-[13px] font-bold transition hover:bg-white/20">
              {a.label}
            </button>
          ))}
        </div>
      )}
      {error && (
        <p role="alert" className="mt-1.5 text-[12px] font-semibold text-amber">
          {error}
        </p>
      )}
    </li>
  );
}

export default function ExtStore() {
  const [q, setQ] = useState('');
  const [side, setSide] = useState<X['side'] | ''>('');
  const [onlyOn, setOnlyOn] = useState(false);
  const on = useStore(x100, (s) => s.on);
  const count = LIST.filter((x) => on[x.id]).length;
  const want = q.trim().toLowerCase();
  const shown = LIST.filter((x) => (!side || x.side === side) && (!onlyOn || on[x.id]) && (!want || `${x.name} ${x.about}`.toLowerCase().includes(want)));
  return (
    <div className="mx-auto max-w-3xl">
      <header className="mb-5 flex items-center gap-3">
        <Link to="/addons" aria-label="Back to Add-ons" className="glass-soft grid h-11 w-11 shrink-0 place-items-center rounded-full">
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <h1 className="flex min-w-0 flex-1 items-center gap-2 font-display text-[1.7rem] font-extrabold leading-none tracking-tight sm:text-4xl">
          <Blocks className="h-7 w-7 shrink-0 text-accent" /> <span className="truncate">Extensions</span>
        </h1>
        <AppSwitch />
      </header>
      <p className="mb-4 text-[14px] leading-relaxed text-dim">
        {LIST.length} extensions made for this app: {LIST.filter((x) => x.side === 'tube').length} for Pleetube, {LIST.filter((x) => x.side === 'pins').length} for Pleeterest, {LIST.filter((x) => x.side === 'plee').length} for Plee, and {LIST.filter((x) => x.side === 'all').length} that tie the three together. Each does one thing, is off until you switch it on, and costs nothing while it is off. <span className="font-bold text-fg">{count} on.</span>
      </p>
      <label className="relative mb-3 block">
        <span className="sr-only">Find an extension</span>
        <Search className="pointer-events-none absolute left-5 top-1/2 h-5 w-5 -translate-y-1/2 text-dim" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find an extension" className="glass-soft h-12 w-full rounded-full pl-14 pr-5 text-[15px] font-semibold outline-none placeholder:text-faint focus:bg-white/[0.12]" />
      </label>
      <div className="no-scrollbar -mx-4 mb-2 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:flex-wrap sm:px-0" role="toolbar" aria-label="Show">
        {SIDES.map(([id, name]) => (
          <button key={id} aria-pressed={side === id} onClick={() => setSide(id)} className={`h-9 shrink-0 rounded-full px-3.5 text-[13px] font-bold ${side === id ? 'bg-fg text-ink' : 'bg-white/10 hover:bg-white/20'}`}>
            {name}
          </button>
        ))}
        <button aria-pressed={onlyOn} onClick={() => setOnlyOn((v) => !v)} className={`h-9 shrink-0 rounded-full px-3.5 text-[13px] font-bold ${onlyOn ? 'bg-fg text-ink' : 'bg-white/10 hover:bg-white/20'}`}>
          On · {count}
        </button>
        {count > 0 && (
          <button onClick={() => LIST.forEach((x) => on[x.id] && setOn(x.id, false))} className="h-9 shrink-0 rounded-full px-3.5 text-[13px] font-bold text-dim hover:text-fg">
            Switch all off
          </button>
        )}
      </div>
      {shown.length ? (
        <ul className="glass-soft rounded-3xl px-4" aria-label="Extensions">
          {shown.map((x) => (
            <Row key={x.id} x={x} />
          ))}
        </ul>
      ) : (
        <p className="glass-soft rounded-3xl p-6 text-center text-[14px] text-dim">{onlyOn && !count ? 'None is switched on yet.' : `No extension matches “${q}”.`}</p>
      )}
    </div>
  );
}
