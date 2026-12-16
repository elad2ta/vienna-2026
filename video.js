// Trip video: picks the best photos (Yael first, then the family, no near-duplicates), brightens faded ones,
// and records a vertical video with falling snow, day cards and an original 80s-style Christmas tune.
// Everything runs on the phone; photos never leave it.

export const cfg = { FA: "https://cdn.jsdelivr.net/npm/@vladmandic/face-api@1.7.13" };

const VW = 720, VH = 1280, FPS = 30;
const T = { intro: 5, day: 2.5, photo: 3, outro: 6.5, fade: 0.6 };
const C = { pine:"#173d2e", red:"#c41e3a", gold:"#d8ad45", cream:"#f6ecd4" };
const FONT = '"Fredoka","Varela Round","Arial Hebrew",Arial,sans-serif';
const CANDLE = ["", "ראשון", "שני", "שלישי", "רביעי", "חמישי", "שישי", "שביעי", "שמיני"];
const BULBS = ["#ffd45a", "#e4626f", "#7ee2a8", "#fff1c9", "#8fb4ff"];

const loadImg = src => new Promise((ok, bad) => { const im = new Image(); im.onload = () => ok(im); im.onerror = bad; im.src = src; });
const canvas = (w, h) => { const c = document.createElement("canvas"); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const ease = p => p < .5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;

/* ---------------- choosing photos: Yael first ---------------- */
let FA = null;
async function faceLib(){
  if (FA) return FA;
  try {
    const f = await import(cfg.FA + "/dist/face-api.esm.js"), M = cfg.FA + "/model";
    try { await f.tf.setBackend("webgl"); } catch (e) {}
    await f.tf.ready();
    await Promise.all([f.nets.ssdMobilenetv1.loadFromUri(M), f.nets.faceLandmark68Net.loadFromUri(M), f.nets.faceRecognitionNet.loadFromUri(M), f.nets.faceExpressionNet.loadFromUri(M)]);
    return FA = f;
  } catch (e) { console.log("[video] no face library", e && e.message); return null; }
}
function dhash(im){
  const c = canvas(9, 8), g = c.getContext("2d"); g.drawImage(im, 0, 0, 9, 8);
  const d = g.getImageData(0, 0, 9, 8).data, bits = [];
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { const a = (y * 9 + x) * 4, b = a + 4; bits.push(d[a] + d[a+1] + d[a+2] > d[b] + d[b+1] + d[b+2] ? 1 : 0); }
  return bits;
}
const hamming = (a, b) => a.reduce((s, x, i) => s + (x !== b[i]), 0);
const dist = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += (a[i] - b[i]) ** 2; return Math.sqrt(s); };
function quality(im){
  const w = 160, h = Math.round(160 * im.height / im.width), c = canvas(w, h), g = c.getContext("2d"); g.drawImage(im, 0, 0, w, h);
  const d = g.getImageData(0, 0, w, h).data, L = new Float32Array(w * h);
  let sum = 0; for (let i = 0; i < w * h; i++) { L[i] = .299 * d[i*4] + .587 * d[i*4+1] + .114 * d[i*4+2]; sum += L[i]; }
  const mean = sum / (w * h); let v = 0, lap = 0, n = 0;
  for (let i = 0; i < w * h; i++) v += (L[i] - mean) ** 2;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; const l = 4 * L[i] - L[i-1] - L[i+1] - L[i-w] - L[i+w]; lap += l * l; n++; }
  return clamp(Math.sqrt(lap / n) / 25, 0, 1.2) + clamp(Math.sqrt(v / (w * h)) / 60, 0, .8) - (mean < 35 || mean > 235 ? 1 : 0);
}
function crop(im, b){
  const s = Math.max(b.width, b.height) * 1.5, c = canvas(120, 120), g = c.getContext("2d");
  g.drawImage(im, b.x + b.width / 2 - s / 2, b.y + b.height / 2 - s / 2, s, s, 0, 0, 120, 120);
  return c.toDataURL("image/jpeg", .85);
}

