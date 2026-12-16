// Family chat and shared photos, stored in Firebase (Firestore).
// Access: anonymous sign-in + a family code checked by the Firestore security rules
// (the code lives only in the rules in the Firebase console, never in this public file).
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, signInAnonymously, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  initializeFirestore, persistentLocalCache, doc, getDoc, setDoc, deleteDoc,
  collection, query, orderBy, limit, onSnapshot, writeBatch
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

// Paste the web app config from Firebase → Project settings → Your apps.
const FIREBASE_CONFIG = {
  apiKey: "AIzaSyDagUHAkQMkW8r8mbe4ntxL9RXeK_YqcHQ",
  authDomain: "vienna-2026.firebaseapp.com",
  projectId: "vienna-2026",
  storageBucket: "vienna-2026.firebasestorage.app",
  messagingSenderId: "943221920820",
  appId: "1:943221920820:web:90f672b6f8bbf14e422661"
};

const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
const phMsg = t => { $("#phMsg").textContent = t || ""; };
const chMsg = t => { $("#chMsg").textContent = t || ""; };

// Keep in step with VERSION in sw.js.
const APP_VERSION = "3.4";
$("#panel-info").insertAdjacentHTML("beforeend", '<p class="note" style="text-align:center">גרסת האפליקציה: ' + APP_VERSION + '</p>');

$("#panel-photo .lead").textContent = "כל המשפחה רואה את התמונות כאן, וכל אחד יכול להוסיף ולמחוק. התמונות מסודרות לפי מועד הצילום, כך שאפשר להעלות גם אחרי הטיול, וכל תמונה תיכנס ליום שלה. לוחצים על תמונה כדי להגדיל, לדפדף, לשמור או למחוק. לחיצה ארוכה על תמונה מאפשרת לבחור כמה תמונות, לשמור אותן בטלפון, למחוק אותן או להכין מהן אלבום או סרטון. כדי שיופיע גם מקום הצילום, מעלים דרך ״מהקבצים״.";
$("#panel-chat .lead").textContent = "הודעות בין כל בני המשפחה. כשמגיעה הודעה חדשה מופיעה נקודה אדומה על הלשונית.";

let db = null, uid = null;
let photos = [], phFilter = "all", lbCur = null, delArm = false;
let chat = [];
const names = {};

function lockUI(msg){
  $("#phUp").hidden = true; $("#chatform").hidden = true;
  $("#chatlist").innerHTML = ""; phMsg(msg); chMsg(msg);
}

/* ---------- joining ---------- */
function joinForm(where){
  const box = document.createElement("div");
  box.className = "card joinbox";
  box.innerHTML = '<h3>כניסה למשפחה</h3><p>פעם אחת בכל טלפון: השם שלכם והקוד המשפחתי.</p>'
    + '<div class="netform"><label>השם שלי<input class="jName" autocomplete="nickname" maxlength="40" style="direction:rtl;text-align:right"></label>'
    + '<label>קוד משפחתי<input class="jCode" autocomplete="off"></label>'
    + '<button class="primary jGo" type="button">כניסה</button></div><p class="note jMsg" style="margin-top:4px"></p>';
  if (where.id === "joinOvCard") { box.className = "joinbox"; box.querySelector("h3").remove(); box.querySelector("p").remove(); where.appendChild(box); }
  else where.insertAdjacentElement("afterend", box);
  box.querySelector(".jGo").onclick = async () => {
    const name = box.querySelector(".jName").value.trim(), code = box.querySelector(".jCode").value.trim();
    const m = box.querySelector(".jMsg");
    if (!name || !code) { m.textContent = "צריך למלא שם וקוד."; return; }
    m.textContent = "נכנסים...";
    try {
      await setDoc(doc(db, "members", uid), { name, code, ts: Date.now() });
      document.querySelectorAll(".joinbox").forEach(b => b.remove());
      const ov = $("#joinOv"); if (ov) ov.remove();
      start();
    } catch (e) {
      m.textContent = /permission/i.test(String(e && e.code)) ? "הקוד לא נכון." : "לא הצלחתי להיכנס. בדקו את החיבור לאינטרנט.";
    }
  };
}
// Welcome screen on first open: name + family code, so chat, photos and the QR work right away.
function joinOverlay(){
  if ($("#joinOv")) return;
  const ov = document.createElement("div");
  ov.id = "joinOv"; ov.setAttribute("dir", "rtl"); ov.setAttribute("role", "dialog"); ov.setAttribute("aria-modal", "true");
  ov.style.cssText = "position:fixed;inset:0;z-index:60;background:rgba(10,30,22,.6);display:flex;align-items:center;justify-content:center;padding:16px";
  ov.innerHTML = '<div id="joinOvCard" class="card" style="width:100%;max-width:420px;margin:0;border:2px solid var(--gold);padding:18px 16px">'
    + '<h3 style="font-size:1.4rem;color:var(--pine);margin-bottom:4px">ברוכים הבאים לטיול!</h3>'
    + '<p>פעם אחת בטלפון הזה: השם שלכם והקוד המשפחתי. אחר כך הצ׳אט, התמונות וקוד ה־QR של האינטרנט פתוחים לכם.</p></div>';
  document.body.appendChild(ov);
  joinForm($("#joinOvCard"));
  const later = document.createElement("button");
  later.type = "button"; later.className = "copy"; later.textContent = "אחר כך"; later.style.marginTop = "8px";
  later.onclick = () => ov.remove();
  $("#joinOvCard").appendChild(later);
  setTimeout(() => { const n = ov.querySelector(".jName"); if (n) n.focus(); }, 100);
}
function showJoin(){
  lockUI("");
  joinForm($("#phMsg"));
  joinForm($("#chMsg"));
  joinOverlay();
}

