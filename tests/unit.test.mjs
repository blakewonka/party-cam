import test from 'node:test';
import assert from 'node:assert/strict';
import { cropRect, planZoom, lensFor, nativeZoom, digitalZoom, formatZoom, videoSize } from '../src/engine/logic.ts';
import { hasContrast } from '../src/poster/export.ts';
import { fillIn, layoutPoster, layoutText, pageOf } from '../src/poster/layout.ts';
import { TEMPLATES } from '../src/poster/templates.ts';
import { PAGES, checkPoster } from '../src/shared/poster.ts';
import { formatBytes, formatDuration, mediaName } from '../src/shared/media.ts';

const near = (a, b) => assert.ok(Math.abs(a - b) < 0.02, `${a} is not near ${b}`);

test('crops a landscape stream to a centred 3:4 frame', () => {
  assert.deepEqual(cropRect(1920, 1440, 3 / 4, 1), { x: 420, y: 0, w: 1080, h: 1440 });
});
test('crops a tall stream vertically', () => {
  assert.deepEqual(cropRect(1080, 1920, 3 / 4, 1), { x: 0, y: 240, w: 1080, h: 1440 });
});
test('digital zoom shrinks the crop around its centre', () => {
  assert.deepEqual(cropRect(1200, 1600, 3 / 4, 2), { x: 300, y: 400, w: 600, h: 800 });
});

test('without an ultra-wide or camera zoom, zooming only crops in', () => {
  const plan = planZoom({ facing: 'environment', zoom: null, devices: [] });
  assert.deepEqual([plan.min, plan.max], [1, 5]);
  const lens = lensFor(plan, 2);
  assert.equal(nativeZoom(plan, lens, 2), null);
  assert.equal(digitalZoom(lens, null, 2), 2);
});
test('a zoom range below 1 zooms out on the same camera', () => {
  const plan = planZoom({ facing: 'environment', zoom: { min: 0.5, max: 10 }, devices: [{ deviceId: 'u', label: 'Back Ultra Wide Camera' }] });
  assert.deepEqual([plan.min, plan.max, plan.lenses.length], [0.5, 10, 1]);
  assert.equal(nativeZoom(plan, plan.lenses[0], 0.6), 0.6);
  assert.equal(digitalZoom(plan.lenses[0], 0.6, 0.6), 1);
});
test('separate iPhone lenses take over at their own zoom', () => {
  const plan = planZoom({
    facing: 'environment', zoom: null,
    devices: [{ deviceId: 'f', label: 'Front Camera' }, { deviceId: 'u', label: 'Back Ultra Wide Camera' }, { deviceId: 't', label: 'Back Telephoto Camera' }],
  });
  near(plan.min, 13 / 24);
  assert.deepEqual([plan.min, 0.9, 1, 3, 77 / 24, 10].map((z) => lensFor(plan, z).deviceId), ['u', 'u', undefined, undefined, 't', 't']);
  near(digitalZoom(lensFor(plan, 0.9), null, 0.9), 0.9 * 24 / 13);
});
test('zoom past the camera limit is finished digitally', () => {
  const plan = planZoom({ facing: 'environment', zoom: { min: 1, max: 2 }, devices: [] });
  const native = nativeZoom(plan, plan.lenses[0], 5);
  assert.equal(native, 2);
  assert.equal(digitalZoom(plan.lenses[0], native, 5), 2.5);
});
test('a webcam zoom range in arbitrary units is ignored', () => {
  assert.equal(planZoom({ facing: 'environment', zoom: { min: 100, max: 400 }, devices: [] }).range, null);
});
test('the front camera never switches to a back lens', () => {
  const plan = planZoom({ facing: 'user', zoom: null, devices: [{ deviceId: 'u', label: 'Back Ultra Wide Camera' }] });
  assert.deepEqual([plan.min, plan.lenses.length], [1, 1]);
});
test('formats zoom', () => {
  assert.deepEqual([13 / 24, 1, 1.04, 2.26].map(formatZoom), ['0.5×', '1×', '1×', '2.3×']);
});

