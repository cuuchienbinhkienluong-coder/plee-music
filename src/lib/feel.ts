import { cat } from './api';
import { getTempo } from './trackinfo';
import type { Track } from './types';

/**
 * Finding music by feel.
 *
 * No AI model reads the words (the app has none to call). A description is matched against a list of feelings,
 * scenes and styles, in English and Vietnamese; each one it holds becomes a search of the catalogue, and every song
 * found carries the reason it was found. Words that aren't on the list are taken to be names (an artist, a song).
 */

interface Cue {
  re: RegExp;
  /** What was understood, for the explanation. */
  says: string;
  /** What is searched for. */
  find: string[];
}
const CUES: Cue[] = [
  { re: /\b(rain|rainy|raining|storm)\b|mưa/i, says: 'rain', find: ['rainy day', 'rain lofi'] },
  { re: /\b(night|midnight|late night|after dark)\b|đêm|khuya/i, says: 'night', find: ['late night', 'midnight'] },
  { re: /\b(sad|sadness|cry|crying|melanchol\w*|blue)\b|buồn|khóc/i, says: 'sadness', find: ['sad songs', 'heartbroken'] },
  { re: /\b(happy|joy|joyful|sunny|feel good|upbeat)\b|vui|hạnh phúc/i, says: 'a good mood', find: ['feel good', 'happy'] },
  { re: /\b(chill|calm|relax\w*|mellow|laid back|easy)\b|thư giãn|nhẹ nhàng|chill/i, says: 'calm', find: ['chill', 'mellow vibes'] },
  { re: /\b(party|club|dance|dancing|turn up)\b|tiệc|quẩy|nhảy/i, says: 'a party', find: ['party', 'dance hits'] },
  { re: /\b(love|romantic|romance|crush)\b|yêu|lãng mạn/i, says: 'love', find: ['love songs', 'romantic'] },
  { re: /\b(break ?up|heartbreak|ex|goodbye)\b|chia tay|thất tình/i, says: 'a break-up', find: ['heartbreak', 'breakup songs'] },
  { re: /\b(heal|healing|moving on|recover\w*|better days)\b|chữa lành|vượt qua/i, says: 'healing', find: ['healing', 'better days'] },
  { re: /\b(gym|workout|run|running|training|hype)\b|tập|chạy bộ/i, says: 'a workout', find: ['workout', 'hype'] },
  { re: /\b(focus|study|studying|work|concentrat\w*)\b|học|tập trung|làm việc/i, says: 'focus', find: ['study beats', 'focus instrumental'] },
  { re: /\b(sleep|sleepy|bedtime|dream|dreamy)\b|ngủ|mơ/i, says: 'sleep and dreams', find: ['dreamy', 'sleep'] },
  { re: /\b(drive|driving|road ?trip|highway|car)\b|lái xe|đường dài/i, says: 'a drive', find: ['night drive', 'road trip'] },
  { re: /\b(summer|beach|sun|vacation)\b|mùa hè|biển/i, says: 'summer', find: ['summer vibes', 'beach'] },
  { re: /\b(dark|moody|ominous|haunt\w*)\b|u tối|ma mị/i, says: 'a dark mood', find: ['dark', 'moody'] },
  { re: /\b(jazz|jazzy|sax\w*|swing)\b/i, says: 'jazz', find: ['jazz', 'jazzy'] },
  { re: /\b(lo-?fi)\b/i, says: 'lo-fi', find: ['lofi'] },
  { re: /\b(piano)\b|dương cầm/i, says: 'piano', find: ['piano'] },
  { re: /\b(guitar|acoustic|unplugged)\b|ghi ?ta|mộc/i, says: 'acoustic guitar', find: ['acoustic'] },
  { re: /\b(rap|hip ?hop|trap|drill)\b/i, says: 'hip-hop', find: ['hip hop', 'trap'] },
  { re: /\b(r ?& ?b|rnb|soul|soulful)\b/i, says: 'R&B and soul', find: ['r&b', 'soul'] },
  { re: /\b(rock|punk|metal|grunge)\b/i, says: 'rock', find: ['rock'] },
  { re: /\b(edm|electronic|house|techno|synth\w*)\b|điện tử/i, says: 'electronic music', find: ['electronic', 'house'] },
  { re: /\b(afro\w*|amapiano)\b/i, says: 'Afrobeats', find: ['afrobeats', 'amapiano'] },
  { re: /\b(latin|reggaeton|salsa)\b/i, says: 'Latin music', find: ['reggaeton', 'latin'] },
  { re: /\b(gospel|worship|praise)\b/i, says: 'gospel', find: ['gospel'] },
  { re: /\b(old school|throwback|retro|90s|80s|classic)\b|xưa|hoài niệm/i, says: 'a throwback', find: ['throwback', 'old school'] },
];
/** A beat that hits: stronger songs are looked for. */
const STRONG = /\b(strong|hard|heavy|big|banging|bass|energetic|intense)\b|mạnh|sôi động|dồn dập/i;
/** A beat that grows: the songs found are put in order from the slowest to the fastest. */
const BUILDS = /\b(build\w*|grow\w*|rising|gets? (stronger|faster|harder)|gradually|slowly)\b|mạnh dần|dần|tăng dần|nhanh dần/i;
/** Words that carry no meaning for a search. */
const FILLER = new Set(
  'a an the and or but with of in on at to for from like as music song songs track tracks beat beats vibe vibes feel feeling mood style sound type kind sort that this is are it its into over under some something more most very but then meets meet x gặp gap va và với voi không khí khong khi nhạc nhac bài bai hát hat giống giong như nhu kiểu kieu nhưng nhung mà ma có co một mot những nhung cho của cua the air atmosphere'.split(' '),
);

