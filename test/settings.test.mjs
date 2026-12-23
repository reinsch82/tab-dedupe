import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DEFAULTS, MAX_ENTRIES, MAX_PATTERN, clean, compile, explain, findExisting, isRedirector, navigation, pageKey, ruleRegExp, samePage } from '../extension/urls.mjs';

const rule = (pattern, over = {}) => ({ name: 'r', pattern, regex: false, ignoreCase: false, onMatch: 'load', enabled: true, ...over });
const cfg = (rules, over = {}) => compile({ rules, exceptions: [], wrappers: [], ...over });
const J = 'https://jira.example.com/browse/ABC-12';

describe('plain patterns', () => {
  const c = cfg([rule('jira.example.com/browse/*')]);
  it('the page and a query', () => assert.ok(samePage(J, `${J}?focusedCommentId=5`, c)));
  it('the page and a sub-page', () => assert.ok(samePage(J, `${J}/history#x`, c)));
  it('another issue', () => assert.ok(!samePage(J, 'https://jira.example.com/browse/ABC-13', c)));
  it('an issue whose key starts the same', () => assert.ok(!samePage(J, 'https://jira.example.com/browse/ABC-123', c)));
  it('http and https are one page under a rule', () => assert.ok(samePage(J, J.replace('https', 'http'), c)));
  it('another host', () => assert.ok(!samePage(J, 'https://jira.other.com/browse/ABC-12', c)));
  it('a host that only ends like the pattern', () =>
    assert.ok(!samePage('https://xjira.example.com/browse/A-1', 'https://xjira.example.com/browse/A-1?x', c)));
  it('a page the pattern does not reach keeps the default rule', () => {
    assert.ok(!samePage('https://jira.example.com/projects?a=1', 'https://jira.example.com/projects?a=2', c));
    assert.ok(samePage('https://jira.example.com/projects#a', 'https://jira.example.com/projects#b', c));
  });
  it('a pattern that ends in text stops at the end of the segment', () => {
    const p = cfg([rule('example.com/board/7')]);
    assert.ok(samePage('https://example.com/board/7', 'https://example.com/board/7/cards?x=1', p));
    assert.ok(!samePage('https://example.com/board/7', 'https://example.com/board/70', p));
    assert.notEqual(pageKey('https://example.com/board/7', p), pageKey('https://example.com/board/70', p));
  });
  it('the pattern may carry the scheme and a trailing slash', () =>
    assert.ok(samePage(J, `${J}?x`, cfg([rule('https://jira.example.com/browse/*/')]))));
  it('the pattern matches in any case, the page name keeps its case', () => {
    const p = cfg([rule('Jira.Example.com/Browse/*')]);
    assert.ok(samePage(J, `${J}?x`, p));
    assert.ok(!samePage(J, 'https://jira.example.com/browse/abc-12', p));
  });
  it('ignore case', () =>
    assert.ok(samePage(J, 'https://jira.example.com/browse/abc-12', cfg([rule('jira.example.com/browse/*', { ignoreCase: true })]))));
  it('* stops at a slash, ** crosses it', () => {
    const one = cfg([rule('gitlab.example.com/*/-/merge_requests/*')]);
    const many = cfg([rule('gitlab.example.com/**/-/merge_requests/*')]);
    const mr = 'https://gitlab.example.com/group/sub/project/-/merge_requests/5';
    assert.ok(!samePage(mr, `${mr}/diffs`, one));
    assert.ok(samePage(mr, `${mr}/diffs`, many));
    assert.ok(!samePage(mr, mr.replace('/5', '/6'), many));
    assert.ok(!samePage(mr, mr.replace('sub/project', 'sub/other'), many));
  });
  it('a host alone makes the site one page', () =>
    assert.ok(samePage('https://mail.example.com/inbox', 'https://mail.example.com/sent?x=1', cfg([rule('mail.example.com')]))));
  it('a port', () =>
    assert.ok(samePage('http://localhost:8080/app/1', 'http://localhost:8080/app/1/x', cfg([rule('localhost:8080/app/*')]))));
  it('characters with a meaning in regular expressions are plain text', () => {
    const p = cfg([rule('example.com/a+b/(x)/*')]);
    assert.ok(samePage('https://example.com/a+b/(x)/1', 'https://example.com/a+b/(x)/1/y', p));
    assert.ok(!samePage('https://example.com/aab/x/1', 'https://example.com/aab/x/1/y', p));
  });
  it('an HTML file is never under a rule', () =>
    assert.ok(samePage('file:///a/b.html', 'file:///a/b.html?x', cfg([rule('**')]))));
});

