// Drives a throwaway Chrome over the CDP pipe. No dependencies.
import { spawn, spawnSync } from 'node:child_process';
import http from 'node:http';
// Set CHROME to the binary of another Chromium browser to run the harness there.
export const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
export const sleep = ms => new Promise(r => setTimeout(r, ms));
export function launch(profile, extra = []) {
  const child = spawn(CHROME, [`--user-data-dir=${profile}`, '--remote-debugging-pipe', '--enable-unsafe-extension-debugging',
    '--no-first-run', '--no-default-browser-check', '--disable-search-engine-choice-screen', ...extra],
    { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
  let id = 0, buf = ''; const pending = new Map(), listeners = [];
  child.stdio[4].on('data', d => {
    buf += d.toString('utf8'); let i;
    while ((i = buf.indexOf('\0')) >= 0) {
      const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1);
      if (m.id && pending.has(m.id)) { const [res, rej] = pending.get(m.id); pending.delete(m.id); m.error ? rej(new Error(JSON.stringify(m.error))) : res(m.result); }
      else listeners.forEach(l => l(m));
    }
  });
  const send = (method, params = {}, sessionId) => new Promise((res, rej) => {
    const n = ++id; pending.set(n, [res, rej]);
    child.stdio[3].write(JSON.stringify({ id: n, method, params, sessionId }) + '\0');
  });
  const attach = async targetId => (await send('Target.attachToTarget', { targetId, flatten: true })).sessionId;
  const evalIn = async (sessionId, expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, sessionId);
    if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails));
    return r.result.value;
  };
  const targets = async () => (await send('Target.getTargets')).targetInfos;
  const worker = async extId => {
    for (let i = 0; i < 50; i++) {
      const t = (await targets()).find(t => t.type === 'service_worker' && t.url.includes(extId));
      if (t) return attach(t.targetId);
      await sleep(200);
    }
    throw new Error('no service worker');
  };
  const external = url => spawnSync(CHROME, [`--user-data-dir=${profile}`, url], { stdio: 'ignore' });
  return { child, send, attach, evalIn, targets, worker, external, on: l => listeners.push(l) };
}
export function serve(pages) {
  return new Promise(res => {
    const s = http.createServer((q, r) => {
      const u = new URL(q.url, 'http://x');
      if (u.pathname === '/redir') { r.writeHead(302, { location: u.searchParams.get('to') }); return r.end(); }
      r.writeHead(200, { 'content-type': 'text/html' });
      r.end(pages(u) ?? `<title>${u.pathname}</title><h1>${u.pathname}${u.search}</h1>`);
    }).listen(0, '127.0.0.1', () => res({ port: s.address().port, close: () => s.close() }));
  });
}
