/* واصل ليمَك — Service Worker
   الهدف: التطبيق يفتح فوراً من الكاش حتى بأضعف إنترنت أو بدون إنترنت،
   ويتحدّث بالخلفية، وإذا نزل تحديث جديد يبيّن شريط "فيه تحديث" للمستخدم.
   (طلبات البيانات Supabase/Firebase ما نلمسها — تتعامل وياها الصفحة بمهلة وإعادة محاولة) */
const VER = 'leemak-v818';
const IMGC = 'leemak-img-v1';            /* صور المحلات/البنرات من Supabase — كاش منفصل ما ينمسح مع تحديث التطبيق */
/* v586: صور التطبيق نفسه (أيقونات الأقسام، البنرات، الشعار — ملفات بجذر الموقع) بكاش لحالها ما ينمسح منه شي أبداً.
   قبل: كلها بنفس كاش صور المنتجات، وأول ما يعبر 600 صورة (محل بيه 900 مادة) جان ينمسح الأقدم — يعني أيقونات الرئيسية والبنرات —
   والزبون بالنت الضعيف يشوف الرئيسية فارغة (عبد 27/11 الساعة 8:12) */
const COREC = 'leemak-core-v1';
const CORE_RE = /^\/[\w.-]+\.(png|jpe?g|webp|svg|ico)$/i;   /* ملف صورة بجذر الموقع (مو /m/…) */
/* v586: حد صور المنتجات صار 4000 (قبل 600)، والتنظيف يصير مرة وحدة وقت التحديث وبالهدوء — قبل: كل صورة Supabase جديدة
   تقرا كل الكاش وتمسح المئات دفعة وحدة، والصور اللي الصفحة تطلبها بنفس اللحظة تنتظر وراه */
const IMG_MAX = 4000, IMG_KEEP = 3600;
const LIBC = 'leemak-lib-v1';           /* مكتبات CDN والخطوط — كاش دائم ما ينمسح مع كل تحديث (حتى ما تنزل من جديد بالنت الضعيف) */
const FONT = /^https:\/\/(fonts\.googleapis\.com|fonts\.gstatic\.com)\//;
const PRE_IMG = ['/081cb4e0.png', '/792707e8.png'];   /* الشعار — ينحفظ بالكاش الدائم */
const SHELL = ['/supabase.js', '/sb-layer.js', '/auth-layer.js', '/manifest.json'];   /* v303: مكتبة Supabase صارت من موقعنا */
const SBIMG = /^https:\/\/[a-z0-9]+\.supabase\.co\/storage\/v1\/object\/public\/.+\.(png|jpe?g|webp|gif|svg)(\?.*)?$/i;
/* v524: نسخ صور المنتجات داخل التطبيق (/m/sb/…) — إذا علكت، نجيب الأصل من هنا */
const SB_PIMG = 'https://obvxqyfmcmldruauhsgw.supabase.co/storage/v1/object/public/images/';
/* v577: نسخة صغيرة من نفس الصورة يصنعها Supabase (160px ‎~4KB / 320px ‎~15KB) — بدل الأصل (‎~70KB) بالنت الضعيف */
const SB_RENDER = 'https://obvxqyfmcmldruauhsgw.supabase.co/storage/v1/render/image/public/images/';
const MSB = /\/m\/sb\/(.+?)(?:\.[ts])?\.webp$/;   /* v576: + .s (النسخة الخفيفة) — قبل: الاحتياط يروح لعنوان غلط */
const CDN = /^https:\/\/(unpkg\.com|cdn\.jsdelivr\.net|cdnjs\.cloudflare\.com|www\.gstatic\.com\/firebasejs)\//;
const API = /(supabase\.co|firestore|firebaseio|googleapis|openstreetmap\.org|project-osrm\.org|fcm\.googleapis)/;
const IMG = /\.(png|jpe?g|webp|gif|svg|ico|woff2?)$/i;
/* v352: صفحة «جاري التحميل / الإنترنت ضعيف / ماكو إنترنت» بنفس شكل التطبيق (بدل الشاشة البيضة أو الدائرة الصغيرة).
   تطلع إذا التطبيق بعده ما محفوظ بالتلفون والنت بطيء — وتفتح التطبيق وحدها أول ما يخلص تحميله */
