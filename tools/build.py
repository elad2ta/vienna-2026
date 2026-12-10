"""Turn the claude.ai artifact source into the app's index.html.
usage: python tools/build.py <artifact.html> index.html
The artifact's photo and chat code (Claude storage) is replaced by family.js (Firebase).
"""
import sys, re
src, out = sys.argv[1], sys.argv[2]
text = open(src, encoding="utf-8").read()
L = text.split("\n")

def idx(pred, start=0):
    for i in range(start, len(L)):
        if pred(L[i]): return i
    raise SystemExit("marker not found")

base_style = re.search(r"<style>(.*?)</style>", L[0]).group(1)
s0 = idx(lambda l: l == "<style>")
s1 = idx(lambda l: l == "</style>", s0)
b0 = idx(lambda l: l.startswith('<div class="wrap"'), s1)
q0 = idx(lambda l: "qrcode.min.js" in l, b0)
j0 = idx(lambda l: l == "<script>", q0)
j1 = idx(lambda l: l == "</script>", j0)
style = "\n".join(L[s0:s1+1])
body = "\n".join(L[b0:q0])
script = "\n".join(L[j0:j1+1])

def soft_replace(s, a, b):
    return s.replace(a, b)

# Outside claude.ai there is no in-page Claude; the sheet opens the question in Claude's chat instead.
body = soft_replace(body,
    "Claude עונה כאן מהידע שלו, בלי חיפוש באינטרנט. לשעות פתיחה ומחירים עדכניים, פתחו את השאלה בצ׳אט.",
    "השאלה תיפתח בצ׳אט של Claude, עם כל הפרטים על הטיול.")
script = soft_replace(script, "ומסונכרנים בין המכשירים שלו.", "ולא עוברים לשום מקום.")

# Privacy: the site and this repo are public. No flight numbers and no contact-person names.
script = re.sub(r"(בלו בירד) [A-Z0-9]{2}\d{2,4}", r"\1", script)
script = re.sub(r"\s*איש קשר:[^.\"]*\.", "", script)
script = re.sub(r"(למייל|במייל) של [^\s.\"]+", r"\1", script)   # "sent to X's email" -> "sent by email"
for pat in (r"\b[A-Z0-9]{2}\d{3,4}\b(?=[^\"]*שישי)", r"איש קשר"):
    m = re.search(pat, body + script)
    assert not m, "privacy: remove by hand: " + m.group(0)

# Only real copy buttons (with data-copy) copy; other .copy-styled buttons (photo viewer) keep their own text.
old = 'const b = e.target.closest(".copy"); if (!b) return;'
assert old in script, "copy handler changed in the artifact"
script = script.replace(old, 'const b = e.target.closest(".copy[data-copy]"); if (!b) return;')

# Photos and chat: keep the artifact's markup; family.js (module) replaces its Claude-storage code.
a = script.index("/* Shared trip photos")
b = script.index("})();", script.index('db.collection("photos")')) + len("})();")
script = script[:a] + script[b:]
assert "phDb" not in script and "chDb" not in script
script += '\n<script type="module" src="family.js"></script>'

head = f"""<!doctype html>
<html lang="he" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>טיול בתמצוה יעל</title>
<meta name="theme-color" content="#173d2e">
<meta name="robots" content="noindex,nofollow">
<link rel="manifest" href="manifest.webmanifest">
<link rel="icon" type="image/png" href="icon-192.png">
<link rel="apple-touch-icon" href="apple-touch-icon.png">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="apple-mobile-web-app-title" content="טיול בתמצוה יעל">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Fredoka:wght@400;500;600;700&display=swap">
<style>html{{-webkit-text-size-adjust:100%;text-size-adjust:100%}}{base_style}</style>
{style}
</head>
<body>
{body}
"""

sw = """<script>
// Updates: phones usually resume the app instead of reloading it, so check for a new version
// every time the app comes back to the screen, and reload into it as soon as it takes over.
if ("serviceWorker" in navigator) {
  const hadController = !!navigator.serviceWorker.controller;
  let reloading = false;
  const busy = () => { const a = document.activeElement; return !!(a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && a.value); };
  const reloadNow = () => { if (!reloading) { reloading = true; location.reload(); } };
  const offerReload = () => {
    if (document.getElementById("updBtn")) return;
    const b = document.createElement("button");
    b.id = "updBtn"; b.className = "primary"; b.textContent = "יש עדכון לאפליקציה. לחצו לרענון";
    b.style.cssText = "position:fixed;top:calc(env(safe-area-inset-top,0px) + 8px);left:50%;transform:translateX(-50%);z-index:70";
    b.onclick = reloadNow;
    document.body.appendChild(b);
  };
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!hadController) return;            // very first install: nothing old to replace
    if (document.hidden || !busy()) reloadNow(); else offerReload();
  });
  const checkUpdate = () => navigator.serviceWorker.getRegistration().then(r => r && r.update()).catch(() => {});
  document.addEventListener("visibilitychange", () => { if (!document.hidden) checkUpdate(); });
  addEventListener("pageshow", e => { if (e.persisted) checkUpdate(); });
  addEventListener("load", () => { navigator.serviceWorker.register("sw.js").catch(() => {}); });
}
</script>"""

html = head + '<script src="https://cdnjs.cloudflare.com/ajax/libs/qrcode-generator/1.4.4/qrcode.min.js"></script>\n' + script + "\n" + sw + "\n</body>\n</html>\n"
open(out, "w", encoding="utf-8", newline="\n").write(html)
print("ok", len(html))