/* ---------- photos ---------- */
// Capture time is kept in the photo id ("p<upload>_<taken>...") so no new fields are needed.
const phTaken = p => { const m = /^p\d+_(\d+)/.exec(p.id || ""); return m ? +m[1] : (p.ts || 0); };
const phWhen = p => {
  const d = DAYS.find(x => x.label === p.day), dayTxt = d ? d.dow + " " + d.label : "";
  if (!/^p\d+_\d+(?!\d|n)/.test(p.id || "")) return dayTxt;   // older uploads and photos without a capture time: no hour
  try { return new Intl.DateTimeFormat("he-IL", {weekday:"short", day:"numeric", month:"numeric", hour:"2-digit", minute:"2-digit", timeZone:"Europe/Vienna"}).format(new Date(phTaken(p))); } catch (e) { return dayTxt; }
};
const phName = id => (id && id === uid) ? "אני" : (names[id] || "מישהו");
const dayIdx = p => { const i = DAYS.findIndex(d => d.label === p.day); return i < 0 ? 99 : i; };
const viennaDate = ms => { try { return new Intl.DateTimeFormat("en-CA", {timeZone:"Europe/Vienna"}).format(new Date(ms)); } catch (e) { return new Date(ms).toISOString().slice(0,10); } };
const phDayFor = ms => { const d = DAYS.find(x => x.date === viennaDate(ms)); return d ? d.label : ""; };
const phAR = {};
const phGps = p => { const m = /g(-?\d+\.\d+)_(-?\d+\.\d+)/.exec(p.id || ""); if (m) return m[1] + "," + m[2]; return (p.gps && /^-?[\d.]+,-?[\d.]+$/.test(p.gps)) ? p.gps : ""; };
// Place name in Hebrew from OpenStreetMap (where Hebrew is known; otherwise the local name). Kept on the phone.
const placeMem = {};
async function phPlace(gps){
  const key = "vienna-place-" + gps;
  if (placeMem[key] !== undefined) return placeMem[key];
  try { const c = localStorage.getItem(key); if (c !== null) return placeMem[key] = c; } catch (e) {}
  const [lat, lon] = gps.split(",");
  try {
    const r = await fetch("https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=18&namedetails=1&accept-language=he&lat=" + lat + "&lon=" + lon);
    const j = await r.json(), ad = j.address || {}, nd = j.namedetails || {};
    const name = nd["name:he"] || j.name || ad.road || "";
    const area = ad.suburb || ad.city_district || ad.village || ad.town || ad.city || "";
    const n = [name, area].filter((x, i, a) => x && a.indexOf(x) === i).join(", ");
    placeMem[key] = n; try { localStorage.setItem(key, n); } catch (e) {}
    return n;
  } catch (e) { return ""; }
}
const phFlex = ar => "flex:" + ar.toFixed(3) + " 1 " + Math.round(ar * 110) + "px;aspect-ratio:" + ar.toFixed(3);
document.head.insertAdjacentHTML("beforeend", "<style>.pgrid{display:block}.prow{display:flex;flex-wrap:wrap;gap:4px}.prow::after{content:'';flex:999 1 0}.pgrid .prow button{aspect-ratio:auto;min-width:0}.lightbox img#lbImg{width:100%;height:78vh;max-height:78vh;object-fit:contain;border-radius:0}.pgrid img{object-fit:cover;-webkit-touch-callout:none;user-select:none;-webkit-user-select:none;pointer-events:none}.pgrid .prow button{position:relative;-webkit-touch-callout:none;user-select:none}.pgrid.selmode{padding-bottom:80px}.pgrid.selmode .prow button{opacity:.8}.pgrid .prow button.sel{opacity:1;outline:4px solid var(--accent);outline-offset:-4px}.pgrid .prow button.sel::after{content:'✓';position:absolute;top:4px;right:4px;width:24px;height:24px;border-radius:50%;background:var(--accent);color:#fff;font-weight:700;display:flex;align-items:center;justify-content:center}.selbar{position:fixed;left:8px;right:8px;max-width:624px;margin:0 auto!important;bottom:calc(66px + env(safe-area-inset-bottom,0px));z-index:7;box-shadow:0 4px 16px rgba(0,0,0,.25);display:flex;gap:8px;align-items:center;flex-wrap:wrap;background:var(--surface);border:2px solid var(--accent);border-radius:12px;padding:8px 10px;margin:6px 0}.selbar #selN{font-weight:700;margin-inline-end:auto}.selbar #selSave{background:var(--pine)}</style>");
let phWho = "all", lbList = [], lbIdx = 0;
function phDupes(id){ const p = photos.find(x => x.id === id); return p ? photos.filter(x => x.thumb === p.thumb).map(x => x.id) : [id]; }
function phVisible(){
  const seen = new Set();
  return photos.slice().sort((a, b) => (b.ts || 0) - (a.ts || 0)).filter(p => { if (!p.thumb || seen.has(p.thumb)) return false; seen.add(p.thumb); return true; }).filter(p => p.thumb && (phFilter === "all" || p.day === phFilter) && (phWho === "all" || (p.by || "") === phWho))
    .sort((a, b) => dayIdx(a) - dayIdx(b) || phTaken(a) - phTaken(b));
}
function renderPhotos(){
  const fk = ["all"].concat(DAYS.map(d => d.label)); if (photos.some(p => p.thumb && !p.day)) fk.push("");
  $("#phFilter").innerHTML = fk.map(k => '<button type="button" class="chip'+(phFilter===k?' on':'')+'" data-f="'+k+'">'+(k==="all"?"הכול":k===""?"מחוץ לטיול":esc(k))+'</button>').join("");
  $("#phFilter").querySelectorAll(".chip").forEach(b => b.onclick = () => { phFilter = b.dataset.f; renderPhotos(); });
  const people = [...new Set(photos.filter(p => p.thumb).map(p => p.by || ""))];
  if (phWho !== "all" && !people.includes(phWho)) phWho = "all";
  $("#phWho").innerHTML = people.length > 1 ? ["all"].concat(people).map(k => '<button type="button" class="chip'+(phWho===k?' on':'')+'" data-w="'+esc(k)+'">'+(k==="all"?"צילמו: כולם":"📷 "+esc(phName(k)))+'</button>').join("") : "";
  $("#phWho").querySelectorAll(".chip").forEach(b => b.onclick = () => { phWho = b.dataset.w; renderPhotos(); });
  const list = phVisible();
  $("#phEmpty").hidden = list.length > 0;
  let html = "", last = null;
  list.forEach(p => {
    if (p.day !== last) { if (last !== null) html += '</div>'; const d = DAYS.find(x => x.label === p.day); html += '<div class="phsep">'+esc(d ? d.dow+" "+d.label : "מחוץ לימי הטיול")+'</div><div class="prow">'; last = p.day; }
    html += '<button type="button" data-p="'+esc(p.id)+'"'+(phSel.has(p.id)?' class="sel"':'')+' style="'+phFlex(phAR[p.id] || 1)+'" aria-label="תמונה, '+esc(phWhen(p))+'"><img loading="lazy" alt="" src="'+p.thumb+'"></button>';
  });
  if (last !== null) html += '</div>';
  $("#pgrid").innerHTML = html;
  $("#pgrid").classList.toggle("selmode", phSelMode);
  phSelBar();
  // Keep each photo's own shape: rows are justified, widths follow the width/height ratio.
  $("#pgrid").querySelectorAll("img").forEach(im => {
    const fit = () => { const ar = im.naturalWidth / im.naturalHeight; if (!ar) return; const b = im.parentElement; phAR[b.dataset.p] = ar; b.style.cssText = phFlex(ar); };
    if (im.complete) fit(); else im.onload = fit;
  });
}
// Long press a photo to pick several, then delete them together.
let phSelMode = false, phLong = false;
const phSel = new Set();
const selBar = document.createElement("div");
selBar.className = "selbar"; selBar.hidden = true; selBar.setAttribute("dir", "rtl");
selBar.innerHTML = '<span id="selN"></span><button type="button" class="chip" id="selAll">בחר הכול</button><button type="button" class="primary" id="selSave">שמור</button><button type="button" class="chip" id="selAlbum">📖 אלבום</button><button type="button" class="chip" id="selVideo">🎬 סרטון</button><button type="button" class="primary" id="selDel">מחק</button><button type="button" class="chip" id="selX">ביטול</button>';
document.body.appendChild(selBar);
document.querySelectorAll("nav.tabs button").forEach(b => b.addEventListener("click", () => { if (phSelMode) phSelEnd(); }));
function phSelBar(){
  selBar.hidden = !phSelMode;
  $("#selN").textContent = "נבחרו " + phSel.size;
  $("#selDel").disabled = $("#selSave").disabled = $("#selAlbum").disabled = $("#selVideo").disabled = !phSel.size;
  const all = phVisible();
  $("#selAll").textContent = all.length && all.every(p => phSel.has(p.id)) ? "נקה בחירה" : "בחר הכול";
}
function phSelToggle(id){
  if (phSel.has(id)) phSel.delete(id); else phSel.add(id);
  const b = $("#pgrid").querySelector('button[data-p="'+CSS.escape(id)+'"]'); if (b) b.classList.toggle("sel", phSel.has(id));
  phSelBar();
}
function phSelEnd(){ phSelMode = false; phSel.clear(); renderPhotos(); }
selBar.addEventListener("click", e => {
  const b = e.target.closest("button"); if (!b || b.disabled) return;
  if (b.id === "selX") phSelEnd();
  else if (b.id === "selAll") { const all = phVisible().map(p => p.id); if (all.length && all.every(id => phSel.has(id))) phSel.clear(); else all.forEach(id => phSel.add(id)); renderPhotos(); }
  else if (b.id === "selSave") phSaveSel();
  else if (b.id === "selAlbum") phAlbum(phVisible().filter(p => phSel.has(p.id)));
  else if (b.id === "selVideo") phVideoMake(phVisible().filter(p => phSel.has(p.id)));
  else if (b.id === "selDel") phDelSel();
});
// Save the chosen photos to the phone, full size, one file each.
async function phSaveSel(){
  const ids = phVisible().map(p => p.id).filter(id => phSel.has(id)); if (!ids.length || !db) return;
  let ok = 0;
  for (let i = 0; i < ids.length; i++) {
    phMsg("שומר " + (i + 1) + " מתוך " + ids.length + "...");
    try {
      const p = photos.find(x => x.id === ids[i]);
      const s = await getDoc(doc(db, "photoFull", ids[i]));
      const src = s.exists() ? s.data().data : (p && p.thumb);
      if (!src) continue;
      const a = document.createElement("a");
      a.href = src; a.download = "vienna-" + ((p && p.day) || "") + "-" + (i + 1) + ".jpg";
      document.body.appendChild(a); a.click(); a.remove(); ok++;
      await new Promise(r => setTimeout(r, 400));
    } catch (e) {}
  }
  phMsg(ok === ids.length ? (ok === 1 ? "התמונה נשמרה בטלפון." : ok + " תמונות נשמרו בטלפון.") : "נשמרו " + ok + " מתוך " + ids.length + ".");
}
async function phDelSel(){
  const shown = phSel.size; if (!shown || !db) return;
  const ids = [...new Set([...phSel].flatMap(phDupes))];   // with any duplicate copies
  if (!confirm("למחוק " + (shown === 1 ? "תמונה אחת" : shown + " תמונות") + "? הן יימחקו אצל כל המשפחה.")) return;
  photos = photos.filter(x => !ids.includes(x.id)); phSelEnd();   // disappear right away
  phMsg("מוחק...");
  let bad = 0;
  for (let i = 0; i < ids.length; i += 200) {
    const b = writeBatch(db);
    ids.slice(i, i + 200).forEach(id => { b.delete(doc(db, "photos", id)); b.delete(doc(db, "photoFull", id)); });
    try { await b.commit(); } catch (e) { bad += Math.min(200, ids.length - i); }
  }
  phMsg(bad ? "לא הצלחתי למחוק " + bad + " תמונות. בדקו את החיבור לאינטרנט ונסו שוב." : (shown === 1 ? "התמונה נמחקה." : shown + " תמונות נמחקו."));
}
(function(){
  let timer = null, x0 = 0, y0 = 0;
  const g = $("#pgrid");
  const cancel = () => { clearTimeout(timer); timer = null; };
  g.addEventListener("pointerdown", e => {
    const b = e.target.closest("button[data-p]"); if (!b) return;
    phLong = false; x0 = e.clientX; y0 = e.clientY; cancel();
    timer = setTimeout(() => {
      timer = null; phLong = true;
      if (navigator.vibrate) navigator.vibrate(30);
      if (!phSelMode) { phSelMode = true; phSel.clear(); phSel.add(b.dataset.p); renderPhotos(); } else phSelToggle(b.dataset.p);
    }, 500);
  });
  g.addEventListener("pointermove", e => { if (timer && Math.hypot(e.clientX - x0, e.clientY - y0) > 10) cancel(); });
  ["pointerup", "pointercancel", "pointerleave"].forEach(t => g.addEventListener(t, cancel));
  g.addEventListener("contextmenu", e => { if (e.target.closest("button[data-p]")) e.preventDefault(); });
  g.addEventListener("click", e => {
    const b = e.target.closest("button[data-p]"); if (!b) return;
    if (phLong) { phLong = false; return; }   // the long press already acted
    if (phSelMode) phSelToggle(b.dataset.p); else openLb(b.dataset.p);
  });
})();
function openLb(id){
  lbList = phVisible(); lbIdx = lbList.findIndex(p => p.id === id); if (lbIdx < 0) return;
  showLb(); $("#lb").hidden = false; $("#lbClose").focus();
}
async function showLb(){
  const cur = lbCur = lbList[lbIdx]; if (!cur) return;
  $("#lbImg").src = cur.thumb; $("#lbFull").hidden = true;
  $("#lbCap").textContent = [phWhen(cur), "📷 " + phName(cur.by)].filter(Boolean).join(" · ");
  const gps = phGps(cur);
  if (gps) {
    const a = document.createElement("a"); a.href = "https://www.google.com/maps/search/?api=1&query=" + gps; a.target = "_blank"; a.rel = "noopener";
    a.textContent = "📍 איפה צולם"; a.style.cssText = "color:#fff;display:block;text-align:center;margin-top:4px";
    $("#lbCap").appendChild(a);
    phPlace(gps).then(n => { if (n && lbCur === cur) a.textContent = "📍 " + n; });
  }
  $("#lbCount").textContent = (lbIdx + 1) + " / " + lbList.length;
  $("#lbPrev").disabled = lbIdx <= 0; $("#lbNext").disabled = lbIdx >= lbList.length - 1;
  $("#lbDel").hidden = false; delArm = false; $("#lbDel").textContent = "מחק";
  try {
    const s = await getDoc(doc(db, "photoFull", cur.id));
    if (lbCur === cur && s.exists()) { const src = s.data().data; $("#lbImg").src = src; $("#lbFull").href = src; $("#lbFull").download = "vienna-" + (cur.day || "") + ".jpg"; $("#lbFull").hidden = false; }
  } catch (e) {}
}
function lbStep(d){ const n = lbIdx + d; if (n < 0 || n >= lbList.length) return; lbIdx = n; showLb(); }
$("#lbPrev").onclick = () => lbStep(-1);
$("#lbNext").onclick = () => lbStep(1);
document.addEventListener("keydown", e => { if ($("#lb").hidden) return; if (e.key === "ArrowLeft") lbStep(1); else if (e.key === "ArrowRight") lbStep(-1); });
(function(){ let x0 = null, y0 = 0; const el = $("#lb");
  el.addEventListener("touchstart", e => { if (e.touches.length === 1) { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; } }, {passive:true});
  el.addEventListener("touchend", e => { if (x0 === null) return; const t = e.changedTouches[0], dx = t.clientX - x0, dy = t.clientY - y0; x0 = null;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) lbStep(dx < 0 ? 1 : -1); });
})();
function closeLb(){ $("#lb").hidden = true; $("#lbImg").removeAttribute("src"); lbCur = null; }
$("#lbFull").textContent = "שמירה";
$("#lbClose").onclick = closeLb;
$("#lb").addEventListener("click", e => { if (e.target.id === "lb") closeLb(); });
document.addEventListener("keydown", e => { if (e.key === "Escape" && !$("#lb").hidden) closeLb(); });
$("#lbDel").onclick = async () => {
  const p = lbCur; if (!p || !db) return;
  // One tap + a clear yes/no question (the old "tap again" step was easy to miss).
  if (!confirm("למחוק את התמונה? היא תימחק אצל כל המשפחה.")) return;
  closeLb();
  const ids = phDupes(p.id);
  photos = photos.filter(x => !ids.includes(x.id)); renderPhotos();   // disappears right away
  phMsg("מוחק...");
  try {
    const b = writeBatch(db); ids.forEach(id => { b.delete(doc(db, "photos", id)); b.delete(doc(db, "photoFull", id)); }); await b.commit();
    phMsg("התמונה נמחקה.");
  } catch (e) {
    phMsg("לא הצלחתי למחוק את התמונה. בדקו את החיבור לאינטרנט ונסו שוב.");
    alert("המחיקה לא הצליחה (" + (e && e.code || "שגיאה") + "). בדקו את החיבור לאינטרנט ונסו שוב.");
  }
};
// Capture time and place from the photo (EXIF, Vienna winter time).
let exifGps = null;
async function exifTaken(f){
  exifGps = null;
  try {
    // Find the EXIF block anywhere near the start (JPEG and HEIC both carry "Exif\0\0" + a TIFF header).
    const buf = await f.slice(0, 1024 * 1024).arrayBuffer(); const v = new DataView(buf), n = v.byteLength;
    let t = -1;
    for (let i = 0; i + 10 < n; i++) {
      if (v.getUint32(i) === 0x45786966 && v.getUint16(i + 4) === 0 && (v.getUint32(i + 6) === 0x4D4D002A || v.getUint32(i + 6) === 0x49492A00)) { t = i + 6; break; }
    }
    if (t < 0) return 0;
    const le = v.getUint16(t) === 0x4949;
    const g16 = p => v.getUint16(t + p, le), g32 = p => v.getUint32(t + p, le);
    const find = (ifd, tags) => { const out = {}; const c = g16(ifd); for (let i = 0; i < c; i++) { const e = ifd + 2 + i * 12; const tag = g16(e); if (tags.includes(tag)) out[tag] = e; } return out; };
    const str = e => { const cnt = g32(e + 4); const off = cnt > 4 ? g32(e + 8) : e + 8; let s = ""; for (let i = 0; i < cnt - 1 && t + off + i < n; i++) s += String.fromCharCode(v.getUint8(t + off + i)); return s; };
    const a = find(g32(4), [0x0132, 0x8769, 0x8825]);
    try {
      if (a[0x8825] !== undefined) {
        const gp = find(g32(a[0x8825] + 8), [1, 2, 3, 4]);
        const rat = e => { const off = g32(e + 8); let r = 0; for (let k = 0; k < 3; k++) { const den = g32(off + k*8 + 4); r += (den ? g32(off + k*8) / den : 0) / Math.pow(60, k); } return r; };
        if (gp[2] !== undefined && gp[4] !== undefined) {
          let la = rat(gp[2]), lo = rat(gp[4]);
          if (gp[1] !== undefined && String.fromCharCode(v.getUint8(t + gp[1] + 8)) === "S") la = -la;
          if (gp[3] !== undefined && String.fromCharCode(v.getUint8(t + gp[3] + 8)) === "W") lo = -lo;
          if (la || lo) exifGps = la.toFixed(5) + "," + lo.toFixed(5);
        }
      }
    } catch (e) {}
    let s = "", off = "";
    if (a[0x8769] !== undefined) {
      const b = find(g32(a[0x8769] + 8), [0x9003, 0x9004, 0x9011, 0x9012]);
      if (b[0x9003] !== undefined) { s = str(b[0x9003]); if (b[0x9011] !== undefined) off = str(b[0x9011]); }
      else if (b[0x9004] !== undefined) { s = str(b[0x9004]); if (b[0x9012] !== undefined) off = str(b[0x9012]); }
    }
    if (!s && a[0x0132] !== undefined) s = str(a[0x0132]);
    const mm = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/.exec(s);
    if (!mm) return 0;
    // The camera writes its own local time; the offset tells which zone (default: Vienna winter time, +1).
    const om = /^([+-])(\d{2}):(\d{2})/.exec(off);
    const offMs = om ? (om[1] === "-" ? -1 : 1) * (+om[2] * 60 + +om[3]) * 60000 : 3600000;
    return Date.UTC(+mm[1], +mm[2] - 1, +mm[3], +mm[4], +mm[5], +mm[6]) - offMs;
  } catch (e) {}
  return 0;
}
async function toJpeg(file, maxSide, quality){
  let bmp; try { bmp = await createImageBitmap(file, {imageOrientation:"from-image"}); } catch (e) { bmp = await createImageBitmap(file); }
  const s = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas"); c.width = Math.round(bmp.width*s); c.height = Math.round(bmp.height*s);
  c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", quality);
}
async function fullImage(file){
  for (const [side, q] of [[1600,.8],[1280,.75],[1024,.7],[800,.65]]) { const u = await toJpeg(file, side, q); if (u.length < 950000) return u; }
  throw new Error("too big");
}
/* ---------- album (PDF to send to the family) ---------- */
$("#phUp").parentElement.insertAdjacentHTML("beforeend", '<button type="button" class="copy" id="phAlbum" style="padding:8px 12px">📖 אלבום</button>');
$("#phAlbum").onclick = () => phAlbum(phVisible());
let albumBusy = false;
async function phAlbum(list){
  if (albumBusy || !db) return;
  if (!list.length) { phMsg("אין תמונות לאלבום."); return; }
  albumBusy = true; $("#phAlbum").disabled = true;
  try {
    const { makeAlbum } = await import("./album.js");
    const photos = list.map(p => ({ day: p.day, src: async () => { try { const s = await getDoc(doc(db, "photoFull", p.id)); if (s.exists()) return s.data().data; } catch (e) {} return p.thumb; } }));
    const { blob } = await makeAlbum({ photos, days: DAYS, onProgress: (what, i, n) => phMsg("מכין את האלבום: " + what + (n > 1 ? " " + Math.min(i, Math.round(n)) + " מתוך " + Math.round(n) : "") + "...") });
    if (phSelMode) phSelEnd();
    const name = "Yael-Bat-Mitzvah-Vienna-2026.pdf", file = new File([blob], name, { type: "application/pdf" });
    const url = URL.createObjectURL(blob), mb = (blob.size / 1048576).toFixed(1);
    $("#phMsg").innerHTML = 'האלבום מוכן (' + mb + ' MB). <a class="copy" id="albSave" download="' + name + '" href="' + url + '">שמירה בטלפון</a>'
      + (navigator.canShare && navigator.canShare({ files: [file] }) ? ' <button type="button" class="copy" id="albShare">שליחה</button>' : '');
    const sh = $("#albShare");
    if (sh) sh.onclick = () => navigator.share({ files: [file], title: "בת המצווה של יעל, וינה 2026" }).catch(() => {});
  } catch (e) {
    console.log("[album]", e && e.message);
    phMsg("לא הצלחתי להכין את האלבום. בדקו את החיבור לאינטרנט ונסו שוב.");
  }
  albumBusy = false; $("#phAlbum").disabled = false;
}

