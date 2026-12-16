// Photo album as a PDF, made on the phone from the trip photos.
// Every page is drawn on a canvas (so Hebrew text comes out right) and saved as a JPEG page.

const W = 1240, H = 1754;                 // A4 portrait at 150 dpi
const PT_W = 595.28, PT_H = 841.89;       // A4 in PDF points
const C = { pine:"#173d2e", green:"#1d6b4f", red:"#c41e3a", gold:"#d8ad45", cream:"#fbf6ec", ink:"#16232e", muted:"#6b7a72" };
const FONT = '"Fredoka","Varela Round","Arial Hebrew",Arial,sans-serif';
const CANDLE = ["", "ראשון", "שני", "שלישי", "רביעי", "חמישי", "שישי", "שביעי", "שמיני"];
const BULBS = ["#ffd45a", "#e4626f", "#7ee2a8", "#fff1c9", "#8fb4ff"];

const loadImg = src => new Promise((ok, bad) => { const im = new Image(); im.onload = () => ok(im); im.onerror = bad; im.src = src; });

function rnd(seed){ let s = seed >>> 0; return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296; }

function page(){
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const g = c.getContext("2d"); g.direction = "rtl"; g.textBaseline = "alphabetic";
  return [c, g];
}
function txt(g, s, x, y, size, color, weight = 700, align = "center"){
  g.font = weight + " " + size + "px " + FONT; g.fillStyle = color; g.textAlign = align; g.fillText(s, x, y);
}
function snow(g, r, n, color){
  g.fillStyle = color;
  for (let i = 0; i < n; i++) { g.beginPath(); g.arc(r() * W, r() * H, 2 + r() * 5, 0, Math.PI * 2); g.fill(); }
}
function lights(g, y){
  g.strokeStyle = "rgba(246,236,212,.45)"; g.lineWidth = 2;
  g.beginPath(); g.moveTo(60, y); for (let x = 60; x <= W - 60; x += 20) g.lineTo(x, y + Math.sin(x / 70) * 8); g.stroke();
  for (let i = 0, x = 80; x < W - 60; x += 62, i++) {
    const yy = y + Math.sin(x / 70) * 8 + 12, col = BULBS[i % BULBS.length];
    g.save(); g.shadowColor = col; g.shadowBlur = 18; g.fillStyle = col;
    g.beginPath(); g.ellipse(x, yy, 8, 12, 0, 0, Math.PI * 2); g.fill(); g.restore();
  }
}
// Photo with a white border and a soft shadow; the photo keeps its own shape.
function framed(g, im, x, y, w, h, tilt = 0){
  const b = Math.max(10, Math.round(Math.min(w, h) * 0.035));
  g.save(); g.translate(x + w / 2, y + h / 2); g.rotate(tilt);
  g.shadowColor = "rgba(0,0,0,.28)"; g.shadowBlur = 26; g.shadowOffsetY = 8;
  g.fillStyle = "#fff"; g.fillRect(-w / 2, -h / 2, w, h);
  g.shadowColor = "transparent";
  g.drawImage(im, -w / 2 + b, -h / 2 + b, w - 2 * b, h - 2 * b);
  g.restore();
}
// Menorah with the evening's candles lit (shamash in the middle).
function menorah(g, cx, y, lit){
  const gap = 34, base = y + 70;
  g.fillStyle = C.gold; g.fillRect(cx - 4 * gap - 14, base, 8 * gap + 28, 8); g.fillRect(cx - 6, base, 12, 40); g.fillRect(cx - 50, base + 40, 100, 10);
  for (let i = 0; i < 9; i++) {
    const x = cx + (i - 4) * gap, sh = i === 4, h = sh ? 62 : 46, on = sh || (i > 4 ? 8 - i : 7 - i) < lit;   // candles go in from the right
    g.fillStyle = on ? "#f6ecd4" : "rgba(246,236,212,.28)"; g.fillRect(x - 5, base - h, 10, h);
    if (on) { g.save(); g.shadowColor = "#ffb52e"; g.shadowBlur = 20; g.fillStyle = "#ffc547";
      g.beginPath(); g.ellipse(x, base - h - 12, 7, 12, 0, 0, Math.PI * 2); g.fill(); g.restore(); }
  }
}
function footer(g, n, dark){
  txt(g, "וינה 2026", W - 90, H - 60, 26, dark ? "rgba(246,236,212,.7)" : C.muted, 500, "right");
  txt(g, String(n), 90, H - 60, 26, dark ? "rgba(246,236,212,.7)" : C.muted, 500, "left");
}

