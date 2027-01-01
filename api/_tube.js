/**
 * Pleetube's source: YouTube itself, asked the way its own pages ask it (InnerTube).
 *
 * This file is shared. The app's server uses it (api/yt.js, action=tube) to ask and to boil the answers down;
 * the app uses the same functions in the browser when the Plee Bridge extension is installed, in which case the
 * questions go from the person's own browser and the server isn't involved.
 *
 * YouTube changes the shape of its answers often and without notice, so nothing here trusts where a thing sits:
 * the answer is searched all the way down for the kinds of thing wanted (a video, a channel, a comment).
 */
export const WEB = { clientName: 'WEB', clientVersion: '2.20241106.01.00' };
/** The client asked for a video's files: the one whose answer carries plain addresses. */
export const PLAYER = { clientName: 'ANDROID_VR', clientVersion: '1.60.19', deviceMake: 'Oculus', deviceModel: 'Quest 3', osName: 'Android', osVersion: '12L', androidSdkVersion: 32 };
export const PLAYER_UA = 'com.google.android.apps.youtube.vr.oculus/1.60.19 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip';
export const body = (client, gl, rest) => ({ context: { client: { ...client, hl: 'en', gl: /^[A-Z]{2}$/.test(gl || '') ? gl : 'US' } }, ...rest });

/** Search filters, as YouTube writes them. */
export const SP = { videos: 'EgIQAQ%3D%3D', channels: 'EgIQAg%3D%3D', weekTop: 'CAMSBAgDEAE%3D', monthTop: 'CAMSBAgEEAE%3D', allTop: 'CAMSAhAB' };
export const TAB = { videos: 'EgZ2aWRlb3PyBgQKAjoA', shorts: 'EgZzaG9ydHPyBgUKA5oBAA%3D%3D' };

/* ----------------------------- small tools ----------------------------- */