// What is in each photo (kept for this visit, so changing the choice is quick).
const A = new Map();
let haveFaces = false;
export async function analyze(photos, onProgress = () => {}){
  const f = await faceLib(); haveFaces = !!f;
  for (let i = 0; i < photos.length; i++) {
    const p = photos[i]; onProgress(i + 1, photos.length);
    if (A.has(p.id)) continue;
    try {
      const im = await loadImg(p.thumb), faces = [];
      if (f) try {
        const r = await f.detectAllFaces(im, new f.SsdMobilenetv1Options({ minConfidence: .45 })).withFaceLandmarks().withFaceExpressions().withFaceDescriptors();
        r.forEach(x => { const b = x.detection.box; faces.push({ desc: Array.from(x.descriptor), happy: x.expressions.happy || 0, area: b.width * b.height / (im.width * im.height), box: { x: b.x, y: b.y, width: b.width, height: b.height }, im }); });
      } catch (e) {}
      A.set(p.id, { p, hash: dhash(im), q: quality(im), faces });
    } catch (e) {}
  }
  return haveFaces;
}
// The people who appear most, as face pictures, to ask who Yael is.
export function people(max = 8){
  const groups = [];
  A.forEach(a => a.faces.forEach(fc => {
    if (fc.area < .003) return;
    let best = null, bd = 9;
    groups.forEach(g => { const d = dist(g.mean, fc.desc); if (d < bd) { bd = d; best = g; } });
    if (best && bd < .5) { best.faces.push(fc); best.mean = best.mean.map((v, i) => v + (fc.desc[i] - v) / best.faces.length); }
    else groups.push({ mean: fc.desc.slice(), faces: [fc] });
  }));
  return groups.sort((a, b) => b.faces.length - a.faces.length).slice(0, max).map(g => {
    const top = g.faces.slice().sort((a, b) => b.area - a.area)[0];
    return { mean: g.mean, count: g.faces.length, face: crop(top.im, top.box) };
  });
}
function yaelIn(a, yael){
  if (!yael) return null;
  let best = null;
  a.faces.forEach(fc => { if (dist(fc.desc, yael) < .52 && (!best || fc.area > best.area)) best = fc; });
  return best;
}
function score(a, yael){
  const y = yaelIn(a, yael), n = a.faces.length;
  return (y ? 6 + Math.min(y.area, .25) * 16 + y.happy * 1.2 : 0) + (n ? 2 + Math.min(n, 5) * .3 : 0) + a.q;
}

// photos: [{id, thumb, day, taken}] → ids to use, in story order. seconds: target video length.
export function pickPhotos(photos, days, { seconds = 120, yael = null } = {}){
  const info = photos.map(p => A.get(p.id)).filter(Boolean).map(a => ({ a, p: a.p, s: score(a, yael), y: !!yaelIn(a, yael), people: a.faces.length > 0 }));
  const kept = [];
  info.slice().sort((x, z) => z.s - x.s).forEach(x => {
    const dup = kept.some(k => { const h = hamming(k.a.hash, x.a.hash); return h <= 10 || (h <= 18 && k.p.day === x.p.day && x.p.taken && k.p.taken && Math.abs(x.p.taken - k.p.taken) < 120000); });
    if (!dup) kept.push(x);
  });
  const used = days.filter(d => kept.some(k => k.p.day === d.label)), extra = kept.some(k => !days.some(d => d.label === k.p.day));
  const n = Math.max(6, Math.floor((seconds - T.intro - T.outro - (used.length + (extra ? 1 : 0)) * T.day) / T.photo));
  const groups = {}; kept.forEach(k => (groups[k.p.day] = groups[k.p.day] || []).push(k));
  const keys = Object.keys(groups), total = kept.length, chosen = [], quota = {};
  keys.forEach(k => quota[k] = Math.min(groups[k].length, Math.max(2, Math.round(n * groups[k].length / total))));
  let sum = keys.reduce((s, k) => s + quota[k], 0);
  while (sum > n) { const k = keys.filter(k => quota[k] > 1).sort((a, b) => quota[b] - quota[a])[0]; if (!k) break; quota[k]--; sum--; }
  while (sum < n) { const k = keys.filter(k => quota[k] < groups[k].length).sort((a, b) => groups[b].length / quota[b] - groups[a].length / quota[a])[0]; if (!k) break; quota[k]++; sum++; }
  keys.forEach(k => {
    const g = groups[k].sort((a, b) => b.s - a.s), q = quota[k], pick = [];
    const add = (cond, max) => g.forEach(x => { if (pick.length < Math.min(q, max) && cond(x) && !pick.includes(x)) pick.push(x); });
    add(x => x.y, Math.ceil(q * .75));                       // Yael
    add(x => x.people, q);                                   // family
    add(() => true, pick.length + Math.max(1, Math.round(q * .15)));   // a view or two
    add(() => true, q);
    chosen.push(...pick);
  });
  return { ids: chosen.map(x => x.p.id), withYael: chosen.filter(x => x.y).length, detector: haveFaces, duplicates: info.length - kept.length };
}
// Story order: each day opens with its best photo of Yael; the very best one is the cover.
export function storyOrder(photos, days, yael = null){
  const order = d => { const i = days.findIndex(x => x.label === d); return i < 0 ? 99 : i; };
  const rows = photos.map(p => { const a = A.get(p.id); return { p, s: a ? score(a, yael) : 0, y: a ? !!yaelIn(a, yael) : false }; });
  rows.sort((a, b) => order(a.p.day) - order(b.p.day) || (a.p.taken || 0) - (b.p.taken || 0));
  const out = [];
  [...new Set(rows.map(r => r.p.day))].forEach(d => {
    const g = rows.filter(r => r.p.day === d), lead = g.filter(r => r.y).sort((a, b) => b.s - a.s)[0];
    if (lead) out.push(lead, ...g.filter(r => r !== lead)); else out.push(...g);
  });
  const cover = rows.slice().sort((a, b) => (b.y - a.y) || (b.s - a.s))[0];
  return out.map(r => Object.assign({}, r.p, { yael: r.y, cover: r === cover }));
}

