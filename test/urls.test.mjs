import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { findExisting, isRedirector, navigation, openedFromOutside, pageKey, reloads, samePage } from '../extension/urls.mjs';

const PR = 'https://github.com/gradle/gradle/pull/40270';

describe('samePage: GitHub PRs and issues', () => {
  for (const variant of ['/files', '/changes', '/commits', '/commits/0123abc', '/checks', '/',
    '?diff=split&w=1', '/files?w=1#diff-abc', '#issuecomment-123', '#discussion_r456', '/files/']) {
    it(`a PR and ${variant}`, () => assert.ok(samePage(PR, PR + variant)));
  }
  it('two sub-pages of a PR', () => assert.ok(samePage(`${PR}/files`, `${PR}/checks#step:3`)));
  it('an issue and its comment', () =>
    assert.ok(samePage('https://github.com/gradle/gradle/issues/12', 'https://github.com/gradle/gradle/issues/12#issuecomment-9')));
  it('the /issues/N address of a PR (GitHub redirects it)', () =>
    assert.ok(samePage(PR, 'https://github.com/gradle/gradle/issues/40270')));
  it('owner and repo in another case', () => assert.ok(samePage(PR, 'https://github.com/Gradle/GRADLE/pull/40270')));
  it('another number', () => assert.ok(!samePage(PR, 'https://github.com/gradle/gradle/pull/40271')));
  it('a number that starts the same', () => assert.ok(!samePage(PR, 'https://github.com/gradle/gradle/pull/4027')));
  it('another repo with the same number', () => assert.ok(!samePage(PR, 'https://github.com/gradle/gradle-profiler/pull/40270')));
  it('another owner with the same number', () => assert.ok(!samePage(PR, 'https://github.com/someone/gradle/pull/40270')));
  it('the list of PRs', () => assert.ok(!samePage(PR, 'https://github.com/gradle/gradle/pulls')));
  it('a PR-shaped path on another host', () => assert.ok(!samePage(PR, 'https://example.com/gradle/gradle/pull/4027')));
});

describe('samePage: other URLs', () => {
  it('equal', () => assert.ok(samePage('https://example.com/a?b=1', 'https://example.com/a?b=1')));
  it('equal without the fragment', () => assert.ok(samePage('https://example.com/a#x', 'https://example.com/a#y')));
  it('another query', () => assert.ok(!samePage('https://example.com/a?b=1', 'https://example.com/a?b=2')));
  it('a trailing slash is another page', () => assert.ok(!samePage('https://example.com/a', 'https://example.com/a/')));
  it('the root with and without slash', () => assert.ok(samePage('https://example.com', 'https://example.com/')));
  it('http and https', () => assert.ok(!samePage('http://example.com/a', 'https://example.com/a')));
  it('other GitHub pages by their whole URL', () => {
    assert.ok(samePage('https://github.com/gradle/gradle/actions/runs/5', 'https://github.com/gradle/gradle/actions/runs/5#summary'));
    assert.ok(!samePage('https://github.com/gradle/gradle/tree/master', 'https://github.com/gradle/gradle/tree/release'));
  });
});

describe('pageKey: URLs to leave alone', () => {
  for (const url of ['https://docs.google.com/document/d/abc/edit', 'https://meet.google.com/abc-defg-hij',
    'chrome://extensions/', 'chrome://newtab/', 'about:blank', 'file:///Users/me/job.log', 'file:///Users/me/briefs/',
    'chrome-extension://abc/page.html', 'view-source:https://example.com/', 'https://slack-redir.net/link?url=x', '', undefined, 'not a url']) {
    it(String(url), () => {
      assert.equal(pageKey(url), null);
      assert.ok(!samePage(url, url));
    });
  }
  it('a host that only ends like an exception', () => assert.notEqual(pageKey('https://notdocs.google.com/x'), null));
  it('another Google site', () => assert.notEqual(pageKey('https://mail.google.com/mail/u/0/'), null));
});

describe('isRedirector', () => {
  it('the Slack link wrapper', () => assert.ok(isRedirector('https://slack-redir.net/link?url=https%3A%2F%2Fgithub.com')));
  it('a page', () => assert.ok(!isRedirector(PR)));
  it('no URL', () => assert.ok(!isRedirector(undefined)));
});

describe('navigation', () => {
  it('the same URL: keep', () => assert.equal(navigation(PR, PR), null));
  it('a comment: go there', () => assert.equal(navigation(PR, `${PR}#issuecomment-1`), `${PR}#issuecomment-1`));
  it('a review comment from the files page', () => assert.equal(navigation(`${PR}/files`, `${PR}#discussion_r2`), `${PR}#discussion_r2`));
  it('a sub-page', () => assert.equal(navigation(PR, `${PR}/files`), `${PR}/files`));
  it('a bare PR link keeps the sub-page', () => assert.equal(navigation(`${PR}/files#diff-abc`, PR), null));
  it('a bare PR link with a trailing slash', () => assert.equal(navigation(`${PR}/files`, `${PR}/`), null));
  it('a bare /issues/N link to an open PR', () => assert.equal(navigation(PR, 'https://github.com/gradle/gradle/issues/40270'), null));
  it('a PR link with a query', () => assert.equal(navigation(`${PR}/files`, `${PR}?notification_referrer_id=1`), `${PR}?notification_referrer_id=1`));
  it('no fragment where the tab has one: keep, a reload would follow', () =>
    assert.equal(navigation('https://example.com/a#x', 'https://example.com/a'), null));
  it('another fragment', () => assert.equal(navigation('https://example.com/a#x', 'https://example.com/a#y'), 'https://example.com/a#y'));
});