test('video size keeps the shape, stays even and is at most 1080 across', () => {
  assert.deepEqual(videoSize(2560, 1920, 3 / 4), { width: 1080, height: 1440 });
  assert.deepEqual(videoSize(2560, 1920, 4 / 3), { width: 1440, height: 1080 });
  const small = videoSize(640, 480, 3 / 4);
  assert.deepEqual(small, { width: 360, height: 480 });
});
test('formats durations', () => {
  assert.deepEqual([0, 5900, 65_000, 600_000].map(formatDuration), ['0:00', '0:05', '1:05', '10:00']);
});
test('formats file sizes', () => {
  assert.deepEqual([900, 2_500_000, 3_200_000_000].map(formatBytes), ['1 KB', '2.5 MB', '3.2 GB']);
});
test('photo names sort by capture time and stay unique', () => {
  const at = new Date(2026, 0, 2, 3, 4, 5).getTime();
  assert.equal(mediaName({ createdAt: at, id: 'abcdef12-x', type: 'image/jpeg' }), 'party-cam-20260102-030405-abcd.jpg');
  assert.match(mediaName({ createdAt: at, id: 'abcdef12-x', type: 'video/mp4' }), /\.mp4$/);
});

/* ---------- Posters ---------- */

const content = (name, date = 'Jul 10, 2027') => ({ party: { name, code: 'abcd2345' }, date, address: 'party-camera.example.com/camera', link: 'https://party-camera.example.com/camera/abcd2345' });
const roughly = (text) => [...text].length * 0.5; // about average
const NAMES = ['My party', 'Aygün və Murad', 'Anna & Murad’s 30th birthday weekend at the lake house', 'X', 'Donaudampfschifffahrtsgesellschaftsfeier'];

test('every template is a valid design', () => {
  for (const { id, make } of TEMPLATES) assert.deepEqual(checkPoster(make('photos')), make('photos'), id);
});
test('nothing overlaps or leaves the page, for any template, page and name', () => {
  for (const { id, make } of TEMPLATES) for (const page of Object.keys(PAGES)) for (const landscape of [false, true]) for (const name of NAMES) {
    const poster = { ...make('photos and videos'), page, landscape }, { width, height } = pageOf(poster), where = [id, page, landscape, name].join(' ');
    const placed = layoutPoster(poster, content(name), roughly).filter(({ item }) => item.kind !== 'shape');
    for (const [i, a] of placed.entries()) {
      assert.ok(a.box.x >= 0 && a.box.y >= 0 && a.box.x + a.box.w <= width && a.box.y + a.box.h <= height, `${where}: ${a.item.id} leaves the page`);
      for (const b of placed.slice(i + 1)) assert.ok(a.box.y + a.box.h <= b.box.y + 0.5 || b.box.y + b.box.h <= a.box.y + 0.5, `${where}: ${a.item.id} overlaps ${b.item.id}`);
    }
  }
});
test('text is filled in, missing dates disappear and lines are balanced', () => {
  const item = { id: 't', kind: 'text', x: 50, y: 50, text: '{name} {date} {code} {nope}', font: 'system', bold: false, size: 3, color: '#000000', align: 'center', w: 60, lines: 0 };
  assert.equal(fillIn(item.text, content('A')), 'A Jul 10, 2027 abcd2345 {nope}');
  assert.equal(fillIn('{name}', content('{date}')), '{date}'); // names are never filled in again
  const poster = { ...TEMPLATES[0].make('photos'), items: [{ ...item, text: '{date}' }] };
  assert.equal(layoutPoster(poster, content('A', ''), roughly).length, 0);
  const { lines } = layoutText({ ...item, w: 40 }, 'one two three four five six seven', 1, roughly);
  assert.ok(lines.length === 2 && Math.abs(lines[0].length - lines[1].length) < 8, lines.join('|'));
});
test('light codes and dark cards are warned about', () => {
  const on = (color, background, eyeColor = color) => hasContrast({ color, eyeColor, background });
  assert.deepEqual([on('#000000', '#ffffff'), on('#101022', '#ffd60a'), on('#ffd60a', '#ffffff'), on('#ffffff', '#000000'), on('#000000', '#ffffff', '#ffc53d')], [true, true, false, false, false]);
});