/* ---------------- brightening faded photos ---------------- */
function enhance(im, maxW, maxH){
  const s = Math.min(1, maxW / im.width, maxH / im.height), c = canvas(im.width * s, im.height * s), g = c.getContext("2d");
  g.drawImage(im, 0, 0, c.width, c.height);
  const id = g.getImageData(0, 0, c.width, c.height), d = id.data, hist = new Uint32Array(256);
  let cnt = 0, sum = 0;
  for (let i = 0; i < d.length; i += 16) { const l = (d[i] * 77 + d[i+1] * 150 + d[i+2] * 29) >> 8; hist[l]++; cnt++; sum += l; }
  let lo = 0, hi = 255, acc = 0;
  for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc > cnt * .006) { lo = v; break; } }
  acc = 0; for (let v = 255; v >= 0; v--) { acc += hist[v]; if (acc > cnt * .006) { hi = v; break; } }
  lo = Math.min(lo, 60); hi = Math.max(hi, 190);
  const k = Math.min(1.7, 255 / Math.max(1, hi - lo));
  const mean = clamp(((sum / cnt) - lo) * k / 255, .05, .95), gamma = clamp(Math.log(.48) / Math.log(mean), .75, 1.35);
  const lut = new Uint8ClampedArray(256);
  for (let v = 0; v < 256; v++) lut[v] = 255 * Math.pow(clamp((v - lo) * k / 255, 0, 1), gamma);
  const sat = 1.18;
  for (let i = 0; i < d.length; i += 4) {
    const r = lut[d[i]], gg = lut[d[i+1]], b = lut[d[i+2]], l = .299 * r + .587 * gg + .114 * b;
    d[i] = l + (r - l) * sat; d[i+1] = l + (gg - l) * sat; d[i+2] = l + (b - l) * sat;
  }
  g.putImageData(id, 0, 0);
  return c;
}
function backdrop(src){
  const sm = canvas(VW / 8, VH / 8), g = sm.getContext("2d"), ar = src.width / src.height;
  const w = ar > VW / VH ? sm.height * ar : sm.width, h = w / ar;
  g.filter = "blur(4px)"; g.drawImage(src, (sm.width - w) / 2, (sm.height - h) / 2, w, h);
  const c = canvas(VW, VH), G = c.getContext("2d"); G.imageSmoothingQuality = "high";
  G.drawImage(sm, -VW * .05, -VH * .05, VW * 1.1, VH * 1.1);
  G.fillStyle = "rgba(10,30,22,.45)"; G.fillRect(0, 0, VW, VH);
  return c;
}