/* ---------- video (snow, day cards and a tune), made on the phone ---------- */
$("#phAlbum").insertAdjacentHTML("afterend", '<button type="button" class="copy" id="phVideo" style="padding:8px 12px">🎬 סרטון</button>');
const realTaken = p => /^p\d+_\d+(?!\d|n)/.test(p.id || "") ? phTaken(p) : 0;
let videoBusy = false;
const yaelGet = () => { try { const v = JSON.parse(localStorage.getItem("vienna-yael")); return Array.isArray(v) && v.length === 128 ? v : null; } catch (e) { return null; } };
const yaelSet = v => { try { v ? localStorage.setItem("vienna-yael", JSON.stringify(v)) : localStorage.removeItem("vienna-yael"); } catch (e) {} };
let yaelNone = false;   // "Yael is not in these photos" for this visit
// Ask once: tap Yael's face among the people who appear most.
function askYael(ppl){
  return new Promise(done => {
    const ov = document.createElement("div");
    ov.setAttribute("dir", "rtl"); ov.setAttribute("role", "dialog"); ov.setAttribute("aria-modal", "true");
    ov.style.cssText = "position:fixed;inset:0;z-index:70;background:rgba(10,30,22,.75);display:flex;align-items:center;justify-content:center;padding:16px";
    ov.innerHTML = '<div class="card" style="width:100%;max-width:420px;margin:0;border:2px solid var(--gold);padding:16px;text-align:center"><h3 style="font-size:1.3rem;color:var(--pine);margin-bottom:4px">מי זו יעל?</h3>'
      + '<p style="margin-bottom:12px">נוגעים בפנים של יעל, והסרטון יתמקד בה.</p><div id="yaelFaces" style="display:grid;grid-template-columns:repeat(4,1fr);gap:10px"></div>'
      + '<button type="button" class="chip" id="yaelNo" style="margin-top:14px">יעל לא כאן</button></div>';
    document.body.appendChild(ov);
    ppl.forEach(p => {
      const b = document.createElement("button");
      b.type = "button"; b.style.cssText = "padding:0;border:3px solid var(--line);border-radius:50%;overflow:hidden;aspect-ratio:1;cursor:pointer;background:var(--line)";
      b.innerHTML = '<img alt="" src="' + p.face + '" style="width:100%;height:100%;object-fit:cover;display:block">';
      b.setAttribute("aria-label", "פנים שמופיעות ב־" + p.count + " תמונות");
      b.onclick = () => { ov.remove(); done(p.mean); };
      $("#yaelFaces").appendChild(b);
    });
    $("#yaelNo").onclick = () => { ov.remove(); done(null); };
  });
}
async function phVideoPick(again){
  if (videoBusy || !db) return;
  const list = phVisible(); if (!list.length) { phMsg("אין תמונות לסרטון."); return; }
  videoBusy = true; $("#phVideo").disabled = true;
  try {
    phMsg("מחפש את יעל בתמונות... בפעם הראשונה זה לוקח קצת יותר.");
    const V = await import("./video.js");
    const rows = list.map(p => ({ id: p.id, thumb: p.thumb, day: p.day, taken: realTaken(p) }));
    const faces = await V.analyze(rows, (i, n) => phMsg("מחפש את יעל בתמונות: " + i + " מתוך " + n + "..."));
    if (again) { yaelSet(null); yaelNone = false; }
    let yael = yaelGet();
    if (!yael && !yaelNone && faces) { const ppl = V.people(8); if (ppl.length) { yael = await askYael(ppl); if (yael) yaelSet(yael); else yaelNone = true; } }
    const r = V.pickPhotos(rows, DAYS, { seconds: 120, yael });
    phSelMode = true; phSel.clear(); r.ids.forEach(id => phSel.add(id)); renderPhotos();
    $("#phMsg").innerHTML = esc("בחרתי " + r.ids.length + " תמונות לסרטון" + (yael ? ", " + r.withYael + " מהן עם יעל" : "") + (r.duplicates ? ", בלי " + r.duplicates + " תמונות כפולות או דומות" : "")
      + ". אפשר להוסיף או להוריד תמונות בנגיעה, ואז ללחוץ על \u201C🎬 סרטון\u201D בפס למטה.")
      + (faces ? ' <button type="button" class="chip" id="yaelAgain">לבחור את יעל מחדש</button>' : "");
    const ag = $("#yaelAgain"); if (ag) ag.onclick = () => { phSelEnd(); phVideoPick(true); };
  } catch (e) { console.log("[video]", e && e.message); phMsg("לא הצלחתי לבחור תמונות. בדקו את החיבור לאינטרנט ונסו שוב."); }
  videoBusy = false; $("#phVideo").disabled = false;
}
$("#phVideo").onclick = () => phVideoPick(false);
function phVideoMake(list){
  if (videoBusy || !db || !list.length) return;
  videoBusy = true;
  let ctx = null; try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) {}   // made during the tap, so sound is allowed
  let stop = false;
  const ov = document.createElement("div");
  ov.setAttribute("dir", "rtl");
  ov.style.cssText = "position:fixed;inset:0;z-index:70;background:#0b1f17;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;padding:12px;color:#f6ecd4;text-align:center";
  ov.innerHTML = '<canvas id="vidCv" style="max-height:68vh;max-width:100%;aspect-ratio:9/16;border-radius:12px;background:#173d2e"></canvas>'
    + '<div id="vidMsg" style="font-weight:600">מכין...</div><div id="vidNote" style="font-size:.85rem;opacity:.8">המסך צריך להישאר דולק ועל האפליקציה עד הסוף.</div>'
    + '<div id="vidBtns" style="display:flex;gap:8px;flex-wrap:wrap;justify-content:center"><button type="button" class="chip" id="vidX">ביטול</button></div>';
  document.body.appendChild(ov);
  const close = () => { stop = true; ov.remove(); try { ctx && ctx.close(); } catch (e) {} videoBusy = false; };
  $("#vidX").onclick = close;
  (async () => {
    try {
      const { makeVideo, storyOrder } = await import("./video.js");
      const story = storyOrder(list.map(p => ({ id: p.id, day: p.day, taken: realTaken(p), thumb: p.thumb })), DAYS, yaelGet());
      const photos = story.map(p => ({ day: p.day, cover: p.cover, yael: p.yael, src: async () => { try { const s = await getDoc(doc(db, "photoFull", p.id)); if (s.exists()) return s.data().data; } catch (e) {} return p.thumb; } }));
      const v = await makeVideo({ photos, days: DAYS, ctx, preview: $("#vidCv"), cancelled: () => stop,
        onProgress: (what, i, n) => { const m = $("#vidMsg"); if (m) m.textContent = what === "מקליט" ? "מקליט את הסרטון: " + Math.floor(i) + " מתוך " + Math.round(n) + " שניות" : what + ": " + i + " מתוך " + n + "..."; } });
      if (stop) return;
      const name = "Yael-Bat-Mitzvah-Vienna-2026." + v.ext, file = new File([v.blob], name, { type: v.blob.type });
      const url = URL.createObjectURL(v.blob);
      $("#vidNote").remove();
      $("#vidMsg").textContent = "הסרטון מוכן! (" + (v.blob.size / 1048576).toFixed(0) + " MB)";
      $("#vidBtns").innerHTML = '<a class="primary" id="vidSave" download="' + name + '" href="' + url + '" style="text-decoration:none">שמירה בטלפון</a>'
        + (navigator.canShare && navigator.canShare({ files: [file] }) ? '<button type="button" class="primary" id="vidShare" style="background:var(--pine)">שליחה</button>' : '')
        + '<button type="button" class="chip" id="vidX">סגור</button>';
      $("#vidX").onclick = close;
      const sh = $("#vidShare"); if (sh) sh.onclick = () => navigator.share({ files: [file], title: "בת המצווה של יעל, וינה 2026" }).catch(() => {});
      const cv = $("#vidCv"), vid = document.createElement("video");
      vid.src = url; vid.controls = true; vid.playsInline = true; vid.style.cssText = cv.style.cssText; cv.replaceWith(vid);
      if (phSelMode) phSelEnd();
    } catch (e) {
      if (stop) return;
      console.log("[video]", e && e.message);
      const m = $("#vidMsg"); if (m) m.textContent = "לא הצלחתי להכין את הסרטון. נסו שוב, ושהמסך יישאר על האפליקציה.";
    }
  })();
}

