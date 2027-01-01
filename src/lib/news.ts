import { api } from './api';

/** One headline on the News page. The article itself is read on its own site. */
export interface Article {
  id: string;
  source: 'billboard' | 'genius';
  title: string;
  url: string;
  date: string | null;
  by: string;
  excerpt: string;
  topic: string;
  image: string;
}
export interface NewsFeed {
  items: Article[];
  /** Sources that didn't answer this time. */
  failed: string[];
  at: string;
}
export const NEWS_SOURCES: Record<Article['source'], { name: string; bg: string; fg: string }> = {
  billboard: { name: 'Billboard', bg: '#ffffff', fg: '#000000' },
  genius: { name: 'Genius', bg: '#ffff64', fg: '#000000' },
};

let memo: { at: number; feed: Promise<NewsFeed> } | null = null;
/** The headlines, asked for at most once in ten minutes however many places show them. */
export function getNews(fresh = false): Promise<NewsFeed> {
  if (fresh || !memo || Date.now() - memo.at > 10 * 60 * 1000) {
    const feed = api<NewsFeed>('/api/sources?action=news');
    memo = { at: Date.now(), feed };
    feed.catch(() => {
      if (memo?.feed === feed) memo = null;
    });
  }
  return memo.feed;
}

/** "3 hours ago", "yesterday", "12 Dec". */
export function since(date: string | null): string {
  if (!date) return '';
  const mins = Math.max(0, Math.round((Date.now() - Date.parse(date)) / 60000));
  if (mins < 60) return mins <= 1 ? 'just now' : `${mins} minutes ago`;
  if (mins < 24 * 60) return `${Math.round(mins / 60)} ${Math.round(mins / 60) === 1 ? 'hour' : 'hours'} ago`;
  if (mins < 48 * 60) return 'yesterday';
  return new Date(date).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}
