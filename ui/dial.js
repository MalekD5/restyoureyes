/** Draws the three-arc ring inside `element` and returns a function that sets how full it is. */
function createDial(element) {
  const circle = (name) =>
    `<circle class="${name}" cx="50" cy="50" r="45" pathLength="100" transform="rotate(-90 50 50)" mask="url(#arcs)"/>`;
  element.insertAdjacentHTML('afterbegin', `
    <svg viewBox="0 0 100 100" aria-hidden="true">
      <mask id="arcs" maskUnits="userSpaceOnUse" x="0" y="0" width="100" height="100">
        <rect width="100" height="100" fill="white"/>
        ${[0, 120, 240].map((deg) =>
          `<rect x="48.75" y="0" width="2.5" height="50" fill="black" transform="rotate(${deg} 50 50)"/>`).join('')}
      </mask>
      ${circle('track')}${circle('left')}
    </svg>`);
  const left = element.querySelector('.left');
  return (fraction) => {
    left.style.strokeDashoffset = String(100 * (1 - Math.min(1, Math.max(0, fraction))));
  };
}