/* ---------------- drawing ---------------- */
function txt(g, s, x, y, size, color, weight = 700){
  g.font = weight + " " + size + "px " + FONT; g.fillStyle = color; g.textAlign = "center"; g.direction = "rtl"; g.fillText(s, x, y);
}
function makeSnow(n){ return Array.from({ length: n }, () => ({ x: Math.random() * VW, y: Math.random() * VH, r: 1.5 + Math.random() * 4, s: 30 + Math.random() * 70, w: Math.random() * 6 })); }
function drawSnow(g, flakes, t, alpha){
  g.save(); g.fillStyle = "rgba(255,255,255," + alpha + ")"; g.shadowColor = "rgba(255,255,255,.8)"; g.shadowBlur = 6;
  flakes.forEach(f => { const y = (f.y + t * f.s) % (VH + 20) - 10, x = f.x + Math.sin(t * .8 + f.w) * 14; g.beginPath(); g.arc(x, y, f.r, 0, Math.PI * 2); g.fill(); });
  g.restore();
}
function lights(g, y, t){
  g.strokeStyle = "rgba(246,236,212,.45)"; g.lineWidth = 2;
  g.beginPath(); for (let x = 20; x <= VW - 20; x += 10) { const yy = y + Math.sin(x / 50) * 6; x === 20 ? g.moveTo(x, yy) : g.lineTo(x, yy); } g.stroke();
  for (let i = 0, x = 34; x < VW - 20; x += 46, i++) {
    const col = BULBS[i % BULBS.length], on = .55 + .45 * Math.sin(t * 3 + i * 1.7);
    g.save(); g.globalAlpha = on; g.shadowColor = col; g.shadowBlur = 16; g.fillStyle = col;
    g.beginPath(); g.ellipse(x, y + Math.sin(x / 50) * 6 + 10, 6, 9, 0, 0, Math.PI * 2); g.fill(); g.restore();
  }
}
function menorah(g, cx, y, lit, t){
  const gap = 40, base = y;
  g.fillStyle = C.gold; g.fillRect(cx - 4 * gap - 16, base, 8 * gap + 32, 9); g.fillRect(cx - 7, base, 14, 56); g.fillRect(cx - 60, base + 56, 120, 12);
  for (let i = 0; i < 9; i++) {
    const x = cx + (i - 4) * gap, sh = i === 4, h = sh ? 74 : 54, on = sh || (i > 4 ? 8 - i : 7 - i) < lit;   // candles go in from the right
    g.fillStyle = on ? C.cream : "rgba(246,236,212,.25)"; g.fillRect(x - 6, base - h, 12, h);
    if (on) { const fl = 1 + .12 * Math.sin(t * 12 + i * 2);
      g.save(); g.shadowColor = "#ffb52e"; g.shadowBlur = 22; g.fillStyle = "#ffc547";
      g.beginPath(); g.ellipse(x, base - h - 14, 8, 14 * fl, 0, 0, Math.PI * 2); g.fill(); g.restore(); }
  }
}
function polaroid(g, src, cx, cy, w, h, rot){
  const b = Math.round(Math.min(w, h) * .03) + 6;
  g.save(); g.translate(cx, cy); g.rotate(rot);
  g.shadowColor = "rgba(0,0,0,.45)"; g.shadowBlur = 30; g.shadowOffsetY = 10;
  g.fillStyle = "#fff"; g.fillRect(-w / 2 - b, -h / 2 - b, w + 2 * b, h + 2 * b);
  g.shadowColor = "transparent"; g.drawImage(src, -w / 2, -h / 2, w, h); g.restore();
}

