# Tab Dedupe

A browser extension for Chrome and Edge that stops duplicate tabs. When you open a link from
another app (Slack, a mail client, a terminal, a notification) and a tab already shows that page,
the browser brings that tab and its window to the front and closes the new tab.

A link you open within the browser with Cmd-click, Ctrl-click, middle-click or "Open Link in New
Tab" always gets its own tab, so that is the way to open a second copy on purpose.

It needs one permission, `tabs`, makes no network request and stores nothing. See
[PRIVACY.md](PRIVACY.md).

Web page: https://reinsch82.github.io/tab-dedupe/

## Install

From the Chrome Web Store, in Chrome or Edge: open [Tab Dedupe](https://chromewebstore.google.com/detail/tab-dedupe/bnnidndgpgiciakmdcfgefinljbjpigb) and click
"Add to Chrome". Edge asks once to allow extensions from other stores.

From source:

1. Clone this repository.
2. Open `chrome://extensions` (Edge: `edge://extensions`).
3. Turn on "Developer mode".
4. Click "Load unpacked" and choose the `extension` folder.

After a `git pull`, click the reload arrow on the extension's card.

To try it, open a GitHub pull request, switch to another tab, then open the same pull request from
a terminal (macOS: `open https://github.com/<owner>/<repo>/pull/<n>`). The pull request's tab comes
to the front and the tab count stays the same.

## Which pages count as the same

1. **GitHub pull requests and issues:** `github.com/<owner>/<repo>/pull/<n>` is one page with any
   further path (`/files`, `/changes`, `/commits`, `/checks`), query or fragment. `/issues/<n>` is
   the same page as `/pull/<n>`, since GitHub redirects one to the other.
2. **HTML files** (`file://….html`, `.htm`), such as a report that a script writes: one file is one
   page, with any query or fragment.
3. **Other pages:** two URLs that are equal without the fragment (`#…`).
4. **Left alone:** `docs.google.com` and `meet.google.com`, where several tabs of one URL are
   normal, files of another type, and browser pages such as `chrome://` and `about:`.

Where the open tab ends up:

1. A link to a comment (`#issuecomment-…`, `#discussion_r…`), a sub-page or a query: the tab loads
   that URL.
2. A bare link to a pull request or issue (`…/pull/<n>`): the tab stays on the sub-page you left it
   on.
3. A link without a fragment to a page that is open with one: the tab stays as it is.
4. A link to an HTML file: the tab loads the file again, since a script may have written it anew,
   and moves to the link's fragment if it has one.
5. When several tabs show the page, the one with exactly the link's URL wins, then the one you
   used last.

## How it tells where a tab came from

The browser gives an extension no field for "opened by another app", and `openerTabId` is set for
such a tab too (to the tab that was in front). What differs is how `chrome.tabs.onCreated` reports
the new tab. Measured in Chrome 159 on macOS:

| How the tab was opened | `active` | `pendingUrl` | `url` | Deduped |
|---|---|---|---|---|
| Link from another app | true | the link | empty | yes |
| Cmd-click, middle-click | false | the link | empty | no |
| `target=_blank` (also with `rel=noopener`), `window.open` | true | none | empty | no |
| Duplicate tab, reopen closed tab | true | the URL | the URL | no |
| New tab, then a typed URL | true | `chrome://newtab/` | empty | no |
| Cmd-Shift-click (new tab in front) | true | the link | empty | yes |
| Another extension's `chrome.tabs.create({url})` | true | the link | empty | yes |

So the rule is: a new tab in front whose URL (http, https or an HTML file) is still pending
(`openedFromOutside()` in `extension/urls.mjs`). The extension watches such a tab until its page
has loaded, or 15 seconds for a link wrapper, and follows redirects in that time. A tab that was
not created this way is never closed.

## Limits

1. Cmd-Shift-click and a tab another extension opens in front with a URL look like a link from
   another app and are deduped too.
2. Loading a new URL in the open tab drops text typed into a form on it, such as a half-written
   comment, unless only the fragment changes.
3. The lists of exceptions and link wrappers are fixed in `extension/urls.mjs`. A settings page
   would need the `storage` permission; the extension does without it for now.
4. The browser stops the service worker after 30 seconds without events. If that happens while a
   tab is under watch, the tab stays open.
5. Incognito windows are left alone unless you allow the extension there; then they are matched
   only among themselves.
6. Measured on macOS with Chrome only. Edge, Windows and Linux are untested.

## Development

No build step and no dependencies.

- `extension/manifest.json`: Manifest V3, a service worker, the `tabs` permission.
- `extension/urls.mjs`: the rules, as pure functions.
- `extension/sw.js`: the service worker; applies the rules to `chrome.tabs` events.
- `test/urls.test.mjs`: tests of the rules. Run `node --test`.
- `harness/`: runs the extension in a throwaway Chrome profile on macOS, over the DevTools pipe.
  `node harness/verify.mjs` checks what the extension does (links from outside, clicks within
  Chrome, redirects, a second window, GitHub links, files); `node harness/probe.mjs` prints what
  the table above is built from, for your Chrome version. Each opens a Chrome window for about a
  minute; `verify.mjs` loads a few public GitHub pages.
- `package.sh`: writes `dist/tab-dedupe-<version>.zip` for the Chrome Web Store.
- `STORE.md`: the texts of the store listing.
- `site/`: the web page. A push to `main` that changes it publishes it, through
  `.github/workflows/pages.yml`. To preview, open `site/index.html` in a browser.

To add an exception, add the host to `EXCEPTIONS` in `extension/urls.mjs`; a host covers its
subdomains. A link wrapper that redirects to the real page goes in `REDIRECTORS`.

## License

[MIT](LICENSE)