describe('HTML files', () => {
  const REPORT = 'file:///Users/me/reports/2026-12-22.html';
  it('the same file', () => assert.ok(samePage(REPORT, REPORT)));
  it('with a fragment or a query', () => assert.ok(samePage(REPORT, `${REPORT}?x=1#findings`)));
  it('an encoded and a plain space', () => assert.ok(samePage('file:///Users/me/a b.html', 'file:///Users/me/a%20b.HTML'.replace('HTML', 'html'))));
  it('another file', () => assert.ok(!samePage(REPORT, 'file:///Users/me/reports/2026-12-21.html')));
  it('.htm', () => assert.notEqual(pageKey('file:///Users/me/x.htm'), null));
  it('the open tab loads the file again', () => assert.ok(reloads(REPORT, REPORT)));
  it('also when the link has a fragment', () => {
    assert.ok(reloads(REPORT, `${REPORT}#findings`));
    assert.equal(navigation(REPORT, `${REPORT}#findings`), `${REPORT}#findings`);
  });
  it('a link with another query loads that URL, which is a fresh load', () => {
    assert.ok(!reloads(REPORT, `${REPORT}?x=1`));
    assert.equal(navigation(REPORT, `${REPORT}?x=1`), `${REPORT}?x=1`);
  });
  it('a web page is never loaded again', () => assert.ok(!reloads(PR, PR)));
});

describe('openedFromOutside', () => {
  // The shapes Chrome 159 gave chrome.tabs.onCreated (see README.md, "How it tells").
  const tab = over => ({ id: 2, active: true, url: '', pendingUrl: PR, openerTabId: 1, ...over });
  it('a link from another app', () => assert.ok(openedFromOutside(tab())));
  it('without an opener', () => assert.ok(openedFromOutside(tab({ openerTabId: undefined }))));
  it('Cmd-click and middle-click: a background tab', () => assert.ok(!openedFromOutside(tab({ active: false }))));
  it('target=_blank and window.open: no pending URL', () => assert.ok(!openedFromOutside(tab({ pendingUrl: undefined }))));
  it('a duplicated or reopened tab: the URL is set', () => assert.ok(!openedFromOutside(tab({ url: PR }))));
  it('Cmd-T', () => assert.ok(!openedFromOutside(tab({ pendingUrl: 'chrome://newtab/', openerTabId: undefined }))));
  it('an HTML file', () => assert.ok(openedFromOutside(tab({ pendingUrl: 'file:///Users/me/report.html' }))));
  it('another file', () => assert.ok(!openedFromOutside(tab({ pendingUrl: 'file:///Users/me/job.log' }))));
});

describe('findExisting', () => {
  const newTab = { id: 10, pendingUrl: PR, url: '' };
  it('no other tab', () => assert.equal(findExisting([newTab], newTab, PR), null));
  it('a tab on a sub-page', () =>
    assert.equal(findExisting([{ id: 3, url: `${PR}/files` }, { id: 4, url: 'https://example.com/' }, newTab], newTab, PR).id, 3));
  it('a tab that is still loading', () =>
    assert.equal(findExisting([{ id: 3, url: '', pendingUrl: `${PR}/files` }, newTab], newTab, PR).id, 3));
  it('the exact URL first, then the one used last', () => {
    const tabs = [{ id: 3, url: `${PR}/files`, lastAccessed: 9 }, { id: 4, url: PR, lastAccessed: 1 }, { id: 5, url: `${PR}/checks`, lastAccessed: 5 }, newTab];
    assert.equal(findExisting(tabs, newTab, PR).id, 4);
    assert.equal(findExisting(tabs, newTab, `${PR}#issuecomment-1`).id, 3);
  });
  it('an incognito tab', () => assert.equal(findExisting([{ id: 3, url: PR, incognito: true }, newTab], newTab, PR), null));
  it('an exception', () => {
    const doc = 'https://docs.google.com/document/d/abc/edit';
    assert.equal(findExisting([{ id: 3, url: doc }, newTab], newTab, doc), null);
  });
  it('of two new tabs of one page the older stays', () => {
    const a = { id: 10, pendingUrl: PR, url: '' };
    const b = { id: 11, pendingUrl: PR, url: '' };
    const watched = new Set([10, 11]);
    assert.equal(findExisting([a, b], a, PR, watched), null);
    assert.equal(findExisting([a, b], b, PR, watched).id, 10);
  });
});
