import { qs } from './api';
import { toast } from './store';
import { SITE, inApp, nativeApp } from './native';
import type { Track } from './types';

/** A link into this app, e.g. appUrl('/track?id=…'). */
export const appUrl = (path: string) => `${inApp ? `${SITE}/` : `${window.location.origin}${window.location.pathname}`}#${path}`;

/** Link that opens one song here, for whoever receives it. Null for songs only you can reach. */
export function trackLink(t: Track): string | null {
  if (t.videoId.startsWith('nd:')) return null; // lives on a private Navidrome server
  return appUrl(`/track?${qs({ id: t.videoId, t: t.title, a: t.artist, al: t.album?.name, d: t.duration || undefined, th: t.thumb, u: t.url })}`);
}

/** Hand a link to the phone's share sheet, or copy it where there is none. */
export async function share(what: { title: string; text?: string; url: string }) {
  // In the Android app the phone's own share sheet is opened by the app itself.
  const app = nativeApp();
  if (app?.share) return app.share(what.title, what.text || '', what.url);
  if (navigator.share) {
    try {
      await navigator.share(what);
      return;
    } catch (err) {
      if ((err as Error).name === 'AbortError') return; // the sheet was dismissed
    }
  }
  try {
    await navigator.clipboard.writeText(what.url);
    toast('Link copied', 'ok');
  } catch {
    window.prompt('Copy this link', what.url);
  }
}

export function shareTrack(t: Track) {
  const url = trackLink(t);
  if (!url) return toast('Songs on your own Navidrome server can’t be shared: nobody else can reach them.');
  void share({ title: t.title, text: `${t.title} by ${t.artist}`, url });
}