const text = (v) => (!v ? '' : typeof v === 'string' ? v : v.simpleText || v.content || (Array.isArray(v.runs) ? v.runs.map((r) => r.text).join('') : '') || '');
/** Every value kept under a key, anywhere in an answer (to a sane depth and number). */
export function all(node, key, out = [], depth = 0) {
  if (!node || typeof node !== 'object' || depth > 28 || out.length > 600) return out;
  if (Array.isArray(node)) {
    for (const x of node) all(x, key, out, depth + 1);
    return out;
  }
  for (const k in node) {
    if (k === key && node[k] && typeof node[k] === 'object') out.push(node[k]);
    all(node[k], key, out, depth + 1);
  }
  return out;
}
/** Things of several kinds, in the order they appear. */
function walk(node, keys, out = [], depth = 0) {
  if (!node || typeof node !== 'object' || depth > 28 || out.length > 800) return out;
  if (Array.isArray(node)) {
    for (const x of node) walk(x, keys, out, depth + 1);
    return out;
  }
  for (const k in node) {
    if (keys.includes(k) && node[k] && typeof node[k] === 'object') out.push([k, node[k]]);
    else walk(node[k], keys, out, depth + 1);
  }
  return out;
}
const first = (node, test, depth = 0) => {
  if (node == null || depth > 24) return '';
  if (typeof node === 'string') return test(node) ? node : '';
  if (typeof node !== 'object') return '';
  for (const k in node) {
    const hit = first(node[k], test, depth + 1);
    if (hit) return hit;
  }
  return '';
};
const secs = (t) => (/^\d+(:\d\d){1,2}$/.test(t || '') ? t.split(':').reduce((a, n) => a * 60 + Number(n), 0) : 0);
/** "352,976,415 views", "1.2M views", "13.2M subscribers" as a number. */
export const counted = (t) => {
  const m = /([\d.,]+)\s*([KMB])?/i.exec(String(t || ''));
  if (!m) return 0;
  const mult = { K: 1e3, M: 1e6, B: 1e9 }[(m[2] || '').toUpperCase()];
  return Math.round(mult ? parseFloat(m[1].replace(/,/g, '')) * mult : Number(m[1].replace(/[.,]/g, '')));
};
/** "3 days ago" as roughly when (ms): enough to tell this week's from last year's. */
export const whenOf = (t) => {
  const m = /(\d+)\s*(second|minute|hour|day|week|month|year)s?\s+ago/i.exec(String(t || ''));
  if (!m) return 0;
  const unit = { second: 1, minute: 60, hour: 3600, day: 86400, week: 604800, month: 2629800, year: 31557600 }[m[2].toLowerCase()];
  return Date.now() - Number(m[1]) * unit * 1000;
};
const pic = (id) => `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;
const face = (u) => (!u ? '' : u.startsWith('//') ? `https:${u}` : u);
const channelIn = (node) => first(node, (s) => /^UC[\w-]{22}$/.test(s));

/* ----------------------------- videos and channels in lists ----------------------------- */

const VIDEO_KINDS = ['videoRenderer', 'compactVideoRenderer', 'gridVideoRenderer', 'playlistVideoRenderer', 'lockupViewModel', 'reelItemRenderer', 'shortsLockupViewModel'];
function video(kind, r) {
  if (kind === 'lockupViewModel') {
    if (r.contentType && r.contentType !== 'LOCKUP_CONTENT_TYPE_VIDEO') return null;
    const id = r.contentId;
    const meta = r.metadata?.lockupMetadataViewModel;
    const parts = all(meta?.metadata, 'metadataParts').flat().map((p) => text(p.text)).filter(Boolean);
    const viewsText = parts.find((p) => /views?|watching/i.test(p)) || '';
    const when = parts.find((p) => /ago$/i.test(p)) || '';
    const length = first(r.contentImage, (s) => /^\d+(:\d\d){1,2}$/.test(s));
    return /^[\w-]{11}$/.test(id || '') ? { id, title: text(meta?.title), channel: parts.find((p) => p !== viewsText && p !== when) || '', channelId: channelIn(meta), avatar: face(first(meta?.image, (s) => /^(https:)?\/\/yt3\./.test(s))), duration: secs(length), views: counted(viewsText), when, live: /watching/i.test(viewsText) || !!first(r.contentImage, (s) => s === 'LIVE'), short: false, at: whenOf(when) || undefined, thumb: pic(id) } : null;
  }
  if (kind === 'shortsLockupViewModel' || kind === 'reelItemRenderer') {
    const id = r.videoId || first(r.onTap, (s) => /^[\w-]{11}$/.test(s));
    const title = text(r.headline) || text(r.overlayMetadata?.primaryText);
    return /^[\w-]{11}$/.test(id || '') && title ? { id, title, channel: '', channelId: '', avatar: '', duration: 0, views: counted(text(r.viewCountText) || text(r.overlayMetadata?.secondaryText)), when: '', live: false, short: true, thumb: `https://i.ytimg.com/vi/${id}/oar2.jpg` } : null;
  }
  const id = r.videoId;
  const title = text(r.title);
  if (!/^[\w-]{11}$/.test(id || '') || !title) return null;
  const owner = r.ownerText || r.longBylineText || r.shortBylineText;
  const viewsText = text(r.viewCountText) || text(r.shortViewCountText);
  const when = text(r.publishedTimeText);
  const duration = secs(text(r.lengthText)) || Number(r.lengthSeconds) || 0;
  const live = /watching/i.test(viewsText) || JSON.stringify(r.badges || '').includes('LIVE');
  return {
    id,
    title,
    channel: text(owner),
    channelId: channelIn(owner),
    avatar: face(r.channelThumbnailSupportedRenderers?.channelThumbnailWithLinkRenderer?.thumbnail?.thumbnails?.[0]?.url || r.channelThumbnail?.thumbnails?.[0]?.url || ''),
    duration,
    views: counted(viewsText),
    when,
    live,
    // A minute or less with the tag in its title is a Short; so is anything the page itself links to as one.
    short: JSON.stringify(r.navigationEndpoint || '').includes('reelWatchEndpoint') || (duration > 0 && duration <= 62 && /#shorts?\b/i.test(title)),
    at: whenOf(when) || undefined,
    thumb: pic(id),
  };
}
export function videos(node) {
  const seen = new Set();
  return walk(node, VIDEO_KINDS)
    .map(([k, r]) => video(k, r))
    .filter((v) => v && !seen.has(v.id) && seen.add(v.id));
}
function channels(node) {
  return all(node, 'channelRenderer')
    .filter((c) => /^UC[\w-]{22}$/.test(c.channelId || ''))
    .map((c) => {
      // (YouTube has put the subscriber count under either of these names at different times.)
      const subs = [text(c.subscriberCountText), text(c.videoCountText)].find((t) => /subscriber/i.test(t)) || '';
      return { id: c.channelId, name: text(c.title), thumb: face(c.thumbnail?.thumbnails?.at(-1)?.url || ''), about: text(c.descriptionSnippet), subs: counted(subs) };
    });
}
/** The token that asks for the page after this one: the last one in the answer that isn't inside a thread of replies. */
const nextToken = (node) => all(node, 'continuationItemRenderer').map((c) => c.continuationEndpoint?.continuationCommand?.token || c.button?.buttonRenderer?.command?.continuationCommand?.token).filter(Boolean).at(-1) || null;

export const parseSearch = (j) => ({ videos: videos(j), channels: channels(j), next: nextToken(j) });