// Second way in: the phone's file manager. The gallery picker on Android often strips the location.
$("#phUp").insertAdjacentHTML("afterend", '<label class="copy" id="phUp2" for="phIn2" style="padding:8px 12px">+ מהקבצים</label><input type="file" id="phIn2" multiple hidden>');
async function phUpload(e){
  const files = Array.from(e.target.files || []).filter(f => !f.type || f.type.startsWith("image/")); e.target.value = "";
  if (!files.length || !db) return;
  let ok = 0, withPlace = 0;
  const btns = [$("#phUp"), $("#phUp2")];
  btns.forEach(x => { x.style.pointerEvents = "none"; x.style.opacity = ".6"; });
  for (let i = 0; i < files.length; i++) {
    phMsg("מעלה " + (i+1) + " מתוך " + files.length + "...");
    try {
      const ts = Date.now(), ex = await exifTaken(files[i]), taken = ex || files[i].lastModified || ts;
      const day = phDayFor(taken), gps = exifGps;   // trip day from the capture date, "" if outside the trip
      // Capture time and place ride in the photo id, so the stored fields stay the same.
      const id = "p" + ts + "_" + taken + (ex ? "" : "n") + (gps ? "g" + gps.replace(",", "_") : "") + "r" + Math.random().toString(36).slice(2,7);
      const [thumb, full] = [await toJpeg(files[i], 360, .7), await fullImage(files[i])];
      const b = writeBatch(db);
      b.set(doc(db, "photos", id), { thumb, day, by: uid, ts });
      b.set(doc(db, "photoFull", id), { data: full, by: uid, ts });
      await b.commit();
      ok++; if (gps) withPlace++;
    } catch (err) { console.log("[photos]", err && (err.code || err.message)); }
  }
  btns.forEach(x => { x.style.pointerEvents = ""; x.style.opacity = ""; });
  let m = ok === files.length ? (ok === 1 ? "התמונה הועלתה." : ok + " תמונות הועלו.") : "הועלו " + ok + " מתוך " + files.length + ". אפשר לנסות שוב את השאר.";
  if (ok) m += withPlace === ok ? " כולן עם מקום הצילום." : withPlace ? " " + withPlace + " מהן עם מקום הצילום." : (e.target.id === "phIn" ? " הטלפון לא מסר את מקום הצילום. אפשר לנסות דרך ״מהקבצים״." : " בתמונות האלה אין מקום צילום.");
  phMsg(m);
  if (ok && typeof confetti === "function") confetti($("#phUp"), 14);
}
$("#phIn").onchange = phUpload;
$("#phIn2").onchange = phUpload;

