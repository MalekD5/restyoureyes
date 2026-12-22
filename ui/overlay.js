const seconds = document.getElementById('seconds');
const skip = document.getElementById('skip');
const setDial = createDial(document.querySelector('.dial'));

let shown = false;

restYourEyes.onState(({ state, remainingMs, breakMs }) => {
  restYourEyes.alive();
  if (state !== 'break') return setDial(1);
  const left = Math.ceil(remainingMs / 1000);
  seconds.textContent = left;
  // The ring glides for one second, so aim for where it should be by then.
  setDial((left - 1) / (breakMs / 1000));

  // The box can appear under a click already on its way, so Skip waits a moment.
  if (!shown) {
    shown = true;
    setTimeout(() => { skip.disabled = false; }, 600);
  }
});

const skipBreak = () => { if (!skip.disabled) restYourEyes.send('skipBreak'); };
skip.addEventListener('click', skipBreak);
addEventListener('keydown', (event) => { if (event.key === 'Escape') skipBreak(); });
