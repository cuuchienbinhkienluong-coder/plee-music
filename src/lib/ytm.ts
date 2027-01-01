import type { User } from '@supabase/supabase-js';
import { ApiError, api, qs } from './api';
import { refreshPlaylists } from './library';
import { createStore, toast } from './store';
import supabase from './supabase';
import type { Track } from './types';

/**
 * A YouTube Music account, connected to the listener's account here.
 *
 * YouTube Music has no sign-in that another website may use, and this app never asks for a Google password or
 * cookie. Instead the listener signs in here and says which YouTube Music channel is theirs; what that channel shows
 * to any visitor is then read through InnerTube (see api/yt.js): its name, its picture and its public playlists.
 * The picture becomes the account's picture here, and each public playlist is added to the library and kept in step:
 * whenever the listener signs in or opens the app (at most every six hours), new playlists are added and changed ones
 * are brought up to date. Private playlists and Liked Music can't be read this way.
 *
 * What is connected is kept with the account (in its profile data), so it follows the listener to every device.
 */
export interface YtmPlaylist {
  id: string;
  title: string;
  thumb: string;
  count: number;
}
export interface YtmAccount {
  id: string;
  name: string;
  avatar: string;
  handle: string;
  url: string;
  playlists: YtmPlaylist[];
}
/** What is remembered: the channel, and for each of its playlists the playlist it became here (`pl`; empty when it was deleted here) and how many songs it had (`n`). */
export interface Linked {
  id: string;
  name: string;
  avatar: string;
  handle: string;
  at: number;
  lists: Record<string, { pl: string; n: number; t: string }>;
}
const SIX_HOURS = 6 * 3600 * 1000;

/** `was`: the channel that was connected last, and its playlists here, so that connecting it again doesn't add them twice. */
export const ytm = createStore<{ user: string | null; linked: Linked | null; was: Pick<Linked, 'id' | 'lists'> | null; busy: boolean; note: string; error: string }>({ user: null, linked: null, was: null, busy: false, note: '', error: '' });

function read(user: User | null): Linked | null {
  const raw = user?.user_metadata?.ytm as Partial<Linked> | undefined;
  if (!raw || typeof raw.id !== 'string' || !/^UC[\w-]{22}$/.test(raw.id)) return null;
  return { id: raw.id, name: String(raw.name || 'YouTube Music'), avatar: String(raw.avatar || ''), handle: String(raw.handle || ''), at: Number(raw.at) || 0, lists: raw.lists && typeof raw.lists === 'object' ? (raw.lists as Linked['lists']) : {} };
}
async function keep(linked: Linked | null) {
  const before = ytm.get().linked;
  const was = linked ? null : before ? { id: before.id, lists: before.lists } : ytm.get().was;
  ytm.set({ linked, was });
  const { error } = await supabase.auth.updateUser({ data: { ytm: linked, ytm_was: was } });
  if (error) throw new Error(error.message);
}

/** Look a channel up by its link, its handle or its id. */
export const lookup = (who: string) => api<YtmAccount>(`/api/yt?${qs({ action: 'account', who })}`);

/**
 * Bring the library in step with the channel: add the public playlists that aren't here yet, and bring the ones whose
 * number of songs has changed up to date. A playlist that was deleted here is left deleted.
 */