/* ---------- chat ---------- */
const chSeen = () => { try { return +(localStorage.getItem("vienna-chat-seen") || 0); } catch (e) { return 0; } };
const chTime = ts => { try { return new Intl.DateTimeFormat("he-IL", {hour:"2-digit", minute:"2-digit"}).format(new Date(ts)); } catch (e) { return ""; } };
const chDay = ts => { try { return new Intl.DateTimeFormat("he-IL", {weekday:"long", day:"numeric", month:"numeric"}).format(new Date(ts)); } catch (e) { return ""; } };
const chOpen = () => !$("#panel-chat").hidden;
function updBadge(){
  const t = document.querySelector('nav.tabs button[data-panel="chat"]'); if (!t) return;
  const last = chat[chat.length-1];
  t.classList.toggle("hasNew", !!(last && last.by !== uid && last.ts > chSeen() && !chOpen()));
}
function markSeen(){ const last = chat[chat.length-1]; try { localStorage.setItem("vienna-chat-seen", String(Math.max(last ? last.ts : 0, chSeen()))); } catch (e) {} updBadge(); }
const scrollChat = () => window.scrollTo(0, document.body.scrollHeight);
function renderChat(){
  let html = "", lastDay = "";
  chat.forEach(m => {
    const d = chDay(m.ts); if (d !== lastDay) { html += '<div class="daysep">'+esc(d)+'</div>'; lastDay = d; }
    const me = m.by === uid;
    html += '<div class="msg'+(me?' me':'')+'">'+(me?'':'<div class="who">'+esc(names[m.by] || "מישהו")+'</div>')+'<div class="txt">'+esc(m.text || "")+'</div><div class="tm">'+chTime(m.ts)+'</div></div>';
  });
  $("#chatlist").innerHTML = html || '<p class="lead">עוד אין הודעות. אפשר להתחיל!</p>';
  if (chOpen()) { scrollChat(); markSeen(); } else updBadge();
}
showPanel = (orig => name => { orig(name); if (name === "chat") setTimeout(() => { scrollChat(); markSeen(); }, 0); else updBadge(); })(showPanel);
const chatIn = $("#chatIn");
chatIn.addEventListener("input", () => { chatIn.style.height = "auto"; chatIn.style.height = Math.min(chatIn.scrollHeight, 120) + "px"; });
chatIn.addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey && !matchMedia("(pointer:coarse)").matches) { e.preventDefault(); $("#chatform").requestSubmit(); } });
$("#chatform").onsubmit = async e => {
  e.preventDefault();
  const t = chatIn.value.trim(); if (!t || !db) return;
  $("#chatSend").disabled = true; chMsg("");
  try {
    await setDoc(doc(db, "chat", "m" + Date.now() + Math.random().toString(36).slice(2,6)), { by: uid, text: t.slice(0, 2000), ts: Date.now() });
    chatIn.value = ""; chatIn.style.height = "auto";
  } catch (err) { chMsg("ההודעה לא נשלחה. בדקו את החיבור ונסו שוב."); }
  finally { $("#chatSend").disabled = false; }
};

