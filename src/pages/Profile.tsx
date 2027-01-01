import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { EyeOff, Share2, UserCheck, UserPlus } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { api } from '../lib/api';
import { appUrl, share } from '../lib/share';
import { toast, ui } from '../lib/store';
import { rowToTrack, type DbTrackRow } from '../lib/types';
import { TrackRow } from '../components/Cards';
import { Empty, ErrorBox, ShelfSkeleton, Spinner, TopBar, useAsync } from '../components/ui';

/* eslint-disable react-refresh/only-export-components */

export interface PlayedRow extends DbTrackRow {
  played_at: string;
}
interface Profile {
  id: string;
  name: string | null;
  sharing: boolean;
  mine: boolean;
  following: boolean;
  recent: PlayedRow[];
}

/** "Listening now" while the song they started could still be playing. */
export const isLive = (row: PlayedRow) => Date.now() - new Date(row.played_at).getTime() < ((row.duration || 240) + 90) * 1000;

export function ago(iso: string): string {
  const min = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  if (min < 60 * 24) return `${Math.round(min / 60)} h ago`;
  return `${Math.round(min / 1440)} d ago`;
}

/** Someone's listening activity: what they are playing and played lately, if they chose to share it. */
export default function ProfilePage() {
  const { id = '' } = useParams();
  const { user } = useAuth();
  const { data, loading, error, reload } = useAsync(() => api<Profile>(`/api/social?action=profile&id=${encodeURIComponent(id)}`), [id, user?.id]);
  const [busy, setBusy] = useState(false);

  if (loading)
    return (
      <>
        <div className="skeleton mb-8 h-24 rounded-3xl" />
        <ShelfSkeleton />
      </>
    );
  if (error || !data)
    return (
      <>
        <TopBar kicker="Listening activity" title="Profile" />
        <ErrorBox message={error || 'Profile not found'} onRetry={reload} />
      </>
    );

  const tracks = data.recent.map(rowToTrack);
  const first = data.recent[0];
  const name = data.name || 'A listener';
  const follow = async () => {
    setBusy(true);
    try {
      await api('/api/social', { method: 'POST', body: { action: data.following ? 'unfollow' : 'follow', id: data.id } });
      toast(data.following ? `You no longer follow ${name}` : `Following ${name}. Their listening shows on your home page.`, 'ok');
      reload();
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };
  const pill = 'glass-soft flex items-center gap-2 rounded-full px-5 py-3 text-[15px] font-bold transition hover:bg-white/[0.14] disabled:opacity-60';

  return (
    <>
      <TopBar kicker="Listening activity" title={data.mine ? 'You' : name} />
      <section className="rise glass-soft mb-8 flex flex-col gap-4 rounded-[28px] p-5 sm:flex-row sm:items-center">
        <span className="grid h-16 w-16 shrink-0 place-items-center rounded-full bg-accent font-display text-2xl font-extrabold text-white">{name.slice(0, 1).toUpperCase()}</span>
        <div className="min-w-0 flex-1">
          <p className="truncate font-display text-2xl font-extrabold tracking-tight">{name}</p>
          <p className="text-[15px] font-semibold text-dim">
            {!data.sharing ? (data.mine ? 'You are not sharing your listening activity.' : 'Not sharing their listening activity.') : !first ? 'Nothing played yet.' : isLive(first) ? `Listening now: ${first.title}` : `Last played ${ago(first.played_at)}`}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {data.mine ? (
            <>
              <button onClick={() => ui.set({ settingsOpen: true })} className={pill}>
                {data.sharing ? 'Sharing is on' : 'Turn sharing on'}
              </button>
              <button onClick={() => void share({ title: 'My listening on Plee Music', url: appUrl(`/u/${data.id}`) })} className={pill}>
                <Share2 className="h-[18px] w-[18px]" /> Share link
              </button>
            </>
          ) : user ? (
            <button onClick={() => void follow()} disabled={busy} aria-pressed={data.following} className={data.following ? pill : 'flex items-center gap-2 rounded-full bg-accent px-5 py-3 text-[15px] font-extrabold text-white disabled:opacity-60'}>
              {busy ? <Spinner className="h-[18px] w-[18px]" /> : data.following ? <UserCheck className="h-[18px] w-[18px]" /> : <UserPlus className="h-[18px] w-[18px]" />} {data.following ? 'Following' : 'Follow'}
            </button>
          ) : (
            <Link to="/login" className={pill}>
              <UserPlus className="h-[18px] w-[18px]" /> Sign in to follow
            </Link>
          )}
        </div>
      </section>

      {!data.sharing ? (
        <Empty icon={<EyeOff className="h-6 w-6" />} title={data.mine ? 'Only you can see this' : 'Nothing to show'}>
          {data.mine ? 'Turn on “Share my listening activity” in Settings and the songs you play appear here for anyone with your link.' : `${name} hasn’t turned on sharing.`}
        </Empty>
      ) : tracks.length ? (
        <section className="rise" style={{ ['--i' as string]: 1 }}>
          <h2 className="mb-3 font-display text-2xl font-extrabold tracking-tight">Recently played</h2>
          {data.recent.map((row, i) => (
            <TrackRow key={`${row.video_id}-${row.played_at}`} track={tracks[i]} queue={tracks} index={i} showAlbum trailing={<span className="hidden shrink-0 text-xs font-semibold text-faint sm:block">{i === 0 && isLive(row) ? 'now' : ago(row.played_at)}</span>} />
          ))}
        </section>
      ) : (
        <Empty icon={<EyeOff className="h-6 w-6" />} title="Nothing played yet">
          Songs show up here as they are played.
        </Empty>
      )}
    </>
  );
}
