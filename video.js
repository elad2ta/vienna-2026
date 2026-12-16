// Trip video: picks the best photos (people first, no near-duplicates), brightens faded ones,
// and records a vertical video with falling snow, day cards and a cheerful original tune.
// Everything runs on the phone; photos never leave it.

export const cfg = {
  MP: "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14",
  PERSON: "https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/float16/1/efficientdet_lite0.tflite",
  FACE: "https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite"
};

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

/* ---------------- choosing photos ---------------- */
async function detectors(){
  try {
    const v = await import(cfg.MP + "/vision_bundle.mjs");
    const fs = await v.FilesetResolver.forVisionTasks(cfg.MP + "/wasm");
    const person = await v.ObjectDetector.createFromOptions(fs, { baseOptions: { modelAssetPath: cfg.PERSON }, runningMode: "IMAGE", scoreThreshold: 0.35, categoryAllowlist: ["person"], maxResults: 12 });
    let face = null;
    try { face = await v.FaceDetector.createFromOptions(fs, { baseOptions: { modelAssetPath: cfg.FACE }, runningMode: "IMAGE", minDetectionConfidence: 0.5 }); } catch (e) {}
    return { person, face };
  } catch (e) { console.log("[video] no detector", e && e.message); return null; }
}
function dhash(im){
  const c = canvas(9, 8), g = c.getContext("2d"); g.drawImage(im, 0, 0, 9, 8);
  const d = g.getImageData(0, 0, 9, 8).data, bits = [];
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { const a = (y * 9 + x) * 4, b = a + 4; bits.push(d[a] + d[a+1] + d[a+2] > d[b] + d[b+1] + d[b+2] ? 1 : 0); }
  return bits;
}
const hamming = (a, b) => a.reduce((s, x, i) => s + (x !== b[i]), 0);
function quality(im){
  const w = 160, h = Math.round(160 * im.height / im.width), c = canvas(w, h), g = c.getContext("2d"); g.drawImage(im, 0, 0, w, h);
  const d = g.getImageData(0, 0, w, h).data, L = new Float32Array(w * h);
  let sum = 0; for (let i = 0; i < w * h; i++) { L[i] = .299 * d[i*4] + .587 * d[i*4+1] + .114 * d[i*4+2]; sum += L[i]; }
  const mean = sum / (w * h); let v = 0, lap = 0, n = 0;
  for (let i = 0; i < w * h; i++) v += (L[i] - mean) ** 2;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; const l = 4 * L[i] - L[i-1] - L[i+1] - L[i-w] - L[i+w]; lap += l * l; n++; }
  return { sharp: Math.sqrt(lap / n), contrast: Math.sqrt(v / (w * h)), mean };
}

