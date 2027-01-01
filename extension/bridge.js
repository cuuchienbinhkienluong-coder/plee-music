// Plee Bridge: the part that sits in Plee Music's page and passes messages between it and the extension.
// It is added to that one site and to no other.
window.addEventListener('message', (e) => {
  if (e.source !== window || !e.data || e.data.to !== 'plee-bridge' || typeof e.data.id !== 'number') return;
  const back = (r) => window.postMessage({ from: 'plee-bridge', id: e.data.id, r }, window.location.origin);
  try {
    chrome.runtime.sendMessage({ kind: 'plee-bridge', ...e.data.msg }).then(back, (err) => back({ ok: false, status: 0, error: String(err) }));
  } catch (err) {
    // The extension was reloaded or removed while the page was open.
    back({ ok: false, status: 0, error: String(err) });
  }
});
window.postMessage({ from: 'plee-bridge', hello: true }, window.location.origin);
