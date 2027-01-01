import { sizedThumb } from './types';

/** iBaila-style light: the colours of the edge glow, ring and active rows are taken from the cover art. */
export const DEFAULT_PALETTE = ['#ff2d8a', '#ff9ccd', '#8b6dff'];
const NEUTRAL = ['#f5f5f7', '#b9c2d6', '#8e99b5'];
const cache = new Map<string, Promise<string[]>>();
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

function toHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (!d) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}

function analyse(img: HTMLImageElement): string[] {
  const n = 24;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = n;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return DEFAULT_PALETTE;
  ctx.drawImage(img, 0, 0, n, n);
  const px = ctx.getImageData(0, 0, n, n).data;
  // Twelve hue bins; vivid mid-tone pixels count most.
  const bins = Array.from({ length: 12 }, () => ({ w: 0, x: 0, y: 0, s: 0, l: 0 }));
  let total = 0;
  for (let i = 0; i < px.length; i += 4) {
    const [h, s, l] = toHsl(px[i], px[i + 1], px[i + 2]);
    if (l < 0.1 || l > 0.95) continue;
    const w = s * s * Math.max(0, 1 - Math.abs(l - 0.5) * 1.4);
    if (w < 0.02) continue;
    const bin = bins[Math.floor(h / 30) % 12];
    const rad = (h * Math.PI) / 180;
    bin.w += w;
    bin.x += Math.cos(rad) * w;
    bin.y += Math.sin(rad) * w;
    bin.s += s * w;
    bin.l += l * w;
    total += w;
  }
  if (total < 5) return NEUTRAL; // black-and-white artwork
  const top = bins.filter((b) => b.w > 0).sort((a, b) => b.w - a.w);
  const picks = top.filter((b) => b.w >= top[0].w * 0.12).slice(0, 3).map((b) => ({
    h: ((Math.atan2(b.y, b.x) * 180) / Math.PI + 360) % 360,
    s: clamp((b.s / b.w) * 1.25, 0.6, 0.95),
    l: clamp(b.l / b.w, 0.6, 0.72),
  }));
  // One- or two-colour covers: fill in with neighbouring hues.
  for (const shift of [32, -32]) if (picks.length < 3) picks.push({ ...picks[0], h: (picks[0].h + shift + 360) % 360 });
  return picks.map((c) => `hsl(${Math.round(c.h)} ${Math.round(c.s * 100)}% ${Math.round(c.l * 100)}%)`);
}

export function extractPalette(url: string): Promise<string[]> {
  // Reading an image's colours needs the host's permission (CORS); these two never give it, so don't ask.
  if (!url || url.startsWith('data:') || /\/\/([a-z0-9-]+\.)*(archive\.org|bcbits\.com)\//.test(url)) return Promise.resolve(DEFAULT_PALETTE);
  let p = cache.get(url);
  if (!p) {
    p = new Promise<string[]>((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.referrerPolicy = 'no-referrer';
      img.onload = () => {
        try {
          resolve(analyse(img));
        } catch {
          resolve(DEFAULT_PALETTE);
        }
      };
      img.onerror = () => resolve(DEFAULT_PALETTE);
      img.src = sizedThumb(url, 64);
    });
    cache.set(url, p);
  }
  return p;
}

export function applyPalette(colors: string[]) {
  const root = document.documentElement.style;
  colors.slice(0, 3).forEach((c, i) => root.setProperty(`--art-${i + 1}`, c));
}
