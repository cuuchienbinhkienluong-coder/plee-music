import { Link, useSearchParams } from 'react-router-dom';
import { ArrowUpRight, ChevronRight, Newspaper } from 'lucide-react';
import { getNews, NEWS_SOURCES, since, type Article } from '../lib/news';
import { Scroller, ShelfHeader } from '../components/Cards';
import { Chip, Empty, ErrorBox, TopBar, useAsync } from '../components/ui';

/**
 * Music news, from Billboard and Genius. Billboard's comes from its own feed; Genius has none, so its articles are
 * the ones Google News lists for genius.com (a headline and a date; the link goes through Google News to the article).
 * Only headlines are shown here: every one opens on the site that wrote it.
 */
function Badge({ source }: { source: Article['source'] }) {
  const s = NEWS_SOURCES[source];
  return (
    <span className="rounded px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide" style={{ background: s.bg, color: s.fg }}>
      {s.name}
    </span>
  );
}
/** The picture of an article, or, for one that has none, a tile in its source's colour. */
function Picture({ a, className }: { a: Article; className: string }) {
  const s = NEWS_SOURCES[a.source];
  return a.image ? (
    <img src={a.image} alt="" loading="lazy" referrerPolicy="no-referrer" className={`${className} bg-raise object-cover`} />
  ) : (
    <span className={`${className} grid place-items-center font-display text-[15px] font-black uppercase tracking-tight`} style={{ background: s.bg, color: s.fg }} aria-hidden>
      {s.name}
    </span>
  );
}

function Row({ a }: { a: Article }) {
  return (
    <li>
      <a href={a.url} target="_blank" rel="noopener noreferrer" className="group flex gap-3.5 rounded-3xl p-2.5 transition hover:bg-white/[0.07] sm:gap-4">
        <Picture a={a} className="h-[5.5rem] w-[5.5rem] shrink-0 rounded-2xl sm:h-28 sm:w-44" />
        <div className="min-w-0 flex-1 py-0.5">
          <p className="mb-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] font-semibold text-dim">
            <Badge source={a.source} />
            {a.topic && <span className="truncate">{a.topic}</span>}
            <span>{since(a.date)}</span>
          </p>
          <h3 className="line-clamp-3 text-[16px] font-extrabold leading-snug sm:text-[18px]">{a.title}</h3>
          {a.excerpt && <p className="mt-1 line-clamp-2 hidden text-[14px] leading-snug text-dim sm:block">{a.excerpt}</p>}
          <p className="mt-1 flex items-center gap-1 text-[12px] font-semibold text-faint">
            {a.by ? `${a.by} · ` : ''}Read on {NEWS_SOURCES[a.source].name}
            <ArrowUpRight className="h-3.5 w-3.5 transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
          </p>
        </div>
      </a>
    </li>
  );
}

export default function NewsPage() {
  const [sp, setSp] = useSearchParams();
  const which = sp.get('from') === 'billboard' || sp.get('from') === 'genius' ? (sp.get('from') as Article['source']) : 'all';
  const { data, loading, error, reload } = useAsync(() => getNews(), []);
  const shown = (data?.items ?? []).filter((a) => which === 'all' || a.source === which);
  return (
    <>
      <TopBar kicker="Today in music" title="News" />
      <div className="mb-4 flex flex-wrap gap-2" role="toolbar" aria-label="Which source">
        {(['all', 'billboard', 'genius'] as const).map((id) => (
          <Chip key={id} active={which === id} onClick={() => setSp(id === 'all' ? {} : { from: id }, { replace: true })}>
            {id === 'all' ? 'All' : NEWS_SOURCES[id].name}
          </Chip>
        ))}
      </div>
      {loading ? (
        <ul aria-busy="true" aria-label="Loading the news">
          {Array.from({ length: 6 }, (_, i) => (
            <li key={i} className="flex gap-4 p-2.5">
              <span className="skeleton block h-[5.5rem] w-[5.5rem] shrink-0 rounded-2xl sm:h-28 sm:w-44" />
              <span className="flex-1 space-y-2 py-1">
                <span className="skeleton block h-3 w-28 rounded" />
                <span className="skeleton block h-4 w-full rounded" />
                <span className="skeleton block h-4 w-2/3 rounded" />
              </span>
            </li>
          ))}
        </ul>
      ) : error ? (
        <ErrorBox message={`The news couldn’t be loaded: ${error}`} onRetry={reload} />
      ) : (
        <>
          {data?.failed.map((f) => (
            <p key={f} role="status" className="mb-3 rounded-2xl bg-white/[0.07] px-4 py-3 text-[14px] text-dim">
              {NEWS_SOURCES[f as Article['source']]?.name || f} isn’t answering right now, so its headlines are missing.
            </p>
          ))}
          {shown.length ? (
            <ul className="-mx-2.5 space-y-1">
              {shown.map((a) => (
                <Row key={a.id} a={a} />
              ))}
            </ul>
          ) : (
            <Empty icon={<Newspaper className="h-6 w-6" />} title="No headlines">
              Nothing from {which === 'all' ? 'either source' : NEWS_SOURCES[which].name} just now.
            </Empty>
          )}
          <p className="mt-6 max-w-2xl text-[13px] leading-relaxed text-faint">
            Headlines from Billboard’s own feed, and from Google News’s list of what Genius has published (Genius has no feed; those links pass through Google News). Each article opens on the site that wrote it.
          </p>
        </>
      )}
    </>
  );
}

/** The newest headlines, as a row for the Home page. Shows nothing while it loads or if the news can't be had. */
export function NewsShelf() {
  const { data } = useAsync(() => getNews(), []);
  const items = data?.items ?? [];
  if (items.length < 3) return null;
  // The newest of each source by turns, so that neither crowds the other out.
  const bb = items.filter((a) => a.source === 'billboard');
  const gn = items.filter((a) => a.source === 'genius');
  const mixed: Article[] = [];
  for (let i = 0; mixed.length < 10 && (i < bb.length || i < gn.length); i++) {
    if (bb[i]) mixed.push(bb[i]);
    if (gn[i] && i % 2 === 0) mixed.push(gn[i]);
  }
  return (
    <section aria-label="Music news">
      <ShelfHeader
        title="News"
        strapline="Billboard · Genius"
        action={
          <Link to="/news" className="flex shrink-0 items-center gap-0.5 text-[14px] font-bold text-dim transition hover:text-fg">
            See all <ChevronRight className="h-4 w-4" />
          </Link>
        }
      />
      <Scroller className="!gap-3.5">
        {mixed.slice(0, 10).map((a) => (
          <a key={a.id} href={a.url} target="_blank" rel="noopener noreferrer" className="group w-[70vw] max-w-[18rem] shrink-0 snap-start">
            <Picture a={a} className="aspect-[16/9] w-full rounded-[18px] transition duration-500 group-hover:brightness-110" />
            <span className="mt-2 flex items-center gap-2 text-[12px] font-semibold text-dim">
              <Badge source={a.source} />
              {since(a.date)}
            </span>
            <span className="mt-1 line-clamp-3 text-[15px] font-bold leading-snug">{a.title}</span>
          </a>
        ))}
      </Scroller>
    </section>
  );
}
