# Chrome Web Store listing

The listing is at https://chromewebstore.google.com/detail/tab-dedupe/bnnidndgpgiciakmdcfgefinljbjpigb.

The texts to paste into the developer dashboard. Upload the zip that `./package.sh` writes.

## Store listing

- **Name:** Tab Dedupe
- **Summary** (132 characters at most): Opens a link from another app in the tab that already
  shows the page, instead of a duplicate tab.
- **Category:** Workflow & Planning (or Tools)
- **Language:** English

**Description:**

> Click a link in Slack, your mail or a terminal, and the browser opens a new tab, even when the
> page is already open. Tab Dedupe brings the open tab to the front and closes the new one.
>
> - A GitHub pull request or issue counts as one page, whatever sub-page, query or comment the
>   link points at. A link to a comment takes the open tab to that comment.
> - Other pages are the same when their addresses match up to the "#" part.
> - Links you open inside the browser (Cmd-click, Ctrl-click, middle-click) always get their own
>   tab, so you can still open a second copy on purpose.
> - Google Docs and Google Meet are left alone.
> - On the settings page you can add rules of your own, for GitLab, Jira or any other site, as a
>   simple pattern or a regular expression, and list sites to leave alone.
> - The toolbar button lets the next link open its own tab, or opens the last link in its own tab.
>
> No account, no data collection. The extension makes no network request. The one thing it stores
> is your settings, on your machine. It is open source: https://github.com/reinsch82/tab-dedupe

## Graphics

- **Icon:** `extension/icons/128.png`.
- **Screenshot** (1280×800 or 640×400, at least one): a browser window with one pull request tab,
  next to a chat app with a link to it. It is a picture of the page `store/screenshot.html`.
  To make it again, edit the page and run `./store/screenshot.sh`, which needs Google Chrome and
  writes `dist/tab-dedupe-screenshot-1280x800.png` and the web page's copy, `site/screenshot.png`.
  For another Chromium browser, set `CHROME` to its binary.

## Privacy practices

- **Single purpose:** Avoid duplicate tabs: when a link is opened from another app and a tab
  already shows that page, switch to that tab and close the new one.
- **Justification for `tabs`:** The extension compares the URL of a newly opened tab with the URLs
  of the open tabs to find one that shows the same page, then activates that tab and closes the
  new one. Reading tab URLs needs the `tabs` permission. The URLs are compared in memory and are
  neither stored nor sent anywhere.
- **Storage:** The settings are kept in the profile's IndexedDB, which needs no permission.
- **Remote code:** No. All code is in the package.
- **Data usage:** The extension collects no user data. Tick none of the data categories, and
  certify all three statements (no sale, no use beyond the single purpose, no use for
  creditworthiness).
- **Privacy policy URL:** https://github.com/reinsch82/tab-dedupe/blob/main/PRIVACY.md

## Distribution

- **Visibility:** Public.
- **Regions:** all.

## For an administrator who allowlists it

- Extension ID: `bnnidndgpgiciakmdcfgefinljbjpigb`, the same for every version.
- Permissions: `tabs` only. `ExtensionSettings` can pin that with `blocked_permissions`, so an
  update that asked for more would be disabled.
- Source of each version: the tag `v<version>` in this repository.