describe('regular expressions', () => {
  it('capture groups name the page', () => {
    const c = cfg([rule('^video\\.example\\.com/watch\\?(?:.*&)?v=([^&]+)', { regex: true })]);
    assert.ok(samePage('https://video.example.com/watch?v=abc&t=10', 'https://video.example.com/watch?list=1&v=abc', c));
    assert.ok(!samePage('https://video.example.com/watch?v=abc', 'https://video.example.com/watch?v=abd', c));
  });
  it('without groups the whole match names the page', () => {
    const c = cfg([rule('^example\\.com/t/\\d+', { regex: true })]);
    assert.ok(samePage('https://example.com/t/5', 'https://example.com/t/5/replies', c));
    assert.ok(!samePage('https://example.com/t/5', 'https://example.com/t/6', c));
  });
  it('case counts unless told to ignore it', () => {
    const p = '^example\\.com/doc/([a-z]+)';
    assert.ok(!samePage('https://example.com/doc/ab', 'https://example.com/DOC/ab', cfg([rule(p, { regex: true })])));
    assert.ok(samePage('https://example.com/doc/ab', 'https://example.com/DOC/AB', cfg([rule(p, { regex: true, ignoreCase: true })])));
  });
  it('an expression that matches nothing of the address is no match', () =>
    assert.ok(!samePage('https://example.com/a', 'https://example.com/b', cfg([rule('x*', { regex: true })]))));
  it('a broken expression is reported and left out', () => {
    assert.equal(typeof ruleRegExp(rule('(', { regex: true })), 'string');
    assert.equal(compile({ rules: [rule('(', { regex: true })] }).rules.length, 0);
  });
  it('an empty or overlong pattern is reported', () => {
    assert.equal(typeof ruleRegExp(rule('  ')), 'string');
    assert.equal(typeof ruleRegExp(rule('a'.repeat(MAX_PATTERN + 1))), 'string');
    assert.ok(ruleRegExp(rule('a'.repeat(MAX_PATTERN))) instanceof RegExp);
  });
});

describe('several rules', () => {
  it('the first match wins', () => {
    const c = cfg([rule('example.com/a/*'), rule('example.com')]);
    assert.ok(!samePage('https://example.com/a/1', 'https://example.com/a/2', c));
    assert.ok(samePage('https://example.com/b/1', 'https://example.com/c', c));
    assert.ok(!samePage('https://example.com/a/1', 'https://example.com/b/1', c));
  });
  it('a rule that is switched off does nothing', () =>
    assert.ok(!samePage(J, `${J}?x`, cfg([rule('jira.example.com/browse/*', { enabled: false })]))));
  it('two rules never share a page name', () => {
    const c = cfg([rule('^a\\.example\\.com/(\\d+)', { regex: true }), rule('^b\\.example\\.com/(\\d+)', { regex: true })]);
    assert.ok(!samePage('https://a.example.com/1', 'https://b.example.com/1', c));
  });
});

describe('what the open tab does', () => {
  const load = cfg([rule('jira.example.com/browse/*')]);
  const focus = cfg([rule('jira.example.com/browse/*', { onMatch: 'focus' })]);
  it('a bare link keeps the sub-page', () => assert.equal(navigation(`${J}/history`, J, load), null));
  it('a bare link with a trailing slash', () => assert.equal(navigation(`${J}/history`, `${J}/`, load), null));
  it('a link to a sub-page is loaded', () => assert.equal(navigation(J, `${J}/history`, load), `${J}/history`));
  it('a link with a query is loaded', () => assert.equal(navigation(J, `${J}?focusedCommentId=5`, load), `${J}?focusedCommentId=5`));
  it('a link with a fragment is loaded', () => assert.equal(navigation(`${J}/history`, `${J}#c5`, load), `${J}#c5`));
  it('focus only: a sub-page', () => assert.equal(navigation(J, `${J}/history`, focus), null));
  it('focus only: a fragment', () => assert.equal(navigation(J, `${J}#c5`, focus), null));
  it('focus only leaves other pages as they were', () =>
    assert.equal(navigation('https://example.com/a', 'https://example.com/a#x', focus), 'https://example.com/a#x'));
  it('GitHub with focus only', () => {
    const c = compile({ ...DEFAULTS, rules: DEFAULTS.rules.map(r => ({ ...r, onMatch: 'focus' })) });
    assert.equal(navigation('https://github.com/o/r/pull/1', 'https://github.com/o/r/pull/1/files', c), null);
  });
  it('findExisting follows the settings', () => {
    const newTab = { id: 10, pendingUrl: `${J}?x=1`, url: '' };
    assert.equal(findExisting([{ id: 3, url: `${J}/history` }, newTab], newTab, `${J}?x=1`, new Set(), load).id, 3);
    assert.equal(findExisting([{ id: 3, url: `${J}/history` }, newTab], newTab, `${J}?x=1`), null);
  });
});

describe('exceptions and wrappers', () => {
  it('no exceptions: Google Docs is a page like any other', () =>
    assert.notEqual(pageKey('https://docs.google.com/document/d/abc/edit', cfg([])), null));
  it('a host covers its subdomains', () => {
    const c = cfg([], { exceptions: ['example.com'] });
    assert.equal(pageKey('https://www.example.com/a', c), null);
    assert.equal(pageKey('https://example.com/a', c), null);
    assert.notEqual(pageKey('https://notexample.com/a', c), null);
  });
  it('an entry with a path', () => {
    const c = cfg([], { exceptions: ['example.com/live/*'] });
    assert.equal(pageKey('https://example.com/live/5?x', c), null);
    assert.notEqual(pageKey('https://example.com/other', c), null);
    assert.notEqual(pageKey('https://example.com/live', c), null);
  });
  it('an exception beats a rule', () =>
    assert.equal(pageKey(J, cfg([rule('jira.example.com/browse/*')], { exceptions: ['jira.example.com'] })), null));
  it('a wrapper of your own', () => {
    const c = cfg([], { wrappers: ['safelinks.example.com'] });
    assert.ok(isRedirector('https://eu.safelinks.example.com/?url=x', c));
    assert.equal(pageKey('https://eu.safelinks.example.com/?url=x', c), null);
    assert.ok(!isRedirector('https://slack-redir.net/link?url=x', c));
  });
});

