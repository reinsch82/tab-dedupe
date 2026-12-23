// The rules of Tab Dedupe: which tabs to watch and which URLs are the same page.
// Pure functions; sw.js applies them and test/urls.test.mjs tests them.

/** The settings format that `clean()` writes. */
export const FORMAT = 1;

/** The most rules, exceptions or wrappers, and the longest pattern, that settings may hold. */
export const MAX_ENTRIES = 100;
export const MAX_PATTERN = 500;

/**
 * The settings of a fresh install.
 *
 * A rule says which part of an address names the page. `pattern` is matched against the address
 * without its scheme and fragment (`host/path?query`), from the start. In a plain pattern `*`
 * stands for any text without a slash and `**` for any text; the pattern ends at the end of a
 * path segment. With `regex` the pattern is a regular expression: its capture groups name the
 * page, or the whole match when it has none. `onMatch` says what the open tab does with a link
 * that points further than the pattern: `load` it, or `focus` only and stay as it is.
 */
export const DEFAULTS = Object.freeze({
  format: FORMAT,
  rules: [
    { name: 'GitHub pull requests and issues', pattern: '^github\\.com/([^/]+)/([^/]+)/(?:pull|issues)/(\\d+)',
      regex: true, ignoreCase: true, onMatch: 'load', enabled: true },
    { name: 'GitLab merge requests', pattern: 'gitlab.com/**/-/merge_requests/*',
      regex: false, ignoreCase: true, onMatch: 'load', enabled: false },
    { name: 'GitLab issues', pattern: 'gitlab.com/**/-/issues/*',
      regex: false, ignoreCase: true, onMatch: 'load', enabled: false },
    { name: 'Jira issues', pattern: '*.atlassian.net/browse/*',
      regex: false, ignoreCase: true, onMatch: 'load', enabled: false },
  ],
  /** Sites where several tabs of one URL are normal. A host covers its subdomains. */
  exceptions: ['docs.google.com', 'meet.google.com'],
  /** Link wrappers: a new tab that shows one of these is on its way to another page. */
  wrappers: ['slack-redir.net'],
});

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

const HOST = /^[a-z0-9.-]+(:\d+)?$/i;

/** A plain pattern as a regular expression. */
function wildcard(pattern) {
  const escape = s => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
  const p = pattern.replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  const body = p.split('**').map(part => part.split('*').map(escape).join('[^/?#]*')).join('[^?#]*');
  return new RegExp(`^${body}(?=$|[/?])`, 'i');
}

/** The regular expression of a rule, or a string that says what is wrong with its pattern. */
export function ruleRegExp(rule) {
  const pattern = String(rule.pattern ?? '').trim();
  if (pattern === '') return 'The pattern is empty.';
  if (pattern.length > MAX_PATTERN) return `The pattern is longer than ${MAX_PATTERN} characters.`;
  if (!rule.regex) return wildcard(pattern);
  try {
    return new RegExp(pattern, rule.ignoreCase ? 'i' : '');
  } catch (e) {
    return e.message;
  }
}

function hostList(raw, fallback, withPaths) {
  if (!Array.isArray(raw)) return [...fallback];
  const out = [];
  for (const entry of raw) {
    const s = String(entry ?? '').trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '').toLowerCase();
    const ok = s !== '' && s.length <= MAX_PATTERN && (HOST.test(s) || (withPaths && s.includes('/')));
    if (ok && !out.includes(s) && out.length < MAX_ENTRIES) out.push(s);
  }
  return out;
}

/**
 * Settings from any value, such as stored or imported data: every field checked, what is missing
 * taken from DEFAULTS, what is wrong dropped. A rule with a broken pattern stays, so that the
 * settings page can show it; `compile()` leaves it out.
 */
export function clean(raw) {
  const src = raw !== null && typeof raw === 'object' ? raw : {};
  const rules = (Array.isArray(src.rules) ? src.rules : DEFAULTS.rules)
    .filter(r => r !== null && typeof r === 'object')
    .slice(0, MAX_ENTRIES)
    .map(r => ({
      name: String(r.name ?? '').slice(0, 100),
      pattern: String(r.pattern ?? '').trim().slice(0, MAX_PATTERN + 1),
      regex: r.regex === true,
      ignoreCase: r.ignoreCase === true,
      onMatch: r.onMatch === 'focus' ? 'focus' : 'load',
      enabled: r.enabled !== false,
    }));
  return {
    format: FORMAT,
    rules,
    exceptions: hostList(src.exceptions, DEFAULTS.exceptions, true),
    wrappers: hostList(src.wrappers, DEFAULTS.wrappers, false),
  };
}

