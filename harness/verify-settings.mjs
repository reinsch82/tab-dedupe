// Runs the extension in a throwaway Chrome profile and checks its settings and toolbar actions:
// node harness/verify-settings.mjs
// Opens a Chrome window for about a minute, twice: the second run reads what the first one saved.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { launch, serve, sleep } from './cdp.mjs';
const S = mkdtempSync(join(tmpdir(), 'tab-dedupe-'));
const EXT = join(import.meta.dirname, '../extension');
const srv = await serve(() => null);
const B = `http://127.0.0.1:${srv.port}`;
const HOST = `127.0.0.1:${srv.port}`;
let fails = 0;
const check = (label, ok, detail = '') => { if (!ok) fails++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${ok ? '' : ' ' + JSON.stringify(detail)}`); };

async function session(run) {
  const c = launch(`${S}/profile`);
  try {
    const { id: extId } = await c.send('Extensions.loadUnpacked', { path: EXT });
    const sw = await c.worker(extId);
    const { targetId } = await c.send('Target.createTarget', { url: `chrome-extension://${extId}/options.html` });
    await sleep(1500);
    const page = await c.attach(targetId);
    await run({
      c, page,
      tabs: async () => JSON.parse(await c.evalIn(sw, 'chrome.tabs.query({}).then(ts => JSON.stringify(ts.map(t => ({id: t.id, url: t.url, active: t.active}))))')),
      open: async url => { await c.send('Target.createTarget', { url }); await sleep(1200); },
      ext: async (url, wait = 2000) => { c.external(url); await sleep(wait); },
      // What the settings page and the popup do, from an extension page.
      save: settings => c.evalIn(page, `import('./store.mjs').then(m => m.save(${JSON.stringify(settings)})).then(() => chrome.runtime.sendMessage('settings-changed')).then(() => 1)`),
      stored: async () => JSON.parse(await c.evalIn(page, `import('./store.mjs').then(m => m.load()).then(s => JSON.stringify(s ?? null))`)),
      send: async message => JSON.parse(await c.evalIn(page, `chrome.runtime.sendMessage(${JSON.stringify(message)}).then(r => JSON.stringify(r))`)),
    });
  } finally {
    await c.send('Browser.close').catch(() => {});
    await sleep(2000); c.child.kill();
  }
}

const count = (ts, f) => ts.filter(t => typeof f === 'string' ? t.url === f : f(t.url)).length;
const rule = (pattern, over = {}) => ({ name: 'test', pattern, regex: false, ignoreCase: false, onMatch: 'load', enabled: true, ...over });
const SETTINGS = { format: 1, rules: [rule(`${HOST}/item/*`), rule(`^${HOST.replace(/\./g, '\\.')}/quiet/(\\d+)`, { regex: true, onMatch: 'focus' })], exceptions: [`${HOST}/free/*`], wrappers: [] };

try {
  check('the manifest asks for the tabs permission only', JSON.stringify(JSON.parse(readFileSync(join(EXT, 'manifest.json'), 'utf8')).permissions) === '["tabs"]');

  await session(async ({ page, c, tabs, open, ext, save, stored, send }) => {
    let t;
    check('a fresh install has nothing stored', await stored() === null);
    const shown = JSON.parse(await c.evalIn(page, `JSON.stringify({rules: document.querySelectorAll('.rule').length, exceptions: document.getElementById('exceptions').value})`));
    check('the settings page shows the defaults', shown.rules === 4 && shown.exceptions.includes('docs.google.com'), shown);

    await open(`${B}/item/5/files`); await open(`${B}/other`);
    await ext(`${B}/item/5?x=1`); t = await tabs();
    check('no rule yet: a link to another address of the item gets its own tab', count(t, u => u.startsWith(`${B}/item/5`)) === 2, t);

    await save(SETTINGS);
    check('the settings are stored', JSON.stringify(await stored()) === JSON.stringify(SETTINGS));
    await open(`${B}/item/6/files`); await open(`${B}/other`);
    await ext(`${B}/item/6`); t = await tabs();
    check('a plain rule: a bare link keeps the open tab on its sub-page', count(t, u => u.startsWith(`${B}/item/6`)) === 1 && t.find(x => x.url === `${B}/item/6/files`)?.active, t);
    await open(`${B}/other`);
    await ext(`${B}/item/6/checks?x=1`); t = await tabs();
    check('a plain rule: a link to a sub-page is loaded in the open tab', count(t, u => u.startsWith(`${B}/item/6`)) === 1 && t.find(x => x.url === `${B}/item/6/checks?x=1`)?.active, t);
    await ext(`${B}/item/60`); t = await tabs();
    check('a plain rule: an item whose number starts the same gets its own tab', count(t, `${B}/item/60`) === 1 && count(t, u => u.startsWith(`${B}/item/6/`)) === 1, t);

    await open(`${B}/quiet/3/draft`); await open(`${B}/other`);
    await ext(`${B}/quiet/3/comments?x=1`); t = await tabs();
    check('a regular expression with focus only: the open tab stays as it is', count(t, u => u.startsWith(`${B}/quiet/3`)) === 1 && t.find(x => x.url === `${B}/quiet/3/draft`)?.active, t);

    await open(`${B}/free/1`); await open(`${B}/other`);
    await ext(`${B}/free/1`); t = await tabs();
    check('an exception with a path: both tabs stay', count(t, `${B}/free/1`) === 2, t);

    await open(`${B}/a`); await open(`${B}/other`);
    let s = await send('let-next-through');
    check('let the next link through: switched on', s.letThrough === true, s);
    await ext(`${B}/a`); t = await tabs();
    check('let the next link through: the link gets its own tab', count(t, `${B}/a`) === 2, t);
    s = await send('status');
    check('let the next link through: off again after one link', s.letThrough === false, s);
    await ext(`${B}/a`); t = await tabs();
    check('the link after that is deduped', count(t, `${B}/a`) === 2, t);
    s = await send('let-next-through'); s = await send('let-next-through');
    check('let the next link through: a second click cancels', s.letThrough === false, s);

    await open(`${B}/b`); await open(`${B}/other`);
    await ext(`${B}/b`); t = await tabs();
    s = await send('status');
    check('after a dedupe the last link is known', count(t, `${B}/b`) === 1 && s.last === `${B}/b`, { s, t });
    s = await send('open-last'); await sleep(1500); t = await tabs();
    check('open the last link: it gets its own tab, in front', count(t, `${B}/b`) === 2 && t.filter(x => x.url === `${B}/b`).some(x => x.active) && s.last === null, { s, t });
    s = await send('open-last'); await sleep(1000); t = await tabs();
    check('open the last link a second time does nothing', count(t, `${B}/b`) === 2, t);
  });

  await session(async ({ c, page, tabs, open, ext, stored }) => {
    check('after a restart of the browser the settings are still stored', JSON.stringify(await stored()) === JSON.stringify(SETTINGS));
    const rules = await c.evalIn(page, `document.querySelectorAll('.rule').length`);
    check('the settings page shows them', rules === 2, rules);
    await open(`${B}/item/9/files`); await open(`${B}/other`);
    await ext(`${B}/item/9?x=1`); const t = await tabs();
    check('and the rule applies', count(t, u => u.startsWith(`${B}/item/9`)) === 1 && t.find(x => x.url === `${B}/item/9?x=1`)?.active, t);
  });
  console.log(`\n${fails} failed`);
} finally {
  srv.close();
  rmSync(S, { recursive: true, force: true });
}
process.exit(fails ? 1 : 0);
