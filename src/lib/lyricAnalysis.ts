import type { Lyrics } from './lyrics';

/**
 * Reading a song's lyrics, in the manner of Genius: what the words are made of. Genius's own annotations are
 * written by its members and aren't given to apps without a key, so nothing here comes from Genius: it is all
 * counted from the lyrics the app already has, on this device.
 * The counts (words, repeats, the hook, how fast it is sung) are exact. The readings (themes, mood) come from short
 * lists of English and Vietnamese words and are only a rough guide; they are left out for other languages.
 */
export interface Analysis {
  lang: 'en' | 'vi' | 'other';
  lines: number;
  words: number;
  unique: number;
  /** Words a minute while there is singing; null when the lyrics have no timing. */
  wpm: number | null;
  fastest: { text: string; perSec: number } | null;
  /** The share of lines that are sung more than once. */
  repeated: number;
  hooks: { text: string; n: number }[];
  top: { word: string; n: number }[];
  themes: { name: string; share: number; words: string[] }[];
  mood: { bright: number; dark: number; label: string } | null;
  voice: { i: number; you: number; we: number; label: string } | null;
  /** The share of lines whose last word rhymes (by spelling) with that of a line near it. English only. */
  rhyme: number | null;
  longestWord: string;
  rows: { text: string; t: number | null; times: number }[];
}

const set = (s: string) => new Set(s.split(/\s+/).filter(Boolean));
const STOP_EN = set(
  "a an the and or but if so of to in on at for from with by as is are was were be been am i'm im i you your you're we they he she it its it's me my mine our us them his her this that these those there here what when where who why how not no yes do does did don't dont doesn't can't cant can could would should will won't just like got get gonna wanna gotta ain't aint oh ooh yeah yea uh ah la na da hey whoa mm hmm let let's up down out off all too very more some any one two then than now ever never still only about into over back have has had i've i'll i'd you'll you've we're they're that's there's what's ya em cause 'cause til till been being",
);
const STOP_VI = set(
  'và là của có không một những các được cho với này đó khi thì mà để đã đang sẽ cũng như trong ra vào lên xuống nơi đây kia ấy rồi nữa vẫn còn chỉ rất quá lại đi đến từ về bao nhiêu gì ai sao nào thế vậy nhé à ơi ừ oh yeah la na nhưng nếu vì nên hay hoặc bởi cùng bên trên dưới giữa cứ mãi luôn chẳng chưa đừng hãy phải muốn biết thấy nói làm người anh em tôi ta mình ai tao mày nó họ chúng',
);
/** Themes: a name, and the words (or, for longer English words, their beginnings) that point to it. */
const THEMES: [string, string][] = [
  ['Love', 'love lover heart kiss baby darling honey hold touch forever arms yêu thương tình hôn tim'],
  ['Heartbreak', 'cry tears goodbye alone lonely miss broken hurt leave left gone sorry lost khóc buồn nhớ xa đau lệ chia mất'],
  ['Night and the party', 'night party dance club drink drunk tonight lights floor dj bottle đêm nhảy say tiệc'],
  ['Money and success', 'money cash rich gold diamond bank dollar paid boss win fame million tiền giàu vàng thắng'],
  ['Faith and hope', 'god pray heaven angel faith soul bless lord hope dream believe mơ ước tin chúa phật'],
  ['Freedom and the road', 'free run road ride drive fly sky away wild escape highway wind bay đường chạy gió'],
  ['Time and memory', 'time remember memory yesterday young years days summer winter ago ngày năm xưa niệm tuổi thời'],
  ['Struggle', 'pain fight war blood die dead kill dark devil hell fear scared demon gun chết máu sợ tối'],
  ['Self and confidence', 'myself king queen crown strong power shine star proud best top mạnh'],
  ['Home and family', 'home mama mother father daddy brother sister family town city mẹ cha nhà quê'],
];
const BRIGHT = set('love happy smile sun shine light good sweet dance free dream beautiful laugh alive heaven hope joy fun warm bright vui cười hạnh phúc nắng đẹp mơ yêu thương');
const DARK = set('cry tears pain hurt alone lonely dark die dead broken lost cold fear hate goodbye sorry blood hell sad empty buồn khóc đau mất lạnh chết sợ xa lệ');
const I = set("i i'm im me my mine myself i'll i've i'd");
const YOU = set("you your you're yours u you'll you've yourself");
const WE = set("we us our ours we're we'll we've");