/** Settings ready for use: the rules that are switched on, as regular expressions. */
export function compile(raw) {
  const s = clean(raw);
  const rules = [];
  s.rules.forEach((rule, index) => {
    const re = rule.enabled ? ruleRegExp(rule) : null;
    if (re instanceof RegExp) rules.push({ ...rule, index, re });
  });
  return {
    rules,
    exceptionHosts: s.exceptions.filter(e => !e.includes('/')),
    exceptionPaths: s.exceptions.filter(e => e.includes('/')).map(wildcard),
    wrappers: s.wrappers,
  };
}

const BUILT_IN = compile(DEFAULTS);

function subject(u) {
  return u.host + u.pathname + u.search;
}

function listed(hosts, u) {
  return hosts.some(h => u.host === h || u.hostname === h || u.hostname.endsWith('.' + h));
}

function excepted(cfg, u) {
  return listed(cfg.exceptionHosts, u) || cfg.exceptionPaths.some(re => re.test(subject(u)));
}

/**
 * The first rule that matches a URL, as `{ rule, key, bare }`, or null. `key` names the page;
 * `bare` is true for a link that points at the page itself and no further.
 */
function hit(cfg, u) {
  if (u.protocol === 'file:') return null;
  const s = subject(u);
  for (const rule of cfg.rules) {
    const m = rule.re.exec(s);
    if (m === null || m[0] === '') continue;
    const named = m.length > 1 ? m.slice(1).map(g => g ?? '').join('\n') : m[0];
    const rest = s.slice(m.index + m[0].length);
    return {
      rule,
      key: `rule ${rule.index}\n${rule.ignoreCase ? named.toLowerCase() : named}`,
      bare: (rest === '' || rest === '/') && !u.hash,
    };
  }
  return null;
}

/** True for a link wrapper's URL. */
export function isRedirector(url, cfg = BUILT_IN) {
  const u = parse(url);
  return u !== null && listed(cfg.wrappers, u);
}

/**
 * The page a URL shows, as a string to compare, or null for a URL to leave alone
 * (chrome://, about:, a file that is not HTML, an exception, a link wrapper).
 * A URL that a rule matches is the page the rule names: a GitHub PR or issue is one page
 * whatever follows its number, and since GitHub redirects /issues/N to /pull/N, the rule leaves
 * the kind out. Any other URL is its own page, without the fragment. An HTML file is one page
 * whatever its query.
 */
export function pageKey(url, cfg = BUILT_IN) {
  const u = parse(url);
  if (u === null || excepted(cfg, u) || listed(cfg.wrappers, u)) return null;
  const h = hit(cfg, u);
  if (h) return h.key;
  u.hash = '';
  if (isFile(u)) u.search = '';
  return u.href;
}

/** True when both URLs show the same page. */
export function samePage(a, b, cfg = BUILT_IN) {
  const key = pageKey(a, cfg);
  return key !== null && key === pageKey(b, cfg);
}

/** What the settings make of a URL, for the settings page: `{ left, rule, key }`. */
export function explain(url, cfg = BUILT_IN) {
  const u = parse(url);
  const key = pageKey(url, cfg);
  if (u === null || key === null) return { left: true, rule: null, key: null };
  const h = hit(cfg, u);
  return { left: false, rule: h ? h.rule : null, key: h ? h.key.split('\n').slice(1).join(' ') : key };
}

/**
 * The URL the existing tab should load to show what `incoming` points at, or null to keep it as
 * it is. Under a rule, a bare link to the page keeps the tab on the sub-page the user left it
 * on; a link to a comment, a sub-page or a query moves it there, unless the rule says to focus
 * only. A link without a fragment never reloads a tab that shows the same document.
 */
export function navigation(existing, incoming, cfg = BUILT_IN) {
  const from = parse(existing);
  const to = parse(incoming);
  if (from === null || to === null || from.href === to.href) return null;
  const h = hit(cfg, to);
  if (h && h.rule.onMatch === 'focus') return null;
  const sameDocument = from.origin === to.origin && from.pathname === to.pathname && from.search === to.search;
  if (sameDocument) return to.hash ? to.href : null;
  if (h && h.bare) return null;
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
export function findExisting(tabs, newTab, url, watched = new Set(), cfg = BUILT_IN) {
  const key = pageKey(url, cfg);
  if (key === null) return null;
  const matches = tabs.filter(t =>
    t.id !== newTab.id
    && Boolean(t.incognito) === Boolean(newTab.incognito)
    && !(watched.has(t.id) && t.id > newTab.id)
    && pageKey(t.pendingUrl || t.url, cfg) === key);
  if (matches.length === 0) return null;
  const exact = t => ((t.pendingUrl || t.url) === url ? 1 : 0);
  return matches.sort((a, b) =>
    exact(b) - exact(a) || (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0) || a.id - b.id)[0];
}
