import test from 'node:test';
import assert from 'node:assert/strict';
import { open } from './helpers.mjs';

for (const [w, h] of [[320, 568], [375, 553], [393, 659], [430, 932], [844, 390], [1280, 800]]) {
  test(`controls fit without overlap at ${w}x${h}`, async (t) => {
    const page = await open(t, { viewport: { width: w, height: h } });
    const boxes = {};
    for (const [k, sel] of Object.entries({ frame: '#frame', flash: '#flash', shutter: '#shutter', timer: '#timer', last: '#last', modes: '#modes', flip: '#flip' })) {
      const b = await page.locator(sel).boundingBox();
      assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.width <= w + 0.5 && b.y + b.height <= h + 0.5, `${k} is off screen ${JSON.stringify(b)}`);
      for (const [o, p] of Object.entries(boxes)) {
        const apart = b.x + b.width <= p.x + 1 || p.x + p.width <= b.x + 1 || b.y + b.height <= p.y + 1 || p.y + p.height <= b.y + 1;
        assert.ok(apart, `${k} overlaps ${o}`);
      }
      boxes[k] = b;
    }
    assert.ok(boxes.flash.x < boxes.shutter.x && boxes.shutter.x < boxes.timer.x, 'flash and timer are not beside the shutter');
    assert.ok(boxes.last.x < boxes.modes.x && boxes.modes.x < boxes.flip.x, 'gallery and flip are not beside the modes');
    assert.ok(boxes.frame.height > h * 0.4, 'preview too small');
  });
}