/* ---------------- music: an original 80s-style Christmas pop tune (synths, sleigh bells, drum machine) ---------------- */
const NOTE = n => 440 * Math.pow(2, (n - 69) / 12);
const N = s => { const m = /^([A-G])(#?)(\d)$/.exec(s); return 12 * (+m[3] + 1) + { C:0, D:2, E:4, F:5, G:7, A:9, B:11 }[m[1]] + (m[2] ? 1 : 0); };
// [note, beats]; "-" is a rest. Four bars each, over D – Bm – Em – A.
const VERSE = [
  [["A4",.5],["D5",.5],["E5",.5],["F#5",1],["E5",.5],["D5",1]], [["D5",.5],["C#5",.5],["B4",1],["F#4",1.5],["-",.5]],
  [["G4",.5],["B4",.5],["E5",1],["D5",.5],["E5",.5],["G5",1]], [["F#5",1],["E5",1],["C#5",1],["A4",1]],
  [["A4",.5],["D5",.5],["E5",.5],["F#5",1],["A5",.5],["B5",1]], [["A5",.5],["F#5",.5],["D5",1],["B4",1.5],["-",.5]],
  [["B4",.5],["E5",.5],["G5",1],["F#5",.5],["E5",.5],["D5",1]], [["E5",1.5],["F#5",.5],["E5",2]] ];
const CHORUS = [
  [["F#5",1],["A5",1],["B5",1],["A5",1]], [["F#5",1.5],["D5",.5],["B4",2]],
  [["G5",1],["B5",1],["A5",1],["G5",.5],["F#5",.5]], [["E5",2],["C#5",1],["A4",1]],
  [["F#5",1],["A5",1],["D6",1],["C#6",.5],["B5",.5]], [["A5",1.5],["F#5",.5],["D5",2]],
  [["E5",1],["G5",1],["F#5",1],["E5",1]], [["D5",3],["-",1]] ];
const PROG = ["D", "Bm", "Em", "A"];
const CHORD = { D:[62,66,69], Bm:[59,62,66], Em:[59,64,67], A:[57,61,64] };
const ROOT = { D:38, Bm:35, Em:40, A:33 };

function music(ctx, dest, start, dur){
  const bpm = 108, beat = 60 / bpm, bar = beat * 4;
  const master = ctx.createGain(), comp = ctx.createDynamicsCompressor();
  master.gain.setValueAtTime(0, start); master.gain.linearRampToValueAtTime(.75, start + 1.5);
  master.gain.setValueAtTime(.75, start + dur - 3.5); master.gain.linearRampToValueAtTime(0, start + dur);
  master.connect(comp); comp.connect(dest);
  // a little room (gated 80s reverb for the snare, a softer one for the rest)
  const ir = (len, decay) => { const b = ctx.createBuffer(2, ctx.sampleRate * len, ctx.sampleRate); for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, decay); } return b; };
  const room = ctx.createConvolver(); room.buffer = ir(2.2, 3); const roomG = ctx.createGain(); roomG.gain.value = .28; room.connect(roomG); roomG.connect(master);
  const gate = ctx.createConvolver(); gate.buffer = ir(.35, .6); const gateG = ctx.createGain(); gateG.gain.value = .5; gate.connect(gateG); gateG.connect(master);
  const noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate); const nd = noise.getChannelData(0); for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
  const out = (node, wet = 0) => { node.connect(master); if (wet) { const s = ctx.createGain(); s.gain.value = wet; node.connect(s); s.connect(room); } };
  const env = (gn, t, a, peak, hold, rel) => { gn.gain.setValueAtTime(0, t); gn.gain.linearRampToValueAtTime(peak, t + a); gn.gain.setValueAtTime(peak, t + a + hold); gn.gain.exponentialRampToValueAtTime(.0001, t + a + hold + rel); };

  // warm pad: detuned saws through a soft filter
  const pad = (notes, t, len, bright) => notes.forEach(m => [-7, 0, 7].forEach(dt => {
    const o = ctx.createOscillator(), f = ctx.createBiquadFilter(), gn = ctx.createGain();
    o.type = "sawtooth"; o.frequency.value = NOTE(m); o.detune.value = dt; f.type = "lowpass"; f.frequency.value = bright ? 2200 : 1300; f.Q.value = .4;
    env(gn, t, .35, .022, len - .5, .6); o.connect(f); f.connect(gn); out(gn, .5); o.start(t); o.stop(t + len + .7); }));
  // 80s electric piano / bell (FM)
  const ep = (m, t, vol, len) => {
    const c = ctx.createOscillator(), mod = ctx.createOscillator(), mg = ctx.createGain(), gn = ctx.createGain();
    c.frequency.value = NOTE(m); mod.frequency.value = NOTE(m) * 14; mg.gain.setValueAtTime(NOTE(m) * 1.4, t); mg.gain.exponentialRampToValueAtTime(1, t + .4);
    mod.connect(mg); mg.connect(c.frequency); env(gn, t, .003, vol, .02, len); c.connect(gn); out(gn, .6);
    c.start(t); mod.start(t); c.stop(t + len + .1); mod.stop(t + len + .1); };
  // lead synth: soft square with vibrato, doubled by a bell an octave up
  const lead = (m, t, len) => {
    const o = ctx.createOscillator(), o2 = ctx.createOscillator(), f = ctx.createBiquadFilter(), gn = ctx.createGain(), lfo = ctx.createOscillator(), lg = ctx.createGain();
    o.type = "square"; o2.type = "sawtooth"; o.frequency.value = o2.frequency.value = NOTE(m); o2.detune.value = 8;
    lfo.frequency.value = 5.5; lg.gain.value = 6; lfo.connect(lg); lg.connect(o.detune); lg.connect(o2.detune);
    f.type = "lowpass"; f.frequency.setValueAtTime(3200, t); f.frequency.exponentialRampToValueAtTime(1500, t + len);
    env(gn, t, .02, .07, Math.max(.05, len - .12), .25); o.connect(f); o2.connect(f); f.connect(gn); out(gn, .55);
    [o, o2, lfo].forEach(x => { x.start(t); x.stop(t + len + .4); });
    ep(m + 12, t, .045, .9); };
  const bass = (m, t, len) => {
    const o = ctx.createOscillator(), f = ctx.createBiquadFilter(), gn = ctx.createGain();
    o.type = "sawtooth"; o.frequency.value = NOTE(m); f.type = "lowpass"; f.frequency.setValueAtTime(900, t); f.frequency.exponentialRampToValueAtTime(250, t + len);
    env(gn, t, .005, .3, len * .6, .08); o.connect(f); f.connect(gn); out(gn); o.start(t); o.stop(t + len + .1); };
  const kick = t => { const o = ctx.createOscillator(), gn = ctx.createGain(); o.frequency.setValueAtTime(120, t); o.frequency.exponentialRampToValueAtTime(42, t + .14); env(gn, t, .002, .8, .01, .2); o.connect(gn); out(gn); o.start(t); o.stop(t + .3); };
  const nz = (t, vol, type, freq, q, rel, send) => { const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), gn = ctx.createGain(); s.buffer = noise; f.type = type; f.frequency.value = freq; f.Q.value = q; env(gn, t, .001, vol, .005, rel); s.connect(f); f.connect(gn); out(gn); if (send) gn.connect(send); s.start(t, Math.random() * .5); s.stop(t + rel + .1); };
  const snare = t => { nz(t, .32, "bandpass", 1900, .8, .16, gate); const o = ctx.createOscillator(), gn = ctx.createGain(); o.frequency.value = 190; env(gn, t, .001, .18, .01, .08); o.connect(gn); out(gn); o.start(t); o.stop(t + .15); };
  const hat = (t, v) => nz(t, v, "highpass", 8000, .7, .04);
  const sleigh = (t, v) => { nz(t, v, "bandpass", 6500, 3, .09); nz(t + .012, v * .7, "bandpass", 9500, 4, .07); };

  // Form: intro, verse, chorus, verse, chorus, chorus... (a bar is 4 beats over D – Bm – Em – A)
  const plan = []; ["intro", "verse", "chorus", "verse", "chorus", "chorus", "verse", "chorus"].forEach(sec => { for (let i = 0; i < (sec === "intro" ? 4 : 8); i++) plan.push([sec, i]); });
  for (let b = 0; b * bar < dur + bar; b++) {
    const t0 = start + b * bar; if (t0 > start + dur) break;
    const [sec, i] = plan[b % plan.length], ch = PROG[b % 4], last = t0 + bar > start + dur - 2;
    pad(CHORD[ch], t0, bar, sec === "chorus");
    if (sec === "intro") { CHORD[ch].concat(CHORD[ch][0] + 12).forEach((m, k) => ep(m + 12, t0 + k * beat, .07, 1.2)); }
    for (let e = 0; e < 8; e++) {                       // eighth notes
      const t = t0 + e * beat / 2;
      if (sec !== "intro" || b >= 2) { bass(ROOT[ch] + (e % 2 ? 12 : 0), t, beat / 2); hat(t, e % 2 ? .05 : .035); }
      sleigh(t, sec === "chorus" ? .05 : .03); sleigh(t + beat / 4, sec === "chorus" ? .035 : .02);
    }
    if (sec !== "intro") { kick(t0); kick(t0 + beat * 1.5); kick(t0 + beat * 2); snare(t0 + beat); snare(t0 + beat * 3); }
    if (sec === "intro") continue;
    let t = t0; (sec === "chorus" ? CHORUS : VERSE)[i].forEach(([s, d]) => { if (s !== "-") lead(N(s), t, d * beat * .95); t += d * beat; });
    if (last) { CHORD.D.forEach(m => ep(m + 12, t0 + bar, .06, 2.5)); }
  }
}

