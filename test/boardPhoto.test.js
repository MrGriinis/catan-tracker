import test from 'node:test';
import assert from 'node:assert/strict';
import { TOPOLOGY, EXTENDED } from '../src/game/board.js';
import { projection, readNumber, scanBoard } from '../src/vision/boardPhoto.js';

const corners = [[310,100],[680,150],[720,910],[280,900]].map(([x,y])=>({x,y}));
for (const shape of [TOPOLOGY,EXTENDED]) {
  test('perspective alignment for '+shape.hexes.length+' hexes',()=>{
    const project=projection(shape,corners);
    const tiles=shape.hexes;
    [tiles[0],tiles[2],tiles.at(-1),tiles.at(-3)].forEach((tile,i)=>{
      const p=project(tile.x,tile.y);
      assert.ok(Math.hypot(p.x-corners[i].x,p.y-corners[i].y)<0.001);
    });
  });
}
test('reject crossed or coincident taps',()=>{
  const [a,b,c,d]=corners;
  assert.throws(()=>projection(TOPOLOGY,[a,c,b,d]));
  assert.throws(()=>projection(TOPOLOGY,[a,a,c,d]));
});
test('unreadable tokens are never assigned a random value',()=>{
  assert.equal(readNumber({score:55,area:Array(400).fill({g:200})},[]).number,undefined);
});
test('flat 19-tile image leaves all token fields empty',()=>{
  const frame={width:1000,height:1000,data:new Uint8ClampedArray(4000000).fill(180)};
  const rows=scanBoard(frame,TOPOLOGY,[[340,220],[660,220],[660,780],[340,780]].map(([x,y])=>({x,y})),[]);
  assert.equal(rows.length,19);
  assert.ok(rows.every(r=>r.number===null && r.uncertain));
});
