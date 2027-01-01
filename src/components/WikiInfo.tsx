import { useState } from 'react';
import { BookOpen, ExternalLink } from 'lucide-react';
import { getWikiInfo } from '../lib/wiki';
import { ShelfHeader } from './Cards';
import { useAsync } from './ui';

/**
 * What Wikipedia says about an album or a song: the opening of its article and a few facts.
 * `kinds` says what to look for, in order ("song" for a single, then "album" for the release it came out as).
 */
export default function WikiInfo({ title, artist, kinds, heading }: { title: string; artist: string; kinds: ('album' | 'song')[]; heading: string }) {
  const { data, loading, error, reload } = useAsync(() => getWikiInfo(title, artist, kinds), [title, artist, kinds.join('+')]);
  const [more, setMore] = useState(false);
  const what = kinds[0] === 'song' ? 'song' : 'album';
  return (
    <section className="rise max-w-3xl" aria-busy={loading}>
      <ShelfHeader title={heading} />
      {loading ? (
        <div className="space-y-2.5">
          <div className="skeleton h-4 w-1/3 rounded" />
          <div className="skeleton h-4 w-full rounded" />
          <div className="skeleton h-4 w-5/6 rounded" />
        </div>
      ) : error ? (
        <p className="text-[15px] text-dim">
          {error}{' '}
          <button onClick={reload} className="font-bold text-fg underline underline-offset-4">
            Try again
          </button>
        </p>
      ) : !data ? (
        <p className="text-[15px] text-dim">Wikipedia has no article that is plainly about this {what}.</p>
      ) : (
        <>
          <p className="mb-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] font-bold text-dim">
            <BookOpen className="h-4 w-4" />
            From Wikipedia
            {data.description && <span className="font-semibold">· {data.description.charAt(0).toUpperCase() + data.description.slice(1)}</span>}
          </p>
          {data.facts.length > 0 && (
            <dl className="mb-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              {data.facts.map(([label, value]) => (
                <div key={label} className="glass-soft rounded-2xl px-4 py-3">
                  <dt className="text-[11px] font-extrabold uppercase tracking-[0.12em] text-dim">{label}</dt>
                  <dd className="mt-0.5 line-clamp-2 text-[15px] font-bold leading-snug" title={value}>
                    {value}
                  </dd>
                </div>
              ))}
            </dl>
          )}
          <p className={`whitespace-pre-line break-words text-[15px] leading-relaxed text-dim ${more ? '' : 'line-clamp-5'}`}>{data.extract}</p>
          {data.extract.length > 320 && (
            <button onClick={() => setMore((m) => !m)} className="mt-2 text-sm font-bold text-fg underline-offset-4 hover:underline">
              {more ? 'Show less' : 'Read more'}
            </button>
          )}
          <p className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2">
            <a href={data.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 rounded-full bg-white/10 px-4 py-2.5 text-sm font-bold transition hover:bg-white/20">
              <ExternalLink className="h-4 w-4" /> Read “{data.title}” on Wikipedia
            </a>
            <span className="text-xs text-faint">
              Text from Wikipedia, under{' '}
              <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener noreferrer" className="underline">
                CC BY-SA 4.0
              </a>
              . Facts from Wikidata.
            </span>
          </p>
        </>
      )}
    </section>
  );
}