/* ---------------- the video ---------------- */
// photos: [{src: async()=>dataURL, day}] in story order. ctx: an AudioContext made during the tap.
export async function makeVideo({ photos, days, ctx, title = "בת המצווה של יעל", subtitle = "וינה · חנוכה 2026", onProgress = () => {}, preview = null, cancelled = () => false }){
  try { await Promise.all(["700 80px Fredoka", "500 40px Fredoka"].map(f => document.fonts.load(f))); } catch (e) {}
  // Prepare every photo once: brightened, plus a soft blurred background. Kept small to spare the phone's memory.
  const items = [];
  for (let i = 0; i < photos.length; i++) {
    if (cancelled()) throw new Error("cancelled");
    onProgress("מכין תמונות", i + 1, photos.length);
    try { const im = await loadImg(await photos[i].src()); const fg = enhance(im, VW * 1.15, VH * .9);
      items.push({ fg, bg: backdrop(fg), day: photos[i].day, cover: !!photos[i].cover, yael: !!photos[i].yael }); } catch (e) {}
  }
  if (!items.length) throw new Error("no photos");
  // Timeline
  const seg = []; let t = 0;
  const add = (type, dur, extra) => { seg.push(Object.assign({ type, t0: t, dur }, extra)); t += dur; };
  add("intro", T.intro, { cover: items.find(it => it.cover) || items.slice().sort((a, b) => (b.fg.width / b.fg.height < 1) - (a.fg.width / a.fg.height < 1))[0] });
  let last = null, k = 0;
  items.forEach(it => {
    if (it.day !== last) { add("day", T.day, { d: days.find(x => x.label === it.day) || null }); last = it.day; }
    add("photo", T.photo, { it, k: k++ });
  });
  const pool = items.filter(it => it.yael).length >= 4 ? items.filter(it => it.yael) : items;
  const pick = pool.length <= 4 ? pool : [0, 1, 2, 3].map(j => pool[Math.floor((j + .5) * pool.length / 4)]);
  add("outro", T.outro, { pick });
  const total = t;

  const cv = preview || canvas(VW, VH); cv.width = VW; cv.height = VH;
  const g = cv.getContext("2d"), flakes = makeSnow(90);
  function drawSeg(s, lt){
    const p = lt / s.dur;
    if (s.type === "photo") {
      const { fg, bg } = s.it, dir = s.k % 2 ? 1 : -1;
      g.drawImage(bg, 0, 0);
      const ar = fg.width / fg.height, maxW = VW - 70, maxH = VH - 260;
      let w = maxW, h = w / ar; if (h > maxH) { h = maxH; w = h * ar; }
      const z = 1 + .06 * ease(p);
      polaroid(g, fg, VW / 2 + dir * 14 * (p - .5), VH / 2 - 10 + 10 * (p - .5), w * z, h * z, dir * .012);
      const d = days.find(x => x.label === s.it.day);
      if (d) { g.save(); g.globalAlpha = .9; txt(g, "יום " + d.dow + " · " + d.label, VW / 2, VH - 70, 34, C.cream, 600); g.restore(); }
    } else if (s.type === "day") {
      g.fillStyle = C.pine; g.fillRect(0, 0, VW, VH); lights(g, 70, lt);
      const pop = ease(clamp(lt / .5, 0, 1));
      g.save(); g.translate(VW / 2, 470); g.scale(.6 + .4 * pop, .6 + .4 * pop);
      g.fillStyle = C.red; g.beginPath(); g.arc(0, 0, 140, 0, Math.PI * 2); g.fill(); g.strokeStyle = C.gold; g.lineWidth = 6; g.stroke();
      txt(g, s.d ? s.d.label : "❄", 0, 34, 100, "#fff"); g.restore();
      if (s.d) {
        txt(g, "יום " + s.d.dow, VW / 2, 720, 80, C.gold);
        if (s.d.candles) { txt(g, "נר " + (CANDLE[s.d.candles] || s.d.candles) + " של חנוכה", VW / 2, 800, 46, C.cream, 500); menorah(g, VW / 2, 1010, s.d.candles, lt); }
      } else txt(g, "עוד רגעים", VW / 2, 720, 80, C.gold);
    } else if (s.type === "intro") {
      g.fillStyle = C.pine; g.fillRect(0, 0, VW, VH);
      g.strokeStyle = C.gold; g.lineWidth = 5; g.strokeRect(28, 28, VW - 56, VH - 56); lights(g, 80, lt);
      const a = ease(clamp(lt / 1.2, 0, 1));
      g.save(); g.globalAlpha = a; txt(g, title, VW / 2, 260 - 20 * (1 - a), 74, C.gold); txt(g, subtitle, VW / 2, 330, 38, C.cream, 500); g.restore();
      const f = s.cover.fg, ar = f.width / f.height, b = ease(clamp((lt - .6) / 1.2, 0, 1));
      let w = 560, h = w / ar; if (h > 700) { h = 700; w = h * ar; }
      g.save(); g.globalAlpha = b; polaroid(g, f, VW / 2, 760 + 40 * (1 - b), w * (1 + .04 * p), h * (1 + .04 * p), -.03); g.restore();
    } else {
      g.fillStyle = C.pine; g.fillRect(0, 0, VW, VH);
      g.strokeStyle = C.gold; g.lineWidth = 5; g.strokeRect(28, 28, VW - 56, VH - 56); lights(g, 80, lt);
      const spots = [[200, 330, -.06], [520, 360, .05], [210, 700, .04], [510, 730, -.05]];
      s.pick.forEach((it, j) => { const a = ease(clamp((lt - j * .35) / .6, 0, 1)); if (!a) return;
        const f = it.fg, ar = f.width / f.height; let w = 270, h = w / ar; if (h > 300) { h = 300; w = h * ar; }
        g.save(); g.globalAlpha = a; polaroid(g, f, spots[j][0], spots[j][1] + 30 * (1 - a), w, h, spots[j][2]); g.restore(); });
      const a = ease(clamp((lt - 1.6) / .8, 0, 1));
      g.save(); g.globalAlpha = a; txt(g, "מזל טוב, יעל!", VW / 2, 1010, 92, C.gold); txt(g, subtitle, VW / 2, 1080, 38, C.cream, 500); g.restore();
    }
  }
  function frame(now){
    let i = seg.findIndex(s => now < s.t0 + s.dur); if (i < 0) i = seg.length - 1;
    const s = seg[i], lt = now - s.t0;
    drawSeg(s, lt);
    if (i > 0 && lt < T.fade) { g.save(); g.globalAlpha = 1 - lt / T.fade; drawSeg(seg[i - 1], seg[i - 1].dur + lt); g.restore(); }
    drawSnow(g, flakes, now, s.type === "photo" ? .7 : .9);
    if (now > total - 1) { g.fillStyle = "rgba(0,0,0," + clamp(now - (total - 1), 0, 1) + ")"; g.fillRect(0, 0, VW, VH); }
  }

  // Record in real time: picture from the canvas, sound from the tune.
  frame(0);
  const dest = ctx.createMediaStreamDestination();
  if (ctx.state !== "running") try { await ctx.resume(); } catch (e) {}
  const stream = new MediaStream([...cv.captureStream(FPS).getVideoTracks(), ...dest.stream.getAudioTracks()]);
  const types = ["video/mp4;codecs=avc1.42E01E,mp4a.40.2", "video/mp4", "video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"];
  const mime = types.find(m => window.MediaRecorder && MediaRecorder.isTypeSupported(m)) || "";
  const rec = new MediaRecorder(stream, Object.assign({ videoBitsPerSecond: 2500000 }, mime ? { mimeType: mime } : {}));
  const chunks = []; rec.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
  const stopped = new Promise(ok => rec.onstop = ok);
  let lock = null; try { lock = await navigator.wakeLock.request("screen"); } catch (e) {}
  const start = ctx.currentTime + .25;
  music(ctx, dest, start, total);
  await new Promise(ok => setTimeout(ok, 250));
  rec.start(1000);
  const t0 = performance.now();
  await new Promise(ok => {
    const step = () => {
      const now = (performance.now() - t0) / 1000;
      if (cancelled()) return ok();
      frame(Math.min(now, total));
      onProgress("מקליט", Math.min(now, total), total);
      if (now >= total + .2) return ok();
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
  rec.stop(); await stopped;
  try { lock && lock.release(); } catch (e) {}
  if (cancelled()) throw new Error("cancelled");
  const type = (mime || chunks[0] && chunks[0].type || "video/webm").split(";")[0];
  return { blob: new Blob(chunks, { type }), ext: type.includes("mp4") ? "mp4" : "webm", seconds: total };
}
