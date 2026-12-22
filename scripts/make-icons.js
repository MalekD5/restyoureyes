// Generates every logo and icon file from the drawing below. Run: npm run icons
//
// The mark is an eye whose iris is a ring in three equal arcs, one for each
// "20" in the 20-20-20 rule. The yellow arc is the 20-second break.
const fs = require('node:fs');
const path = require('node:path');
const { Resvg } = require('@resvg/resvg-js');

const GREEN = '#0b4a43';
const YELLOW = '#ffc52e';
const WHITE = '#f6fbf4';

const LID = 'M96 512 Q512 -10 928 512 Q512 1034 96 512 Z';

function arc(r, fromDeg, toDeg) {
  const point = (deg) => {
    const a = ((deg - 90) * Math.PI) / 180;
    return `${(512 + r * Math.cos(a)).toFixed(2)} ${(512 + r * Math.sin(a)).toFixed(2)}`;
  };
  return `M${point(fromDeg)} A${r} ${r} 0 0 1 ${point(toDeg)}`;
}

function iris() {
  const gap = 11;
  const colors = [YELLOW, GREEN, GREEN];
  const arcs = colors.map((color, i) =>
    `<path d="${arc(162, i * 120 + gap, (i + 1) * 120 - gap)}" stroke="${color}" stroke-width="68" fill="none"/>`);
  return `${arcs.join('')}<circle cx="512" cy="512" r="66" fill="${GREEN}"/>`;
}

const svg = (body) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">${body}</svg>`;

const scaled = (s, body) =>
  `<g transform="translate(512 512) scale(${s}) translate(-512 -512)">${body}</g>`;

const tile = (inset, radius) =>
  `<rect x="${inset}" y="${inset}" width="${1024 - 2 * inset}" height="${1024 - 2 * inset}" rx="${radius}" fill="${GREEN}"/>`;

const eye = `<path d="${LID}" fill="${WHITE}"/>${iris()}`;

// Three arcs blur into mush below about 40px, so small icons get a solid iris.
const smallEye =
  `<path d="${LID}" fill="${WHITE}"/><circle cx="512" cy="512" r="185" fill="${GREEN}"/>` +
  `<circle cx="512" cy="512" r="82" fill="${YELLOW}"/>`;

const logo = svg(tile(0, 230) + scaled(0.92, eye));
const small = svg(tile(0, 200) + scaled(1.06, smallEye));
const smallPaused = svg(
  `<rect width="1024" height="1024" rx="200" fill="#6b7674"/>` +
  `<rect x="290" y="242" width="150" height="540" rx="40" fill="${WHITE}"/>` +
  `<rect x="584" y="242" width="150" height="540" rx="40" fill="${WHITE}"/>`);
// macOS icons leave a margin around the tile.
const mac = svg(scaled(0.805, tile(0, 230) + scaled(0.92, eye)));

// macOS menu bar "template" images: black plus transparency only.
const template = svg(
  `<mask id="m"><rect width="1024" height="1024" fill="white"/>` +
  `<circle cx="512" cy="512" r="190" fill="black"/><circle cx="512" cy="512" r="95" fill="white"/></mask>` +
  `<g mask="url(#m)">${scaled(1.12, `<path d="${LID}" fill="black"/>`)}</g>`);
const templatePaused = svg(
  `<rect x="270" y="212" width="160" height="600" rx="40" fill="black"/>` +
  `<rect x="594" y="212" width="160" height="600" rx="40" fill="black"/>`);

const png = (source, size) =>
  new Resvg(source, { fitTo: { mode: 'width', value: size } }).render().asPng();

// An .ico file is a small directory followed by the PNG images themselves.
function ico(images) {
  const head = Buffer.alloc(6 + 16 * images.length);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(images.length, 4);
  let offset = head.length;
  images.forEach(({ size, data }, i) => {
    const at = 6 + 16 * i;
    head.writeUInt8(size % 256, at);
    head.writeUInt8(size % 256, at + 1);
    head.writeUInt16LE(1, at + 4);
    head.writeUInt16LE(32, at + 6);
    head.writeUInt32LE(data.length, at + 8);
    head.writeUInt32LE(offset, at + 12);
    offset += data.length;
  });
  return Buffer.concat([head, ...images.map((image) => image.data)]);
}

// An .icns file is a header followed by PNG images, each under a four-letter
// code for its size.
function icns(images) {
  const chunk = (code, data) => {
    const head = Buffer.alloc(8);
    head.write(code, 0, 'ascii');
    head.writeUInt32BE(data.length + 8, 4);
    return Buffer.concat([head, data]);
  };
  return chunk('icns', Buffer.concat(images.map(([code, data]) => chunk(code, data))));
}

function write(file, data) {
  const target = path.join(__dirname, '..', file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, data);
  console.log(file);
}

const bySize = (size) => (size < 40 ? small : logo);
const icons = 'src-tauri/icons';

write('ui/assets/logo.svg', logo);
write(`${icons}/icon.ico`, ico([16, 20, 24, 32, 40, 48, 64, 128, 256]
  .map((size) => ({ size, data: png(bySize(size), size) }))));
write(`${icons}/icon.icns`, icns([
  ['ic11', 32], ['ic12', 64], ['ic07', 128], ['ic13', 256], ['ic08', 256], ['ic14', 512], ['ic09', 512], ['ic10', 1024],
].map(([code, size]) => [code, png(mac, size)])));
write(`${icons}/32x32.png`, png(small, 32));
write(`${icons}/128x128.png`, png(logo, 128));
write(`${icons}/128x128@2x.png`, png(logo, 256));
write(`${icons}/tray.png`, png(small, 32));
write(`${icons}/tray-paused.png`, png(smallPaused, 32));
write(`${icons}/tray-mac.png`, png(template, 36));
write(`${icons}/tray-mac-paused.png`, png(templatePaused, 36));
