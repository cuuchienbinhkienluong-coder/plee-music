/**
 * Notes about an album or a song, from Wikipedia: the opening of its article, and the facts Wikidata holds about it
 * (when it came out, its genre, label, producers and so on).
 *
 * Wikipedia is asked straight from this device (its API allows that for anyone), never through this app's server.
 * An article is only used when it is plainly about the same work: the same name, described as an album or a song,
 * and naming the same artist. Otherwise nothing is shown.
 */
export interface WikiInfo {
  kind: 'album' | 'song';
  /** The article's title, e.g. "After Hours (The Weeknd album)". */
  title: string;
  /** Wikipedia's one-line description, e.g. "2020 studio album by the Weeknd". */
  description: string;
  /** The opening of the article, as plain text. */
  extract: string;
  url: string;
  facts: [string, string][];
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** The work itself, without what says which pressing or version it is: "(feat. X)", "(Deluxe)", "- Single", "(Remastered 2011)". */
export const workTitle = (t: string) =>
  t
    .replace(/\s*[([][^)\]]*\b(feat\.?|ft\.?|featuring|with|prod\.?|from|deluxe|edition|version|expanded|bonus|remaster(ed)?|anniversary|complete|explicit|clean|mono|stereo|official|audio|video)\b[^)\]]*[)\]]/gi, '')
    .replace(/\s+-\s+(single|ep|remaster(ed)?( \d{4})?|\d{4} remaster|single version|radio edit)$/i, '')
    .replace(/\s*[([](single|ep)[)\]]$/i, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

const ALBUM = /\b(album|ep|extended play|mixtape|soundtrack|compilation|box set|reissue)\b/i;
const SONG = /\b(song|single|composition|instrumental)\b/i;

/** Wikidata properties worth showing, in order. */
const FACTS: [string, string, ('album' | 'song')?][] = [
  ['P577', 'Released'],
  ['P361', 'From the album', 'song'],
  ['P136', 'Genre'],
  ['P2047', 'Length'],
  ['P264', 'Label'],
  ['P162', 'Producer'],
  ['P86', 'Composer'],
  ['P676', 'Lyrics by'],
  ['P155', 'Previous album', 'album'],
  ['P156', 'Next album', 'album'],
];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

async function ask<T>(host: string, params: Record<string, string>): Promise<T> {
  // "origin=*" is how Wikipedia's API lets any page read it without a login.
  const res = await fetch(`https://${host}/w/api.php?${new URLSearchParams({ format: 'json', origin: '*', ...params })}`);
  if (!res.ok) throw new Error(res.status === 429 ? 'Wikipedia is busy. Try again in a moment.' : 'Wikipedia couldn’t be reached.');
  return res.json() as Promise<T>;
}

interface Page {
  pageid: number;
  title: string;
  missing?: boolean;
  extract?: string;
  description?: string;
  fullurl?: string;
  pageprops?: { wikibase_item?: string; disambiguation?: string };
}
interface Snak {
  rank?: string;
  mainsnak?: { datavalue?: { value?: { id?: string; time?: string; precision?: number; amount?: string; unit?: string } } };
}
interface Entities {
  entities?: Record<string, { claims?: Record<string, Snak[]>; labels?: { en?: { value?: string } } }>;
}

async function facts(qid: string, kind: 'album' | 'song'): Promise<[string, string][]> {
  const ent = (await ask<Entities>('www.wikidata.org', { action: 'wbgetentities', ids: qid, props: 'claims' })).entities?.[qid];
  const rows: [string, { text?: string; ids?: string[] }][] = [];
  const need = new Set<string>();
  for (const [prop, label, only] of FACTS) {
    if (only && only !== kind) continue;
    const vals = (ent?.claims?.[prop] || []).filter((c) => c.rank !== 'deprecated').map((c) => c.mainsnak?.datavalue?.value).filter((v): v is NonNullable<typeof v> => !!v);
    if (!vals.length) continue;
    if (prop === 'P577') {
      // The earliest date on record is the release.
      const first = vals.filter((v) => v.time).sort((a, b) => (a.time! < b.time! ? -1 : 1))[0];
      const m = /^\+(\d{4})-(\d{2})-(\d{2})/.exec(first?.time || '');
      if (!m) continue;
      const p = first.precision ?? 9;
      rows.push([label, { text: p >= 11 ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : p === 10 ? `${MONTHS[Number(m[2]) - 1]} ${m[1]}` : m[1] }]);
    } else if (prop === 'P2047') {
      const v = vals[0];
      const sec = Number(v.amount) * (/Q7727$/.test(v.unit || '') ? 60 : /Q25235$/.test(v.unit || '') ? 3600 : 1);
      if (sec > 0) rows.push([label, { text: `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, '0')}` }]);
    } else {
      const ids = vals.map((v) => v.id).filter((x): x is string => !!x).slice(0, 4);
      ids.forEach((x) => need.add(x));
      if (ids.length) rows.push([label, { ids }]);
    }
  }
  const names = need.size ? (await ask<Entities>('www.wikidata.org', { action: 'wbgetentities', ids: [...need].slice(0, 40).join('|'), props: 'labels', languages: 'en' })).entities || {} : {};
  const out: [string, string][] = [];
  for (const [label, v] of rows) {
    // Lists such as "X's albums in chronological order" are filing, not facts.
    const text = v.text ?? (v.ids || []).map((x) => names[x]?.labels?.en?.value).filter((n): n is string => !!n && !/discography|chronological|\blist of\b/i.test(n)).join(', ');
    if (text) out.push([label, text]);
  }
  return out;
}

async function look(title: string, artist: string, kind: 'album' | 'song'): Promise<WikiInfo | null> {
  const name = workTitle(title);
  const lead = artist.split(/,|&| x | feat/i)[0].trim();
  if (!name) return null;
  const found = await ask<{ query?: { search?: { pageid: number }[] } }>('en.wikipedia.org', { action: 'query', list: 'search', srsearch: `${name} ${lead} ${kind}`, srlimit: '6', srprop: '' });
  const ids = (found.query?.search || []).map((x) => x.pageid);
  if (!ids.length) return null;
  const got = await ask<{ query?: { pages?: Record<string, Page> } }>('en.wikipedia.org', {
    action: 'query',
    pageids: ids.join('|'),
    prop: 'extracts|description|pageprops|info',
    exintro: '1',
    explaintext: '1',
    exlimit: 'max',
    inprop: 'url',
    ppprop: 'wikibase_item|disambiguation',
  });
  const pages = Object.values(got.query?.pages || {}).sort((a, b) => ids.indexOf(a.pageid) - ids.indexOf(b.pageid));
  const n = norm(name);
  const who = norm(lead);
  const want = kind === 'album' ? ALBUM : SONG;
  const pick = pages.find((p) => {
    if (p.missing !== undefined || p.pageprops?.disambiguation !== undefined || !p.extract) return false;
    const t = norm(p.title.replace(/\s*\([^)]*\)\s*$/, ''));
    if (!(t === n || (n.length > 5 && (t.startsWith(`${n} `) || n.startsWith(`${t} `))))) return false;
    if (!want.test(p.description || '') && !want.test(p.extract.slice(0, 220))) return false;
    const about = norm(`${p.description || ''} ${p.extract.slice(0, 500)}`);
    return !who || about.includes(who) || about.replace(/ /g, '').includes(who.replace(/ /g, ''));
  });
  if (!pick) return null;
  const qid = pick.pageprops?.wikibase_item;
  return {
    kind,
    title: pick.title,
    description: pick.description || '',
    extract: (pick.extract || '').trim().slice(0, 2400),
    url: pick.fullurl || `https://en.wikipedia.org/?curid=${pick.pageid}`,
    // The facts are a bonus: the article is shown without them if Wikidata doesn't answer.
    facts: qid && /^Q\d+$/.test(qid) ? await facts(qid, kind).catch(() => []) : [],
  };
}