/* ---------- shared hotspot QR (same for the whole family) ---------- */
const hsNote = () => [...document.querySelectorAll("#netPanel .note")].find(n => n.textContent.includes("שם הרשת") || n.textContent.includes("QR"));
function hotspotLocked(){
  const n = hsNote(); if (n) n.textContent = "כדי לראות את קוד ה־QR של המשפחה, נכנסים פעם אחת בלשונית צ׳אט עם השם והקוד המשפחתי.";
}
let hsOpened = false;
function watchHotspot(){
  const n = hsNote(); if (n) n.textContent = "שם הרשת והסיסמה משותפים לכל המשפחה: מה שנשמר כאן מופיע אצל כולם. מציגים את הקוד, ובטלפון השני סורקים אותו במצלמה.";
  const btn = $("#hsMake");
  if (btn) btn.onclick = async () => {
    const v = { ssid: $("#hsSsid").value.trim(), pass: $("#hsPass").value };
    try { localStorage.setItem("vienna-hotspot", JSON.stringify(v)); } catch (e) {}
    drawQr(v.ssid, v.pass);
    try { await setDoc(doc(db, "shared", "hotspot"), v); } catch (e) {}
  };
  onSnapshot(doc(db, "shared", "hotspot"), snap => {
    if (!snap.exists()) return;
    const v = snap.data(), s = $("#hsSsid"), p = $("#hsPass");
    try { localStorage.setItem("vienna-hotspot", JSON.stringify({ ssid: v.ssid || "", pass: v.pass || "" })); } catch (e) {}
    if (s && p && document.activeElement !== s && document.activeElement !== p) { s.value = v.ssid || ""; p.value = v.pass || ""; }
    drawQr(v.ssid, v.pass);
    if (!hsOpened && v.ssid) { hsOpened = true; const d = document.querySelector('details.sec[data-sec="qr"]'); if (d) d.open = true; }
  }, () => {});
}

