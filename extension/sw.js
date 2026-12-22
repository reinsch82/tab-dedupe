// Tab Dedupe: a link opened from another app goes to the tab that already shows the page.
// The rules are in urls.mjs. Nothing is stored and nothing is sent anywhere.
import { findExisting, isRedirector, navigation, openedFromOutside, pageKey, reloads } from './urls.mjs';

/** How long a new tab stays under watch, for a link wrapper that redirects late. */
const WATCH_MS = 15_000;

/** New tabs opened from outside whose final URL is not known yet: tab id → end of the watch. */
const watched = new Map();

chrome.tabs.onCreated.addListener(tab => {
  if (!openedFromOutside(tab)) return;
  watched.set(tab.id, Date.now() + WATCH_MS);
  dedupe(tab.id, tab.pendingUrl);
});

chrome.tabs.onUpdated.addListener((tabId, change, tab) => {
  if (!watched.has(tabId)) return;
  if (Date.now() > watched.get(tabId)) {
    watched.delete(tabId);
    return;
  }
  if (change.url) dedupe(tabId, change.url);
  // The page has loaded: this tab is the page's tab from now on.
  if (change.status === 'complete' && !isRedirector(tab.url)) watched.delete(tabId);
});

chrome.tabs.onRemoved.addListener(tabId => watched.delete(tabId));

async function dedupe(tabId, url) {
  if (isRedirector(url)) return; // wait for the page behind the wrapper
  if (pageKey(url) === null) {
    watched.delete(tabId);
    return;
  }
  const tabs = await chrome.tabs.query({ windowType: 'normal' });
  const newTab = tabs.find(t => t.id === tabId);
  if (!newTab || !watched.has(tabId)) return;
  const existing = findExisting(tabs, newTab, url, new Set(watched.keys()));
  if (!existing) return;
  watched.delete(tabId);
  const shown = existing.pendingUrl || existing.url;
  const target = navigation(shown, url);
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
}