const LOAD_HTML = `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="theme-color" content="#ffffff"><title>واصل ليمَك</title>
<style>html,body{margin:0;height:100%}
body{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;font-family:system-ui,-apple-system,"Segoe UI",Tahoma,sans-serif;color:#2b2240;text-align:center;padding:24px;box-sizing:border-box;overflow:hidden;
background:#fff}
.lg{font-size:30px;font-weight:900;letter-spacing:.3px;color:#F97402}.lg i{font-style:normal;color:#5B2BC9}
.sp{width:58px;height:58px;border-radius:50%;box-sizing:border-box;border:5px solid #E9E2F7;border-top-color:#F97402;border-right-color:#5B2BC9;animation:r .8s linear infinite}
@keyframes r{to{transform:rotate(360deg)}}
.off .sp{animation:none;border-color:#E9E2F7;filter:none}
.wf{display:none;width:58px;height:58px}.off .wf{display:block}.off .sp{display:none}
h2{margin:4px 0 0;font-size:19px;font-weight:800}
p{margin:0;font-size:14px;color:#5B5470;line-height:1.8;max-width:320px}
button{margin-top:4px;border:0;border-radius:16px;padding:13px 30px;background:#F97402;color:#fff;font:inherit;font-size:16px;font-weight:800;display:none;box-shadow:0 8px 20px rgba(249,116,2,.35)}</style></head><body>
<div class="lg">واصل <i>ليمَك</i></div>
<div class="sp"></div>
<svg class="wf" viewBox="0 0 24 24" fill="none" stroke="#5B2BC9" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3l18 18"/><path d="M8.5 16.4a5 5 0 0 1 7 0"/><path d="M5 12.6a10 10 0 0 1 4-2.4M19 12.6a10 10 0 0 0-2.5-1.8"/><path d="M2 8.8a15 15 0 0 1 4.5-2.8M22 8.8A15 15 0 0 0 11 5"/><circle cx="12" cy="19.6" r=".9" fill="#5B2BC9"/></svg>
<h2 id="t">جاري تحميل التطبيق…</h2>
<p id="s">لحظات — نحمّل آخر نسخة</p>
<button id="b" type="button" onclick="location.reload()">حاول هسه</button>
<script>(function(){var t0=Date.now(),T=document.getElementById('t'),S=document.getElementById('s'),B=document.getElementById('b');
function paint(){var off=navigator.onLine===false,s=(Date.now()-t0)/1000;document.body.classList.toggle('off',off);
if(off){T.textContent='ماكو اتصال بالإنترنت';S.textContent='شغّل الواي فاي أو بيانات الموبايل — التطبيق يفتح وحده أول ما يرجع النت';B.style.display='inline-block'}
else if(s>=8){T.textContent='الإنترنت ضعيف';S.textContent='نحمّل التطبيق… لا تسدّه، يفتح وحده أول ما يخلص';B.style.display=s>=25?'inline-block':'none'}
else{T.textContent='جاري تحميل التطبيق…';S.textContent='لحظات — نحمّل آخر نسخة';B.style.display='none'}}
function chk(){fetch('/__sw/ready',{cache:'no-store'}).then(function(r){if(r.status===200)location.reload()}).catch(function(){})}
setInterval(function(){paint();chk()},1500);addEventListener('online',function(){paint();chk()});addEventListener('offline',paint);paint();})();</script>
</body></html>`;

/* Cloudflare يحوّل /index.html إلى / — الرد المحوّل ممنوع نرجعه لصفحة التنقل (يطلع ERR_FAILED)، فنعيد بناءه نظيف */
async function clean(r){
  if(!r || !r.redirected) return r;
  return new Response(await r.blob(), { status: r.status, statusText: r.statusText, headers: r.headers });
}

const _checked = new Map();   /* آخر فحص تحديث لكل صورة (بالذاكرة) */

/* ينقل أي صور محفوظة بالكاشات القديمة للكاش الدائم (حتى ما تختفي الصور لما يتحدّث التطبيق) */
async function migrateImages(){
  try{
    const ic = await caches.open(IMGC), cc = await caches.open(COREC);
    /* v586: صور التطبيق المحفوظة قبل بكاش المنتجات ← كاشها الثابت */
    for(const rq of await ic.keys()){
      try{ const u = new URL(rq.url); if(u.origin === location.origin && CORE_RE.test(u.pathname) && !(await cc.match(rq.url))){ const rs = await ic.match(rq); if(rs && rs.ok) await cc.put(rq.url, rs) } }catch(e){}
    }
    for(const k of await caches.keys()){
      if(k === IMGC || k.indexOf('leemak-v') !== 0) continue;
      const oc = await caches.open(k);
      for(const rq of await oc.keys()){
        if(IMG.test(new URL(rq.url).pathname) && !(await ic.match(rq.url))){
          const rs = await oc.match(rq); if(rs && rs.ok) await ic.put(rq.url, rs);
        }
      }
    }
  }catch(err){}
}

