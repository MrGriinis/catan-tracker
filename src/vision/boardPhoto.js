// Project grid positions through four tapped centres, in clockwise order.
export function projection(shape, points) {
  const [a,b,c,d] = points;
  if (points.length !== 4 || points.some((p,i) => {
    const q = points[(i+1)%4], r = points[(i+2)%4];
    return (q.x-p.x)*(r.y-q.y)-(q.y-p.y)*(r.x-q.x) < 100;
  })) throw Error('Tap the four centres clockwise, starting at the left of the top row.');
  const dx = a.x-b.x+c.x-d.x, dy = a.y-b.y+c.y-d.y;
  const det = (b.x-c.x)*(d.y-c.y)-(d.x-c.x)*(b.y-c.y);
  const g = (dx*(d.y-c.y)-dy*(d.x-c.x))/det;
  const h = ((b.x-c.x)*dy-(b.y-c.y)*dx)/det;
  const origin = shape.hexes[0];
  return (x,y) => {
    const u = (x-origin.x)/4, v = (y-origin.y)/(-2*origin.y);
    const scale = 1+g*u+h*v;
    if (scale < 0.1) throw Error('Angle too steep. Try a more overhead photo.');
    const at = k => (a[k]+u*((1+g)*b[k]-a[k])+v*((1+h)*d[k]-a[k]))/scale;
    return {x:at('x'),y:at('y')};
  };
}

export function sample(frame, project, hex) {
  const pixels = [];
  for (let y=-40; y<=40; y++) {
    for (let x=-40; x<=40; x++) {
      const p = project(hex.x+x/50,hex.y+y*Math.sqrt(3)/50);
      if (p.x<0 || p.y<0 || p.x>=frame.width || p.y>=frame.height) continue;
      const i = (Math.floor(p.y)*frame.width+Math.floor(p.x))*4;
      const r=frame.data[i], g=frame.data[i+1], b=frame.data[i+2];
      pixels.push({x,y,r,g,b,dist:Math.hypot(x,y)});
    }
  }
  return pixels;
}

export function features(pixels) {
  const ring = pixels.filter(p=>p.dist>=24 && p.dist<=39);
  const mean = f => ring.reduce((s,p)=>s+f(p),0)/ring.length;
  const light = mean(p=>p.g);
  return [mean(p=>p.r)-light, light-mean(p=>p.b),light,Math.sqrt(mean(p=>(p.g-light)**2))];
}

// A number token has a pale, fairly uniform rim surrounding darker ink.
export function token(pixels) {
  const rim = new Float32Array(81*81), ink = new Float32Array(81*81);
  for (const {x,y,r,g,b} of pixels) {
    const i = (y+40)*81+x+40;
    rim[i] = Math.min(1,Math.max(0,Math.min((r-145)/60,(g-125)/55,(b-68)/45)));
    ink[i] = g<125 && (r<145 || r-g>75) ? 1 : 0;
  }
  let best = {score:-Infinity};
  for(let y=-23;y<=23;y++) for(let x=-23;x<=23;x++) {
    const i=(y+40)*81+x+40;
    let score=0;
    for(const offset of rimSamples) score+=rim[i+offset];
    for(const offset of edgeSamples) score-=rim[i+offset]*0.55;
    for(const offset of centreSamples) score+=ink[i+offset]*0.32;
    score-=0.012*(x*x+y*y);
    if(score>best.score) best={x,y,score};
  }
  const area=pixels.filter(p=>Math.hypot(p.x-best.x,p.y-best.y)<12);
  return {...best,score:best.score+0.012*(best.x**2+best.y**2),area};
}
function circle(radius) {
  return Array.from({length:32},(_,i)=>{
    const a=i*Math.PI/16;
    return Math.round(Math.cos(a)*radius)+81*Math.round(Math.sin(a)*radius);
  });
}
const rimSamples=[...circle(10),...circle(12)];
const edgeSamples=[...circle(16),...circle(17)];
const centreSamples=[...circle(3),...circle(5)];

function vector(points, angle) {
  const sin=Math.sin(angle), cos=Math.cos(angle);
  const rotated=points.map(([x,y])=>[x*cos-y*sin,y*cos+x*sin]);
  const xs=rotated.map(p=>p[0]), ys=rotated.map(p=>p[1]);
  const left=Math.min(...xs), top=Math.min(...ys);
  const w=Math.max(...xs)-left+1, h=Math.max(...ys)-top+1;
  const bins=new Float32Array(144);
  for(const [x,y] of rotated) {
    const u=(x-left+0.5)*10/w+0.5, v=(y-top+0.5)*10/h+0.5;
    const i=Math.floor(u)+12*Math.floor(v);
    const a=u%1,b=v%1;
    bins[i]+=(1-a)*(1-b);
    bins[i+1]+=a*(1-b);
    bins[i+12]+=(1-a)*b;
    bins[i+13]+=a*b;
  }
  const norm=Math.hypot(...bins);
  return {bins:bins.map(n=>n/norm),ratio:w/h};
}

