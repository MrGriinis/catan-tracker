import test from 'node:test';
import assert from 'node:assert/strict';
import { detectDice } from '../src/vision/dice.js';

function scene(tilt) {
  const width = 200, height = 140;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const dx = x - 50, dy = y - 45;
      let rgb = [25, 25, 25];
      if (Math.abs(dx) <= 23 && dy >= -15 && dy <= (tilt ? 32 : 30)) {
        const side = tilt && dy > 15;
        const pip = side ? Math.abs(Math.abs(dx)-8)**2 + (dy-23)**2 <= 9
          : (Math.abs(dx)-10)**2 + (Math.abs(dy-(tilt ? 0 : 7))-(tilt ? 7 : 10))**2 <= 10;
        rgb = pip ? [255,220,10] : [side ? 140 : 220,20,10];
      }
      if (Math.abs(x-145)<=22 && Math.abs(y-55)<=22) {
        rgb = (x-145)**2+(y-55)**2 <= 16 ? [200,0,0] : [255,220,10];
      }
      data.set([...rgb,255], (y*width+x)*4);
    }
  }
  return detectDice({data,width,height}, {mode:'colour'});
}

for (const tilt of [true,false]) {
  test(tilt ? 'ignore two pips on shaded side' : 'overhead four and one', () => {
    assert.deepEqual(scene(tilt).values, [4,1]);
  });
}