self.addEventListener('install', e => {
  self.skipWaiting();
  e.waitUntil(migrateImages().then(() => Promise.all([
    caches.open(COREC).then(cc => Promise.all(PRE_IMG.map(u =>
      cc.match(u).then(h => h || fetch(u).then(r => { if (r.ok) return cc.put(u, r) }))).map(p => p.catch(() => {})))),
    caches.open(VER).then(async c => {
      /* v586: أول شي نجرّب ملف الفرق (بضع KB) — بس إذا ما صار، ننزّل الصفحة كاملة.
         v352: إذا ما نزلت صفحة التطبيق، التثبيت يفشل والنسخة القديمة تبقى محفوظة وشغالة */
      const patched = await patchIndex(c);
      return Promise.all([
        patched ? null : fetch('/', { cache: 'reload', priority: 'low' }).then(clean).then(r => { if (!(r && r.ok)) throw new Error('index'); return c.put('/index.html', r) }),
        /* v586: no-cache (يسأل السيرفر «تغيّر؟» ويجي 304 صغير) بدل reload (ينزّلها كاملة ~40KB بكل تحديث) */
        ...SHELL.map(u => fetch(u, { cache: 'no-cache', priority: 'low' }).then(clean).then(r => { if (r && r.ok) return c.put(u, r); throw 0 })
          .catch(() => oldMatch(u).then(o => { if (o) return c.put(u, o) })).catch(() => {}))
      ]);
    })
  ])));
});

/* ═══ v586: تحديث التطبيق بالفرق (tools/mkpatch.mjs يصنع public/u/<sha256 النسخة القديمة>.json وقت النشر) ═══
   قبل: كل تحديث = الصفحة كاملة ~650KB. بنت عبد (~4KB/ثانية) 3 دقايق، والصور توگف وراها بالدور.
   هسه ~5–30KB. أي شي ما يطابق (sha256 قبل وبعد، رقم الإصدار) ← نرجع للصفحة الكاملة */
