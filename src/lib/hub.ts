/**
 * The hub: where the three sides of the app say what is happening, and where whatever is playing a video can be
 * told what to do. The extensions listen here, so that they need know nothing of how the players are made.
 */
export interface HubEvents {
  'tube:play': { id: string; title: string; channel: string };
  'tube:time': { id: string; t: number; d: number };
  'tube:end': { id: string };
  /** A video's page has what there is to know of it. */
  'tube:info': { id: string; title: string; channel: string; channelId: string; date: string; duration: number; chapters: [number, string][]; related: { id: string; title: string; channelId: string }[] };
  'pin:open': { id: string; title: string; topic: string; w: number; h: number; image: string };
  'pin:save': { id: string; topic: string };
}
type Fn<K extends keyof HubEvents> = (e: HubEvents[K]) => void;
const subs: { [K in keyof HubEvents]?: Set<Fn<K>> } = {};
/** What a video player lets the rest of the app do to it. */
export interface TubeControl {
  time(): number;
  duration(): number;
  seek(t: number): void;
  toggle(): void;
  pause(): void;
  rate(r: number): void;
  mute(): void;
  /** The video's own sound, from 0 to 1 (turned down under a spoken dub, say). */
  volume(v: number): void;
  full(): void;
}
let control: TubeControl | null = null;
export const hub = {
  on<K extends keyof HubEvents>(name: K, fn: Fn<K>): () => void {
    ((subs[name] ??= new Set() as never) as Set<Fn<K>>).add(fn);
    return () => void (subs[name] as Set<Fn<K>> | undefined)?.delete(fn);
  },
  emit<K extends keyof HubEvents>(name: K, e: HubEvents[K]) {
    (subs[name] as Set<Fn<K>> | undefined)?.forEach((fn) => {
      try {
        fn(e);
      } catch {
        /* one listener's trouble isn't the others' */
      }
    });
  },
  /** A player announces itself (to be called from an effect: what it returns takes the player away again). */
  control(c: TubeControl): () => void {
    control = c;
    return () => void (control === c && (control = null));
  },
  /** The video player that is on the screen, if there is one. */
  get tube(): TubeControl | null {
    return control;
  },
};