// Lay photos out in rows or in columns, whichever fills the box best; every photo keeps its proportions.
function splits(n, max){
  const out = [];
  for (let mask = 0; mask < (1 << (n - 1)); mask++) {
    const g = []; let cur = [0];
    for (let i = 1; i < n; i++) { if (mask & (1 << (i - 1))) { g.push(cur); cur = [i]; } else cur.push(i); }
    g.push(cur); if (g.length <= max) out.push(g);
  }
  return out;
}
function layout(ims, x, y, w, h, gap){
  const n = ims.length, ar = ims.map(i => i.width / i.height);
  let best = null;
  for (const rows of splits(n, 3)) {            // rows: each row fills the width
    const hs = rows.map(r => (w - gap * (r.length - 1)) / r.reduce((s, i) => s + ar[i], 0));
    const total = hs.reduce((a, b) => a + b, 0) + gap * (rows.length - 1);
    const k = Math.min(1, h / total), fill = (total * k) * (w * k) / (w * h);
    if (!best || fill > best.fill) best = { fill, place: () => {
      const out = []; let yy = y + (h - total * k) / 2;
      rows.forEach((r, ri) => { const rh = hs[ri] * k, rw = r.reduce((s, i) => s + ar[i] * rh, 0) + gap * (r.length - 1);
        let xx = x + (w + rw) / 2; r.forEach(i => { const pw = ar[i] * rh; xx -= pw; out.push([ims[i], xx, yy, pw, rh]); xx -= gap; }); yy += rh + gap; });
      return out; } };
  }
  for (const cols of splits(n, 3)) {            // columns: each column fills the height
    if (cols.length === 1 && n === 1) continue;
    const ws = cols.map(c => (h - gap * (c.length - 1)) / c.reduce((s, i) => s + 1 / ar[i], 0));
    const total = ws.reduce((a, b) => a + b, 0) + gap * (cols.length - 1);
    const k = Math.min(1, w / total), fill = (total * k) * (h * k) / (w * h);
    if (fill > best.fill) best = { fill, place: () => {
      const out = []; let xx = x + w - (w - total * k) / 2;
      cols.forEach((c, ci) => { const cw = ws[ci] * k, ch = c.reduce((s, i) => s + cw / ar[i], 0) + gap * (c.length - 1);
        let yy = y + (h - ch) / 2; xx -= cw; c.forEach(i => { const ph = cw / ar[i]; out.push([ims[i], xx, yy, cw, ph]); yy += ph + gap; }); xx -= gap; });
      return out; } };
  }
  return best.place();
}