async function sha256hex(s){
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return Array.from(new Uint8Array(b), x => x.toString(16).padStart(2, '0')).join('');
}
function applyPatch(oldText, ops){
  const a = oldText.split('\n'), out = []; let i = 0;
  for(const op of ops){
    if(typeof op === 'number'){ if(op > 0){ if(i + op > a.length) return null; for(let k = 0; k < op; k++) out.push(a[i++]) } else i -= op }
    else if(typeof op === 'string') out.push(op);
    else return null;
  }
  return i === a.length ? out.join('\n') : null;
}
async function oldMatch(u){
  for(const k of (await caches.keys()).filter(k => k.indexOf('leemak-v') === 0 && k !== VER).sort().reverse()){
    const r = await (await caches.open(k)).match(u); if(r) return r;
  }
  return null;
}
/* سلسلة: كل ملف ينقل من نسخة لنسخة أحدث (كل نشر يصنع ملف من النسخة اللي قبله) — نطبّقها وحدة ورا وحدة لحد ما نوصل لهذا الإصدار */
async function patchIndex(c){
  try{
    const old = await oldIndex(); if(!old) return false;
    let t = await old.clone().text(), h = await sha256hex(t); const from = (/var VER='(v\d+)'/.exec(t) || [])[1] || '';
    const me = VER.slice(7); let good = null, steps = 0;
    for(let step = 0; step < 12; step++){
      const ac = new AbortController(), tm = setTimeout(() => ac.abort(), 30000);
      let r = null;
      try{ r = await fetch('/u/' + h.slice(0, 16) + '.json', { cache: 'no-store', signal: ac.signal }) }catch(e){ r = null }
      clearTimeout(tm);
      if(!r || !r.ok || !/json/i.test(r.headers.get('content-type') || '')){ try{ r && r.body && r.body.cancel() }catch(e){} break }
      let p = null; try{ p = await r.json() }catch(e){ break }
      if(!p || p.fh !== h || !Array.isArray(p.ops)) break;
      if(good && p.t !== me) break;   /* وصلنا لهذا الإصدار — ما نعبره */
      const nt = applyPatch(t, p.ops); if(!nt) break;
      const nh = await sha256hex(nt); if(nh !== p.th || nh === h) break;
      t = nt; h = nh;
      if(p.t === me && (/var VER='(v\d+)'/.exec(t) || [])[1] === me){ good = t; steps = step + 1 }   /* نكمل: يمكن أكو نسخة أحدث بنفس الرقم */
    }
    if(!good) return false;
    await c.put('/index.html', new Response(good, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Date': new Date().toUTCString(), 'X-Leemak-Patch': from + '>' + steps } }));
    return true;
  }catch(e){ return false }
}

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    const has = await (await caches.open(VER)).match('/index.html');
    const ks = await caches.keys();
    /* v352: إذا النسخة الجديدة ما محفوظة بعد، نخلي القديمة احتياط */
    const upd = ks.some(k => k !== VER && k.indexOf('leemak-v') === 0);   /* v438: كان أكو إصدار قبله = هذا تحديث */
    /* v660: ملفات التشغيل (supabase.js · sb-layer.js · auth-layer.js) لازم تبقى محفوظة — الصفحة توگف عليها قبل ما تبين.
       قبل: إذا ما نزلت وقت التحديث (نت ضعيف) والكاش القديم ينمسح، التطبيق يفتح «أبيض» لحد ما تنزل من النت (سائق 1/12 الساعة 4:40) */
    if(has){ const c = await caches.open(VER);
      for(const u of SHELL){ try{ if(!(await c.match(u))){ const o = await oldMatch(u); if(o) await c.put(u, o) } }catch(err){} } }
    await Promise.all(ks.filter(k => k !== VER && k !== IMGC && k !== LIBC && k !== COREC && (has || k.indexOf('leemak-v') !== 0)).map(k => caches.delete(k)));
    await self.clients.claim();
    if(upd && has) await notifyUpdate();
    /* v660: تنظيف الصور صار بعدين وبالهدوء — قبل: ينتظره التفعيل، وكل فتحة للتطبيق بنفس الوكت تبقى «بيضاء» لحد ما يخلص
       (تلفون رخيص + 4000 صورة بالكاش = ثواني طويلة). سائق 1/12 الساعة 4:40 */
    _trimLater = true;
  })());
});
let _trimLater = false;
function trimSoon(e){ if(!_trimLater) return; _trimLater = false; try{ e.waitUntil(timeout(20000).then(trimImages)) }catch(err){} }

/* v586: تنظيف هادي — بس إذا كاش المنتجات عبر 4000، نمسح الأقدم لحد 3600، 40 بكل دفعة. كاش صور التطبيق (COREC) ما ينلمس */
async function trimImages(){
  try{
    const ic = await caches.open(IMGC); const ks = await ic.keys();
    if(ks.length <= IMG_MAX) return;
    const del = ks.slice(0, ks.length - IMG_KEEP);
    for(let i = 0; i < del.length; i += 40){ await Promise.all(del.slice(i, i + 40).map(k => ic.delete(k))); await timeout(30) }
  }catch(e){}
}

async function notifyUpdate(){
  const cl = await self.clients.matchAll({ type: 'window' });
  cl.forEach(c => c.postMessage({ type: 'leemak-update' }));
}

/* يخزّن النسخة الجديدة، وإذا تغيّرت عن المخزنة يبلّغ الصفحة */
/* v438: صفحة التطبيق ما بيها etag ولا content-length — فنقارن رقم الإصدار (appVer) من داخل الصفحة نفسها.
   قبل: المقارنة تفشل دايماً وشريط «فيه تحديث جديد» ما يطلع أبد */
async function verOf(r){
  try{ const t = await r.clone().text(); const m = t.match(/id="appVer">(v\d+)</); return m ? m[1] : null }catch(e){ return null }
}
async function store(c, key, res, notify){
  try{
    const old = notify ? await c.match(key) : null;
    let a = old && (old.headers.get('etag') || old.headers.get('content-length'));
    let b = res.headers.get('etag') || res.headers.get('content-length');
    if(old && (!a || !b)){ a = await verOf(old); b = await verOf(res) }
    await c.put(key, res.clone());
    if(old && a && b && a !== b) notifyUpdate();
  }catch(e){}
}