const numbers=[2,3,4,5,6,8,9,10,11,12];
export function templates(canvas) {
  canvas.width=canvas.height=64;
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  const result=[];
  for(const font of ['serif','sans-serif','Georgia']) for(const bold of ['','bold ']) {
    ctx.font=bold+'30px '+font;
    for(const n of numbers) {
      ctx.clearRect(0,0,64,64);
      ctx.fillText(String(n),3,40);
      const data=ctx.getImageData(0,0,64,64).data;
      const points=[];
      for(let i=0;i<4096;i++) if(data[i*4+3]>100) points.push([i%64,i>>6]);
      result.push({n,...vector(points,0)});
    }
  }
  return result;
}

export function readNumber(t,refs) {
  if(t.score<33 || t.area.length<300) return {};
  const levels=t.area.map(p=>p.g).sort((a,b)=>a-b);
  const light=levels[Math.floor(levels.length*0.7)];
  const dark=levels[Math.floor(levels.length*0.035)];
  if(light-dark<42) return {};
  const marks=t.area.filter(p=>p.g<dark+(light-dark)*0.43);
  if(marks.length<12 || marks.length>165) return {};
  const red=marks.filter(p=>p.r-p.g>65).length>marks.length*0.5;
  const groups=components(marks);
  const points=marks.filter(p=>groups.some(g=>g.size>=groups[0].size*0.25 && g.has(p.y*81+p.x))).map(p=>[p.x,p.y]);
  const scores=new Map();
  const candidates=refs.filter(r=>red===[6,8].includes(r.n));
  for(let i=0;i<72;i++) {
    const v=vector(points,i*Math.PI/36);
    for(const ref of candidates) {
      let score=0;
      for(let k=0;k<144;k++) score+=ref.bins[k]*v.bins[k];
      score-=0.14*Math.abs(Math.log(v.ratio/ref.ratio));
      scores.set(ref.n,Math.max(scores.get(ref.n)??0,score));
    }
  }
  // A second substantial ink component favours a two-digit token.
  if (!red && groups[1]?.size > groups[0].size*0.55) {
    for (const n of [10,11,12]) scores.set(n, scores.get(n)+0.04);
  }
  const [[n,score],[,second]]=[...scores].sort((a,b)=>b[1]-a[1]);
  return {number:score>=0.70?n:null,score,margin:score-second};
}

// Use relative colours within one board to reduce sensitivity to warm room light.
// The piece supply constrains terrain estimates, never the number readings.
function inferTerrain(rows) {
  const count=rows.length===30 ? 6 : 4;
  const remaining=new Set(rows);
  function assign(terrain,n,rank) {
    const ordered=[...remaining].sort((a,b)=>rank(b)-rank(a));
    for(const row of ordered.slice(0,n)) {
      row.terrain=terrain;
      remaining.delete(row);
    }
  }
  assign('desert',count===6?2:1, r=>-Math.abs(r.gb-60)*0.45-r.variation*2-r.tokenScore-Math.abs(r.rg-32));
  assign('mountains',count-1,r=>-r.gb-Math.max(0,r.rg-30)*0.4);
  assign('pasture',count,r=>r.light-r.rg*2+r.gb*0.25);
  assign('forest',count,r=>-r.rg*2.4-r.light*0.5);
  assign('hills',count-1,r=>r.rg-r.gb*0.75-r.light*0.32);
  assign('fields',count,()=>0);
}

export function scanBoard(frame,shape,points,refs) {
  const project=projection(shape,points);
  const rows=shape.hexes.map(hex=>{
    const pixels=sample(frame,project,hex);
    if(pixels.length<4400) throw Error('Part of the grid falls outside the photo. Check the four centres.');
    const [rg,gb,light,variation]=features(pixels);
    const t=token(pixels);
    return {hex,rg,gb,light,variation,tokenScore:t.score,read:readNumber(t,refs)};
  });
  inferTerrain(rows);
  return rows.map(({hex,terrain,read})=>({
    hex,terrain,number:terrain==='desert'?null:read.number??null,
    uncertain:terrain==='desert' || !read.number || read.margin<0.035 || read.score<0.74,
  }));
}

function components(marks) {
  const rest=new Set(marks.map(p=>p.y*81+p.x));
  const groups=[];
  for(const start of rest) {
    const group=new Set([start]);
    rest.delete(start);
    for(const i of group) {
      for(const delta of [-82,-81,-80,-1,1,80,81,82]) {
        if(rest.delete(i+delta)) group.add(i+delta);
      }
    }
    groups.push(group);
  }
  return groups.sort((a,b)=>b.size-a.size);
}