// photos: [{id, thumb, day, taken}] → ids to use, in story order. seconds: target video length.
export async function pickPhotos(photos, days, { seconds = 120, onProgress = () => {} } = {}){
  const det = await detectors();
  const info = [];
  for (let i = 0; i < photos.length; i++) {
    onProgress(i + 1, photos.length);
    const p = photos[i];
    try {
      const im = await loadImg(p.thumb);
      let persons = 0, area = 0, faces = 0;
      if (det) {
        try { const r = det.person.detect(im); r.detections.forEach(d => { persons++; area += d.boundingBox.width * d.boundingBox.height / (im.width * im.height); }); } catch (e) {}
        if (det.face) try { faces = det.face.detect(im).detections.length; } catch (e) {}
      }
      const q = quality(im);
      const people = persons > 0 || faces > 0;
      const score = (people ? 3 : 0) + Math.min(persons, 4) * .35 + Math.min(faces, 4) * .5 + Math.min(area, .6) * 2
        + clamp(q.sharp / 25, 0, 1.2) + clamp(q.contrast / 60, 0, .8) - (q.mean < 35 || q.mean > 235 ? 1 : 0);
      info.push({ p, hash: dhash(im), score, people });
    } catch (e) {}
  }
  // Near-duplicates: keep the best of each group.
  const kept = [];
  info.slice().sort((a, b) => b.score - a.score).forEach(x => {
    const dup = kept.some(k => { const h = hamming(k.hash, x.hash); return h <= 10 || (h <= 18 && k.p.day === x.p.day && x.p.taken && k.p.taken && Math.abs(x.p.taken - k.p.taken) < 120000); });
    if (!dup) kept.push(x);
  });
  // How many fit: intro + outro + a card per day + photos.
  const used = days.filter(d => kept.some(k => k.p.day === d.label));
  const extra = kept.some(k => !days.some(d => d.label === k.p.day));
  const n = Math.max(6, Math.floor((seconds - T.intro - T.outro - (used.length + (extra ? 1 : 0)) * T.day) / T.photo));
  // Share the photos between the days, people first, a few views for atmosphere.
  const groups = {}; kept.forEach(k => (groups[k.p.day] = groups[k.p.day] || []).push(k));
  const keys = Object.keys(groups), total = kept.length, chosen = [];
  const quota = {}; keys.forEach(k => quota[k] = Math.min(groups[k].length, Math.max(2, Math.round(n * groups[k].length / total))));
  let sum = keys.reduce((s, k) => s + quota[k], 0);
  while (sum > n) { const k = keys.filter(k => quota[k] > 1).sort((a, b) => quota[b] - quota[a])[0]; if (!k) break; quota[k]--; sum--; }
  while (sum < n) { const k = keys.filter(k => quota[k] < groups[k].length).sort((a, b) => groups[b].length / quota[b] - groups[a].length / quota[a])[0]; if (!k) break; quota[k]++; sum++; }
  keys.forEach(k => {
    const g = groups[k].sort((a, b) => b.score - a.score), q = quota[k];
    const views = Math.max(det ? 1 : q, Math.round(q * .25));
    const pick = []; let v = 0;
    g.forEach(x => { if (pick.length >= q) return; if (x.people || v < views || !det) { pick.push(x); if (!x.people) v++; } });
    g.forEach(x => { if (pick.length < q && !pick.includes(x)) pick.push(x); });
    chosen.push(...pick);
  });
  const order = d => { const i = days.findIndex(x => x.label === d); return i < 0 ? 99 : i; };
  chosen.sort((a, b) => order(a.p.day) - order(b.p.day) || (a.p.taken || 0) - (b.p.taken || 0));
  return { ids: chosen.map(x => x.p.id), detector: !!det, duplicates: info.length - kept.length };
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

/* ---------------- music: an original cheerful tune with bells ---------------- */
const NOTE = n => 440 * Math.pow(2, (n - 69) / 12);
const N = s => { if (s === "-") return null; const m = /^([A-G])(#?)(\d)$/.exec(s); return 12 * (+m[3] + 1) + { C:0, D:2, E:4, F:5, G:7, A:9, B:11 }[m[1]] + (m[2] ? 1 : 0); };
const MEL_A = ["F#5 A5 A5 F#5 D5 - E5 F#5", "E5 - C#5 E5 A5 - G5 F#5", "F#5 D5 B4 D5 F#5 - A5 -", "G5 F#5 E5 D5 E5 - - -",
               "F#5 A5 B5 A5 F#5 - D5 E5", "E5 C#5 E5 A5 G5 F#5 E5 -", "D5 E5 F#5 G5 A5 - C#5 -", "D5 - - - A4 D5 F#5 -"];
const MEL_B = ["B5 - A5 G5 B5 - D6 -", "A5 F#5 D5 F#5 A5 - - -", "G5 - E5 G5 B5 A5 G5 -", "E5 F#5 G5 E5 C#5 - A4 -",
               "B5 A5 G5 A5 B5 - D6 B5", "A5 - F#5 A5 D6 - A5 -", "G5 F#5 E5 G5 E5 C#5 A4 C#5", "D5 - F#5 - D5 - - -"];
const CH_A = [["D"], ["A"], ["Bm"], ["G"], ["D"], ["A"], ["G", "A"], ["D"]];
const CH_B = [["G"], ["D"], ["Em"], ["A"], ["G"], ["D"], ["Em", "A"], ["D"]];
const CHORD = { D:[50,54,57], A:[45,49,52], Bm:[47,50,54], G:[43,47,50], Em:[40,43,47] };

function music(ctx, dest, start, dur){
  const bpm = 132, beat = 60 / bpm, bar = beat * 4, master = ctx.createGain(), comp = ctx.createDynamicsCompressor();
  master.gain.setValueAtTime(0, start); master.gain.linearRampToValueAtTime(.8, start + .3);
  master.gain.setValueAtTime(.8, start + dur - 3); master.gain.linearRampToValueAtTime(0, start + dur);
  master.connect(comp); comp.connect(dest);
  const noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate); const nd = noise.getChannelData(0); for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
  const env = (node, t, a, peak, d) => { node.gain.setValueAtTime(0, t); node.gain.linearRampToValueAtTime(peak, t + a); node.gain.exponentialRampToValueAtTime(.0001, t + a + d); };
  const bell = (m, t, vol, d = .9) => { [[1, 1], [2.76, .25], [5.4, .08]].forEach(([r, v]) => { const o = ctx.createOscillator(), gg = ctx.createGain(); o.type = "sine"; o.frequency.value = NOTE(m) * r; env(gg, t, .004, vol * v, d / r); o.connect(gg); gg.connect(master); o.start(t); o.stop(t + d + .1); }); };
  const pluck = (m, t, vol) => { const o = ctx.createOscillator(), gg = ctx.createGain(), f = ctx.createBiquadFilter(); o.type = "triangle"; o.frequency.value = NOTE(m); f.type = "lowpass"; f.frequency.value = 1800; env(gg, t, .005, vol, .28); o.connect(f); f.connect(gg); gg.connect(master); o.start(t); o.stop(t + .4); };
  const bass = (m, t) => { const o = ctx.createOscillator(), gg = ctx.createGain(); o.type = "triangle"; o.frequency.value = NOTE(m - 12); env(gg, t, .01, .5, beat * .9); o.connect(gg); gg.connect(master); o.start(t); o.stop(t + beat); };
  const kick = t => { const o = ctx.createOscillator(), gg = ctx.createGain(); o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(45, t + .12); env(gg, t, .002, .7, .16); o.connect(gg); gg.connect(master); o.start(t); o.stop(t + .2); };
  const hiss = (t, vol, freq, d) => { const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), gg = ctx.createGain(); s.buffer = noise; f.type = "bandpass"; f.frequency.value = freq; f.Q.value = 1.2; env(gg, t, .002, vol, d); s.connect(f); f.connect(gg); gg.connect(master); s.start(t, Math.random() * .5); s.stop(t + d + .05); };
  const bars = Math.ceil(dur / bar) + 1, form = ["I", "I", "A", "B", "A", "B", "A2", "B", "A2", "B", "A", "B", "A2", "B", "A", "B", "A2", "B"];
  for (let b = 0; b < bars; b++) {
    const t0 = start + b * bar; if (t0 > start + dur) break;
    const sec = b < 2 ? "I" : form[2 + Math.floor((b - 2) / 8) % (form.length - 2)];
    const intro = b < 2, i8 = intro ? 0 : (b - 2) % 8, isB = !intro && sec === "B";
    const chords = intro ? (b === 0 ? ["D"] : ["A"]) : (isB ? CH_B : CH_A)[i8];
    // bass and the off-beat chord
    for (let q = 0; q < 4; q++) {
      const t = t0 + q * beat, ch = CHORD[chords[chords.length > 1 && q >= 2 ? 1 : 0]];
      if (q % 2 === 0) bass(ch[0], t); else ch.forEach(m => pluck(m + 12, t, .07));
      if (!intro) { if (q % 2 === 0) kick(t); else hiss(t, .22, 1800, .12); }
      hiss(t + beat / 2, isB ? .07 : .04, 9000, .05);                 // shaker
      if (isB) hiss(t, .05, 7000, .2);                                    // sleigh bells
    }
    if (intro) { CHORD[chords[0]].forEach((m, k) => bell(m + 24, t0 + k * beat * .5, .18)); continue; }
    const mel = (isB ? MEL_B : MEL_A)[i8].split(" ");
    mel.forEach((s, k) => { const m = N(s); if (m === null) return; const t = t0 + k * beat / 2;
      bell(m, t, .26); if (sec === "A2") bell(m + 12, t, .08, .5); });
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
      items.push({ fg, bg: backdrop(fg), day: photos[i].day }); } catch (e) {}
  }
  if (!items.length) throw new Error("no photos");
  // Timeline
  const seg = []; let t = 0;
  const add = (type, dur, extra) => { seg.push(Object.assign({ type, t0: t, dur }, extra)); t += dur; };
  add("intro", T.intro, { cover: items.slice().sort((a, b) => (b.fg.width / b.fg.height < 1) - (a.fg.width / a.fg.height < 1))[0] });
  let last = null, k = 0;
  items.forEach(it => {
    if (it.day !== last) { add("day", T.day, { d: days.find(x => x.label === it.day) || null }); last = it.day; }
    add("photo", T.photo, { it, k: k++ });
  });
  const pick = items.length <= 4 ? items : [0, 1, 2, 3].map(j => items[Math.floor((j + .5) * items.length / 4)]);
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
