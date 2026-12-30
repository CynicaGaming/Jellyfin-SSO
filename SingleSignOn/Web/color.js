// The color picker: a field for shade, a bar for hue, the exact number, and colors that are ready to use.
// Inside, a color is [hue (0 to 360), saturation, value (0 to 1)], which is how people pick them.

export const toHex = ([hue, saturation, value]) => {
  const channel = (n) => {
    const k = (n + hue / 60) % 6;
    return Math.round(255 * (value - value * saturation * Math.max(0, Math.min(k, 4 - k, 1))));
  };
  return `#${[5, 3, 1].map((n) => channel(n).toString(16).padStart(2, '0')).join('')}`;
};
export const toHsv = (hex) => {
  const [r, g, b] = rgbOf(hex).map((v) => v / 255);
  const value = Math.max(r, g, b);
  const range = value - Math.min(r, g, b);
  const sector = !range ? 0 : value === r ? ((g - b) / range + 6) % 6 : value === g ? (b - r) / range + 2 : (r - g) / range + 4;
  return [sector * 60, value ? range / value : 0, value];
};
/** What someone typed as #rrggbb, or null: with or without the #, and short like #abc. */
export const readHex = (text) => {
  const [, short, long] = /^#?(?:([0-9a-f]{3})|([0-9a-f]{6}))$/i.exec(text.trim()) ?? [];
  if (short) return `#${[...short].map((c) => c + c).join('')}`.toLowerCase();
  return long ? `#${long}`.toLowerCase() : null;
};
const rgbOf = (hex) => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
const clamp = (value, most = 1) => Math.min(most, Math.max(0, value));

const DISCORD = ['#5865f2', '#57f287', '#fee75c', '#eb459e', '#ed4245', '#ffffff', '#2b2d31', '#111214'];
const RECENT = 'signon-colors';
const getRecent = () => {
  try {
    return JSON.parse(localStorage.getItem(RECENT) ?? '[]').filter((color) => readHex(color) === color);
  } catch {
    return [];
  }
};
export function remember(color) {
  try {
    localStorage.setItem(RECENT, JSON.stringify([color, ...getRecent().filter((other) => other !== color)].slice(0, 8)));
  } catch {
    // Only a convenience.
  }
}

/** A field that is moved by pointer and arrow keys. at(x, y) gets both from 0 to 1. */
function follow(box, at, by) {
  const move = (event) => {
    const { left, top, width, height } = box.getBoundingClientRect();
    at(clamp((event.clientX - left) / width), clamp((event.clientY - top) / height));
  };
  box.addEventListener('pointerdown', (event) => {
    box.setPointerCapture(event.pointerId);
    move(event);
  });
  box.addEventListener('pointermove', (event) => box.hasPointerCapture(event.pointerId) && move(event));
  box.addEventListener('keydown', (event) => {
    const step = event.shiftKey ? 0.1 : 0.01;
    const change = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[event.key];
    if (!change) return;
    event.preventDefault();
    event.stopPropagation();
    by(...change);
  });
}

/** Fills a box with the picker. A color comes in and goes out as #rrggbb, at every change. */
export function drawBoard(box, color, onchange) {
  let hsv = toHsv(color);
  box.innerHTML = `
    <div class="so-shade" tabindex="0" role="slider" aria-label="Shade"><i class="so-knob"></i></div>
    <div class="so-line">
      <span class="so-well"></span>
      <div class="so-hue" tabindex="0" role="slider" aria-label="Hue" aria-valuemin="0" aria-valuemax="360"><i class="so-knob"></i></div>
      <button type="button" class="so-dropper" title="Pick a Color From the Screen" aria-label="Pick a Color From the Screen"><span class="material-icons colorize" aria-hidden="true"></span></button>
    </div>
    <div class="so-numbers">
      <input type="text" class="emby-input" maxlength="7" spellcheck="false" autocomplete="off" aria-label="Hex Color" />
      ${['Red', 'Green', 'Blue'].map((name) => `<label><span>${name[0]}</span><input type="text" class="emby-input" inputmode="numeric" maxlength="3" autocomplete="off" aria-label="${name}" /></label>`).join('')}
    </div>`;
  const [shade, hue, dropper] = ['.so-shade', '.so-hue', '.so-dropper'].map((name) => box.querySelector(name));
  const [text, ...parts] = box.querySelectorAll('input');

  /** exact: the color itself, which could be off by one after going through hue and back. typing: the box that is typed in, and so left alone. */
  function show(next, { exact, typing } = {}) {
    // Gray and black have no hue, so they keep the one that was there.
    hsv = next[1] ? next : [hsv[0], next[1], next[2]];
    color = exact ?? toHex(hsv);
    box.style.setProperty('--picked', color);
    box.style.setProperty('--pure', toHex([hsv[0], 1, 1]));
    Object.assign(shade.firstChild.style, { left: `${hsv[1] * 100}%`, top: `${(1 - hsv[2]) * 100}%` });
    hue.firstChild.style.left = `${hsv[0] / 3.6}%`;
    shade.setAttribute('aria-valuetext', color);
    hue.setAttribute('aria-valuenow', Math.round(hsv[0]));
    if (typing !== text) text.value = color;
    rgbOf(color).forEach((value, i) => typing !== parts[i] && (parts[i].value = value));
  }
  const change = (next, more) => {
    show(next, more);
    onchange(color);
  };
  const pick = (exact, typing) => change(toHsv(exact), { exact, typing });

  follow(shade, (x, y) => change([hsv[0], x, 1 - y]), (x, y) => change([hsv[0], clamp(hsv[1] + x), clamp(hsv[2] + y)]));
  // A gray gets some color, or else moving the bar would do nothing.
  follow(hue, (x) => change([x * 359.9, hsv[1] || 0.7, hsv[2] || 0.9]), (x, y) => change([clamp(hsv[0] + (x + y) * 360, 359.9), hsv[1], hsv[2]]));
  text.addEventListener('input', () => readHex(text.value) && pick(readHex(text.value), text));
  parts.forEach((part, i) => part.addEventListener('input', () => {
    const rgb = rgbOf(color);
    rgb[i] = Math.round(clamp(Number(part.value) || 0, 255));
    pick(`#${rgb.map((value) => value.toString(16).padStart(2, '0')).join('')}`, part);
  }));
  for (const input of [text, ...parts]) input.addEventListener('blur', () => show(hsv, { exact: color }));
  if ('EyeDropper' in window) dropper.addEventListener('click', () => new EyeDropper().open().then(({ sRGBHex }) => pick(readHex(sRGBHex) ?? color), () => {}));
  else dropper.remove();

  for (const [name, colors] of [['Recent', getRecent()], ['Discord', DISCORD]]) {
    if (!colors.length) continue;
    const row = document.createElement('div');
    row.className = 'so-swatches';
    row.innerHTML = `<span>${name}</span><div>${colors.map((one) => `<button type="button" title="${one}" aria-label="${one}" style="background: ${one}"></button>`).join('')}</div>`;
    row.addEventListener('click', ({ target }) => target.title && pick(target.title));
    box.append(row);
  }
  show(hsv, { exact: color });
}