const tokens = (s: string) => (s.toLowerCase().match(/[\p{L}\p{M}][\p{L}\p{M}'’]*/gu) || []).map((w) => w.replace(/’/g, "'").replace(/'+$/, ''));
const flat = (s: string) => tokens(s).join(' ');
const hits = (w: string, list: Set<string>) => list.has(w) || [...list].some((k) => k.length >= 4 && /^[a-z]+$/.test(k) && w.startsWith(k) && w.length <= k.length + 3);
/** Two words rhyme, by spelling: not the same word, and the same last vowel and what follows it. */
const tail = (w: string) => /[aeiouy]+[^aeiouy]*e?$/.exec(w.replace(/[^a-z]/g, ''))?.[0] || '';
const rhymes = (a: string, b: string) => a !== b && tail(a).length >= 2 && tail(a) === tail(b);

export function analyze(ly: Lyrics): Analysis | null {
  // Lines with timing where there is timing; otherwise the plain text. Background ad-libs are left out.
  const sung = ly.synced ? ly.lines.filter((l) => l.kind === 'line' && !l.bg && l.text.trim()).map((l) => ({ text: l.text.trim(), t: l.t as number | null, end: l.end })) : ly.plain.filter((t) => t.trim()).map((t) => ({ text: t.trim(), t: null as number | null, end: 0 }));
  const perLine = sung.map((l) => tokens(l.text));
  const all = perLine.flat();
  if (sung.length < 4 || all.length < 12) return null;

  const vi = all.filter((w) => /[ăâđêôơưàáảãạằắẳẵặầấẩẫậèéẻẽẹềếểễệìíỉĩịòóỏõọồốổỗộờớởỡợùúủũụừứửữựỳýỷỹỵ]/.test(w)).length / all.length;
  const en = all.filter((w) => STOP_EN.has(w)).length / all.length;
  const lang: Analysis['lang'] = vi > 0.15 ? 'vi' : en > 0.14 ? 'en' : 'other';
  const stop = lang === 'vi' ? STOP_VI : STOP_EN;

  const count = new Map<string, number>();
  for (const w of all) count.set(w, (count.get(w) || 0) + 1);
  const meaning = all.filter((w) => w.length > 1 && !stop.has(w) && !STOP_EN.has(w));
  const top = [...new Set(meaning)].map((word) => ({ word, n: count.get(word)! })).filter((x) => x.n > 1).sort((a, b) => b.n - a.n || a.word.localeCompare(b.word)).slice(0, 10);

  const times = new Map<string, number>();
  for (const l of sung) times.set(flat(l.text), (times.get(flat(l.text)) || 0) + 1);
  const rows = sung.map((l) => ({ text: l.text, t: l.t, times: times.get(flat(l.text)) || 1 }));
  const firstText = new Map<string, string>();
  for (const l of sung) if (!firstText.has(flat(l.text))) firstText.set(flat(l.text), l.text);
  const hooks = [...times.entries()].filter(([k, n]) => n > 1 && k.split(' ').length >= 2).sort((a, b) => b[1] - a[1] || b[0].length - a[0].length).slice(0, 3).map(([k, n]) => ({ text: firstText.get(k)!, n }));

  let wpm: number | null = null;
  let fastest: Analysis['fastest'] = null;
  if (ly.synced) {
    const secs = sung.reduce((a, l) => a + Math.max(0, Math.min(15, l.end - (l.t || 0))), 0);
    if (secs > 20) wpm = Math.round(all.length / (secs / 60));
    sung.forEach((l, i) => {
      const d = l.end - (l.t || 0);
      if (perLine[i].length >= 5 && d > 0.8 && d < 15 && (!fastest || perLine[i].length / d > fastest.perSec)) fastest = { text: l.text, perSec: perLine[i].length / d };
    });
  }

  const readable = lang !== 'other';
  const themes = readable
    ? THEMES.map(([name, list]) => {
        const keys = set(list);
        const found = meaning.filter((w) => hits(w, keys));
        return { name, share: found.length / Math.max(1, meaning.length), words: [...new Set(found)].slice(0, 5), n: found.length };
      })
        .filter((t) => t.n >= 2)
        .sort((a, b) => b.share - a.share)
        .slice(0, 3)
        .map(({ name, share, words }) => ({ name, share, words }))
    : [];
  const bright = all.filter((w) => hits(w, BRIGHT)).length;
  const dark = all.filter((w) => hits(w, DARK)).length;
  const mood = readable ? { bright, dark, label: bright + dark < 4 ? 'Too few telling words to say' : bright / (bright + dark) > 0.62 ? 'Leans bright' : bright / (bright + dark) < 0.38 ? 'Leans dark' : 'Bittersweet: bright and dark words in near equal measure' } : null;
  const i = all.filter((w) => I.has(w)).length;
  const you = all.filter((w) => YOU.has(w)).length;
  const we = all.filter((w) => WE.has(w)).length;
  const voice = lang === 'en' && i + you + we >= 4 ? { i, you, we, label: we > i && we > you ? 'Sung as “we”' : you > i * 1.3 ? 'Sung at “you” more than about “me”' : i > you * 1.3 ? 'Sung about “me” more than at “you”' : 'A conversation: “I” and “you” in near equal measure' } : null;

  let rhyme: number | null = null;
  if (lang === 'en') {
    const ends = perLine.map((w) => w[w.length - 1] || '');
    const yes = ends.filter((w, k) => [k - 2, k - 1, k + 1, k + 2].some((o) => ends[o] && rhymes(w, ends[o]))).length;
    rhyme = yes / ends.length;
  }

  return {
    lang,
    lines: sung.length,
    words: all.length,
    unique: count.size,
    wpm,
    fastest,
    repeated: rows.filter((r) => r.times > 1).length / rows.length,
    hooks,
    top,
    themes,
    mood,
    voice,
    rhyme,
    longestWord: [...count.keys()].sort((a, b) => b.length - a.length)[0] || '',
    rows,
  };
}
