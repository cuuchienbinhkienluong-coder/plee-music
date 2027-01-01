import { useRef, useState, type ChangeEvent } from 'react';
import { Link } from 'react-router-dom';
import { FolderOpen, HardDrive, Play, Shuffle, X } from 'lucide-react';
import { addFiles, device, deviceTrack, removeFromDevice } from '../lib/device';
import { engine } from '../lib/engine';
import { toast, useStore } from '../lib/store';
import { TrackRow } from '../components/Cards';
import { Empty, Spinner, TopBar } from '../components/ui';

/** Music kept in this browser: files added from the device, and songs saved from a source. */
export default function Device() {
  const { ready, tracks } = useStore(device, (s) => s);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const list = tracks.map(deviceTrack);
  const bytes = tracks.reduce((n, t) => n + t.size, 0);

  const pick = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (!files.length) return;
    setBusy(true);
    try {
      const n = await addFiles(files);
      if (n) toast(`Added ${n} ${n === 1 ? 'file' : 'files'}`, 'ok');
      if (n < files.length) toast(`${files.length - n} ${files.length - n === 1 ? 'file isn’t' : 'files aren’t'} audio this browser can play`, 'error');
    } catch (err) {
      toast((err as Error).message || 'Those files couldn’t be added.', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <TopBar kicker={tracks.length ? `${tracks.length} ${tracks.length === 1 ? 'song' : 'songs'} · ${(bytes / 1048576).toFixed(1)} MB in this browser` : 'Local files and saved songs'} title="On this device" />
      <div className="mb-6 flex flex-wrap items-center gap-2.5">
        <button onClick={() => input.current?.click()} disabled={busy} className="flex items-center gap-2 rounded-full bg-white px-5 py-3 text-[15px] font-extrabold text-black transition hover:scale-[1.03] disabled:opacity-60">
          {busy ? <Spinner className="h-[18px] w-[18px]" /> : <FolderOpen className="h-[18px] w-[18px]" />} Add music files
        </button>
        <input ref={input} type="file" accept="audio/*,.mp3,.m4a,.flac,.wav,.ogg,.opus" multiple hidden onChange={pick} aria-label="Choose music files" />
        {list.length > 0 && (
          <>
            <button onClick={() => engine.playQueue(list, 0)} className="glass-soft flex items-center gap-2 rounded-full px-5 py-3 text-[15px] font-bold transition hover:bg-white/[0.14]">
              <Play className="h-[18px] w-[18px]" fill="currentColor" /> Play all
            </button>
            <button
              onClick={() => {
                if (!engine.getState().shuffle) engine.toggleShuffle();
                engine.playQueue(list, Math.floor(Math.random() * list.length));
              }}
              className="glass-soft flex items-center gap-2 rounded-full px-5 py-3 text-[15px] font-bold transition hover:bg-white/[0.14]">
              <Shuffle className="h-[18px] w-[18px]" /> Shuffle
            </button>
          </>
        )}
        <Link to="/library" className="ml-auto text-sm font-bold text-dim underline-offset-4 hover:text-fg hover:underline">
          Back to Library
        </Link>
      </div>

      {!ready ? (
        <div className="grid place-items-center py-16" aria-busy="true" aria-label="Reading this device’s music">
          <Spinner />
        </div>
      ) : list.length ? (
        <div className="grid gap-x-6 lg:grid-cols-2">
          {tracks.map((t, i) => (
            <TrackRow
              key={t.id}
              track={list[i]}
              queue={list}
              index={i}
              showAlbum
              trailing={
                <span className="flex items-center gap-1">
                  <span className="hidden rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-dim sm:inline">{t.kind === 'local' ? 'File' : 'Saved'}</span>
                  <button onClick={() => void removeFromDevice(t.id)} aria-label={`Remove ${t.title} from this device`} className="grid h-9 w-9 place-items-center rounded-full text-dim hover:bg-white/10 hover:text-fg">
                    <X className="h-4 w-4" />
                  </button>
                </span>
              }
            />
          ))}
        </div>
      ) : (
        <Empty icon={<HardDrive className="h-6 w-6" />} title="Nothing kept on this device yet">
          Add music files from your phone or computer, or choose “Save on this device” from a song’s … menu.
        </Empty>
      )}

      <p className="mt-8 max-w-3xl text-xs leading-relaxed text-faint">
        These songs are stored inside this browser only and are never uploaded. They play without a connection while the app is open; the app itself still needs a connection to load. Clearing the
        browser’s site data removes them.
      </p>
    </>
  );
}
