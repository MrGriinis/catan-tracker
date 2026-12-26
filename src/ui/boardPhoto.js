import { buildReview } from './buildReview.js';
import { topology, checkBoard, TERRAINS, STANDARD_TOKENS } from '../game/board.js';
import { projection, scanBoard, templates } from '../vision/boardPhoto.js';

const numbers = [2,3,4,5,6,8,9,10,11,12];
const names = ['Hills · brick','Forest · wood','Pasture · wool','Fields · grain','Mountains · ore','Desert'];
const positions = ['top left','top right','bottom right','bottom left'];

function guide(shape, step) {
  const anchors = [0,2,shape.hexes.length-1,shape.hexes.length-3];
  return `<svg viewBox="-7 -7 14 14" width="82" height="82" aria-label="Tap the four numbered tile centres in order">
    ${shape.hexes.map(h=>{
      const i = anchors.indexOf(h.id);
      const x = h.x-shape.hexes[0].x-2, y = h.y/Math.sqrt(3);
      return `<circle cx="${x}" cy="${y}" r=".89" fill="${i<0?'var(--hairline)':i===step?'var(--accent)':'var(--muted)'}"/>
        ${i<0?'':`<text x="${x}" y="${y+.43}" font-size="1.25" text-anchor="middle" fill="white">${i+1}</text>`}`;
    }).join('')}</svg>`;
}

function supply(rows) {
  const expected = rows.length===30 ? [...STANDARD_TOKENS,...numbers] : STANDARD_TOKENS;
  const missing=[], extra=[];
  for(const n of numbers) {
    const diff = expected.filter(v=>v===n).length - rows.filter(r=>r.number===n).length;
    for(let i=0;i<Math.abs(diff);i++) (diff>0?missing:extra).push(n);
  }
  return [missing.length && 'Missing '+missing.join(', '), extra.length && 'Extra '+extra.join(', ')].filter(Boolean).join(' · ');
}

