import { useLocation, useNavigate } from 'react-router-dom';
import { Sparkles } from 'lucide-react';
import { useEngine } from '../lib/engine';
import { sourceInfo, sourceOf, sourcePrefs, sourcesOn, useSources, type SourceId, type SourcePrefs } from '../lib/sources';
import { SOURCE_IMAGES, SOURCE_PATHS, SOURCE_VIEWBOX } from '../lib/sourceLogos';
import { ui, useStore } from '../lib/store';
import { Menu, type MenuItem } from './ui';

/* eslint-disable react-refresh/only-export-components */

export const hasSourceLogo = (id: SourceId) => !!(SOURCE_PATHS[id] || SOURCE_IMAGES[id]);

/** The source's own logo, in its brand colour. Saved and on-device songs, which have no service behind them, keep a plain dot. */
export function SourceLogo({ id, className = 'h-4 w-4' }: { id: SourceId; className?: string }) {
  const { color } = sourceInfo(id);
  if (SOURCE_PATHS[id])
    return (
      <svg viewBox={SOURCE_VIEWBOX[id] || '0 0 24 24'} className={`block shrink-0 ${className}`} fill={color} aria-hidden>
        <path d={SOURCE_PATHS[id]} />
      </svg>
    );
  if (SOURCE_IMAGES[id]) return <img src={SOURCE_IMAGES[id]} alt="" draggable={false} className={`block shrink-0 rounded-[5px] object-contain ${className}`} />;
  return (
    <span className={`grid shrink-0 place-items-center ${className}`} aria-hidden>
      <span className="block h-2.5 w-2.5 rounded-full" style={{ background: color }} />
    </span>
  );
}

/** Choose a source and jump to Search. Shared by the picker on the player and anything else that switches source. */
export function useChooseSource() {
  const nav = useNavigate();
  const { pathname } = useLocation();
  return (id: SourceId | 'auto') => {
    if (id !== 'auto' && !sourcesOn().some((s) => s.id === id)) return;
    sourcePrefs.set({ search: id as SourcePrefs['search'] });
    ui.set({ np: false });
    if (pathname !== '/search') nav('/search'); // already there: keep what was typed
  };
}

/**
 * The logo of the source of the song that is playing;
 * pressing it opens the list of sources, and the one you pick is where Search looks.
 */
export default function SourcePicker({ className = '' }: { className?: string }) {
  const playing = useEngine((s) => s.current?.videoId);
  const search = useStore(sourcePrefs, (s) => s.search);
  const choose = useChooseSource();
  const sources = useSources();
  const shown: SourceId = playing ? sourceOf(playing) : search === 'auto' ? 'ak' : search;

  const items: MenuItem[] = [
    ...sources.map((s) => ({ label: s.name, icon: <SourceLogo id={s.id} />, checked: search === s.id, onSelect: () => choose(s.id) })),
    { label: 'All sources', icon: <Sparkles />, checked: search === 'auto', onSelect: () => choose('auto') },
  ];
  const where = search === 'auto' ? 'every source' : sourceInfo(search as SourcePrefs['search'] & SourceId).name;
  return (
    <span className={className} title={`${playing ? `Playing from ${sourceInfo(shown).name}. ` : ''}Search looks in ${where}.`}>
      <Menu items={items} align="left" label={`${playing ? `Playing from ${sourceInfo(shown).name}. ` : ''}Search looks in ${where}. Choose a source`}>
        <SourceLogo id={shown} />
      </Menu>
    </span>
  );
}
