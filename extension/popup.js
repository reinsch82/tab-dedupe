// The toolbar popup: two actions and the way to the settings.
const $ = id => document.getElementById(id);

function show(status) {
  $('through').textContent = status.letThrough
    ? 'The next link opens its own tab. Click to cancel.'
    : 'Let the next link open its own tab';
  $('through').classList.toggle('main', status.letThrough);
  $('last').disabled = status.last === null;
  $('note').textContent = status.last !== null ? `Last link: ${status.last}`
    : status.letThrough ? 'Waits 30 seconds for the link.' : '';
}

const send = message => chrome.runtime.sendMessage(message).then(show);

$('through').addEventListener('click', () => send('let-next-through'));
$('last').addEventListener('click', () => send('open-last').then(() => window.close()));
$('settings').addEventListener('click', () => chrome.runtime.openOptionsPage());
send('status');
