// Logs what chrome.tabs.onCreated and onUpdated report for each way of opening a tab, with a
// logging-only extension (probe-ext) in a throwaway Chrome profile: node harness/probe.mjs
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { launch, serve, sleep } from './cdp.mjs';
const S = mkdtempSync(join(tmpdir(), 'tab-dedupe-'));
const srv = await serve(u => u.pathname === '/links' ? `<title>links</title>
<a id=plain href="/a" style="display:block;height:40px">plain</a>
<a id=blank href="/b" target=_blank style="display:block;height:40px">blank</a>
<a id=noop href="/c" target=_blank rel="noopener noreferrer" style="display:block;height:40px">noopener</a>
<button id=wo onclick="window.open('/d')" style="display:block;height:40px">window.open</button>` : null);
const B = `http://127.0.0.1:${srv.port}`;
const c = launch(`${S}/profile-probe`);
try {
  const { id: extId } = await c.send('Extensions.loadUnpacked', { path: join(import.meta.dirname, 'probe-ext') });
  console.log('extension loaded', extId);
  const sw = await c.worker(extId);
  const mark = async label => { await sleep(1500); const log = await c.evalIn(sw, 'JSON.stringify(LOG.splice(0))'); console.log(`\n## ${label}`); for (const e of JSON.parse(log)) console.log(JSON.stringify(e)); };
  await mark('startup');
  const { targetId } = await c.send('Target.createTarget', { url: `${B}/links` });
  const page = await c.attach(targetId);
  await mark('CDP createTarget (setup, not a case)');
  c.external(`${B}/ext1`); await mark('1 outside open (a second run of the binary with a URL)');
  c.external(`${B}/redir?to=${encodeURIComponent(B + '/ext2')}`); await mark('1b external open of a 302 redirect');
  const click = async (y, modifiers = 0) => { for (const type of ['mousePressed', 'mouseReleased']) await c.send('Input.dispatchMouseEvent', { type, x: 30, y, button: 'left', clickCount: 1, modifiers }, page); };
  await c.send('Target.activateTarget', { targetId });
  await click(28, 4); await mark('2 Cmd-click on a plain link');
  await c.send('Target.activateTarget', { targetId });
  await click(68); await mark('3a target=_blank');
  await c.send('Target.activateTarget', { targetId });
  await click(108); await mark('3b target=_blank rel=noopener');
  await c.send('Target.activateTarget', { targetId });
  await click(148); await mark('4 window.open');
  await c.send('Target.activateTarget', { targetId });
  await click(28, 12); await mark('2b Cmd-Shift-click on a plain link');
  await c.send('Target.activateTarget', { targetId });
  for (const type of ['mousePressed', 'mouseReleased']) await c.send('Input.dispatchMouseEvent', { type, x: 30, y: 28, button: 'middle', clickCount: 1 }, page);
  await mark('2c middle-click on a plain link');
  c.external(`${B}/dup`); c.external(`${B}/dup`); await mark('1c two outside opens of one URL at once');
  await c.evalIn(sw, `chrome.tabs.create({}).then(t => new Promise(r => setTimeout(r, 500)).then(() => chrome.tabs.update(t.id, {url: '${B}/typed'}))).then(() => 1)`);
  await mark('5 new tab page, then a URL (tabs.create without url, then update; stands in for Cmd-T)');
  await c.evalIn(sw, `chrome.tabs.query({url: '${B}/ext1'}).then(([t]) => chrome.tabs.duplicate(t.id)).then(() => 1)`);
  await mark('8 duplicate tab (tabs.duplicate)');
  await c.evalIn(sw, `chrome.tabs.query({url: '${B}/ext2'}).then(([t]) => chrome.tabs.remove(t.id)).then(() => new Promise(r => setTimeout(r, 500))).then(() => chrome.sessions.restore()).then(() => 1)`);
  await mark('7 reopen closed tab (sessions.restore)');
  await c.evalIn(sw, `chrome.tabs.create({url: '${B}/api'}).then(() => 1)`);
  await mark('x tabs.create with a URL (another extension opening a tab)');
} finally {
  await c.send('Browser.close').catch(() => {});
  await sleep(1500); c.child.kill(); srv.close();
  rmSync(S, { recursive: true, force: true });
}
