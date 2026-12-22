const $ = (id) => document.getElementById(id);
const setDial = createDial(document.querySelector('.dial'));
const { send } = restYourEyes;

let current = null;

restYourEyes.onState((next) => {
  current = next;
  const { state, remainingMs, breakMs, intervalMinutes } = next;
  const total = state === 'break' ? breakMs : intervalMinutes * 60000;
  const left = Math.ceil(remainingMs / 1000);

  document.body.className = state;
  $('label').textContent = { working: 'Next break in', break: 'Look away for', paused: 'Paused at' }[state];
  $('time').textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
  setDial(remainingMs / total);

  $('toggle').textContent = state === 'paused' ? 'Resume' : 'Pause';
  $('break').textContent = state === 'break' ? 'Skip this break' : 'Take a break now';

  $('minutes').min = next.minMinutes;
  $('minutes').max = next.maxMinutes;
  // Leave the field alone while someone is typing in it.
  if (document.activeElement !== $('minutes')) $('minutes').value = intervalMinutes;

  $('autostart').checked = next.autostart;
  $('autostart').disabled = !next.autostartSupported;
  $('autostart').title = next.autostartSupported ? '' : 'Available in the installed app';
});

$('toggle').addEventListener('click', () => send(current.state === 'paused' ? 'resume' : 'pause'));
$('break').addEventListener('click', () => send(current.state === 'break' ? 'skipBreak' : 'startBreak'));
$('less').addEventListener('click', () => send('setInterval', current.intervalMinutes - 5));
$('more').addEventListener('click', () => send('setInterval', current.intervalMinutes + 5));
$('minutes').addEventListener('change', (event) => {
  send('setInterval', event.target.valueAsNumber); // Not a number if left empty.
  event.target.blur();
});
$('minutes').addEventListener('blur', () => { $('minutes').value = current.intervalMinutes; });
$('autostart').addEventListener('change', (event) => send('setAutostart', event.target.checked));
$('quit').addEventListener('click', () => send('quit'));
