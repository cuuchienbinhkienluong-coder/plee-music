import AppSwitch from './AppSwitch';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate } from 'react-router-dom';
import { AlertTriangle, Check, EyeOff, Loader2, LogOut, RotateCw, SlidersHorizontal, User as UserIcon, ListMusic } from 'lucide-react';
import { useAuth, userName } from '../contexts/AuthContext';
import { settings, toast, ui, useStore } from '../lib/store';

/* eslint-disable react-refresh/only-export-components */

export function useAsync<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [state, setState] = useState<{ data: T | null; loading: boolean; error: string | null }>({ data: null, loading: true, error: null });
  const [n, setN] = useState(0);
  useEffect(() => {
    let alive = true;
    setState((s) => ({ ...s, loading: true, error: null }));
    fn().then(
      (data) => alive && setState({ data, loading: false, error: null }),
      (e: Error) => alive && setState({ data: null, loading: false, error: e.message || 'Something went wrong' }),
    );
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, n]);
  return { ...state, reload: () => setN((x) => x + 1) };
}

export function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = window.setTimeout(() => setV(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return v;
}

export function Spinner({ className = 'h-5 w-5' }: { className?: string }) {
  return <Loader2 className={`spin ${className}`} aria-label="Loading" />;
}

export function ErrorBox({ message, onRetry, className = '' }: { message: string; onRetry?: () => void; className?: string }) {
  return (
    <div className={`glass-soft flex flex-col items-start gap-3 rounded-3xl p-5 sm:flex-row sm:items-center ${className}`} role="alert">
      <AlertTriangle className="h-5 w-5 shrink-0 text-amber" />
      <p className="flex-1 text-sm font-semibold text-fg">{message}</p>
      {onRetry && (
        <button onClick={onRetry} className="flex items-center gap-2 rounded-full bg-white px-4 py-2 text-sm font-bold text-black transition hover:bg-white/85">
          <RotateCw className="h-4 w-4" /> Try again
        </button>
      )}
    </div>
  );
}

export function Empty({ icon, title, children }: { icon: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-3xl px-6 py-14 text-center">
      <div className="grid h-14 w-14 place-items-center rounded-2xl bg-white/[0.07] text-dim">{icon}</div>
      <h3 className="font-display text-xl font-bold">{title}</h3>
      {children && <div className="max-w-sm text-sm text-dim">{children}</div>}
    </div>
  );
}

export function Chip({ active, onClick, children }: { active?: boolean; onClick?: () => void; children: ReactNode }) {
  return (
    <button
      onClick={onClick}
      aria-pressed={active}
      className={`shrink-0 rounded-full px-4 py-2 text-sm font-bold transition ${
        active ? 'bg-white text-black' : 'glass-soft text-fg hover:bg-white/[0.13]'
      }`}
    >
      {children}
    </button>
  );
}

export function ShelfSkeleton({ rows = 1 }: { rows?: number }) {
  return (
    <div className="space-y-10" aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }).map((_, r) => (
        <div key={r}>
          <div className="skeleton mb-4 h-7 w-44 rounded-lg" />
          <div className="flex gap-4 overflow-hidden">
            {Array.from({ length: 7 }).map((__, i) => (
              <div key={i} className="w-40 shrink-0 sm:w-44">
                <div className="skeleton aspect-square w-full rounded-2xl" />
                <div className="skeleton mt-3 h-4 w-4/5 rounded" />
                <div className="skeleton mt-2 h-3 w-3/5 rounded" />
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

/* ------------------------------ popover menu ------------------------------ */

export interface MenuItem {
  label: string;
  icon?: ReactNode;
  onSelect: () => void;
  danger?: boolean;
  /** Shows a tick at the end of the row (for menus that choose one of several). */
  checked?: boolean;
}

export function Menu({ items, children, label, align = 'right', triggerClass }: { items: MenuItem[]; children: ReactNode; label: string; align?: 'left' | 'right'; /** How the button that opens it looks, when it isn't the usual round one. */ triggerClass?: string }) {
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  useLayoutEffect(() => {
    if (!open || !btn.current) return;
    const r = btn.current.getBoundingClientRect();
    // Measured, not assumed: on a big screen the menu is drawn larger.
    const w = box.current?.offsetWidth || 232;
    const h = box.current?.offsetHeight || items.length * 44 + 12;
    const left = Math.max(8, Math.min(window.innerWidth - w - 8, align === 'left' ? r.left : r.right - w));
    const top = r.bottom + h + 12 > window.innerHeight ? Math.max(8, r.top - h - 6) : r.bottom + 6;
    setPos({ left, top });
  }, [open, items.length, align]);

  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (e.type === 'keydown' && (e as KeyboardEvent).key !== 'Escape') return;
      if (e.type === 'pointerdown' && (box.current?.contains(e.target as Node) || btn.current?.contains(e.target as Node))) return;
      // Something else on the screen scrolling (the lyrics, beside the player) doesn't move the button: the menu stays.
      if (e.type === 'scroll' && e.target instanceof Node && btn.current && !e.target.contains(btn.current)) return;
      setOpen(false);
    };
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', close);
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('keydown', close);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [open]);

  return (
    <>
      <button
        ref={btn}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((o) => !o);
        }}
        className={triggerClass || 'grid h-9 w-9 shrink-0 place-items-center rounded-full text-dim transition hover:bg-white/10 hover:text-fg'}
      >
        {children}
      </button>
      {open &&
        createPortal(
          <div
            ref={box}
            role="menu"
            style={{ left: pos?.left ?? -999, top: pos?.top ?? -999, width: 232 }}
            className="glass fixed z-[80] rounded-2xl p-1.5"
            onClick={(e) => e.stopPropagation()}
          >
            {items.map((it) => (
              <button
                key={it.label}
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  it.onSelect();
                }}
                className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-semibold transition hover:bg-white/10 ${it.danger ? 'text-accent' : 'text-fg'}`}
              >
                <span className="grid h-4 w-4 place-items-center text-dim [&>svg]:h-4 [&>svg]:w-4">{it.icon}</span>
                <span className="min-w-0 flex-1 truncate">{it.label}</span>
                {it.checked && <Check className="h-4 w-4 shrink-0" aria-label="Selected" />}
              </button>
            ))}
          </div>,
          document.body,
        )}
    </>
  );
}

/* -------------------------------- top bar -------------------------------- */

export function TopBar({ kicker, title, children, lead }: { kicker?: string; title: string; children?: ReactNode; /** Shown in place of the title (which stays for screen readers). */ lead?: ReactNode }) {
  const { user, signOut } = useAuth();
  const nav = useNavigate();
  const incognito = useStore(settings, (s) => s.incognito);
  // A connected YouTube Music account lends its picture (see lib/ytm).
  const picture = user?.user_metadata?.ytm?.avatar || user?.user_metadata?.avatar_url || user?.user_metadata?.picture;
  const name = userName(user);

  return (
    <header className="mb-6 flex items-center gap-2 sm:gap-3">
      {lead ? (
        <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-3.5">
          <h1 className="sr-only">{title}</h1>
          {lead}
        </div>
      ) : (
        <div className="min-w-0 flex-1">
          {kicker && <p className="truncate text-[13px] font-bold uppercase tracking-[0.14em] text-dim">{kicker}</p>}
          <h1 className="truncate font-display text-[2rem] font-extrabold leading-tight tracking-tight sm:text-4xl">{title}</h1>
        </div>
      )}
      <AppSwitch />
      {children}
      <button
        onClick={() => ui.set({ settingsOpen: true })}
        aria-label="Playback settings"
        className="glass-soft grid h-11 w-11 shrink-0 place-items-center rounded-full transition hover:bg-white/[0.14]"
      >
        <SlidersHorizontal className="h-[18px] w-[18px]" />
      </button>
      {user ? (
        <Menu
          label={`Account: ${name}`}
          items={[
            { label: 'Your library', icon: <UserIcon />, onSelect: () => nav('/library') },
            { label: 'YouTube Music account', icon: <ListMusic />, onSelect: () => nav('/ytmusic') },
            { label: 'Incognito', icon: <EyeOff />, checked: incognito, onSelect: () => (settings.set({ incognito: !incognito }), toast(incognito ? 'Incognito is off: what you play is remembered again' : 'Incognito is on: nothing you play is remembered', 'ok')) },
            { label: 'Sign out', icon: <LogOut />, onSelect: () => void signOut(), danger: true },
          ]}
        >
          {picture ? (
            <img src={picture} alt="" referrerPolicy="no-referrer" className="h-9 w-9 rounded-full object-cover" />
          ) : (
            <span className="grid h-9 w-9 place-items-center rounded-full bg-accent font-display text-sm font-extrabold text-white">{name.slice(0, 1).toUpperCase()}</span>
          )}
        </Menu>
      ) : (
        <Link to="/login" className="shrink-0 rounded-full bg-white px-4 py-2.5 text-sm font-extrabold text-black transition hover:bg-white/85">
          Sign in
        </Link>
      )}
    </header>
  );
}

/* --------------------------------- modal --------------------------------- */

export function Sheet({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);
  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-[75] flex items-end justify-center sm:items-center sm:p-6" role="dialog" aria-modal="true" aria-label={title}>
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} />
      <div className={`rise glass thin-scroll relative max-h-[88dvh] w-full overflow-y-auto rounded-t-[32px] p-6 sm:rounded-[32px] ${wide ? 'sm:max-w-2xl' : 'sm:max-w-md'}`}>
        <div className="mb-5 flex items-center justify-between gap-4">
          <h2 className="font-display text-2xl font-extrabold tracking-tight">{title}</h2>
          <button onClick={onClose} className="rounded-full bg-white/10 px-4 py-2 text-sm font-bold transition hover:bg-white/20">
            Done
          </button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}