function timeout(ms){ return new Promise(r => setTimeout(() => r(null), ms)) }
/* v576: نت ضعيف؟ (نفس شرط الصفحة lzSlowNet) */
function slowNet(){ try{ const nc = self.navigator && self.navigator.connection; return !!(nc && (nc.saveData || /2g|3g/.test(nc.effectiveType || '') || (nc.downlink && nc.downlink < 1.5))) }catch(e){ return false } }
const IDX_RECHECK = 24 * 3600 * 1000;

/* صفحة التطبيق: من الكاش فوراً، والتحديث بالخلفية.
   v352: إذا ما محفوظة: ننتظر ثانيتين ونص بس، وبعدها نطلّع صفحة «جاري التحميل» بشكل التطبيق والتحميل يكمل بالخلفية */
let _idxP = null;
function fetchIndex(c){
  if(_idxP) return _idxP;
  /* v524: مهلة 25 ثانية — قبل: إذا الطلب علك (اتصال عالك)، _idxP يبقى ينتظر والتطبيق ما يتحدث أبد (تلفون بقى على v518) */
  const ac = new AbortController(), tm = setTimeout(() => ac.abort(), 25000);
  _idxP = fetch('/', { cache: 'no-cache', signal: ac.signal, priority: 'low' }).then(clean)
    .then(async r => { if(r.ok) await store(c, '/index.html', r, true); return r })
    .catch(() => null)
    .then(r => { clearTimeout(tm); _idxP = null; return r });
  return _idxP;
}
async function oldIndex(){
  try{
    const ks = (await caches.keys()).filter(k => k.indexOf('leemak-v') === 0 && k !== VER).sort().reverse();
    for(const k of ks){ const r = await (await caches.open(k)).match('/index.html'); if(r) return r }
  }catch(e){}
  return null;
}
/* v576: صفحة التطبيق (‎~600KB) ما توصل وياها علامة نسخة (Cloudflare يشيلها) — فكل فتحة جانت تنزّلها كاملة من جديد بالخلفية.
   بالنت الضعيف (‎0.4 ميگا) هذا ياكل الخط ~15 ثانية والصور تنتظر وراه («الصور ما تنزل»).
   هسه: إذا الصفحة المحفوظة هي نسخة هذا الـSW نفسه، ما نجيبها — الإصدار الجديد يوصل من فحص sw.js (صغير، المتصفح يسويه كل فتحة + كل 10 دقايق)
   وهو ينزّلها مرة وحدة وقت التثبيت. احتياط: إذا صار لها يوم، نتأكد بعد 15 ثانية من الفتح (حتى ما تزاحم الصور) */