const memo = new Map<string, Promise<WikiInfo | null>>();

/**
 * The Wikipedia article for an album or a song, or null when there is none that is plainly about it.
 * `kinds` are tried in order: a single is looked for as a song first, then as a release.
 */
export function getWikiInfo(title: string, artist: string, kinds: ('album' | 'song')[]): Promise<WikiInfo | null> {
  const key = [norm(workTitle(title)), norm(artist), kinds.join('+')].join('|');
  let p = memo.get(key);
  if (!p) {
    p = (async () => {
      for (const kind of kinds) {
        const hit = await look(title, artist, kind);
        if (hit) return hit;
      }
      return null;
    })();
    memo.set(key, p);
    p.catch(() => memo.delete(key));
  }
  return p;
}

export interface Article {
  title: string;
  description: string;
  extract: string;
  url: string;
  thumb: string;
}
const MUSIC = /\b(song|single|album|ep|mixtape|soundtrack|singer|rapper|musician|band|group|duo|songwriter|composer|producer|dj|record|discography|music|tour)\b/i;
const articles = new Map<string, Promise<Article[]>>();

/** Wikipedia's articles about what was searched for: the song, its album, the artist. Only articles about music are kept. */
export function findArticles(q: string): Promise<Article[]> {
  const key = norm(q);
  let p = articles.get(key);
  if (!p) {
    p = ask<{ query?: { pages?: Record<string, Page & { index?: number; thumbnail?: { source?: string } }> } }>('en.wikipedia.org', {
      action: 'query',
      generator: 'search',
      gsrsearch: q,
      gsrlimit: '8',
      prop: 'extracts|description|pageprops|info|pageimages',
      exintro: '1',
      explaintext: '1',
      exlimit: 'max',
      exchars: '320',
      inprop: 'url',
      ppprop: 'disambiguation',
      pithumbsize: '160',
    }).then((got) =>
      Object.values(got.query?.pages || {})
        .sort((a, b) => (a.index || 0) - (b.index || 0))
        .filter((pg) => pg.missing === undefined && pg.pageprops?.disambiguation === undefined && pg.extract && MUSIC.test(`${pg.description || ''} ${pg.extract.slice(0, 200)}`))
        .slice(0, 3)
        .map((pg) => ({ title: pg.title, description: pg.description || '', extract: (pg.extract || '').trim(), url: pg.fullurl || `https://en.wikipedia.org/?curid=${pg.pageid}`, thumb: pg.thumbnail?.source || '' })),
    );
    articles.set(key, p);
    p.catch(() => articles.delete(key));
  }
  return p;
}

