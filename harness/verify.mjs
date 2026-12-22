// Runs the extension in a throwaway Chrome profile and checks what it does: node harness/verify.mjs
// Opens a Chrome window for about a minute and loads a few public GitHub pages.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { launch, serve, sleep } from './cdp.mjs';
const S = mkdtempSync(join(tmpdir(), 'tab-dedupe-'));
const EXT = join(import.meta.dirname, '../extension');
const srv = await serve(u => u.pathname === '/links' ? `<title>links</title>
<a href="/x" style="display:block;height:40px">plain</a>
<a href="/x" target=_blank rel=noopener style="display:block;height:40px">blank</a>` : null);
const B = `http://127.0.0.1:${srv.port}`;
writeFileSync(`${S}/report.html`, '<title>report</title>report');
const c = launch(`${S}/profile-verify`);
let fails = 0;
try {
  const { id: extId } = await c.send('Extensions.loadUnpacked', { path: EXT });
  const sw = await c.worker(extId);
  const tabs = async () => JSON.parse(await c.evalIn(sw, 'chrome.tabs.query({}).then(ts => JSON.stringify(ts.map(t => ({id: t.id, url: t.url, title: t.title, active: t.active, win: t.windowId}))))'));
  const focusedWin = () => c.evalIn(sw, 'chrome.windows.getLastFocused().then(w => w.id)');
  const count = (ts, f) => ts.filter(t => typeof f === 'string' ? t.url === f : f(t.url)).length;
  const check = (label, ok, detail = '') => { if (!ok) fails++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${ok ? '' : ' ' + JSON.stringify(detail)}`); };
  const open = async url => { const r = await c.send('Target.createTarget', { url }); await sleep(1200); return r.targetId; };
  const ext = async (url, wait = 2000) => { c.external(url); await sleep(wait); };

  const links = await open(`${B}/links`);
  const page = await c.attach(links);
  await open(`${B}/x`);
  await open(`${B}/other`);
  let t;

  await ext(`${B}/x`); t = await tabs();
  check('outside open of an open page: new tab closed, old tab active', count(t, `${B}/x`) === 1 && t.find(x => x.url === `${B}/x`).active, t);

  await open(`${B}/other2`);
  await ext(`${B}/x#part`); t = await tabs();
  check('outside open with a fragment: old tab moves to the fragment', count(t, u => u.startsWith(`${B}/x`)) === 1 && t.find(x => x.url === `${B}/x#part`)?.active, t);

  await ext(`${B}/x`); t = await tabs();
  check('outside open without fragment: old tab keeps its fragment', count(t, u => u.startsWith(`${B}/x`)) === 1 && t.find(x => x.url === `${B}/x#part`)?.active, t);

  await ext(`${B}/redir?to=${encodeURIComponent(B + '/x')}`); t = await tabs();
  check('outside open of a redirect to an open page: new tab closed', count(t, u => u.startsWith(`${B}/x`)) === 1 && !t.some(x => x.url.includes('/redir')), t);

  await ext(`${B}/fresh`); t = await tabs();
  check('outside open of a page that is not open: the tab stays', count(t, `${B}/fresh`) === 1 && t.find(x => x.url === `${B}/fresh`).active, t);

  c.external(`${B}/twice`); c.external(`${B}/twice`); await sleep(2500); t = await tabs();
  check('two outside opens of one new page at once: one tab stays', count(t, `${B}/twice`) === 1, t);

  const click = async (y, modifiers = 0) => { await c.send('Target.activateTarget', { targetId: links }); await sleep(300); for (const type of ['mousePressed', 'mouseReleased']) await c.send('Input.dispatchMouseEvent', { type, x: 30, y, button: 'left', clickCount: 1, modifiers }, page); await sleep(1500); };
  await click(28, 4); t = await tabs();
  check('Cmd-click on a link to an open page: second copy stays', count(t, u => u.startsWith(`${B}/x`)) === 2, t);
  await click(68); t = await tabs();
  check('target=_blank link to an open page: third copy stays', count(t, u => u.startsWith(`${B}/x`)) === 3, t);

  // another window
  await c.evalIn(sw, `chrome.windows.create({url: '${B}/inwin2', focused: true}).then(() => 1)`); await sleep(1500);
  const win2 = await focusedWin();
  await c.send('Target.activateTarget', { targetId: links }); await sleep(800);
  const win1 = await focusedWin();
  await ext(`${B}/inwin2`); t = await tabs();
  check('page open in another window: that window gets focus, no new tab', win1 !== win2 && await focusedWin() === win2 && count(t, `${B}/inwin2`) === 1, { win1, win2, now: await focusedWin(), t });

  // an HTML file: one tab, loaded again; another file type is left alone
  const REPORT = `file://${S}/report.html`;
  await ext(REPORT); await open(`${B}/other6`);
  writeFileSync(`${S}/report.html`, '<title>report v2</title>report');
  await ext(REPORT); t = await tabs();
  check('HTML file opened twice from outside: one tab, active, loaded again', count(t, REPORT) === 1 && t.find(x => x.url === REPORT).active && t.find(x => x.url === REPORT).title === 'report v2', t.filter(x => x.url.startsWith('file:')));
  await open(`${B}/other7`);
  writeFileSync(`${S}/report.html`, '<title>report v3</title>report');
  await ext(`${REPORT}#part`); t = await tabs();
  check('HTML file with a fragment: the open tab loads it again and moves to the fragment', count(t, u => u.startsWith(REPORT)) === 1 && t.find(x => x.url === `${REPORT}#part`)?.active && t.find(x => x.url === `${REPORT}#part`).title === 'report v3', t.filter(x => x.url.startsWith('file:')));
  writeFileSync(`${S}/job.log`, 'log');
  await ext(`file://${S}/job.log`); await ext(`file://${S}/job.log`); t = await tabs();
  check('a file that is not HTML, opened twice from outside: both stay', count(t, `file://${S}/job.log`) === 2, t.filter(x => x.url.startsWith('file:')));

  // GitHub, real pages
  const PR = 'https://github.com/gradle/gradle/pull/1';
  await open(`${PR}/files`); await sleep(2500);
  t = await tabs(); const prUrl = t.find(x => /\/gradle\/gradle\/pull\/1(\/|$)/.test(x.url))?.url;
  console.log('    the PR tab shows', prUrl);
  await open(`${B}/other3`);
  await ext(PR, 3000); t = await tabs();
  const isPr = u => /github\.com\/gradle\/gradle\/(pull|issues)\/1([/?#]|$)/.test(u);
  check('bare PR link while the files page is open: one tab, active, still on its sub-page', count(t, isPr) === 1 && t.find(x => isPr(x.url)).active && t.find(x => isPr(x.url)).url === prUrl, t.filter(x => isPr(x.url)));
  await open(`${B}/other4`);
  await ext(`${PR}#issue-1`, 4000); t = await tabs();
  check('PR link to a fragment: the open tab loads it', count(t, isPr) === 1 && t.find(x => isPr(x.url)).active && t.find(x => isPr(x.url)).url === `${PR}#issue-1`, t.filter(x => isPr(x.url)));
  await open(`${B}/other5`);
  await ext('https://github.com/gradle/gradle/issues/1', 4000); t = await tabs();
  check('/issues/1 link to the open PR: one tab', count(t, isPr) === 1 && t.find(x => isPr(x.url)).active, t.filter(x => isPr(x.url)));
  await ext('https://github.com/gradle/gradle/pull/2', 4000); t = await tabs();
  check('another PR: its own tab', count(t, u => /pull\/2/.test(u)) === 1 && count(t, isPr) === 1, t.filter(x => /github/.test(x.url)));
  console.log(`\n${t.length} tabs at the end; ${fails} failed`);
} finally {
  await c.send('Browser.close').catch(() => {});
  await sleep(2000); c.child.kill(); srv.close();
  rmSync(S, { recursive: true, force: true });
}
process.exit(fails ? 1 : 0);
