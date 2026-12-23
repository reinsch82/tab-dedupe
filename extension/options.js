// The settings page. Reads and writes the settings through store.mjs and tells the service
// worker when they change.
import { DEFAULTS, clean, compile, explain, ruleRegExp } from './urls.mjs';
import { load, save } from './store.mjs';

const $ = id => document.getElementById(id);

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

function check(text, checked, name) {
  const box = el('input', { type: 'checkbox', checked });
  box.dataset.field = name;
  return el('label', {}, box, text);
}

function ruleRow(rule) {
  const on = el('input', { type: 'checkbox', checked: rule.enabled, title: 'Switched on' });
  on.dataset.field = 'enabled';
  const name = el('input', { type: 'text', value: rule.name, placeholder: 'Name' });
  name.dataset.field = 'name';
  const pattern = el('input', { type: 'text', value: rule.pattern, placeholder: 'host/path/*', className: 'mono', spellcheck: false });
  pattern.dataset.field = 'pattern';
  const onMatch = el('select', {},
    el('option', { value: 'load' }, 'the open tab loads it'),
    el('option', { value: 'focus' }, 'the open tab stays as it is'));
  onMatch.value = rule.onMatch;
  onMatch.dataset.field = 'onMatch';
  const remove = el('button', { type: 'button' }, 'Remove');
  const row = el('div', { className: 'rule' }, on, name, pattern, remove,
    el('div', { className: 'more' },
      check('Regular expression', rule.regex, 'regex'),
      check('Ignore case', rule.ignoreCase, 'ignoreCase'),
      el('label', {}, 'A link to a sub-page or comment:', onMatch)),
    el('div', { className: 'error' }));
  remove.addEventListener('click', () => { row.remove(); tryAddress(); });
  return row;
}

function show(settings) {
  $('rules').replaceChildren(...settings.rules.map(ruleRow));
  $('exceptions').value = settings.exceptions.join('\n');
  $('wrappers').value = settings.wrappers.join('\n');
  tryAddress();
}

function lines(id) {
  return $(id).value.split('\n').map(s => s.trim()).filter(Boolean);
}

/** The settings as the form shows them, unchecked. */
function read() {
  const rules = [...$('rules').children].map(row => {
    const field = name => row.querySelector(`[data-field=${name}]`);
    return {
      enabled: field('enabled').checked,
      name: field('name').value.trim(),
      pattern: field('pattern').value.trim(),
      regex: field('regex').checked,
      ignoreCase: field('ignoreCase').checked,
      onMatch: field('onMatch').value,
    };
  });
  return { rules, exceptions: lines('exceptions'), wrappers: lines('wrappers') };
}

/** Marks the rules whose pattern is broken; returns how many there are. */
function markErrors() {
  let broken = 0;
  const rules = read().rules;
  [...$('rules').children].forEach((row, i) => {
    const re = ruleRegExp(rules[i]);
    const message = re instanceof RegExp ? '' : re;
    row.querySelector('.error').textContent = message;
    if (message) broken++;
  });
  return broken;
}

function say(text, bad = false) {
  $('status').textContent = text;
  $('status').classList.toggle('bad', bad);
}

async function store(settings, done) {
  await save(settings);
  await chrome.runtime.sendMessage('settings-changed');
  show(settings);
  say(done);
}

async function saveForm() {
  if (markErrors() > 0) return say('Not saved: fix or remove the marked rules.', true);
  const raw = read();
  const settings = clean(raw);
  const dropped = [...raw.exceptions, ...raw.wrappers].length - settings.exceptions.length - settings.wrappers.length;
  await store(settings, dropped > 0 ? `Saved. Left out ${dropped} entries that are no host or pattern, or are listed twice.` : 'Saved.');
}

function tryAddress() {
  const url = $('try').value.trim();
  if (url === '') return void ($('tried').textContent = '');
  markErrors();
  const result = explain(url, compile(read()));
  $('tried').textContent = result.left ? 'Left alone: this address is never deduped.'
    : result.rule ? `Rule "${result.rule.name || result.rule.pattern}" names the page: ${result.key}`
      : `No rule matches. The page is: ${result.key}`;
}

$('add').addEventListener('click', () => {
  $('rules').append(ruleRow({ name: '', pattern: '', regex: false, ignoreCase: true, onMatch: 'load', enabled: true }));
});
$('rules').addEventListener('input', tryAddress);
$('exceptions').addEventListener('input', tryAddress);
$('wrappers').addEventListener('input', tryAddress);
$('try').addEventListener('input', tryAddress);
$('save').addEventListener('click', saveForm);
$('reset').addEventListener('click', () => {
  show(clean(DEFAULTS));
  say('The defaults are shown. Save to keep them.');
});
$('shortcuts').addEventListener('click', () => chrome.tabs.create({ url: 'chrome://extensions/shortcuts' }));
$('export').addEventListener('click', async () => {
  $('transfer').value = JSON.stringify(clean(await load()), null, 2);
  $('transfer').select();
});
$('import').addEventListener('click', async () => {
  let raw;
  try {
    raw = JSON.parse($('transfer').value);
  } catch (e) {
    return say(`Not imported: the text is no JSON (${e.message}).`, true);
  }
  if (raw === null || typeof raw !== 'object' || !Array.isArray(raw.rules)) {
    return say('Not imported: the text has no list of rules.', true);
  }
  const settings = clean(raw);
  const broken = settings.rules.filter(r => !(ruleRegExp(r) instanceof RegExp)).length;
  if (broken > 0) return say(`Not imported: ${broken} rules have a broken pattern.`, true);
  await store(settings, 'Imported and saved.');
});

show(clean(await load().catch(() => undefined)));
