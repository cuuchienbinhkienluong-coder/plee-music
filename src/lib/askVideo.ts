import type { Cue } from './tube';

/**
 * Asking a video a question.
 *
 * The transcript is cut into passages of about forty seconds, and the passages that best match the words of the
 * question are found (BM25, the ranking search engines use for words). That much is done here, on this device,
 * and is always what is shown first: the passages, each with its time.
 *
 * An answer in sentences needs a language model. None is part of this app. Two that the person may already have
 * are used when they are there: a model running on their own computer through Ollama, or the one built into
 * their browser (Chrome has one). With neither, the best sentences of the passages are the answer.
 */
export interface Passage {
  from: number;
  to: number;
  text: string;
  score: number;
}
const STOP = new Set('the a an and or but of to in on at for with from by as is are was were be been it its this that these those i you he she we they do does did have has had will would can could should what which who whom how why when where about part parts explain explains explained tell say says said video'.split(' '));
const stem = (w: string) => (w.length > 5 ? w.replace(/(ations?|ings?|ed|es|s)$/, '') : w.length > 3 ? w.replace(/s$/, '') : w);
const terms = (text: string) => (text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').match(/[\p{L}\p{N}]{2,}/gu) || []).filter((w) => !STOP.has(w)).map(stem);
/** The transcript as passages of about `span` seconds (forty, or less for a short video, so that there are several), each beginning with the last line of the one before. */
export function passages(cues: Cue[], span = Math.max(12, Math.min(40, ((cues[cues.length - 1]?.[0] || 0) - (cues[0]?.[0] || 0)) / 8))): Passage[] {
  const out: Passage[] = [];
  let cur: Cue[] = [];
  const close = (next?: Cue) => {
    if (cur.length) out.push({ from: cur[0][0], to: next?.[0] ?? cur[cur.length - 1][0] + 4, text: cur.map((c) => c[1]).join(' '), score: 0 });
  };
  for (const c of cues) {
    if (cur.length && c[0] - cur[0][0] >= span) {
      close(c);
      cur = [cur[cur.length - 1]];
    }
    cur.push(c);
  }
  close();
  return out;
}
/** The `k` passages that best match the question, best first. None when no word of the question is said. */
export function retrieve(cues: Cue[], question: string, k = 3): Passage[] {
  const docs = passages(cues);
  const q = [...new Set(terms(question))];
  if (!docs.length || !q.length) return [];
  const bags = docs.map((d) => terms(d.text));
  const avg = bags.reduce((a, b) => a + b.length, 0) / bags.length;
  const df = new Map<string, number>();
  for (const t of q) df.set(t, bags.filter((b) => b.includes(t)).length);
  return docs
    .map((d, i) => {
      const b = bags[i];
      let score = 0;
      for (const t of q) {
        const f = b.filter((w) => w === t).length;
        if (!f) continue;
        const idf = Math.log(1 + (docs.length - df.get(t)! + 0.5) / (df.get(t)! + 0.5));
        score += (idf * f * 2.2) / (f + 1.2 * (0.25 + (0.75 * b.length) / avg));
      }
      return { ...d, score };
    })
    .filter((d) => d.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, k);
}
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
/** The sentence of a passage that has most of the question's words (or its opening, when it has no sentences). */
function bestSentence(p: Passage, question: string): string {
  const q = new Set(terms(question));
  const parts = p.text.split(/(?<=[.!?…])\s+/).filter((x) => x.length > 12);
  if (parts.length < 2) return p.text.length > 220 ? `${p.text.slice(0, 220).replace(/\s\S*$/, '')}…` : p.text;
  return parts.map((x) => ({ x, n: terms(x).filter((w) => q.has(w)).length })).sort((a, b) => b.n - a.n)[0].x;
}
interface BuiltIn {
  availability?: () => Promise<string>;
  create: (o?: object) => Promise<{ prompt: (text: string) => Promise<string>; destroy?: () => void }>;
}
/** Is there a model to write an answer with? Says which, for the page to show before anything is asked. */
export const modelAt = (ollama: string) => (ollama ? `${ollama}, on this computer (Ollama)` : (globalThis as { LanguageModel?: BuiltIn }).LanguageModel ? 'the model built into this browser' : '');
/**
 * An answer to the question from the passages found. Written by a model when the person has one (see above);
 * otherwise put together from the passages' own sentences. `by` says which it was.
 */
export async function answer(question: string, found: Passage[], ollama: string): Promise<{ text: string; by: string; note?: string }> {
  const plain = { text: found.map((p) => `[${clock(p.from)}] ${bestSentence(p, question)}`).join('\n'), by: 'no model: these are the transcript’s own words' };
  if (!found.length) return { text: '', by: plain.by };
  const prompt = `Answer the question using only these parts of a video's transcript. Be brief. After each point give the time it is at, like [1:20]. If the answer is not in them, say so.\n\n${found.map((p) => `[${clock(p.from)}] ${p.text}`).join('\n\n')}\n\nQuestion: ${question}\nAnswer:`;
  if (ollama) {
    try {
      const r = await fetch('http://localhost:11434/api/generate', { method: 'POST', body: JSON.stringify({ model: ollama, prompt, stream: false, options: { temperature: 0.2 } }), signal: AbortSignal.timeout(90000) });
      const d = (await r.json()) as { response?: string; error?: string };
      if (r.ok && d.response?.trim()) return { text: d.response.trim(), by: `${ollama}, on this computer (Ollama)` };
      return { ...plain, note: `Ollama answered “${d.error || r.status}”. Is the model’s name right?` };
    } catch {
      return { ...plain, note: 'Ollama couldn’t be reached at localhost:11434. It has to be running, and started with OLLAMA_ORIGINS set to this site’s address so that a web page may ask it.' };
    }
  }
  const LM = (globalThis as { LanguageModel?: BuiltIn }).LanguageModel;
  if (LM) {
    try {
      if ((await LM.availability?.()) !== 'unavailable') {
        const session = await LM.create();
        const text = (await session.prompt(prompt)).trim();
        session.destroy?.();
        // (Some browsers have the door but no model behind it, and hand the question straight back.)
        if (text && !text.includes(prompt.slice(0, 50))) return { text, by: 'the model built into this browser' };
      }
    } catch {
      /* it isn't ready: the passages answer */
    }
  }
  return plain;
}