async function shell(e){
  const c = await caches.open(VER);
  const own = await c.match('/index.html');
  if(own){
    /* v586: صار لها يوم؟ نسأل عن sw.js بس (~6KB) — إذا أكو إصدار جديد، تثبيته ينزّل ملف الفرق.
       قبل (v576): ننزّل الصفحة كاملة (~650KB) مرة باليوم بعد 15 ثانية من الفتح — بنص تصفّح المحل */
    const d = Date.parse(own.headers.get('date') || '') || 0;
    if(Date.now() - d > IDX_RECHECK) e.waitUntil(timeout(30000).then(() => self.registration.update()).catch(() => {}));
    return await clean(own);
  }
  const cached = await oldIndex();
  const net = fetchIndex(c);
  e.waitUntil(net);
  if(cached) return await clean(cached);
  const r = await Promise.race([net, timeout(2500)]);
  if(r && r.ok){ const m = await c.match('/index.html'); return m ? await clean(m) : r }
  return new Response(LOAD_HTML, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
}

/* ملفات ثانية: من الكاش فوراً + تحديث بالخلفية */
async function swr(e, req){
  const c = await caches.open(VER);
  const cached = await c.match(req);
  const net = fetch(req, { cache: 'no-cache' }).then(clean)
    .then(async r => { if(r.ok) await store(c, req, r, false); return r })
    .catch(() => null);
  if(cached){ e.waitUntil(net); return await clean(cached) }
  const r = await Promise.race([net, timeout(15000)]);
  return r || Response.error();
}

/* صور وخطوط: الكاش أول، وتحديث بالخلفية كل 6 ساعات كحد أقصى */
const isImg = r => /^image\//i.test(r.headers.get('content-type') || '');
async function img(e, req){
  const u0 = new URL(req.url);
  const core = u0.origin === location.origin && CORE_RE.test(u0.pathname);   /* v586 */
  const c = await caches.open(core ? COREC : IMGC);
  let cached = await c.match(req);
  if(!cached && core){ try{ const ic = await caches.open(IMGC); const h = await ic.match(req); if(h){ cached = h; c.put(req, h.clone()).catch(() => {}) } }catch(e){} }
  /* v514: إذا انحفظت صفحة بدل صورة (لحظة النشر) نرميها ونجيب الصورة من جديد */
  if(cached && !/^image\//i.test(cached.headers.get('content-type') || '')){ try{ await c.delete(req) }catch(e){} cached = null }
  const u = new URL(req.url);
  /* v576: النسخة الخفيفة (.s 160px) للنت الضعيف — إذا نسخة 320 أو الكبيرة محفوظة من قبل، نطلّعها هي فوراً (أوضح وبلا نت).
     قبل: الزبون اللي شاف المحل قبل، أول ما نته يضعف تنطلب .s من النت والصور المحفوظة عنده ما تنفع */
  if(!cached && /\.s\.webp$/.test(u.pathname)){
    for(const alt of [u.pathname.replace(/\.s\.webp$/, '.t.webp'), u.pathname.replace(/\.s\.webp$/, '.webp')]){
      try{ const h = await c.match(u.origin + alt, { ignoreVary: true }); if(h && /^image\//i.test(h.headers.get('content-type') || '')) return h }catch(e){}
    }
  }
  if(cached){
    /* v576: الفحص كل 6 ساعات صار حقيقي (من تاريخ الصورة المحفوظة) — قبل: العدّاد بالذاكرة ينمسح كل ما ينطفي الـSW (كل فتحة)،
       فكل صورة تطلع من الكاش جانت تنطلب من النت مرة ثانية بالخلفية وتزاحم الصور الجديدة.
       وصور /m/sb/ أسماءها ما تتكرر (وقت الرفع) فما تحتاج فحص أبد، وبالنت الضعيف ما نفحص شي */
    if(core && !slowNet()){   /* v586: صور /m/ أسماءها ما تتغيّر (الصورة الجديدة تاخذ اسم جديد -v2) — ما تحتاج فحص أبد */
      const last = Math.max(_checked.get(req.url) || 0, Date.parse(cached.headers.get('date') || '') || 0);
      if(Date.now() - last > 6 * 3600 * 1000){
        _checked.set(req.url, Date.now());
        e.waitUntil(fetch(req, { cache: 'no-cache', priority: 'low' }).then(r => { if(r.ok && /^image\//i.test(r.headers.get('content-type') || '')) return c.put(req, r) }).catch(() => {}));
      }
    }
    return cached;
  }
  const m = MSB.exec(u.pathname);
  try{
    /* v577: عنوان التطبيق علك قبل شوية بهالتلفون ← صور /m/sb/ نجيبها من Supabase فوراً (بدون انتظار 5 ثواني لكل دفعة) */
    if(m && Date.now() < _sbStuckUntil){ const o = await sbAlt(c, req, m[1], u.pathname); if(o) return o }
    const ac = new AbortController();
    const net = fetch(req, { signal: ac.signal }).then(r => {
      if(r.ok && isImg(r)){ c.put(req, r.clone()).catch(() => {}); return r }
      /* v586: صورة ناقصة ← Cloudflare جان يرجّع صفحة التطبيق كاملة (2.5MB) بدلها. نوقفها فوراً */
      if(r.ok && /\/m\//.test(u.pathname)){ try{ ac.abort() }catch(e){} return new Response('', { status: 404 }) }
      return r });
    if(!m) return await net;
    /* v524: نسخة /m/sb/ علكت (اتصال عالك بعنوان التطبيق) ← نجيبها من Supabase بدل ما الصورة تبقى فارغة.
       v577: 5 ثواني (قبل 6)، والاحتياط صار نسخة صغيرة مو الأصل، وينحفظ، والدفعات الجاية 5 دقايق تروح لـ Supabase مباشرة.
       (v571→v576 الاحتياط جان يطلب عنوان غلط «.jpg.s» ويرجع خطأ 400 ← الصور تبقى فارغة للأبد بالنت الضعيف — سجلات تلفون عبد 26/11) */
    const r = await Promise.race([net.catch(() => null), timeout(5000)]);
    if(r && r.ok && isImg(r)) return r;
    if(!r) _sbStuckUntil = Date.now() + 5 * 60000;
    const o = await sbAlt(c, req, m[1], u.pathname);
    if(o){ if(!r) try{ ac.abort() }catch(e){} return o }
    if(r) return r;
    return await net;
  }catch(err){ return Response.error() }
}
let _sbStuckUntil = 0;
async function sbAlt(c, req, rel, path){
  const small = /\.s\.webp$/.test(path) ? '?width=160&height=160&resize=contain&quality=55'
              : /\.t\.webp$/.test(path) ? '?width=320&height=320&resize=contain&quality=70' : '';
  for(const u of (small ? [SB_RENDER + rel + small, SB_PIMG + rel] : [SB_PIMG + rel])){
    try{
      const ac = new AbortController(), tm = setTimeout(() => ac.abort(), 20000);
      const o = await fetch(u, { mode: 'cors', credentials: 'omit', signal: ac.signal }); clearTimeout(tm);
      if(o.ok && /^image\//i.test(o.headers.get('content-type') || '')){ c.put(req, o.clone()).catch(() => {}); return o }
    }catch(e){}
  }
  return null;
}

/* صور Supabase (أسماء ملفاتها فيها وقت الرفع فما تتغير): الكاش أول، وإذا ما موجودة تنزل وتنحفظ.
   نطلبها بـCORS حتى ما تكون opaque (opaque تاكل مساحة كبيرة من الكاش) */
async function sbimg(req){
  const c = await caches.open(IMGC);
  const cached = await c.match(req.url);
  if(cached) return cached;
  let r = null;
  try{ r = await fetch(req.url, { mode: 'cors', credentials: 'omit' }) }catch(e){ r = null }
  if(r && r.ok){
    try{ await c.put(req.url, r.clone()) }catch(e){}   /* v586: بلا مسح هنا (صار trimImages وقت التحديث) */
    return r;
  }
  try{ return await fetch(req) }catch(e){ return Response.error() }   /* CORS فشل أو النت طايح: نجرّب الطلب العادي */
}

/* مكتبات CDN (Leaflet وغيرها): الكاش أول */
async function cdn(req){
  const c = await caches.open(LIBC);
  const cached = await c.match(req);
  if(cached) return cached;
  const r = await fetch(req);
  if(r.ok || r.type === 'opaque') c.put(req, r.clone());
  return r;
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if(req.method !== 'GET') return;
  trimSoon(e);
  const url = new URL(req.url);
  if(req.destination === 'image' && SBIMG.test(url.href)){ e.respondWith(sbimg(req)); return }
  if(FONT.test(url.href)){ e.respondWith(cdn(req).catch(() => fetch(req))); return }   /* الخطوط: من الكاش الدائم */
  if(API.test(url.href) && !CDN.test(url.href)) return;          /* بيانات حيّة — بدون كاش */
  if(CDN.test(url.href)){ e.respondWith(cdn(req)); return }
  if(url.origin !== location.origin) return;

  const p = url.pathname;
  if(/^\/_(otp|api|db)(\/|$)/.test(p)) return;   /* v354: ممرّات السيرفرات — بيانات حيّة، بدون كاش */
  if(p === '/__sw/ready'){   /* v352: صفحة التحميل تسأل: التطبيق انحفظ؟ */
    e.respondWith((async () => { const c = await caches.open(VER); const has = await c.match('/index.html');
      if(!has){ const n = fetchIndex(c); e.waitUntil(n) }
      return new Response(has ? '1' : '0', { status: has ? 200 : 202, headers: { 'Cache-Control': 'no-store' } }) })());
    return;
  }
  if(/^\/train(ing)?(\.html?|\/|$)/.test(p)) return;              /* v460: صفحة تدريب السواق وفيديوهاتها — من النت مباشرة (Cloudflare يحوّل training.html ← /training، والكاش كان يرجّع التطبيق) */
  if(/^\/zone-map(\.html?|\/|$)/.test(p)) return;              /* v649: خريطة نطاق التوصيل — من النت مباشرة (Cloudflare يحوّل zone-map.html ← /zone-map، والكاش كان يرجّع التطبيق) */
  const isShell = req.mode === 'navigate' && (p === '/' || p === '/index.html' || !/\.[a-z0-9]+$/i.test(p));
  if(isShell){ e.respondWith(shell(e)); return }
  if(p === '/firebase-messaging-sw.js') return;                  /* سيرفس ووركر الإشعارات لحاله */
  if(IMG.test(p)){ e.respondWith(img(e, req)); return }
  e.respondWith(swr(e, req));
});