export async function syncYtm(account?: YtmAccount, quiet = false): Promise<void> {
  const st = ytm.get();
  if (st.busy || !st.linked || !st.user) return;
  ytm.set({ busy: true, error: '', note: 'Reading your channel…' });
  let added = 0;
  let updated = 0;
  try {
    const acc = account || (await lookup(st.linked.id));
    const lists = { ...st.linked.lists };
    // A playlist that was added and has since been deleted here is marked as such: it isn't added again by itself.
    const mine = new Set((await api<{ id: string }[]>('/api/playlists?scope=mine')).map((p) => p.id));
    for (const [id, v] of Object.entries(lists)) if (v.pl && !mine.has(v.pl)) lists[id] = { ...v, pl: '' };
    const todo = acc.playlists.filter((p) => !lists[p.id] || (lists[p.id].pl && lists[p.id].n !== p.count));
    let n = 0;
    for (const p of todo) {
      ytm.set({ note: `${lists[p.id] ? 'Updating' : 'Adding'} playlist ${++n} of ${todo.length}: ${p.title}` });
      const data = await api<{ title: string; tracks: Track[] }>(`/api/yt?${qs({ action: 'playlist', id: p.id })}`).catch(() => null);
      // Nothing public in it right now (or YouTube didn't answer): it is looked at again next time.
      if (!data?.tracks.length) continue;
      const have = lists[p.id];
      if (have) {
        try {
          await api('/api/playlists', { method: 'POST', body: { action: 'mirror', playlistId: have.pl, tracks: data.tracks } });
          lists[p.id] = { pl: have.pl, n: p.count, t: p.title };
          updated++;
        } catch (err) {
          // Deleted here: it stays deleted.
          if (err instanceof ApiError && err.status === 404) lists[p.id] = { pl: '', n: p.count, t: p.title };
        }
      } else {
        const made = await api<{ id: string }>('/api/playlists', {
          method: 'POST',
          body: { title: p.title, description: `From ${acc.name}’s YouTube Music`, tracks: data.tracks, source_url: `https://music.youtube.com/playlist?list=${p.id}` },
        });
        lists[p.id] = { pl: made.id, n: p.count, t: p.title };
        added++;
      }
    }
    await keep({ id: acc.id, name: acc.name, avatar: acc.avatar, handle: acc.handle, at: Date.now(), lists });
    if (added || updated) void refreshPlaylists();
    const said = [added ? `${added} playlist${added === 1 ? '' : 's'} added` : '', updated ? `${updated} updated` : ''].filter(Boolean).join(', ');
    ytm.set({ busy: false, note: said ? `${said} from YouTube Music.` : acc.playlists.length ? 'Everything is up to date.' : 'This channel shows no public playlists. Make a playlist Public in YouTube Music and sync again.' });
    if (said && quiet) toast(`YouTube Music: ${said}`, 'ok');
  } catch (err) {
    ytm.set({ busy: false, note: '', error: (err as Error).message });
  }
}

/** Connect a channel: its picture becomes the account's picture, and its public playlists are added. */
export async function connectYtm(account: YtmAccount) {
  const st = ytm.get();
  if (!st.user || st.busy) return;
  // Connecting the same channel again (even after disconnecting it) keeps what is known of its playlists, so none is added twice; another channel starts afresh.
  const lists = st.linked?.id === account.id ? st.linked.lists : st.was?.id === account.id ? st.was.lists : {};
  await keep({ id: account.id, name: account.name, avatar: account.avatar, handle: account.handle, at: 0, lists });
  await syncYtm(account);
}

/** A playlist that was deleted here is wanted after all: it is forgotten, and so added afresh. */
export async function restoreYtm(id: string) {
  const st = ytm.get();
  if (!st.linked || st.busy) return;
  const lists = { ...st.linked.lists };
  delete lists[id];
  await keep({ ...st.linked, lists });
  await syncYtm();
}

/** Disconnect: the picture goes back to the account's own, and the playlists that were added stay in the library. */
export async function disconnectYtm() {
  await keep(null);
  ytm.set({ note: '', error: '' });
}

let started = false;
export function startYtm() {
  if (started) return;
  started = true;
  supabase.auth.onAuthStateChange((event, session) => {
    const user = session?.user ?? null;
    const linked = read(user);
    const before = user?.user_metadata?.ytm_was as { id?: string; lists?: Linked['lists'] } | undefined;
    const was = before && typeof before.id === 'string' && before.lists && typeof before.lists === 'object' ? { id: before.id, lists: before.lists } : null;
    if (!ytm.get().busy) ytm.set({ user: user?.id ?? null, linked, was });
    // On signing in, and on opening the app while signed in: bring the playlists in step, if that wasn't done in the last six hours.
    if ((event === 'SIGNED_IN' || event === 'INITIAL_SESSION') && linked && Date.now() - linked.at > SIX_HOURS) window.setTimeout(() => void syncYtm(undefined, true), 1500);
  });
}