export function importPhoto(file, players, accept, {knights=false,existing=false,current=null,layout=null} = {}) {
  const shape = topology({players});
  const modal = document.createElement('dialog');
  modal.id = 'scan';
  modal.innerHTML = `<div class="row"><strong>Board photo · ${shape.hexes.length} tiles</strong>
    <button class="btn" id="cancel-scan">Cancel</button></div>
    <section id="align">
      <div class="scan-guide"><div></div><p></p></div>
      <canvas id="source-board" hidden></canvas>
      <div class="row"><button class="btn" id="back-point">Undo tap</button>
        <button class="btn primary" id="read-board" disabled>Read board</button></div>
    </section>
    <section id="review" hidden>
      <p class="small">Check each tile against its photo. Amber marks uncertain readings. Covering pieces can hide numbers.</p>
      <div id="tile-list"></div>
      <div class="scan-actions"><p class="small" role="status"></p><div class="row">
        <button class="btn" id="realign">Realign</button>
        <button class="btn" id="tiles-only">Tiles only</button>
        <button class="btn primary" id="accept-board">Review builds</button>
      </div></div>
    </section>
    <section id="pieces" hidden></section><p id="scan-message" class="small" role="alert">Opening photo…</p>`;
  if (current) {
    const note = document.createElement('p');
    note.className = 'small';
    const corners = [0,2,layout.length-1,layout.length-3].map(i =>
      [layout[i].terrain, layout[i].number].filter(Boolean).join(' ') || 'unknown');
    note.textContent = 'Match the saved orientation. Tap in order · ' + corners.join(' → ');
    modal.querySelector('#align').prepend(note);
    modal.querySelector('#read-board').textContent = 'Compare builds';
  }
  document.body.append(modal);
  const el = selector => modal.querySelector(selector);
  const canvas = el('canvas'), ctx = canvas.getContext('2d');
  const source = document.createElement('canvas');
  const photo = source.getContext('2d',{colorSpace:'display-p3'});
  const points = [];
  let rows = [];
  const url = URL.createObjectURL(file);
  modal.onclose = () => { URL.revokeObjectURL(url); modal.remove(); };
  el('#cancel-scan').onclick = () => modal.close();
  modal.showModal();

  function paint() {
    ctx.drawImage(source,0,0);
    const step = points.length;
    el('.scan-guide div').innerHTML = guide(shape,step);
    el('.scan-guide p').textContent = step<4
      ? `${step+1}/4 · Tap the ${positions[step]} tile centre. Use the two opposite rows of three shown here. Tap the number, not the coast.`
      : 'Check that each outline follows a tile. Undo a tap if needed.';
    el('#back-point').disabled = !step;
    el('#read-board').disabled = true;
    el('#scan-message').textContent = '';
    const size = canvas.width/45;
    if (step===4) {
      try {
        const project = projection(shape,points);
        for (const h of shape.hexes) {
          ctx.beginPath();
          for(const id of h.corners) {
            const v=shape.vertices[id], p=project(v.x,v.y);
            ctx.lineTo(p.x,p.y);
          }
          ctx.closePath();
          ctx.strokeStyle='#1239'; ctx.lineWidth=size*0.25; ctx.stroke();
          ctx.strokeStyle='#66ffdc'; ctx.lineWidth=size*0.1; ctx.stroke();
        }
        el('#read-board').disabled=false;
      } catch(error) { el('#scan-message').textContent=error.message; }
    }
    points.forEach(({x,y},i)=>{
      ctx.beginPath(); ctx.arc(x,y,size,0,Math.PI*2);
      ctx.fillStyle='#105dac'; ctx.fill();
      ctx.fillStyle='white'; ctx.font='bold '+size*1.5+'px sans-serif'; ctx.textAlign='center';
      ctx.fillText(String(i+1),x,y+size*0.5);
    });
  }

  const img = new Image();
  img.onload = () => {
    if (!modal.open) return;
    const scale=Math.min(1,1800/Math.max(img.width,img.height));
    canvas.width=source.width=Math.round(img.width*scale);
    canvas.height=source.height=Math.round(img.height*scale);
    photo.drawImage(img,0,0,source.width,source.height);
    canvas.hidden=false;
    paint();
  };
  img.onerror = () => { el('#scan-message').textContent='Could not read the photo. Try a JPEG or PNG.'; };
  img.src=url;
  canvas.onclick = e => {
    if(points.length>=4) return;
    const box=canvas.getBoundingClientRect();
    points.push({x:(e.clientX-box.left)*canvas.width/box.width,y:(e.clientY-box.top)*canvas.height/box.height});
    paint();
  };
  el('#back-point').onclick=()=>{points.pop(); paint();};
  el('#realign').onclick=()=>{
    el('#review').hidden=true;
    el('#align').hidden=false;
    modal.scrollTop=0;
    paint();
  };
  const board = () => rows.map(({terrain,number})=>({terrain,number}));
  function update() {
    const {errors,warnings}=checkBoard(board());
    el('#tiles-only').disabled=el('#accept-board').disabled=errors.length>0;
    el('[role=status]').textContent=[errors.length ? errors.length+' tiles need numbers':'Ready for review',
      supply(rows),...warnings.filter(w=>!w.startsWith('Number tokens'))].filter(Boolean).join(' · ');
  }
  function review(project) {
    const list=el('#tile-list');
    list.replaceChildren();
    for(const row of rows) {
      const {hex}=row;
      const item=document.createElement('div');
      item.className='scan-tile';
      item.innerHTML=`<canvas width="144" height="144"></canvas>
        <label>H${hex.id}<select aria-label="Terrain H${hex.id}">${TERRAINS.map((k,i)=>`<option value="${k}">${names[i]}</option>`).join('')}</select></label>
        <label>Token<select aria-label="Token H${hex.id}"><option value="">?</option>${numbers.map(n=>`<option>${n}</option>`).join('')}</select></label>`;
      const p=project(hex.x,hex.y);
      const radius=Math.max(...hex.corners.map(id=>{
        const v=shape.vertices[id], q=project(v.x,v.y);
        return Math.hypot(q.x-p.x,q.y-p.y);
      }));
      item.querySelector('canvas').getContext('2d').drawImage(source,p.x-radius,p.y-radius,2*radius,2*radius,0,0,144,144);
      const [terrain,number]=item.querySelectorAll('select');
      function refresh() {
        terrain.value=row.terrain;
        number.disabled=row.terrain==='desert';
        if(number.disabled) row.number=null;
        number.value=row.number??'';
        item.classList.toggle('unsure',row.uncertain || (!number.disabled && !row.number));
      }
      terrain.onchange=()=>{row.terrain=terrain.value;refresh();update();};
      number.onchange=()=>{row.number=Number(number.value)||null;row.uncertain=false;refresh();update();};
      refresh();
      list.append(item);
    }
    el('#align').hidden=true;
    el('#review').hidden=false;
    modal.scrollTop=0;
    update();
  }
  el('#read-board').onclick=async()=>{
    el('#read-board').disabled=true;
    el('#scan-message').textContent=current ? 'Comparing builds…' : 'Reading tiles…';
    await new Promise(resolve=>setTimeout(resolve,30));
    if(!modal.open) return;
    try {
      if (current) {
        const frame = photo.getImageData(0,0,source.width,source.height,{colorSpace:'display-p3'});
        const showAlign = () => {
          el('#pieces').hidden = true;
          el('#align').hidden = false;
          modal.scrollTop = 0;
        };
        const apply = changes => {
          const error = accept(changes);
          if (error) el('#build-error').textContent = error;
          else modal.close();
        };
        buildReview(el('#pieces'),source,frame,shape,points,players,knights,false,apply,showAlign,current);
        el('#align').hidden = true;
        el('#pieces').hidden = false;
        el('#scan-message').textContent = '';
        modal.scrollTop = 0;
        return;
      }
      const frame=photo.getImageData(0,0,source.width,source.height,{colorSpace:'srgb'});
      rows=scanBoard(frame,shape,points,templates(document.createElement('canvas')));
      review(projection(shape,points));
      el('#scan-message').textContent='';
    } catch(error) { el('#scan-message').textContent=error.message; }
    finally { el('#read-board').disabled=false; }
  };
  function finish(pieces) {
    if (!rows.length || checkBoard(board()).errors.length) return;
    modal.close();
    accept(board(),pieces);
  }
  el('#tiles-only').onclick=()=>finish();
  el('#accept-board').onclick=async()=>{
    el('#accept-board').disabled=true;
    el('#accept-board').textContent='Finding pieces…';
    await new Promise(resolve=>setTimeout(resolve,30));
    if(!modal.open)return;
    const back=()=>{
      el('#pieces').hidden=true;
      el('#review').hidden=false;
      modal.scrollTop=0;
    };
    try {
      const frame=photo.getImageData(0,0,source.width,source.height,{colorSpace:'display-p3'});
      buildReview(el('#pieces'),source,frame,shape,points,players,knights,existing,finish,back);
      el('#review').hidden=true;
      el('#pieces').hidden=false;
      modal.scrollTop=0;
    } catch (error) {
      el('#scan-message').textContent=error.message;
    } finally {
      el('#accept-board').textContent='Review builds';
      el('#accept-board').disabled=false;
    }
  };
}
