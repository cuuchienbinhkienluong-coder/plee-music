import { api, qs } from './api';

/**
 * An artist's mark: the logo Apple Music shows on their page ("logo"), or, where Apple has none,
 * a handwritten signature from Wikimedia Commons ("ink").
 */
export interface Signature {
  kind: 'logo' | 'ink';
  url: string;
  name: string;
  page?: string;
  source: string;
  /** Pixel size of the original, for logos. */
  w?: number;
  h?: number;
}

interface Answer extends Partial<Signature> {
  found: boolean;
}

const memo = new Map<string, Promise<Signature | null>>();

/** The first-billed artist of a credit like "Maroon 5, Wiz Khalifa". */
export const leadArtist = (artist: string) => artist.split(/,|&|\bfeat\b/i)[0].trim();

export function getSignature(artist: string): Promise<Signature | null> {
  const lead = leadArtist(artist);
  if (!lead) return Promise.resolve(null);
  let p = memo.get(lead);
  if (!p) {
    p = api<Answer>(`/api/sources?${qs({ action: 'signature', artist: lead })}`).then((r) =>
      r.found && r.url ? { kind: r.kind === 'logo' ? 'logo' : 'ink', url: r.url, name: r.name || lead, page: r.page, source: r.source || (r.kind === 'logo' ? 'Apple Music' : 'Wikimedia Commons'), w: r.w, h: r.h } : null,
    );
    memo.set(lead, p);
    p.catch(() => memo.delete(lead));
  }
  return p;
}
