import { engine } from './engine';
import { inApp, nativeApp } from './native';
import { ui } from './store';

/**
 * Inside the Android app: keep the lock screen and the playback notification in step with the player, and take
 * their buttons. The notification belongs to a foreground service, which is what lets the music (and its mixes)
 * carry on with the screen off or the app put away.
 */
if (inApp) {
  let last = '';
  const tell = (force = false) => {
    const s = engine.getState();
    const t = s.current;
    if (!t) {
      if (last) nativeApp()?.stopped?.();
      last = '';
      return;
    }
    const key = [t.videoId, s.playing, Math.round(s.duration)].join('|');
    if (key === last && !force) return;
    last = key;
    nativeApp()?.nowPlaying?.(t.title, t.artist, t.album?.name || '', /^https:/.test(t.thumb || '') ? t.thumb : '', s.playing, engine.now(), s.duration || 0, 1);
  };
  engine.subscribe(() => tell());
  // The position on the lock screen is put right now and then, and straight after a seek.
  window.setInterval(() => engine.getState().playing && tell(true), 15000);

  const w = window as unknown as { __pleeMedia?: (action: string, value: number) => void; __pleeBack?: () => boolean };
  w.__pleeMedia = (action, value) => {
    const playing = engine.getState().playing;
    if (action === 'play') {
      if (!playing) engine.toggle();
    } else if (action === 'pause' || action === 'stop') engine.pause();
    else if (action === 'toggle') engine.toggle();
    else if (action === 'next') engine.next();
    else if (action === 'prev' || action === 'previous') engine.prev();
    else if (action === 'seek') engine.seek(Math.max(0, value / 1000));
    window.setTimeout(() => tell(true), 250);
  };
  // The phone's back button closes whatever is open on top first; the app says whether it did.
  w.__pleeBack = () => {
    const u = ui.get();
    if (u.settingsOpen) {
      ui.set({ settingsOpen: false });
      return true;
    }
    if (u.np) {
      ui.set({ np: false });
      return true;
    }
    return false;
  };
}