export interface FeelHit {
  track: Track;
  /** Why it is here, in words. */
  why: string;
  bpm?: number | null;
}
export interface FeelResult {
  understood: string[];
  hits: FeelHit[];
  /** How the list is ordered, when it is. */
  order: string;
}

const songsOf = async (q: string): Promise<Track[]> => {
  const r = await cat.search(q, 'songs').catch(() => null);
  return (r?.sections || []).flatMap((s) => s.items).filter((i) => i.type === 'song' && i.videoId) as unknown as Track[];
};

/** Songs for a description, each with its reason. */
export async function findByFeel(text: string): Promise<FeelResult> {
  const cues = CUES.filter((c) => c.re.test(text));
  const strong = STRONG.test(text);
  const builds = BUILDS.test(text);
  // What is left once every word on the list (and every filler word) is taken out is treated as a name.
  let rest = text;
  for (const c of [...cues.map((x) => x.re), STRONG, BUILDS]) rest = rest.replace(new RegExp(c.source, 'gi'), ' ');
  const names = rest
    .split(/[^\p{L}\p{N}'&.-]+/u)
    .filter((w) => w.length > 1 && !FILLER.has(w.toLowerCase()))
    .join(' ')
    .trim()
    .slice(0, 60);

  const searches: { q: string; why: string }[] = [];
  const first = cues[0]?.find[0];
  if (names) {
    // A name with a feeling: the name's songs in that feeling first, then the name alone.
    if (first) searches.push({ q: `${names} ${first}`, why: `It matches “${names}” together with ${cues[0].says}` });
    searches.push({ q: names, why: `It matches the name “${names}”` });
  }
  cues.forEach((c, i) => {
    // Two feelings are also searched for together ("rainy" + "late night").
    const other = cues[i + 1];
    if (other) searches.push({ q: `${c.find[0]} ${other.find[0]}`, why: `It matches ${c.says} and ${other.says} together` });
    searches.push({ q: c.find[strong && c.find[1] ? 1 : 0] || c.find[0], why: `It matches the words about ${c.says}` });
  });
  if (strong) searches.push({ q: `${first || names || ''} bass hard`.trim(), why: 'It matches a beat that hits hard' });
  if (!searches.length) searches.push({ q: text.slice(0, 80), why: 'None of the words are on the list of feelings, so the whole description was searched for as it is' });

  const understood = [...cues.map((c) => c.says), ...(names ? [`a name: ${names}`] : []), ...(strong ? ['a strong beat'] : []), ...(builds ? ['a beat that builds'] : [])];
  const found = await Promise.all(searches.slice(0, 6).map((s) => songsOf(s.q).then((tracks) => ({ ...s, tracks }))));
  const seen = new Set<string>();
  const hits: FeelHit[] = [];
  // A few from each search in turn, so that every part of the description is heard in the list.
  for (let round = 0; round < 5 && hits.length < 18; round++) {
    for (const f of found) {
      const t = f.tracks[round];
      const key = t ? `${t.title}|${t.artist}`.toLowerCase() : '';
      if (!t || seen.has(key) || hits.length >= 18) continue;
      seen.add(key);
      hits.push({ track: t, why: `${f.why} (searched: “${f.q}”).` });
    }
  }
  let order = '';
  if (builds && hits.length > 2) {
    // "A beat that builds": the songs are put in order of tempo, slowest first.
    const tempos = await Promise.all(hits.map((h) => getTempo(h.track).then((t) => t.bpm, () => null)));
    hits.forEach((h, i) => (h.bpm = tempos[i]));
    const known = hits.filter((h) => h.bpm).sort((a, b) => (a.bpm as number) - (b.bpm as number));
    if (known.length > 2) {
      order = `In order of tempo, from ${Math.round(known[0].bpm as number)} to ${Math.round(known[known.length - 1].bpm as number)} BPM, so the beat grows as the list plays. Songs with no tempo on record come last.`;
      hits.splice(0, hits.length, ...known, ...hits.filter((h) => !h.bpm));
    }
  }
  return { understood, hits, order };
}