// days: [{label, dow, date, candles}], photos: [{src, day}] in story order.
export async function makeAlbum({ photos, days, title = "בת המצווה של יעל", place = "וינה", dates = "4–9.12.2026", onProgress = () => {} }){
  try { await Promise.all(["700 80px Fredoka", "500 40px Fredoka"].map(f => document.fonts.load(f))); } catch (e) {}
  const ims = [];
  for (let i = 0; i < photos.length; i++) {
    onProgress("טוען תמונות", i + 1, photos.length);
    try { ims.push({ im: await loadImg(await photos[i].src()), day: photos[i].day }); } catch (e) {}
  }
  if (!ims.length) throw new Error("no photos");
  const pages = [], r = rnd(20261204);

  // Cover
  { const [c, g] = page();
    g.fillStyle = C.pine; g.fillRect(0, 0, W, H); snow(g, r, 70, "rgba(255,255,255,.16)");
    g.strokeStyle = C.gold; g.lineWidth = 6; g.strokeRect(40, 40, W - 80, H - 80); g.lineWidth = 2; g.strokeRect(58, 58, W - 116, H - 116);
    lights(g, 110);
    txt(g, title, W / 2, 330, 104, C.gold);
    txt(g, place + " · \u2066" + dates + "\u2069", W / 2, 420, 46, "#f6ecd4", 500);
    const hero = ims.slice().sort((a, b) => (b.im.width / b.im.height > 1) - (a.im.width / a.im.height > 1))[0].im;
    const ar = hero.width / hero.height, top = 490, bottom = H - 240;
    const bh = Math.min(1000 / ar, bottom - top), bw = bh * ar;
    framed(g, hero, (W - bw) / 2, top + (bottom - top - bh) / 2, bw, bh, -0.025);
    txt(g, "טיול בת המצווה, חנוכה בווינה", W / 2, H - 150, 40, "#f6ecd4", 500);
    pages.push(c); }

  // Days: an opening band on the first page of each day, then pages of 1–4 photos in a changing rhythm
  const rhythm = [3, 1, 4, 2, 3, 2, 4, 1];
  let beat = 0;
  const groups = [];
  days.forEach(d => { const list = ims.filter(x => x.day === d.label); if (list.length) groups.push([d, list]); });
  const other = ims.filter(x => !days.some(d => d.label === x.day)); if (other.length) groups.push([null, other]);
  let done = 0;
  for (const [d, list] of groups) {
    let i = 0, first = true;
    while (i < list.length) {
      onProgress("מעצב עמודים", ++done, groups.length + ims.length / 2);
      const [c, g] = page();
      g.fillStyle = C.cream; g.fillRect(0, 0, W, H); snow(g, r, 40, "rgba(29,107,79,.07)");
      let top = 110;
      if (first) {
        g.fillStyle = C.pine; g.fillRect(0, 0, W, 360);
        g.fillStyle = C.gold; g.fillRect(0, 360, W, 8);
        if (d) {
          g.fillStyle = C.red; g.beginPath(); g.arc(W - 200, 180, 112, 0, Math.PI * 2); g.fill();
          g.strokeStyle = C.gold; g.lineWidth = 5; g.stroke();
          txt(g, d.label, W - 200, 205, 76, "#fff");
          txt(g, "יום " + d.dow, W - 360, 160, 70, C.gold, 700, "right");
          if (d.candles) txt(g, "נר " + (CANDLE[d.candles] || d.candles) + " של חנוכה", W - 360, 240, 44, "#f6ecd4", 500, "right");
          if (d.candles) menorah(g, 260, 120, d.candles);
        } else {
          txt(g, "עוד רגעים", W / 2, 210, 80, C.gold);
        }
        top = 430;
      }
      const room = first ? 3 : 4, want = Math.min(room, rhythm[beat++ % rhythm.length], list.length - i);
      const n = list.length - (i + want) === 1 && want < room ? want + 1 : want;   // no lonely last photo
      const set = list.slice(i, i + n).map(x => x.im); i += n;
      const tilts = [-0.012, 0.01, -0.006, 0.014];
      layout(set, 80, top, W - 160, H - top - 150, 34).forEach(([im, x, y, w, h], k) => framed(g, im, x, y, w, h, n === 1 ? 0 : tilts[(k + beat) % 4]));
      footer(g, pages.length + 1, false);
      pages.push(c); first = false;
    }
  }

  // Closing page
  { const [c, g] = page();
    g.fillStyle = C.pine; g.fillRect(0, 0, W, H); snow(g, r, 70, "rgba(255,255,255,.16)");
    g.strokeStyle = C.gold; g.lineWidth = 6; g.strokeRect(40, 40, W - 80, H - 80);
    lights(g, 110);
    const pick = ims.length <= 6 ? ims : Array.from({ length: 6 }, (_, k) => ims[Math.floor(k * ims.length / 6)]);
    layout(pick.map(x => x.im), 120, 230, W - 240, 900, 26).forEach(([im, x, y, w, h], k) => framed(g, im, x, y, w, h, [-0.02, 0.015, -0.01, 0.02, -0.015, 0.01][k]));
    txt(g, "מזל טוב, יעל!", W / 2, 1330, 110, C.gold);
    txt(g, "וינה, חנוכה 2026", W / 2, 1430, 44, "#f6ecd4", 500);
    pages.push(c); }

  onProgress("שומר את הקובץ", 1, 1);
  const jpgs = [];
  for (const c of pages) jpgs.push(new Uint8Array(await (await new Promise(ok => c.toBlob(ok, "image/jpeg", 0.82))).arrayBuffer()));
  return { blob: pdf(jpgs), pages };
}

// Minimal PDF: one full-page JPEG per page.
function pdf(jpgs){
  const enc = new TextEncoder(), parts = [], offs = [];
  let len = 0;
  const put = x => { const b = typeof x === "string" ? enc.encode(x) : x; parts.push(b); len += b.length; };
  const obj = (n, body) => { offs[n] = len; put(n + " 0 obj\n"); body(); put("\nendobj\n"); };
  const n = jpgs.length, kids = [];
  put("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
  for (let i = 0; i < n; i++) kids.push((3 + i * 3) + " 0 R");
  obj(1, () => put("<< /Type /Catalog /Pages 2 0 R >>"));
  obj(2, () => put("<< /Type /Pages /Count " + n + " /Kids [" + kids.join(" ") + "] >>"));
  jpgs.forEach((j, i) => {
    const p = 3 + i * 3, cs = "q " + PT_W + " 0 0 " + PT_H + " 0 0 cm /Im0 Do Q";
    obj(p, () => put("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 " + PT_W + " " + PT_H + "] /Resources << /XObject << /Im0 " + (p + 2) + " 0 R >> >> /Contents " + (p + 1) + " 0 R >>"));
    obj(p + 1, () => { put("<< /Length " + cs.length + " >>\nstream\n" + cs + "\nendstream"); });
    obj(p + 2, () => { put("<< /Type /XObject /Subtype /Image /Width " + W + " /Height " + H + " /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length " + j.length + " >>\nstream\n"); put(j); put("\nendstream"); });
  });
  const xref = len, total = 3 + n * 3;
  let x = "xref\n0 " + total + "\n0000000000 65535 f \n";
  for (let i = 1; i < total; i++) x += String(offs[i]).padStart(10, "0") + " 00000 n \n";
  put(x + "trailer\n<< /Size " + total + " /Root 1 0 R >>\nstartxref\n" + xref + "\n%%EOF\n");
  return new Blob(parts, { type: "application/pdf" });
}
