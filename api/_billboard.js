import crypto from 'crypto';
import { cacheGet, cacheSet } from './_util.js';

// Billboard's song charts, read from billboard.com's own chart pages (the weekly rankings Billboard publishes).
// For the Hot 100 there is a second way in, should billboard.com turn this server away: a public mirror of the
// chart kept on GitHub (mhollingshead/billboard-hot-100), which has the same rankings but no pictures.
// Only the rankings are Billboard's; the songs themselves are played from the app's own sources.

/** The charts offered: [address on billboard.com, name]. */
export const CHARTS = [
  ['hot-100', 'Hot 100'],
  ['billboard-global-200', 'Global 200'],
  ['pop-songs', 'Pop Airplay'],
  ['r-b-hip-hop-songs', 'Hot R&B/Hip-Hop'],
  ['country-songs', 'Hot Country'],
  ['rock-songs', 'Hot Rock & Alternative'],
  ['latin-songs', 'Hot Latin'],
  ['dance-electronic-songs', 'Hot Dance/Electronic'],
];
const BROWSER = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';
const text = (html) =>
  String(html || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#0?39;|&#8217;|&rsquo;/g, '’')
    .replace(/&quot;/g, '"')
    .replace(/&#(\d+);/g, (_m, n) => String.fromCodePoint(Number(n)))
    .replace(/\s+/g, ' ')
    .trim();
/** An id for a charted song. It names the song and nothing more: what plays is found by its title and artist. */
const idOf = (artist, title) => `bb:${crypto.createHash('sha1').update(`${artist}|${title}`.toLowerCase()).digest('base64url').slice(0, 12)}`;
const row = (rank, title, artist, last, peak, weeks, thumb) => ({ rank, last, peak, weeks, type: 'song', id: idOf(artist, title), videoId: idOf(artist, title), title, artist, artists: [{ name: artist }], album: null, duration: 0, thumb });

/** Read one chart page. Each entry is a block that holds the place, the title, the artist and the week's numbers. */
function parse(html) {
  const out = [];
  for (const block of html.split('o-chart-results-list-row-container').slice(1)) {
    const title = text(/<h3[^>]*id="title-of-a-story"[^>]*>([\s\S]*?)<\/h3>/.exec(block)?.[1]);
    const artist = text(/<\/h3>\s*<span[^>]*>([\s\S]*?)<\/span>/.exec(block)?.[1]);
    if (!title || !artist) continue;
    const flat = text(block.replace(/<(script|style|svg)[\s\S]*?<\/\1>/g, ' '));
    const num = (label) => {
      const m = new RegExp(`${label}\\s+(\\d+|-)`).exec(flat);
      return m && m[1] !== '-' ? Number(m[1]) : null;
    };
    const rank = Number(/^\D*(\d+)/.exec(flat)?.[1]) || out.length + 1;
    const img = /(?:data-lazy-src|src)="(https:\/\/charts-static\.billboard\.com\/img\/[^"]+)"/.exec(block)?.[1] || '';
    // The picture comes in set sizes, named in its address; the placeholder Billboard uses for songs without one is left out.
    const thumb = /lazyload-fallback|bb-placeholder/.test(img) ? '' : img.replace(/-\d+x\d+(\.\w+)$/, '-344x344$1');
    out.push(row(rank, title, artist, num('LW'), num('PEAK') ?? rank, num('WEEKS ON CHART') ?? 1, thumb));
  }
  return out;
}

async function fromBillboard(slug) {
  const res = await fetch(`https://www.billboard.com/charts/${slug}/`, { headers: { 'User-Agent': BROWSER, Accept: 'text/html', 'Accept-Language': 'en-US,en;q=0.9' }, signal: AbortSignal.timeout(12000) });
  if (!res.ok) throw new Error(`billboard.com answered ${res.status}`);
  const html = await res.text();
  const entries = parse(html);
  if (entries.length < 10) throw new Error('billboard.com’s page could not be read');
  const week = /Week of ([A-Za-z]+ \d{1,2}, \d{4})/.exec(html)?.[1] || '';
  return { week, entries, via: 'billboard.com' };
}
async function fromMirror() {
  const res = await fetch('https://raw.githubusercontent.com/mhollingshead/billboard-hot-100/main/recent.json', { signal: AbortSignal.timeout(9000) });
  if (!res.ok) throw new Error(`the mirror answered ${res.status}`);
  const d = await res.json();
  const entries = (d?.data || []).filter((e) => e?.song && e?.artist).map((e) => row(Number(e.this_week), String(e.song), String(e.artist), e.last_week ? Number(e.last_week) : null, Number(e.peak_position) || Number(e.this_week), Number(e.weeks_on_chart) || 1, ''));
  if (entries.length < 10) throw new Error('the mirror is empty');
  const week = d.date ? new Date(`${d.date}T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) : '';
  return { week, entries, via: 'a public mirror of the chart (github.com/mhollingshead/billboard-hot-100)' };
}

/** One chart: its name, the week it is for, and its songs in order. Kept for six hours (the charts change once a week). */
export async function billboard(slug) {
  const chart = CHARTS.find((c) => c[0] === slug) || CHARTS[0];
  const key = `bb2:${chart[0]}`;
  const hit = await cacheGet(key, 6 * 3600);
  if (hit?.entries?.length) return hit;
  let got;
  try {
    got = await fromBillboard(chart[0]);
  } catch (err) {
    if (chart[0] !== 'hot-100') throw Object.assign(new Error(`Billboard’s ${chart[1]} chart can’t be read right now (${err.message}). The Hot 100 may still be.`), { status: 502 });
    got = await fromMirror().catch((e) => {
      throw Object.assign(new Error(`Billboard’s Hot 100 can’t be read right now (${err.message}; ${e.message}).`), { status: 502 });
    });
  }
  const data = { chart: chart[0], name: chart[1], charts: CHARTS.map(([id, name]) => ({ id, name })), ...got };
  await cacheSet(key, data);
  return data;
}