describe('clean', () => {
  it('nothing stored gives the defaults', () => {
    for (const raw of [undefined, null, 'x', 5, []]) assert.deepEqual(clean(raw), clean(DEFAULTS));
  });
  it('the defaults pass unchanged', () => assert.deepEqual(clean(DEFAULTS), JSON.parse(JSON.stringify(DEFAULTS))));
  it('cleaning twice changes nothing', () => {
    const once = clean({ rules: [{ pattern: ' a.com/* ', onMatch: 'x' }], exceptions: ['HTTPS://A.com/', 'a.com'], wrappers: 7 });
    assert.deepEqual(clean(once), once);
  });
  it('fields of the wrong type', () => {
    const s = clean({ rules: [{ name: 5, pattern: null, regex: 'yes', ignoreCase: 1, onMatch: 'explode', enabled: 0 }, null, 'x'], exceptions: 'a.com', wrappers: [null, 'b.com', 'c.com/path', 'b.com', 'has space'] });
    assert.deepEqual(s.rules, [{ name: '5', pattern: '', regex: false, ignoreCase: false, onMatch: 'load', enabled: true }]);
    assert.deepEqual(s.exceptions, DEFAULTS.exceptions);
    assert.deepEqual(s.wrappers, ['b.com']);
  });
  it('an empty list stays empty', () => {
    const s = clean({ rules: [], exceptions: [], wrappers: [] });
    assert.deepEqual([s.rules, s.exceptions, s.wrappers], [[], [], []]);
  });
  it('at most MAX_ENTRIES of each', () => {
    const many = Array.from({ length: MAX_ENTRIES + 5 }, (_, i) => `h${i}.example.com`);
    const s = clean({ rules: many.map(h => rule(h)), exceptions: many, wrappers: many });
    assert.deepEqual([s.rules.length, s.exceptions.length, s.wrappers.length], [MAX_ENTRIES, MAX_ENTRIES, MAX_ENTRIES]);
  });
  it('unknown fields are dropped', () => {
    const s = clean({ rules: [{ ...rule('a.com'), evil: 1 }], extra: 1 });
    assert.deepEqual(Object.keys(s), ['format', 'rules', 'exceptions', 'wrappers']);
    assert.ok(!('evil' in s.rules[0]));
  });
});

describe('the presets', () => {
  const all = compile({ ...DEFAULTS, rules: DEFAULTS.rules.map(r => ({ ...r, enabled: true })) });
  it('every preset compiles', () => assert.equal(all.rules.length, DEFAULTS.rules.length));
  it('only GitHub is switched on', () => assert.deepEqual(DEFAULTS.rules.filter(r => r.enabled).map(r => r.name), ['GitHub pull requests and issues']));
  it('GitLab merge requests', () => {
    const mr = 'https://gitlab.com/gitlab-org/gitlab/-/merge_requests/1';
    assert.ok(samePage(mr, `${mr}/diffs?commit_id=abc#note_1`, all));
    assert.ok(!samePage(mr, `${mr}0`, all));
    assert.ok(!samePage(mr, mr.replace('merge_requests', 'issues'), all));
    assert.ok(!samePage(mr, `${mr}/diffs`));
  });
  it('GitLab issues', () => {
    const issue = 'https://gitlab.com/group/sub/project/-/issues/7';
    assert.ok(samePage(issue, `${issue}#note_2`, all));
    assert.ok(!samePage(issue, issue.replace('sub/project', 'sub/other'), all));
  });
  it('Jira issues', () => {
    const issue = 'https://acme.atlassian.net/browse/ABC-1';
    assert.ok(samePage(issue, 'https://acme.atlassian.net/browse/abc-1?focusedCommentId=9', all));
    assert.ok(!samePage(issue, 'https://other.atlassian.net/browse/ABC-1', all));
    assert.ok(!samePage(issue, `${issue}?x=1`));
  });
});

describe('explain', () => {
  it('a rule', () => assert.deepEqual(
    (({ left, rule: r, key }) => [left, r.name, key])(explain('https://github.com/Gradle/gradle/pull/5/files')),
    [false, 'GitHub pull requests and issues', 'gradle gradle 5']));
  it('no rule', () => assert.deepEqual(explain('https://example.com/a#x'), { left: false, rule: null, key: 'https://example.com/a' }));
  it('left alone', () => assert.deepEqual(explain('chrome://newtab/'), { left: true, rule: null, key: null }));
});
