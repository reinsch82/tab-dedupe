// The rules of Tab Dedupe: which tabs to watch and which URLs are the same page.
// Pure functions; sw.js applies them and test/urls.test.mjs tests them.

/** Sites where several tabs of one URL are normal. A host covers its subdomains. */
export const EXCEPTIONS = [
  'docs.google.com',
  'meet.google.com',
];

/** Link wrappers: a new tab that shows one of these is on its way to another page. */
export const REDIRECTORS = [
  'slack-redir.net',
];

const GITHUB_ITEM = /^\/([^/]+)\/([^/]+)\/(?:pull|issues)\/(\d+)(?:\/.*)?$/;

/** A local page: an HTML file, such as a report that a script writes again in place. */
const HTML_FILE = /\.html?$/i;

function isFile(u) {
  return u.protocol === 'file:' && HTML_FILE.test(u.pathname);
}

function parse(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'http:' || u.protocol === 'https:' || isFile(u) ? u : null;
  } catch {
    return null;
  }
}

function listed(hosts, u) {
  return hosts.some(h => u.hostname === h || u.hostname.endsWith('.' + h));
}

/** True for a link wrapper's URL. */
export function isRedirector(url) {
  const u = parse(url);
  return u !== null && listed(REDIRECTORS, u);
}

/**
 * The page a URL shows, as a string to compare, or null for a URL to leave alone
 * (chrome://, about:, a file that is not HTML, an exception, a link wrapper).
 * A GitHub PR or issue is one page whatever follows its number. An issue and a PR share
 * their numbers, and GitHub redirects /issues/N to /pull/N, so the key leaves the kind out.
 * An HTML file is one page whatever its query.
 */
export function pageKey(url) {
  const u = parse(url);
  if (u === null || listed(EXCEPTIONS, u) || listed(REDIRECTORS, u)) return null;
  if (u.hostname === 'github.com') {
    const m = GITHUB_ITEM.exec(u.pathname);
    if (m) return `github:${m[1]}/${m[2]}#${m[3]}`.toLowerCase();
  }
  u.hash = '';
  if (isFile(u)) u.search = '';
  return u.href;
}

/** True when both URLs show the same page. */
export function samePage(a, b) {
  const key = pageKey(a);
  return key !== null && key === pageKey(b);
}

/**
 * The URL the existing tab should load to show what `incoming` points at, or null to keep it as
 * it is. A bare link to a PR or issue keeps the tab on the sub-page the user left it on; a link
 * to a comment, a sub-page or a query moves it there. A link without a fragment never reloads
 * a tab that shows the same document.
 */
export function navigation(existing, incoming) {
  const from = parse(existing);
  const to = parse(incoming);
  if (from === null || to === null || from.href === to.href) return null;
  const sameDocument = from.origin === to.origin && from.pathname === to.pathname && from.search === to.search;
  if (sameDocument) return to.hash ? to.href : null;
  if (to.hostname === 'github.com') {
    const m = GITHUB_ITEM.exec(to.pathname);
    const bare = m && !to.search && !to.hash && to.pathname.replace(/\/$/, '').endsWith(`/${m[3]}`);
    if (bare) return null;
  }
  return to.href;
}

/**
 * True when the existing tab must load its page again to show what `incoming` points at: both
 * are the same HTML file. A script may have written the file again since the tab loaded it, and
 * a link to the same document would otherwise only bring the old copy to the front.
 */
export function reloads(existing, incoming) {
  const from = parse(existing);
  const to = parse(incoming);
  return from !== null && to !== null && isFile(to) && isFile(from)
    && from.pathname === to.pathname && from.search === to.search;
}

/**
 * True for a tab, as chrome.tabs.onCreated reports it, that another app opened: Chrome
 * creates it in front, with the URL still pending. A Cmd-click or middle-click makes a
 * background tab, target=_blank and window.open make a tab without a pending URL, a restored
 * or duplicated tab already has its URL, and Cmd-T starts on chrome://newtab/.
 */
export function openedFromOutside(tab) {
  return tab.active === true && !tab.url && parse(tab.pendingUrl) !== null;
}

/**
 * The tab that already shows `url`, or null. `tabs` are the open tabs, `newTab` the one just
 * opened, `watched` the ids of new tabs still under watch. Of two new tabs of one page the
 * older stays. Prefers a tab with exactly this URL, then the one used last.
 */
export function findExisting(tabs, newTab, url, watched = new Set()) {
  const key = pageKey(url);
  if (key === null) return null;
  const matches = tabs.filter(t =>
    t.id !== newTab.id
    && Boolean(t.incognito) === Boolean(newTab.incognito)
    && !(watched.has(t.id) && t.id > newTab.id)
    && pageKey(t.pendingUrl || t.url) === key);
  if (matches.length === 0) return null;
  const exact = t => ((t.pendingUrl || t.url) === url ? 1 : 0);
  return matches.sort((a, b) =>
    exact(b) - exact(a) || (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0) || a.id - b.id)[0];
}