/* ---------- start ---------- */
function start(){
  watchHotspot();
  $("#phUp").hidden = false; $("#chatform").hidden = false; phMsg(""); chMsg("");
  $("#chatlist").innerHTML = '<p class="lead">טוען הודעות...</p>';
  onSnapshot(collection(db, "members"), snap => { snap.docs.forEach(d => { names[d.id] = d.data().name || ""; }); renderChat(); renderPhotos(); }, () => {});
  onSnapshot(query(collection(db, "photos"), orderBy("ts", "desc")), snap => {
    photos = snap.docs.map(d => Object.assign({ id: d.id }, d.data())); renderPhotos();
  }, () => phMsg("לא הצלחתי לטעון את התמונות."));
  onSnapshot(query(collection(db, "chat"), orderBy("ts", "desc"), limit(300)), snap => {
    chat = snap.docs.map(d => Object.assign({ id: d.id }, d.data())).filter(m => m.text).reverse(); renderChat();
  }, () => chMsg("לא הצלחתי לטעון את ההודעות."));
}

/* ---------- stay in the same place after a refresh ---------- */
const POS_KEY = "vienna-pos";
function savePos(){
  const open = document.querySelector("section.panel:not([hidden])");
  const pos = { panel: open ? open.id.replace("panel-", "") : "day", day: current, y: Math.round(window.scrollY), t: Date.now() };
  try { localStorage.setItem(POS_KEY, JSON.stringify(pos)); } catch (e) {}
}
let posTimer = null;
addEventListener("scroll", () => { clearTimeout(posTimer); posTimer = setTimeout(savePos, 300); }, { passive: true });
document.addEventListener("click", () => setTimeout(savePos, 50));
addEventListener("pagehide", savePos);
document.addEventListener("visibilitychange", () => { if (document.hidden) savePos(); });
(function restorePos(){
  let pos = null; try { pos = JSON.parse(localStorage.getItem(POS_KEY)); } catch (e) {}
  // Only right after a refresh or update (within 30 minutes); otherwise the app opens on today as usual.
  if (!pos || !(Date.now() - pos.t < 30 * 60 * 1000)) return;
  if (Number.isInteger(pos.day) && pos.day >= 0 && pos.day < DAYS.length && pos.day !== current) { current = pos.day; renderDays(); renderDay(); }
  if (pos.panel && document.getElementById("panel-" + pos.panel)) showPanel(pos.panel);
  const y = pos.y || 0; let moved = false;
  ["touchstart", "wheel", "keydown"].forEach(ev => addEventListener(ev, () => { moved = true; }, { once: true, passive: true }));
  // Content (photos, messages) arrives a moment later, so try a few times until the page is tall enough.
  [0, 300, 900, 2000].forEach(ms => setTimeout(() => { if (!moved && Math.abs(window.scrollY - y) > 4) window.scrollTo(0, y); }, ms));
})();

renderPhotos();
if (!FIREBASE_CONFIG.apiKey) {
  lockUI("התמונות והצ׳אט יופעלו בקרוב.");
} else {
  lockUI("מתחבר...");
  const app = initializeApp(FIREBASE_CONFIG);
  db = initializeFirestore(app, { localCache: persistentLocalCache() });
  const auth = getAuth(app);
  onAuthStateChanged(auth, async user => {
    if (!user) { signInAnonymously(auth).catch(() => lockUI("לא הצלחתי להתחבר. בדקו את החיבור לאינטרנט.")); return; }
    if (uid === user.uid) return;
    uid = user.uid;
    try {
      const me = await getDoc(doc(db, "members", uid));
      if (me.exists()) start(); else { showJoin(); hotspotLocked(); }
    } catch (e) { lockUI("לא הצלחתי להתחבר. בדקו את החיבור לאינטרנט."); }
  });
}
