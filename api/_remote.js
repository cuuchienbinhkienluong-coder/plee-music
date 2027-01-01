// Sound effects found on myinstants.com: what is played when a featured artist's verse comes on (see lib/featfx.ts).

const BROWSER = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';
const gone = (message, status = 502) => Object.assign(new Error(message), { status });

/* ------------------------------ sound effects ------------------------------ */

const ENT = { quot: '"', amp: '&', apos: "'", lt: '<', gt: '>', nbsp: ' ' };
const plain = (v) =>
  String(v || '')
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&([a-z]+);/gi, (m, n) => ENT[n.toLowerCase()] ?? m)
    .trim();

/** Sound effects on myinstants.com matching the words. */
export async function sfxSearch(q) {
  const res = await fetch(`https://www.myinstants.com/en/search/?${new URLSearchParams({ name: q })}`, { headers: { 'User-Agent': BROWSER }, signal: AbortSignal.timeout(9000) }).catch(() => null);
  if (!res?.ok) throw gone('myinstants.com isn’t answering right now.');
  const html = await res.text();
  const names = new Map([...html.matchAll(/<a href="\/en\/instant\/([^"/]+)\/" class="instant-link[^>]*>([^<]*)/g)].map((m) => [m[1], plain(m[2])]));
  const seen = new Set();
  const sounds = [];
  for (const m of html.matchAll(/play\('(\/media\/sounds\/[\w.%()-]+\.mp3)',\s*'[^']*',\s*'([^']*)'\)/g)) {
    if (seen.has(m[1])) continue;
    seen.add(m[1]);
    sounds.push({ name: (names.get(m[2]) || m[2].replace(/-\d+$/, '').replace(/-/g, ' ')).slice(0, 60), url: `https://www.myinstants.com${m[1]}` });
    if (sounds.length >= 12) break;
  }
  return { sounds };
}
