import { createStore } from './store';

/**
 * Plee Bridge: a small browser extension (Chrome, Edge, Brave and the like) that lets Pleetube ask for videos
 * from the person's own browser. With it, a video comes as files that Pleetube's own player plays, so every one
 * of its tools works (4K, sound only, dubbing, frame by frame, zoom, VR). Without it, lists come through the
 * app's server and a video plays in the service's embedded player, kept out of sight behind Pleetube's controls.
 *
 * The extension puts a script in this page that answers messages; this is the page's side of that.
 */
export const bridge = createStore<{ on: boolean; version: string; checked: boolean }>({ on: false, version: '', checked: false });
interface Reply {
  ok: boolean;
  status: number;
  json?: unknown;
  text?: string;
  version?: string;
  error?: string;
}
let seq = 0;
const waiting = new Map<number, (r: Reply) => void>();
if (typeof window !== 'undefined')
  window.addEventListener('message', (e) => {
    if (e.source !== window || e.data?.from !== 'plee-bridge') return;
    if (e.data.hello) return void check();
    const done = waiting.get(e.data.id);
    waiting.delete(e.data.id);
    done?.(e.data.r as Reply);
  });
function send(msg: Record<string, unknown>, ms: number): Promise<Reply> {
  const id = ++seq;
  return new Promise((resolve) => {
    const t = window.setTimeout(() => {
      waiting.delete(id);
      resolve({ ok: false, status: 0, error: 'no answer' });
    }, ms);
    waiting.set(id, (r) => {
      window.clearTimeout(t);
      resolve(r);
    });
    window.postMessage({ to: 'plee-bridge', id, msg }, window.location.origin);
  });
}
let checking: Promise<boolean> | null = null;
/** Is the extension there? Asked once when first needed, and again whenever it announces itself or the window is come back to. */
export function check(): Promise<boolean> {
  checking ??= send({ op: 'hello' }, 450).then((r) => {
    bridge.set({ on: !!r.ok, version: r.version || '', checked: true });
    window.setTimeout(() => (checking = null), 3000);
    return !!r.ok;
  });
  return checking;
}
if (typeof window !== 'undefined') window.addEventListener('focus', () => !bridge.get().on && void check());
/** Ask the video service a question through the extension. Throws when it can't be asked or the answer is a refusal. */
export async function bridgeAsk(endpoint: string, body: unknown): Promise<unknown> {
  const r = await send({ op: 'ask', endpoint, body }, 12000);
  if (!r.ok || !r.json) {
    if (r.status === 0) bridge.set({ on: false });
    throw new Error(r.error || `The video service answered ${r.status}.`);
  }
  return r.json;
}
/** Pinterest's search, asked from the person's own browser. Null when it can't be asked, or Pinterest says no. */
export async function bridgePins(url: string, headers: Record<string, string>): Promise<unknown | null> {
  if (!bridge.get().on || bridge.get().version < '1.1') return null;
  const r = await send({ op: 'pins', url, headers }, 12000);
  return r.ok && r.json ? r.json : null;
}
export async function bridgeText(url: string): Promise<string> {
  const r = await send({ op: 'text', url }, 12000);
  if (!r.ok) throw new Error(`The captions couldn’t be fetched (${r.status}).`);
  return r.text || '';
}