/* ----------------------------- a video's page ----------------------------- */

export function parseWatch(j, id) {
  const p = all(j, 'videoPrimaryInfoRenderer')[0] || {};
  const s = all(j, 'videoSecondaryInfoRenderer')[0] || {};
  const owner = s.owner?.videoOwnerRenderer || {};
  const likes = first(p, (x) => /along with [\d,]+ other/i.test(x));
  const related = videos(j.contents?.twoColumnWatchNextResults?.secondaryResults || all(j, 'secondaryResults')[0] || {}).filter((v) => v.id !== id);
  const comments = all(j, 'itemSectionRenderer').find((x) => x.sectionIdentifier === 'comment-item-section');
  const date = text(p.dateText);
  return {
    id,
    title: text(p.title),
    description: text(s.attributedDescription) || text(s.description),
    channel: text(owner.title),
    channelId: channelIn(owner.navigationEndpoint || owner.title),
    avatar: face(owner.thumbnail?.thumbnails?.at(-1)?.url || ''),
    subs: counted(text(owner.subscriberCountText)),
    views: counted(text(p.viewCount?.videoViewCountRenderer?.viewCount) || first(p.viewCount, (x) => /\d.*views?/i.test(x))),
    likes: likes ? counted(/along with ([\d,]+)/i.exec(likes)[1]) : 0,
    date: Number.isNaN(Date.parse(date.replace(/^(Premiered|Streamed live on|Published on)\s+/i, ''))) ? '' : new Date(Date.parse(date.replace(/^(Premiered|Streamed live on|Published on)\s+/i, '')) + 12 * 3600 * 1000).toISOString().slice(0, 10),
    live: !!p.viewCount?.videoViewCountRenderer?.isLive,
    related,
    commentsToken: comments ? nextToken(comments) : null,
    commentCount: counted(text(all(j, 'commentsEntryPointHeaderRenderer')[0]?.commentCount) || first(all(j, 'engagementPanelTitleHeaderRenderer').find((h) => /comment/i.test(text(h.title))), (x) => /^[\d.,]+[KMB]?$/.test(x))),
    transcript: all(j, 'getTranscriptEndpoint')[0]?.params || null,
  };
}

/** A page of comments (or of the replies to one), in either of the two shapes YouTube sends. */
export function parseComments(j) {
  const byKey = new Map();
  for (const c of all(j, 'commentEntityPayload')) {
    const pr = c.properties || {};
    if (!pr.commentId) continue;
    byKey.set(pr.commentId, { id: pr.commentId, author: c.author?.displayName || '', avatar: face(c.author?.avatarThumbnailUrl || c.avatar?.image?.sources?.[0]?.url || ''), channelId: c.author?.channelId || '', text: text(pr.content), when: pr.publishedTime || '', likes: counted(c.toolbar?.likeCountNotliked || c.toolbar?.likeCountLiked || ''), owner: !!c.author?.isCreator, replies: counted(c.toolbar?.replyCount || ''), hearted: false, pinned: false, repliesPage: null });
  }
  const out = [];
  const seen = new Set();
  const put = (c) => c && !seen.has(c.id) && seen.add(c.id) && out.push(c);
  const old = (r) => (r?.commentId ? { id: r.commentId, author: text(r.authorText), avatar: face(r.authorThumbnail?.thumbnails?.at(-1)?.url || ''), channelId: channelIn(r.authorEndpoint), text: text(r.contentText), when: text(r.publishedTimeText), likes: counted(text(r.voteCount)), owner: !!r.authorIsChannelOwner, replies: Number(r.replyCount) || 0, hearted: !!r.actionButtons?.commentActionButtonsRenderer?.creatorHeart, pinned: !!r.pinnedCommentBadge, repliesPage: null } : null);
  const threads = all(j, 'commentThreadRenderer');
  for (const t of threads) {
    const vm = t.commentViewModel?.commentViewModel;
    const c = vm ? byKey.get(vm.commentId) : old(t.comment?.commentRenderer);
    if (!c) continue;
    if (vm?.pinnedText) c.pinned = true;
    c.repliesPage = all(t.replies, 'continuationItemRenderer').map((x) => x.continuationEndpoint?.continuationCommand?.token).find(Boolean) || null;
    put(c);
  }
  // Replies come without threads: the comments themselves, in order.
  if (!threads.length) {
    for (const vm of all(j, 'commentViewModel')) put(byKey.get(vm.commentId));
    for (const r of all(j, 'commentRenderer')) put(old(r));
    if (!out.length) for (const c of byKey.values()) put(c);
  }
  // The token for more of the same list: one that isn't a thread's own "replies" token.
  const inner = new Set(out.map((c) => c.repliesPage).filter(Boolean));
  const next = all(j, 'continuationItemRenderer').map((c) => c.continuationEndpoint?.continuationCommand?.token || c.button?.buttonRenderer?.command?.continuationCommand?.token).filter((t) => t && !inner.has(t)).at(-1) || null;
  return { comments: out, next, disabled: false, total: counted(text(all(j, 'commentsHeaderRenderer')[0]?.countText)) };
}

