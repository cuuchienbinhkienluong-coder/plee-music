import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { CircleCheck, ExternalLink, ListMusic, RefreshCw, Search, Unlink, UserRound } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useStore } from '../lib/store';
import { connectYtm, disconnectYtm, lookup, restoreYtm, syncYtm, ytm, type YtmAccount } from '../lib/ytm';
import { ErrorBox, Spinner, TopBar } from '../components/ui';

/** Connect a YouTube Music account: its picture and its public playlists come into this account, and are kept in step. */
export default function YtMusicPage() {
  const { user, loading } = useAuth();
  const st = useStore(ytm, (s) => s);
  const [text, setText] = useState('');
  const [formError, setFormError] = useState('');
  const [found, setFound] = useState<{ account: YtmAccount | null; busy: boolean; error: string }>({ account: null, busy: false, error: '' });
  const [failed, setFailed] = useState('');

  const find = (e: FormEvent) => {
    e.preventDefault();
    const who = text.trim();
    if (who.length < 3) return setFormError('Paste the link to your channel, or type your handle (it starts with @).');
    setFormError('');
    setFound({ account: null, busy: true, error: '' });
    lookup(who).then(
      (account) => setFound({ account, busy: false, error: '' }),
      (err: Error) => setFound({ account: null, busy: false, error: err.message }),
    );
  };
  const connect = (account: YtmAccount) => {
    setFailed('');
    connectYtm(account).then(
      () => setFound({ account: null, busy: false, error: '' }),
      (err: Error) => setFailed(err.message),
    );
  };
  const linked = st.linked;
  const lists = linked ? Object.entries(linked.lists) : [];
  const here = lists.filter(([, v]) => v.pl);
  const pill = 'flex h-11 items-center gap-2 rounded-full px-5 text-sm font-bold transition disabled:opacity-60';

  return (
    <>
      <TopBar kicker="Account" title="YouTube Music" />
      <section className="glass-soft mb-5 rounded-[28px] p-4 sm:p-5">
        <p className="flex items-center gap-2 text-[15px] font-extrabold">
          <ListMusic className="h-5 w-5" /> How this works
        </p>
        <p className="mt-2 max-w-3xl text-[14px] leading-relaxed text-dim">
          YouTube Music has no sign-in that another website may use, so nothing here asks for your Google password. You sign in to Plee Music and say which YouTube Music channel is yours. What that channel shows to any visitor is then read through InnerTube, the
          interface YouTube Music’s own player uses: its name, its picture and its <b className="text-fg">public</b> playlists. The picture becomes your picture here, and every public playlist is added to your library and brought up to date each time you sign in. Only the songs’ names are brought in; each is played from the same recording on Audiomack.
          Private playlists and Liked Music can’t be read: set a playlist to Public in YouTube Music to bring it in.
        </p>
      </section>

      {loading ? (
        <div className="grid place-items-center py-16" aria-busy="true">
          <Spinner className="h-7 w-7" />
        </div>
      ) : !user ? (
        <section className="glass mx-auto max-w-xl rounded-[28px] p-6 text-center">
          <UserRound className="mx-auto h-9 w-9" />
          <h2 className="mt-3 font-display text-2xl font-extrabold tracking-tight">Sign in first</h2>
          <p className="mt-2 text-[15px] text-dim">The playlists and the picture are added to your Plee Music account, so that they are on every device you sign in on.</p>
          <Link to="/login" className="mt-5 inline-flex h-12 items-center rounded-full bg-accent px-7 text-[15px] font-extrabold text-white">
            Sign in
          </Link>
        </section>
      ) : linked ? (
        <section className="rise">
          <div className="glass flex flex-wrap items-center gap-4 rounded-[28px] p-5">
            {linked.avatar ? <img referrerPolicy="no-referrer" src={linked.avatar} alt="" className="h-20 w-20 shrink-0 rounded-full object-cover" /> : <span className="grid h-20 w-20 shrink-0 place-items-center rounded-full bg-white/10"><UserRound className="h-8 w-8" /></span>}
            <div className="min-w-[12rem] flex-1">
              <p className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-[0.14em] text-[#30d158]">
                <CircleCheck className="h-4 w-4" /> Connected
              </p>
              <h2 className="truncate font-display text-2xl font-extrabold tracking-tight">{linked.name}</h2>
              <p className="text-[13px] text-dim">
                {linked.handle ? `${linked.handle} · ` : ''}
                {here.length} playlist{here.length === 1 ? '' : 's'} in your library
                {linked.at ? ` · brought up to date ${new Date(linked.at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}` : ''}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button onClick={() => void syncYtm()} disabled={st.busy} className={`${pill} bg-accent text-white`}>
                {st.busy ? <Spinner className="h-4 w-4" /> : <RefreshCw className="h-4 w-4" />} Sync now
              </button>
              <a href={`https://music.youtube.com/channel/${linked.id}`} target="_blank" rel="noopener noreferrer" className={`${pill} bg-white/10 hover:bg-white/20`}>
                <ExternalLink className="h-4 w-4" /> Channel
              </a>
              <button onClick={() => void disconnectYtm().catch((err: Error) => setFailed(err.message))} disabled={st.busy} className={`${pill} bg-white/10 hover:bg-white/20`}>
                <Unlink className="h-4 w-4" /> Disconnect
              </button>
            </div>
          </div>
          {(st.note || st.busy) && (
            <p className="mt-3 flex items-center gap-2 px-1 text-[14px] font-semibold" role="status">
              {st.busy && <Spinner className="h-4 w-4 shrink-0" />} {st.note}
            </p>
          )}
          {(st.error || failed) && (
            <div className="mt-3">
              <ErrorBox message={`YouTube Music couldn’t be brought up to date: ${st.error || failed}`} onRetry={() => void syncYtm()} />
            </div>
          )}
          {lists.length > 0 && (
            <ul className="mt-5 grid gap-2 sm:grid-cols-2 lg:grid-cols-3" aria-label="Playlists from your channel">
              {lists.map(([id, v]) => (
                <li key={id}>
                  {v.pl ? (
                    <Link to={`/library/playlist/${v.pl}`} className="glass-soft flex items-center gap-3 rounded-2xl p-3 transition hover:bg-white/[0.12]">
                      <ListMusic className="h-5 w-5 shrink-0" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[15px] font-bold">{v.t || 'Playlist'}</span>
                        <span className="block text-[12px] text-dim">
                          {v.n} song{v.n === 1 ? '' : 's'} on YouTube Music
                        </span>
                      </span>
                    </Link>
                  ) : (
                    <div className="flex items-center gap-3 rounded-2xl bg-white/[0.04] p-3 text-dim">
                      <ListMusic className="h-5 w-5 shrink-0" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[15px] font-bold">{v.t || 'Playlist'}</span>
                        <span className="block text-[12px]">Deleted here, so it isn’t added again by itself</span>
                      </span>
                      <button onClick={() => void restoreYtm(id).catch((err: Error) => setFailed(err.message))} disabled={st.busy} aria-label={`Add ${v.t || 'this playlist'} again`} className="shrink-0 rounded-full bg-white/10 px-3.5 py-2 text-[13px] font-bold text-fg transition hover:bg-white/20 disabled:opacity-60">
                        Add again
                      </button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
          <p className="mt-5 text-xs leading-relaxed text-faint">Disconnecting puts your own picture back and stops the syncing. The playlists that were added stay in your library.</p>
        </section>
      ) : (
        <section className="rise">
          <form onSubmit={find} noValidate className="glass-soft rounded-[28px] p-4 sm:p-5">
            <label htmlFor="ytm-who" className="text-[15px] font-extrabold">
              Your YouTube Music channel
            </label>
            <div className="mt-2 flex flex-col gap-2 sm:flex-row">
              <input id="ytm-who" value={text} onChange={(e) => setText(e.target.value)} maxLength={200} placeholder="music.youtube.com/channel/UC…  or  @yourhandle" autoCapitalize="none" autoCorrect="off" spellCheck={false} aria-invalid={!!formError} aria-describedby={formError ? 'ytm-error' : 'ytm-hint'} className="h-12 min-w-0 flex-1 rounded-full bg-white/10 px-5 text-[15px] font-semibold outline-none placeholder:text-faint focus:bg-white/[0.15]" />
              <button type="submit" disabled={found.busy} className="flex h-12 shrink-0 items-center justify-center gap-2 rounded-full bg-accent px-6 text-sm font-extrabold text-white disabled:opacity-60">
                {found.busy ? <Spinner className="h-4 w-4" /> : <Search className="h-4 w-4" />} Find my channel
              </button>
            </div>
            {formError ? (
              <p id="ytm-error" role="alert" className="mt-2 text-[13px] font-semibold text-amber">
                {formError}
              </p>
            ) : (
              <p id="ytm-hint" className="mt-2 text-[13px] leading-snug text-dim">
                In YouTube Music: touch your picture, then your name (“Your channel”), then Share → Copy link. Your handle works too: it is the name starting with @ on your YouTube channel.
              </p>
            )}
          </form>
          {found.error && (
            <div className="mt-4">
              <ErrorBox message={found.error} />
            </div>
          )}
          {found.account && (
            <div className="glass mt-4 rounded-[28px] p-5">
              <div className="flex flex-wrap items-center gap-4">
                {found.account.avatar ? <img referrerPolicy="no-referrer" src={found.account.avatar} alt="" className="h-20 w-20 shrink-0 rounded-full object-cover" /> : <span className="grid h-20 w-20 shrink-0 place-items-center rounded-full bg-white/10"><UserRound className="h-8 w-8" /></span>}
                <div className="min-w-[12rem] flex-1">
                  <p className="text-xs font-extrabold uppercase tracking-[0.14em] text-dim">Is this you?</p>
                  <h2 className="truncate font-display text-2xl font-extrabold tracking-tight">{found.account.name}</h2>
                  <p className="text-[13px] text-dim">
                    {found.account.handle ? `${found.account.handle} · ` : ''}
                    {found.account.playlists.length ? `${found.account.playlists.length} public playlist${found.account.playlists.length === 1 ? '' : 's'}` : 'no public playlists'}
                  </p>
                </div>
                <button onClick={() => connect(found.account!)} disabled={st.busy} className={`${pill} !h-12 bg-accent text-white`}>
                  {st.busy ? <Spinner className="h-4 w-4" /> : <CircleCheck className="h-4 w-4" />} {found.account.playlists.length ? `Connect and add ${found.account.playlists.length} playlist${found.account.playlists.length === 1 ? '' : 's'}` : 'Connect'}
                </button>
              </div>
              {st.busy && (
                <p className="mt-3 flex items-center gap-2 text-[14px] font-semibold" role="status">
                  <Spinner className="h-4 w-4 shrink-0" /> {st.note}
                </p>
              )}
              {(failed || st.error) && (
                <p role="alert" className="mt-3 text-[13px] font-semibold text-amber">
                  It couldn’t be connected: {failed || st.error}
                </p>
              )}
              {found.account.playlists.length > 0 ? (
                <ul className="mt-4 grid gap-x-6 gap-y-1 sm:grid-cols-2">
                  {found.account.playlists.slice(0, 12).map((p) => (
                    <li key={p.id} className="flex items-center gap-2 text-[14px]">
                      <ListMusic className="h-4 w-4 shrink-0 text-dim" />
                      <span className="min-w-0 flex-1 truncate font-semibold">{p.title}</span>
                      <span className="shrink-0 font-mono text-[12px] text-dim">{p.count || ''}</span>
                    </li>
                  ))}
                  {found.account.playlists.length > 12 && <li className="text-[13px] text-dim">and {found.account.playlists.length - 12} more</li>}
                </ul>
              ) : (
                <p className="mt-4 text-[13px] text-dim">This channel shows no public playlists. You can still connect it for the picture; playlists you make Public later are added the next time you sign in.</p>
              )}
            </div>
          )}
        </section>
      )}
    </>
  );
}
