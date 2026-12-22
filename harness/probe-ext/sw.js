globalThis.LOG = [];
const pick = t => ({id:t.id, opener:t.openerTabId, pendingUrl:t.pendingUrl, url:t.url, active:t.active, index:t.index, status:t.status, win:t.windowId});
chrome.tabs.onCreated.addListener(t => LOG.push(['created', pick(t)]));
chrome.tabs.onUpdated.addListener((id, ch, t) => { if (ch.url || ch.status) LOG.push(['updated', id, ch, {opener:t.openerTabId, pendingUrl:t.pendingUrl, url:t.url}]); });
chrome.tabs.onRemoved.addListener(id => LOG.push(['removed', id]));
chrome.runtime.onStartup.addListener(() => LOG.push(['onStartup']));
