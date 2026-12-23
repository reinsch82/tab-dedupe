// Tab Dedupe: a link opened from another app goes to the tab that already shows the page.
// The rules are in urls.mjs and the user's settings in store.mjs. No URL is stored and nothing
// is sent anywhere.
import { compile, findExisting, isRedirector, navigation, openedFromOutside, pageKey, reloads } from './urls.mjs';
import { load } from './store.mjs';

/** How long a new tab stays under watch, for a link wrapper that redirects late. */
const WATCH_MS = 15_000;

/**
 * How long "let the next link through" waits for the link, and how long the last link can be
 * opened in its own tab. The browser stops an idle service worker after 30 seconds, and both
 * live in memory.
 */
const WINDOW_MS = 30_000;

/** New tabs opened from outside whose final URL is not known yet: tab id → end of the watch. */
const watched = new Map();

/** New tabs this extension is closing. They never count as the open tab of a page. */
const closing = new Set();

/** The settings, compiled. Stored settings that cannot be read count as none. */
let config = read();

/** Until when the next link from outside gets its own tab; 0 when off. */
let letThroughUntil = 0;

/** The link whose tab was closed last: `{ url, at }`, or null. */
let last = null;

function read() {
  return load().catch(() => undefined).then(compile);
}

chrome.tabs.onCreated.addListener(tab => {
  if (!openedFromOutside(tab)) return;
  if (Date.now() < letThroughUntil) {
    letThroughUntil = 0;
    return;
  }
  watched.set(tab.id, Date.now() + WATCH_MS);
  dedupe(tab.id, tab.pendingUrl);
});

chrome.tabs.onUpdated.addListener(async (tabId, change, tab) => {
  if (!watched.has(tabId)) return;
  if (Date.now() > watched.get(tabId)) {
    watched.delete(tabId);
    return;
  }
  if (change.url) dedupe(tabId, change.url);
  if (change.status === 'complete' && !isRedirector(tab.url, await config)) {
    // The page has loaded. A page from the cache can get here before the search for its open
    // tab has ended, so search once more; after that this tab is the page's tab.
    await dedupe(tabId, tab.url);
    watched.delete(tabId);
  }
});

chrome.tabs.onRemoved.addListener(tabId => {
  watched.delete(tabId);
  closing.delete(tabId);
});

async function dedupe(tabId, url) {
  const cfg = await config;
  if (!watched.has(tabId)) return;
  if (isRedirector(url, cfg)) return; // wait for the page behind the wrapper
  if (pageKey(url, cfg) === null) {
    watched.delete(tabId);
    return;
  }
  const tabs = (await chrome.tabs.query({ windowType: 'normal' })).filter(t => !closing.has(t.id));
  const newTab = tabs.find(t => t.id === tabId);
  if (!newTab || !watched.has(tabId)) return;
  const existing = findExisting(tabs, newTab, url, new Set(watched.keys()), cfg);
  if (!existing) return;
  watched.delete(tabId);
  closing.add(tabId);
  const shown = existing.pendingUrl || existing.url;
  const target = navigation(shown, url, cfg);
  await chrome.tabs.update(existing.id, target ? { active: true, url: target } : { active: true });
  if (reloads(shown, url)) {
    // A report on disk may be newer than the tab, so load it again. A move to a fragment must
    // arrive first: a reload before that goes back to the URL without the fragment.
    for (let i = 0; target && i < 20 && (await chrome.tabs.get(existing.id)).url !== target; i++) {
      await new Promise(done => setTimeout(done, 50));
    }
    await chrome.tabs.reload(existing.id);
  }
  await chrome.windows.update(existing.windowId, { focused: true });
  await chrome.tabs.remove(tabId).catch(() => {}); // the user may have closed it already
  const closed = { url, at: Date.now() };
  last = closed;
  setTimeout(() => { if (last === closed) last = null; }, WINDOW_MS);
}

/** Opens the last link in its own tab. A tab created in the background is never watched. */
async function openLast() {
  if (last === null || Date.now() - last.at > WINDOW_MS) return;
  const { url } = last;
  last = null;
  const tab = await chrome.tabs.create({ url, active: false });
  await chrome.tabs.update(tab.id, { active: true });
}

function act(command) {
  if (command === 'settings-changed') config = read();
  if (command === 'let-next-through') letThroughUntil = Date.now() < letThroughUntil ? 0 : Date.now() + WINDOW_MS;
  if (command === 'open-last') openLast();
}

function status() {
  const now = Date.now();
  return {
    letThrough: now < letThroughUntil,
    last: last !== null && now - last.at <= WINDOW_MS ? last.url : null,
  };
}

chrome.commands.onCommand.addListener(act);

// From the popup and the settings page. Other extensions and web pages cannot send here.
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.id !== chrome.runtime.id) return;
  const before = status();
  act(message);
  reply(message === 'open-last' ? { ...status(), opened: before.last } : status());
});
