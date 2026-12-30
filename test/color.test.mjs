import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readHex, toHex, toHsv } from '../SingleSignOn/Web/color.js';

test('colors survive the way to hue and back', () => {
  for (const color of ['#000000', '#ffffff', '#5865f2', '#ff0000', '#00ff00', '#0000ff', '#111214', '#808080', '#fee75c']) assert.equal(toHex(toHsv(color)), color);
});

test('typed colors are read, and nothing else', () => {
  assert.deepEqual(['#5865F2', '5865f2', ' #abc ', 'abcd', 'red', ''].map(readHex), ['#5865f2', '#5865f2', '#aabbcc', null, null, null]);
});
