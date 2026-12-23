# Privacy

Tab Dedupe collects no data.

- **What it reads:** the URLs of your open tabs, through the `tabs` permission, to find the tab
  that already shows a page you open. The browser describes this permission as "Read your browsing
  history".
- **What it keeps:** your settings, on your machine: the rules, the sites to leave alone and the
  link wrappers you enter on the settings page. No address of a tab is stored. Two things live in
  memory for a short time: the ids of new tabs it is watching, for at most 15 seconds, and the
  last link whose tab it closed, for 30 seconds, so that you can open it in its own tab.
- **What it sends:** nothing. It makes no network request, has no host permissions, injects no
  script into pages and has no analytics.
- **Who gets data:** no one. There is nothing to sell, share or transfer.

The whole extension is the files in [`extension/`](extension/), about 700 lines with the settings
page.

Questions: open an issue at https://github.com/reinsch82/tab-dedupe/issues.
