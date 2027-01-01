// Plee Bridge: the part that does the asking.
//
// A page can't ask another site for its data; an extension the person has installed can. This one asks the
// video service Pleetube reads five kinds of question, and Pinterest one (a search), on behalf of one page
// (Plee Music), and hands the answers back. It keeps nothing, sends nothing anywhere else, and carries no cookies with what it asks, so
// the questions aren't tied to any account.
const SITE = 'https://www.youtube.com';
const ENDPOINTS = /^(search|next|browse|player|get_transcript)$/;
const PLAYER_UA = 'com.google.android.apps.youtube.vr.oculus/1.60.19 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip';

// How this extension's own questions are dressed. The rules apply to what the extension itself sends
// (requests that belong to no tab) and to nothing the person does on that site in their own tabs.
const NONE = chrome.tabs ? chrome.tabs.TAB_ID_NONE : -1;
function rules() {
  return chrome.declarativeNetRequest.updateSessionRules({
    removeRuleIds: [1, 2, 3],
    addRules: [
      { id: 1, priority: 1, action: { type: 'modifyHeaders', requestHeaders: [{ header: 'Origin', operation: 'set', value: SITE }, { header: 'Referer', operation: 'set', value: `${SITE}/` }] }, condition: { urlFilter: '||www.youtube.com/youtubei/v1/', resourceTypes: ['xmlhttprequest'], tabIds: [NONE] } },
      { id: 2, priority: 2, action: { type: 'modifyHeaders', requestHeaders: [{ header: 'User-Agent', operation: 'set', value: PLAYER_UA }, { header: 'Origin', operation: 'remove' }, { header: 'Referer', operation: 'remove' }] }, condition: { urlFilter: '||www.youtube.com/youtubei/v1/player', resourceTypes: ['xmlhttprequest'], tabIds: [NONE] } },
      { id: 3, priority: 1, action: { type: 'modifyHeaders', requestHeaders: [{ header: 'Referer', operation: 'set', value: 'https://www.pinterest.com/' }, { header: 'Origin', operation: 'remove' }] }, condition: { urlFilter: '||www.pinterest.com/resource/', resourceTypes: ['xmlhttprequest'], tabIds: [NONE] } },
    ],
  });
}
const ready = rules().catch(() => {});

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (!msg || msg.kind !== 'plee-bridge') return false;
  (async () => {
    try {
      await ready;
      if (msg.op === 'hello') return reply({ ok: true, version: chrome.runtime.getManifest().version });
      if (msg.op === 'ask' && ENDPOINTS.test(msg.endpoint) && msg.body && typeof msg.body === 'object') {
        const r = await fetch(`${SITE}/youtubei/v1/${msg.endpoint}?prettyPrint=false`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(msg.endpoint === 'player' ? { 'X-YouTube-Client-Name': '28', 'X-YouTube-Client-Version': '1.60.19' } : {}) }, body: JSON.stringify(msg.body), credentials: 'omit' });
        return reply({ ok: r.ok, status: r.status, json: r.ok ? await r.json() : null });
      }
      // The captions of a video: a text file, at an address the answer to "player" gave.
      if (msg.op === 'text' && typeof msg.url === 'string' && msg.url.startsWith(`${SITE}/api/timedtext?`)) {
        const r = await fetch(msg.url, { credentials: 'omit' });
        return reply({ ok: r.ok, status: r.status, text: r.ok ? await r.text() : '' });
      }
      // A search of Pinterest's pictures: one address, read only, and without the person's cookies.
      if (msg.op === 'pins' && typeof msg.url === 'string' && msg.url.startsWith('https://www.pinterest.com/resource/BaseSearchResource/get/?')) {
        const r = await fetch(msg.url, { headers: msg.headers && typeof msg.headers === 'object' ? msg.headers : {}, credentials: 'omit' });
        return reply({ ok: r.ok, status: r.status, json: r.ok ? await r.json().catch(() => null) : null });
      }
      reply({ ok: false, status: 400 });
    } catch (err) {
      reply({ ok: false, status: 0, error: String(err && err.message ? err.message : err) });
    }
  })();
  return true;
});