/* ----------------------------- a channel ----------------------------- */

export function parseChannel(j, id) {
  const m = j.metadata?.channelMetadataRenderer || all(j, 'channelMetadataRenderer')[0] || {};
  const header = j.header || {};
  const list = videos(j.contents || j.onResponseReceivedActions || {});
  const name = m.title || text(all(header, 'dynamicTextViewModel')[0]?.text) || '';
  const avatar = face(m.avatar?.thumbnails?.[0]?.url || '');
  return {
    id,
    name,
    avatar,
    banner: face(all(header, 'banner').flatMap((b) => all(b, 'sources').flat().concat(all(b, 'thumbnails').flat())).map((x) => x.url).filter(Boolean).at(-1) || ''),
    about: m.description || '',
    subs: counted(first(header, (x) => /^[\d.,]+[KMB]?\s+subscribers?$/i.test(x))),
    verified: JSON.stringify(header).includes('VERIFIED') || JSON.stringify(header).includes('CHECK_CIRCLE'),
    videos: list.map((v) => ({ ...v, channel: v.channel || name, channelId: v.channelId || id, avatar: v.avatar || avatar })),
    next: nextToken(j.contents || j.onResponseReceivedActions || {}),
  };
}

/* ----------------------------- a video's files (asked from the person's own browser only) ----------------------------- */

export function parsePlayer(j) {
  const sd = j.streamingData || {};
  const d = j.videoDetails || {};
  const status = j.playabilityStatus?.status;
  const fmt = (f) => ({ url: f.url || '', type: f.mimeType || '', qualityLabel: f.qualityLabel || '', height: f.height || 0, fps: f.fps || 0, bitrate: f.bitrate || 0, track: f.audioTrack ? { name: f.audioTrack.displayName || '', id: f.audioTrack.id || '', original: !!f.audioTrack.audioIsDefault } : null, drc: !!f.isDrc });
  return {
    ok: status === 'OK',
    why: j.playabilityStatus?.reason || '',
    title: d.title || '',
    channel: d.author || '',
    channelId: d.channelId || '',
    duration: Number(d.lengthSeconds) || 0,
    views: Number(d.viewCount) || 0,
    description: d.shortDescription || '',
    live: !!d.isLive,
    hls: sd.hlsManifestUrl || '',
    whole: (sd.formats || []).filter((f) => f.url).map(fmt),
    adaptive: (sd.adaptiveFormats || []).filter((f) => f.url && !f.isDrc).map(fmt),
    captions: (j.captions?.playerCaptionsTracklistRenderer?.captionTracks || []).map((c) => ({ label: text(c.name) + (c.kind === 'asr' && !/auto/i.test(text(c.name)) ? ' (auto-generated)' : ''), lang: c.languageCode || '', url: c.baseUrl || '' })),
  };
}
/** What is said, from the page's own transcript panel: [seconds, the line]. */
export const parseTranscript = (j) =>
  all(j, 'transcriptSegmentRenderer')
    .map((s) => [Math.round(Number(s.startMs) / 100) / 10, text(s.snippet).replace(/\s+/g, ' ').trim()])
    .filter((c) => c[1] && Number.isFinite(c[0]));

/* ----------------------------- the questions ----------------------------- */

/** What to ask for each thing: [endpoint, the body's own part]. One place, for the server and the browser alike. */
export const ASK = {
  search: (a) => ['search', a.next ? { continuation: a.next } : { query: a.q, ...(a.sp ? { params: decodeURIComponent(a.sp) } : {}) }],
  watch: (a) => ['next', { videoId: a.id }],
  comments: (a) => ['next', { continuation: a.next }],
  channel: (a) => ['browse', a.next ? { continuation: a.next } : { browseId: a.id, params: decodeURIComponent(TAB[a.tab === 'shorts' ? 'shorts' : 'videos']) }],
  transcript: (a) => ['get_transcript', { params: a.params }],
};
export const PARSE = {
  search: (j) => parseSearch(j),
  watch: (j, a) => parseWatch(j, a.id),
  comments: (j) => parseComments(j),
  channel: (j, a) => parseChannel(j, a.id || ''),
  transcript: (j) => ({ cues: parseTranscript(j) }),
};
