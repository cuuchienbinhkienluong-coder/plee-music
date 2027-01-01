import type { Comment } from './tube';

/**
 * Making sense of a comment section, on this device, with rules that can be read: no model is run.
 *  - what is spam or plain hostility is set aside (by patterns and a list of words, not by a classifier);
 *  - the rest is ranked by a Wilson lower bound on its likes, so that a comment with 3 likes out of nothing
 *    doesn't outrank one with 300;
 *  - comments are grouped by the words they share that the others don't (a count of words, not a topic model).
 */
const SPAM = /(https?:\/\/|www\.)\S+|\b(whats ?app|telegram|t\.me\/|sub(scribe)? (to|2) (my|me)|check (out )?my (channel|video|page)|my channel|free (gift|v-?bucks|robux|followers)|giveaway|crypto|bitcoin|forex|invest(ment|ing)? (with|plan)|earn \$?\d+|promo ?code|dm me|onlyfans|18\+|who('?s| is) (here|watching|listening) in \d{4}|first!*$|like if you|\d+ likes and i)/i;
const HOSTILE = /\b(idiot|stupid|moron|dumb(ass)?|trash|garbage|loser|shut up|stfu|kys|kill yourself|hate you|retard(ed)?|pathetic|clown|braindead|worthless|disgusting people|go die)\b/i;
/** Why a comment is set aside ("spam", "hostile", "noise"), or "" when it isn't. */
export function noise(c: Comment): '' | 'spam' | 'hostile' | 'noise' {
  const t = c.text.trim();
  if (c.pinned || c.owner) return '';
  if (SPAM.test(t)) return 'spam';
  if (HOSTILE.test(t)) return 'hostile';
  const letters = t.replace(/[^\p{L}]/gu, '');
  if (letters.length < 3) return 'noise'; // emoji, or nothing
  if (/(.)\1{7,}/u.test(t)) return 'noise'; // aaaaaaaaaa
  if (letters.length > 24 && letters.replace(/[^\p{Lu}]/gu, '').length / letters.length > 0.8) return 'noise'; // SHOUTED
  return '';
}
/** The lower end of what a share could truly be, given how few were counted (Wilson's interval, at 95%). */
export function wilson(up: number, n: number): number {
  if (!n) return 0;
  const z = 1.96;
  const p = up / n;
  return (p + (z * z) / (2 * n) - z * Math.sqrt((p * (1 - p) + (z * z) / (4 * n)) / n)) / (1 + (z * z) / n);
}
/**
 * Best first. YouTube says how many liked a comment but not how many read it and passed by; those are taken to
 * be as many as liked the middle comment of the list, and ten more. Replies, a heart from the channel and some
 * substance (not one line, not an essay) count a little on top.
 */
export function ranked(list: Comment[]): Comment[] {
  const likes = list.map((c) => c.likes).sort((a, b) => a - b);
  const passed = (likes[Math.floor(likes.length / 2)] || 0) + 10;
  const score = (c: Comment) => wilson(c.likes, c.likes + passed) + Math.min(0.08, Math.log10(1 + c.replies) * 0.04) + (c.hearted ? 0.05 : 0) + (c.text.length > 60 && c.text.length < 900 ? 0.03 : 0);
  return [...list].sort((a, b) => score(b) - score(a));
}
const STOP = new Set(
  'the a an and or but if so of to in on at for with from by as is are was were be been being it its this that these those i you he she we they me my your his her our their them us not no yes do does did have has had will would can could should just very really more most much many some any all one out up about into over after before than then there here when what who how why which also too only even still like get got make made im dont cant thats youre ive video song one love best good great ever time people know think see way thing lol omg và là của có không cho một những các được trong với này đã để khi thì mà rất cũng như lại ra vào hay quá bài này anh em tôi mình'.split(' '),
);
const tokens = (text: string) => (text.toLowerCase().match(/[\p{L}][\p{L}'’-]{2,}/gu) || []).map((w) => w.replace(/['’]s$/, '').replace(/(ing|ed|es|s)$/, (m) => (w.length - m.length >= 4 ? '' : m))).filter((w) => w.length > 2 && !STOP.has(w));
export interface Topic {
  term: string;
  list: Comment[];
}
/**
 * What the comments are about: the words (and pairs of words) that several comments share and most don't, each
 * with its comments, best first. A comment can be under more than one. Eight at most.
 */
export function topicsOf(list: Comment[]): Topic[] {
  const docs = list.map((c) => {
    const w = tokens(c.text);
    return new Set([...w, ...w.slice(0, -1).map((x, i) => `${x} ${w[i + 1]}`)]);
  });
  const df = new Map<string, number>();
  docs.forEach((d) => d.forEach((t) => df.set(t, (df.get(t) || 0) + 1)));
  const min = Math.max(3, Math.ceil(list.length * 0.04));
  const terms = [...df.entries()]
    .filter(([, n]) => n >= min && n <= list.length * 0.6)
    // Pairs of words say more than single ones, and rarer terms more than common ones.
    .map(([t, n]) => ({ t, n, s: n * (t.includes(' ') ? 2.2 : 1) * Math.log(list.length / n + 1) }))
    .sort((a, b) => b.s - a.s);
  const out: Topic[] = [];
  const order = ranked(list);
  for (const { t } of terms) {
    // A word that is already inside a pair that was taken, or the other way round, says nothing new.
    if (out.some((o) => o.term.split(' ').some((w) => t.split(' ').includes(w)))) continue;
    out.push({ term: t, list: order.filter((c) => docs[list.indexOf(c)].has(t)) });
    if (out.length === 8) break;
  }
  return out;
}
export const isQuestion = (c: Comment) => /\?/.test(c.text) && c.text.length > 18 && !/^who('?s| is) /i.test(c.text);
/** The moments a comment points at ("2:31 gets me every time"), in seconds. */
export const momentsIn = (text: string): number[] => [...text.matchAll(/(?<![\d:])((?:\d{1,2}:)?\d{1,2}:\d{2})(?![\d:])/g)].map((m) => m[1].split(':').reduce((a, n) => a * 60 + Number(n), 0));
