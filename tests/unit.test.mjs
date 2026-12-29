import test from 'node:test';
import assert from 'node:assert/strict';
import { cropRect, planLenses, formatSigned, formatBytes, photoName } from '../js/logic.js';

const near = (a, b) => assert.ok(Math.abs(a - b) < 0.02, `${a} is not near ${b}`);
const lens = (list, mm) => list.find((l) => l.mm === mm);

test('crops a landscape stream to a centred 3:4 frame', () => {
  assert.deepEqual(cropRect(1920, 1440, 3 / 4, 1), { x: 420, y: 0, w: 1080, h: 1440 });
});
test('crops a tall stream vertically', () => {
  assert.deepEqual(cropRect(1080, 1920, 3 / 4, 1), { x: 0, y: 240, w: 1080, h: 1440 });
});
test('digital zoom shrinks the crop around its centre', () => {
  assert.deepEqual(cropRect(1200, 1600, 3 / 4, 2), { x: 300, y: 400, w: 600, h: 800 });
});

test('without an ultra-wide the 13 lens is hidden and zoom is digital', () => {
  const lenses = planLenses({ facing: 'environment', zoom: null, devices: [] });
  assert.deepEqual(lenses.map((l) => l.mm), [24, 35, 50, 77]);
  near(lens(lenses, 50).digital, 50 / 24);
});
test('a zoom range below 1 provides the 13 lens on the same camera', () => {
  const lenses = planLenses({ facing: 'environment', zoom: { min: 0.5, max: 10 }, devices: [] });
  near(lens(lenses, 13).native, 13 / 24);
  assert.equal(lens(lenses, 13).deviceId, undefined);
  near(lens(lenses, 77).native, 77 / 24);
  assert.equal(lens(lenses, 77).digital, 1);
});
test('separate iPhone lenses are used for 13 and 77', () => {
  const lenses = planLenses({
    facing: 'environment', zoom: null,
    devices: [{ deviceId: 'f', label: 'Front Camera' }, { deviceId: 'u', label: 'Back Ultra Wide Camera' }, { deviceId: 't', label: 'Back Telephoto Camera' }],
  });
  assert.equal(lens(lenses, 13).deviceId, 'u');
  assert.equal(lens(lenses, 77).deviceId, 't');
  assert.equal(lens(lenses, 24).deviceId, undefined);
});
test('zoom past the camera limit is finished digitally', () => {
  const l = lens(planLenses({ facing: 'environment', zoom: { min: 1, max: 2 }, devices: [] }), 77);
  assert.equal(l.native, 2);
  near(l.native * l.digital, 77 / 24);
});
test('a webcam zoom range in arbitrary units is ignored', () => {
  assert.equal(lens(planLenses({ facing: 'environment', zoom: { min: 100, max: 400 }, devices: [] }), 24).native, null);
});
test('the front camera has no ultra-wide or telephoto button', () => {
  const lenses = planLenses({ facing: 'user', zoom: { min: 0.5, max: 4 }, devices: [{ deviceId: 'u', label: 'Back Ultra Wide Camera' }] });
  assert.deepEqual(lenses.map((l) => l.mm), [24, 35, 50]);
});

test('formats signed slider values', () => {
  assert.deepEqual([0, 0.7, -1, -0.04].map(formatSigned), ['0', '+0.7', '−1.0', '0']);
});
test('formats storage sizes', () => {
  assert.deepEqual([0, 900, 2_500_000].map(formatBytes), ['0 KB', '1 KB', '2.5 MB']);
});
test('photo names sort by capture time and stay unique', () => {
  const at = new Date(2026, 0, 2, 3, 4, 5).getTime();
  assert.equal(photoName({ createdAt: at, id: 'abcdef12-x' }), 'party-cam-20260102-030405-abcd.jpg');
});
