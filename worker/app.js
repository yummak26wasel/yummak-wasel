/* ═══════════════════════════════════════════════════
   واصل ليمَك — صفحة التطبيق + ممرّات للسيرفرات من نفس العنوان
     /_otp/*  → leemak-otp  (رمز الواتساب، استرجاع كلمة المرور)
     /_api/*  → leemak-api  (المحلات، الإشعارات، حذف الحساب)
     /_db/*   → leemak-db   (الطريق الاحتياطي للقاعدة)
   ليش؟ بعض شبكات الواي فاي بالعراق تحجب عناوين workers.dev.
   لما كلشي يمر من نفس عنوان التطبيق (leemak.app) ما يبقى عنوان ثاني ينحجب،
   وما نحتاج نعدّل إعدادات CORS بكل سيرفر.
   الملفات (index.html، الصور...) تنخدم مثل قبل بالضبط بدون ما يشتغل هذا الكود.
   ═══════════════════════════════════════════════════ */
import { train } from './train.js';
const OLD_ORIGIN = 'https://leemak-app.dhifvmy.workers.dev';   /* السيرفرات تعرف هذا العنوان */
const MAP = { '/_otp': 'OTP', '/_api': 'API', '/_db': 'DB' };

/* ═══ v372: «طلب ينتظر قبولك» — القاعدة (كل 30 ثانية) تطلب من هنا يدز تذكير لصاحب المحل وموظفينه.
   ما نثق بأي شي يجي بالطلب غير رقم الطلب: نسأل القاعدة (order_nudge_check) إذا الطلب فعلاً ينتظر
   وانطلب تذكيره هسه، ومنها ناخذ منو ندزله. الإشعار يروح لتطبيق المتجر (رموز Expo بـ KV leemak-push). */
const SB_URL = 'https://obvxqyfmcmldruauhsgw.supabase.co';
const SB_PUB = 'sb_publishable_HJxHDApXLZVPVQ1p8wqq6w_ELPotqfq';   /* المفتاح العام — نفس الي بالتطبيق */
const EXPO_SEND = 'https://exp.host/--/api/v2/push/send';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const jres = (o, s) => new Response(JSON.stringify(o), { status: s || 200, headers: { 'Content-Type': 'application/json' } });

/* ═══ 10/12 عبد: «ميوصل الطلب الا نطب عالتطبيق» — تذكيرات بغداد ماركت (8 أجهزة) كانت ترجع sent:0 كل مرة.
   Expo يرفض الدفعة كلها إذا بيها رمز واحد غلط (مثلاً رموز من مشروعين/نسختين مختلفتين بنفس الطلب) فما يوصل لأحد.
   هسه: إذا الدفعة انرفضت، ندز كل إشعار لوحده — كل تلفون ياخذ إشعاره حتى لو تلفون ثاني رمزه خربان.
   والأخطاء تنكتب بـ client_errors (PUSHERR) حتى نعرف السبب بالضبط. */
async function expoPost(arr) {
  const r = await fetch(EXPO_SEND, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(arr) });
  const j = await r.json().catch(() => null);
  return { st: r.status, j };
}
/* ═══ 10/12 عبد: «شوفلنا حل جذري» — تطبيق الأندرويد الجديد (مالتنا) ياخذ إشعاراته من Firebase مباشرة (FCM) بدون Expo.
   رموزه بالـ KV تحت uf:<uid>:<hash> (مو u: — حتى leemak-api ما يشوفها، يدزها لـ Expo ويمسحها).
   مفتاح Firebase (service account) بقاعدة D1 «leemak-sec» (SEC) مو بالكود. ماكو رموز FCM = ماكو أي تغيير. */
const FCM_RE = /^[\w:-]{100,400}$/;
let _env = null, _sa = null, _saAt = 0, _gTok = null, _gExp = 0;
async function fcmSA() {
  if (_sa && Date.now() - _saAt < 3600e3) return _sa;
  if (!_env || !_env.SEC) return null;
  try { const r = await _env.SEC.prepare("SELECT v FROM sec WHERE k='fcm_sa'").first(); _sa = r && r.v ? JSON.parse(r.v) : null; _saAt = Date.now(); }
  catch (e) { _sa = null; }
  return _sa;
}
function b64u(buf) {
  let s = ''; const b = new Uint8Array(buf);
  for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
  return btoa(s).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
}
async function googleTok(sa) {
  if (_gTok && _gExp > Date.now() + 60000) return _gTok;
  const now = Math.floor(Date.now() / 1000), enc = new TextEncoder(), j = o => b64u(enc.encode(JSON.stringify(o)));
  const unsigned = j({ alg: 'RS256', typ: 'JWT' }) + '.' + j({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging',
    aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 });
  const raw = Uint8Array.from(atob(String(sa.private_key).replace(/-----[^-]+-----/g, '').replace(/\s+/g, '')), c => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', raw.buffer, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, enc.encode(unsigned));
  const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=' + unsigned + '.' + b64u(sig) });
  const t = await r.json().catch(() => ({}));
  if (!t.access_token) throw new Error('google token');
  _gTok = t.access_token; _gExp = Date.now() + (t.expires_in || 3600) * 1000;
  return _gTok;
}
/* بيانات بس (بدون notification) — التطبيق يرسمها: طلب جديد/طلب ينتظر سايق = رنة الطلب، الباقي = صوت عادي */
async function fcmOne(m, sa, tok) {
  const data = { title: String(m.title || '').slice(0, 120), body: String(m.body || '').slice(0, 400) };
  const d = (m.data && typeof m.data === 'object') ? m.data : {};
  for (const k in d) if (d[k] != null && d[k] !== '') data[k] = String(d[k]).slice(0, 200);
  /* الرنة يقررها السيرفر مو نوع الإشعار: نفس رسائل Expo اللي ترن (قناة orders أو time-sensitive) — إشعارات الزبون ما ترن */
  if (m.channelId === 'orders' || m.interruptionLevel === 'time-sensitive') data.ring = '1';
  const ty = data.type || data.tag || '';
  const ttl = ty === 'new_order' ? '300s' : (ty === 'ready' || ty === 'special') ? '120s' : '86400s';
  const r = await fetch('https://fcm.googleapis.com/v1/projects/' + sa.project_id + '/messages:send', { method: 'POST',
    headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: { token: m.to, data, android: { priority: 'HIGH', ttl } } }) });
  if (r.ok) return 'ok';
  const t = await r.text().catch(() => '');
  if (r.status === 404 || /UNREGISTERED/.test(t)) return 'dead';
  return 'e' + r.status + ':' + ((t.match(/"status":\s*"(\w+)"/) || [])[1] || '');
}
async function fcmDrop(token) {
  const h = await tokHash(token);
  let us = []; try { us = JSON.parse((await _env.PUSH.get('m:' + h)) || '[]'); } catch (e) {}
  const cur = await _env.PUSH.get('t:' + h); if (cur) us.push(cur);
  for (const u of new Set(us.map(String))) await _env.PUSH.delete('uf:' + u + ':' + h);
}
async function fcmSendAll(msgs, errs, okP) {
  const sa = await fcmSA();
  if (!sa) { errs.push('fcm:no_key'); return 0; }
  let tok; try { tok = await googleTok(sa); } catch (e) { errs.push('fcm:auth'); return 0; }
  let sent = 0;
  for (let i = 0; i < msgs.length; i += 10) {
    await Promise.all(msgs.slice(i, i + 10).map(async m => {
      let r = 'net'; try { r = await fcmOne(m, sa, tok); } catch (e) {}
      if (r === 'ok') { sent++; okP.push('fcm'); }
      else if (r === 'dead') { try { await fcmDrop(m.to); } catch (e) {} }
      else errs.push('t:fcm:' + r);
    }));
  }
  return sent;
}

let _pushErrAt = 0;
async function expoSendSafe(msgs, where) {
  const pl = m => (m && m._p) ? String(m._p) : '';
  const clean = arr => arr.map(m => { if (!m || !m._p) return m; const c = Object.assign({}, m); delete c._p; return c; });
  let sent = 0; const errs = [], okP = [], all = msgs.length;
  const F = msgs.filter(m => m && !EXPO_RE.test(String(m.to || '')));
  if (F.length) { sent += await fcmSendAll(F, errs, okP); msgs = msgs.filter(m => !F.includes(m)); }
  for (let i = 0; i < msgs.length; i += 100) {
    const chunk = msgs.slice(i, i + 100);
    let res = null;
    try { res = await expoPost(clean(chunk)); } catch (e) { errs.push('net'); }
    const data = res && res.j && Array.isArray(res.j.data) ? res.j.data : null;
    if (data && data.length === chunk.length) {
      data.forEach((t, k) => { if (t && t.status === 'ok') { sent++; okP.push(pl(chunk[k])); } else errs.push('t:' + pl(chunk[k]) + ':' + String((t && t.details && t.details.error) || '?').slice(0, 40) + ' «' + String((t && t.message) || '').slice(0, 140) + '»'); });
      continue;
    }
    errs.push('batch:' + (res ? res.st : 0) + ':' + JSON.stringify((res && res.j && (res.j.errors || res.j)) || '').slice(0, 220));
    for (const m of chunk.slice(0, 40)) {
      try {
        const r1 = await expoPost(clean([m]));
        const d1 = r1.j && Array.isArray(r1.j.data) ? r1.j.data[0] : null;
        if (d1 && d1.status === 'ok') { sent++; okP.push(pl(m)); }
        else errs.push('one:' + pl(m) + ':' + String((d1 && d1.details && d1.details.error) || (d1 && d1.message) || JSON.stringify((r1.j && r1.j.errors) || r1.st)).slice(0, 90));
      } catch (e) { errs.push('one:net'); }
    }
  }
  /* مرة وحدة كل نص ساعة بس — قبل: كل إشعار فاشل ينكتب، فطلع «🚨 خطأ بالتطبيق» للإدارة (عبد 10/12) */
  if (errs.length && Date.now() - _pushErrAt > 30 * 60 * 1000) {
    _pushErrAt = Date.now();
    /* 10/12: العدّاد فوق لكل نسخة من السيرفر بس — جانت تنكتب كل دقيقة (أكثر من نسخة شغالة). هسه مرة كل نص ساعة للكل */
    let seen = null; try { seen = _env && _env.PUSH ? await _env.PUSH.get('diag:pusherr') : null; } catch (e) {}
    if (seen) return sent;
    try { await _env.PUSH.put('diag:pusherr', '1', { expirationTtl: 1800 }); } catch (e) {}
    try {
      await fetch(SB_URL + '/rest/v1/rpc/log_client_error', { method: 'POST',
        headers: { apikey: SB_PUB, Authorization: 'Bearer ' + SB_PUB, 'Content-Type': 'application/json' },
        body: JSON.stringify({ p_msg: ('PUSHERR ' + where + ' sent=' + sent + '/' + all + (okP.length ? ' ok:' + [...new Set(okP)].join(',') : '') + ' ' + [...new Set(errs)].join(' | ')).slice(0, 900), p_where: 'worker', p_screen: 'push' }),
        signal: AbortSignal.timeout(3000) });
    } catch (e) {}
  }
  return sent;
}

/* ═══ v473: «طلب ينتظر سايق» — طلب جاهز صار له دقيقة ونص وماكو سايق أخذه ← يرن تلفون كل السواق الفاضين.
   القاعدة (driver_wave_due كل 20 ثانية) تدز أرقام الطلبات. ما نثق بغير الرقم: order_wave_check يرجّع منو نرنله،
   ومرة وحدة بس بكل طلب، وبس إذا الطلب بعده ينتظر. */
async function driverWave(ids, env) {
  const msgs = []; let checked = 0, sent = 0;
  for (const id of ids) {
    let info = null;
    try {
      const r = await fetch(SB_URL + '/rest/v1/rpc/order_wave_check', {
        method: 'POST',
        headers: { apikey: SB_PUB, Authorization: 'Bearer ' + SB_PUB, 'Content-Type': 'application/json' },
        body: JSON.stringify({ p_order: id })
      });
      if (r.ok) info = await r.json();
    } catch (e) {}
    if (!info || !Array.isArray(info.users) || !info.users.length) continue;
    checked++;
    const typ = info.kind === 's' ? 'special' : 'ready';
    const body = (String(info.shop || '') + ' ← ' + String(info.addr || '')).slice(0, 160);
    const users = info.users.map(String).filter(x => UUID_RE.test(x)).slice(0, 50);
    const idx = await pushIndex(env);
    for (const u of users) {
      for (const e of (idx.get(u) || [])) { const [kn, kp] = e; const k = { name: kn, metadata: { p: kp } };
        const tag = await acctTag(env, idx, e, u, typ, '');
        const t = await env.PUSH.get(k.name);
        if (!t) continue;
        const m = { to: t, title: (tag || '') + '🛵 طلب ينتظر سايق', body, priority: 'high', sound: 'default', interruptionLevel: 'time-sensitive',
                    data: { url: '/?dof=' + encodeURIComponent(id), tag: 'ready', type: typ, order_id: id, shop: String(info.shop || ''), addr: String(info.addr || '') } };
        msgs.push(m);
      }
    }
  }
  sent = await expoSendSafe(msgs, 'drv');
  return jres({ ok: true, kind: 'drv', orders: ids.length, checked, devices: msgs.length, sent });
}

/* ═══ v479: رسائل السيرفر للسواق والمحلات (إيقاف، نقاط، مستوى، جدول الأسبوع انفتح...) ← تلفونه يرن.
   القاعدة (notif_dispatch_due كل 20 ثانية) تدز أرقام الرسائل. notif_push_check يرجّع المحتوى مرة وحدة بس. */
/* 29/11: إشعارات الزباين الجماعية — قبل: كل إشعار = عملية list بالـ KV (الخطة المجانية 1,000 باليوم، و500 إشعار وصلت 50%).
   هسه: قائمة وحدة لكل الأجهزة، محفوظة دقيقتين بالذاكرة، فـ 300 إشعار ≈ 3-5 عمليات list بدل 300 */
let _pIdx = null, _pIdxAt = 0;
const PIDX_TTL = 180;   /* ثواني — 29/11: الطلبات (رنة المحل كل 15 ثانية) وموجات السواق هم صارت تستعمل نفس القائمة */
async function pushIndex(env) {
  if (_pIdx && Date.now() - _pIdxAt < PIDX_TTL * 1000) return _pIdx;
  const ck = new Request('https://leemak.app/_cache/push-index3');   /* 1/12: + الدور والمحل لكل جهاز · 10/12: + uf: (FCM) */
  try {
    const hit = await caches.default.match(ck);
    if (hit) { const o = await hit.json(); const m = new Map(Object.entries(o)); _pIdx = m; _pIdxAt = Date.now(); return m; }
  } catch (e) {}
  const m = new Map(); let cursor;
  do {
    const r = await env.PUSH.list({ prefix: 'u', cursor });   /* «u» = u: (Expo) و uf: (FCM) بعملية list وحدة */
    for (const k of r.keys) { if (!/^uf?:/.test(k.name)) continue; const u = k.name.split(':')[1]; if (!m.has(u)) m.set(u, []); const md = k.metadata || {}; m.get(u).push([k.name, md.p || '', md.r || '', md.s || '']); }
    cursor = r.list_complete ? undefined : r.cursor;
  } while (cursor);
  _pIdx = m; _pIdxAt = Date.now();
  try { await caches.default.put(ck, new Response(JSON.stringify(Object.fromEntries(m)), { headers: { 'content-type': 'application/json', 'cache-control': 'max-age=' + PIDX_TTL } })); } catch (e) {}
  return m;
}
/* ═══ 1/12 (عبد): تلفون بيه أكثر من حساب (محل + شخصي) — الإشعارات جانت توصل كلها سوا وتدوّخ.
   هسه: إشعار الحساب اللي مو مفتوح هسه ينكتب بأوله لأي حساب («🏪 بريك كافيه · …» / «👤 حسابك الشخصي · …»)،
   والعروض والإعلانات ما توصله (توصل بس للحساب المفتوح). طلبات المحل تبقى ترن حتى لو فاتح حسابه الشخصي.
   الحساب المفتوح = t:<hash> (يتحدّث كل ما التطبيق يسجّل الإشعارات). تلفون بحساب واحد: ماكو أي تغيير. */
const PROMO_T = new Set(['promo', 'announce']);
let _hU = null, _hUof = null;
function devUsers(idx) {
  if (_hUof === idx && _hU) return _hU;
  const m = new Map();
  for (const [u, L] of idx) for (const e of L) { const h = String(e[0]).split(':')[2]; if (!h) continue; if (!m.has(h)) m.set(h, new Set()); m.get(h).add(u); }
  _hU = m; _hUof = idx; return m;
}
const _shopNm = new Map();
async function shopName(id) {
  if (!id || !UUID_RE.test(String(id))) return '';
  if (_shopNm.has(id)) return _shopNm.get(id);
  let n = '';
  try { const r = await fetch(SB_URL + '/rest/v1/shops?id=eq.' + id + '&select=name', { headers: { apikey: SB_PUB, Authorization: 'Bearer ' + SB_PUB } });
        if (r.ok) { const j = await r.json(); n = String((j && j[0] && j[0].name) || '').slice(0, 30); } } catch (e) {}
  _shopNm.set(id, n); return n;
}
/* يرجّع: null = لا تدزه (عرض لحساب مو مفتوح) · '' = عادي · أو بادئة للعنوان */
async function acctTag(env, idx, e, u, typ, shop) {
  const h = String(e[0]).split(':')[2]; const us = h && devUsers(idx).get(h);
  if (!us || us.size < 2) return '';
  let cur = null; try { cur = await env.PUSH.get('t:' + h); } catch (x) {}
  if (!cur || cur === String(u)) return '';
  if (PROMO_T.has(String(typ || ''))) return null;
  const sid = shop || (e[2] === 'store' ? e[3] : '');
  if (sid) { const n = await shopName(sid); return '🏪 ' + (n || 'حساب المحل') + ' · '; }
  if (e[2] === 'driver') return '🛵 حساب السائق · ';
  if (e[2] === 'admin') return '🛡️ حساب الإدارة · ';
  return '👤 حسابك الشخصي · ';
}

async function notePush(ids, env) {
  const msgs = []; let checked = 0, sent = 0;
  for (const id of ids) {
    let info = null;
    try {
      const r = await fetch(SB_URL + '/rest/v1/rpc/notif_push_check', {
        method: 'POST',
        headers: { apikey: SB_PUB, Authorization: 'Bearer ' + SB_PUB, 'Content-Type': 'application/json' },
        body: JSON.stringify({ p_id: id })
      });
      if (r.ok) info = await r.json();
    } catch (e) {}
    if (!info || !UUID_RE.test(String(info.to || ''))) continue;
    checked++;
    const idx = await pushIndex(env);
    for (const e of (idx.get(String(info.to)) || [])) { const kn = e[0];
      const tag = await acctTag(env, idx, e, info.to, info.type, '');
      if (tag === null) continue;
      const t = await env.PUSH.get(kn);
      if (!t) continue;
      msgs.push({ to: t, title: (tag + String(info.title || 'واصل ليمَك')).slice(0, 80), body: String(info.body || '').slice(0, 180),
                  priority: 'high', sound: 'default', data: { url: '/', tag: 'note', type: String(info.type || 'note'), nid: id }, _p: e[1] || '' });
    }
  }
  sent = await expoSendSafe(msgs, 'note');
  return jres({ ok: true, kind: 'note', notes: ids.length, checked, devices: msgs.length, sent });
}

/* ═══ v671: عبد 2/12 — «زر استلم الفلوس / أكّد استلام الفلوس مزعج… يدك مثل إشعار طلب، السواق والمحل عبالهم طلب جديد».
   leemak-api يدز كل إشعارات التطبيق على قناة «orders» (صوت الطلب + هزّة طويلة). إشعارات الفلوس هنا ندزها
   إحنا بدون قناة الطلبات → تطلع على القناة العادية بصوت إشعار عادي. الطلبات نفسها تبقى مثل ما هي.
   أي خطأ = يمر لـ leemak-api مثل قبل. */
const QUIET_T = new Set(['cash', 'cash_ok', 'staff_cash', 'com', 'deposit', 'pay_ok', 'pay_remind', 'pay_rejected', 'comp', 'disc']);
/* 8/12 عبد: «صوت إشعار للزبائن يزعجهم» — leemak-api يدز كل شي على قناة «orders» (رنة الطلب)، فالزبون جان يسمع رنة الطلب
   على «طلبك جاهز» و«السائق وصل» والعروض. هسه: أي إشعار لحساب زبون (كل أجهزته مسجّلة كـ customer) يطلع بصوت التلفون العادي،
   وعروض الإدارة للزبائن هم. السواق والمحلات والطلبات الجديدة تبقى برنة الطلب مثل ما هي. أي خطأ = يمر لـ leemak-api مثل قبل. */
/* 9/12 عبد: «طلبات وصلت لمجيد مع العلم لغيناه وصول الطلب الهم» — leemak-otp يرجّع كل موظفين المحل (بدون ما يشوف «الطلبات»)،
   والتطبيق يدز «طلب جديد» لكل واحد منهم. هنا نرمي «طلب جديد» لموظف الطلبات مسدودة عنده. أي خطأ = يمر مثل قبل. */
async function staffNoOrders(req) {
  let b = null;
  try { b = await req.clone().json(); } catch (e) { return null; }
  /* 9/12: + أسواق بغداد «بس للكاشير» (shops.staff_cashier_only / shop_staff.is_cashier) — يشمل «المندوب سلّم المبلغ» */
  if (!b || !(b.tag === 'new_order' || b.tag === 'cash') || !UUID_RE.test(String(b.user_id || ''))) return null;
  const oid = String((b.data && b.data.order_id) || '');
  const byOrder = UUID_RE.test(oid);
  if (!byOrder && b.tag !== 'cash') return null;
  const r = await fetch(SB_URL + '/rest/v1/rpc/' + (byOrder ? 'staff_order_push_ok' : 'staff_push_ok'), { method: 'POST',
    headers: { apikey: SB_PUB, Authorization: 'Bearer ' + SB_PUB, 'Content-Type': 'application/json' },
    body: JSON.stringify(byOrder ? { p_order: oid, p_user: String(b.user_id) } : { p_user: String(b.user_id) }), signal: AbortSignal.timeout(3000) });
  if (!r.ok) return null;
  const ok = await r.json().catch(() => true);
  return ok === false ? jres({ ok: true, sent: 0, skipped: 'staff_no_orders' }) : null;
}
async function quietSend(msgs) {
  return expoSendSafe(msgs, 'quiet');
}
async function quietPush(req, env) {
  let b = null;
  try { b = await req.clone().json(); } catch (e) { return null; }
  if (!b || !env.PUSH) return null;
  const tg = String(b.tag || '');
  const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
  if (!jwt) return null;
  /* عرض من الإدارة لكل الزبائن */
  if (b.role === 'customer' && !b.user_id) {
    const ur = await fetch(SB_URL + '/auth/v1/user', { headers: { apikey: SB_PUB, Authorization: 'Bearer ' + jwt }, signal: AbortSignal.timeout(4000) });
    if (!ur.ok) return null;
    const ar = await fetch(SB_URL + '/rest/v1/rpc/sec_admin', { method: 'POST', headers: { apikey: SB_PUB, Authorization: 'Bearer ' + jwt, 'Content-Type': 'application/json' }, body: '{}', signal: AbortSignal.timeout(4000) });
    if (!ar.ok || (await ar.json().catch(() => false)) !== true) return null;
    const idx = await pushIndex(env); const msgs = [];
    for (const [u, list] of idx) for (const e of list) {
      if (e[2] !== 'customer') continue;
      let tag = ''; try { tag = await acctTag(env, idx, e, u, tg || 'promo', ''); } catch (x) { tag = ''; }
      if (tag === null) continue;
      const t = await env.PUSH.get(e[0]); if (!t) continue;
      msgs.push({ to: t, title: (tag + String(b.title || 'واصل ليمَك')).slice(0, 80), body: String(b.body || '').slice(0, 400),
                  priority: 'high', sound: 'default', data: { url: b.url || '/', tag: tg || 'promo', type: tg || 'promo' } });
    }
    if (!msgs.length) return null;
    return jres({ ok: true, sent: await quietSend(msgs), devices: msgs.length, quiet: true });
  }
  if (!UUID_RE.test(String(b.user_id || ''))) return null;
  const uid = String(b.user_id);
  const L = await env.PUSH.list({ prefix: 'u:' + uid + ':' });
  let idx = null; try { idx = await pushIndex(env); } catch (e) {}
  const keys = L.keys.concat(idx ? (idx.get(uid) || []).filter(e => String(e[0]).startsWith('uf:'))
    .map(e => ({ name: e[0], metadata: { p: e[1], r: e[2], s: e[3] } })) : []);   /* 10/12: + أجهزة FCM */
  const custOnly = keys.length > 0 && keys.every(k => ((k.metadata || {}).r || '') === 'customer');
  if (!QUIET_T.has(tg) && !(custOnly && tg !== 'new_order')) return null;   /* new_order = طلب جديد لموظف محل (حسابه زبون) — يبقى يرن */
  const ur = await fetch(SB_URL + '/auth/v1/user', { headers: { apikey: SB_PUB, Authorization: 'Bearer ' + jwt }, signal: AbortSignal.timeout(4000) });
  if (!ur.ok) return null;                              /* مو مسجّل — leemak-api يرفضه مثل قبل */
  const msgs = [];
  for (const k of keys) {
    const md = k.metadata || {};
    const e = [k.name, md.p || '', md.r || '', md.s || ''];
    let tag = '';
    if (idx) { try { tag = await acctTag(env, idx, e, uid, b.tag, ''); } catch (x) { tag = ''; } }
    if (tag === null) continue;
    const t = await env.PUSH.get(k.name);
    if (!t) continue;
    msgs.push({ to: t, title: (tag + String(b.title || 'واصل ليمَك')).slice(0, 80), body: String(b.body || '').slice(0, 400),
                priority: 'high', sound: 'default', data: Object.assign({}, (b.data && typeof b.data === 'object') ? b.data : {}, { url: b.url || (b.data && b.data.url) || '/', tag: tg, type: String((b.data && b.data.type) || tg) }) });
  }
  if (!msgs.length) return jres({ ok: true, sent: 0, quiet: true });
  return jres({ ok: true, sent: await quietSend(msgs), quiet: true });
}

/* ═══ 2/12 (worker): نبهان 1/12 — «يطلعلي بس إشعار وما يطلعلي الطلب».
   إشعار «طلب جاهز / طلب شراء» ينطلق من تلفون المحل أو الزبون لكل السواق. بس اللي ينتظر 30 ثانية (العدل v662 /
   أولوية الإدارة v663) ما يشوف الطلب لحد ما تخلص. التطبيقات الجديدة (v664) تصفّي بنفسها، بس القديمة (محلات وزباين
   ما حدّثوا) بعدها تدز للكل — هنا نصفّيها بالسيرفر: الإشعار يروح بس للي يكدر يشوف الطلب هسه، والباقين ترنلهم
   القاعدة بعد 30 ثانية إذا الطلب بعده ما انأخذ (driver_fair_wave_due). أي خطأ أو بطء = يمر مثل قبل بالضبط. */
async function fairDriverPush(req, env) {
  let b = null;
  try { b = await req.clone().json(); } catch (e) { return null; }
  if (!b || b.role !== 'driver' || b.user_id || !(b.tag === 'ready' || b.tag === 'special')) return null;
  const auth = req.headers.get('Authorization') || '';
  if (!/^Bearer\s+\S+/.test(auth) || !env.API) return null;
  let pn = null;
  try {
    const r = await fetch(SB_URL + '/rest/v1/rpc/drv_push_now', {
      method: 'POST', headers: { apikey: SB_PUB, Authorization: auth, 'Content-Type': 'application/json' },
      /* v674: رقم الطلب من الرابط (?dof=…) — طلب المطعم ما يرن للي ما صوّر صندوق */
      body: JSON.stringify((() => { const m = String(b.url || '').match(/[?&]dof=([0-9a-f-]{36})/i); return m ? { p_order: m[1] } : {}; })()),
      signal: AbortSignal.timeout(3000)
    });
    if (r.ok) pn = await r.json();
  } catch (e) { return null; }
  if (!pn || pn.all !== false || !Array.isArray(pn.ids)) return null;
  const ids = pn.ids.map(String).filter(x => UUID_RE.test(x)).slice(0, 40);
  const h = new Headers(req.headers);
  if (h.has('Origin')) h.set('Origin', OLD_ORIGIN);
  h.set('Content-Type', 'application/json'); h.delete('Content-Length');
  const to = new URL(req.url); to.pathname = '/push';
  let sent = 0, noExpo = false;
  await Promise.all(ids.map(async id => {
    const nb = Object.assign({}, b, { user_id: id }); delete nb.role;
    try {
      const r = await env.API.fetch(new Request(to.toString(), { method: 'POST', headers: h, body: JSON.stringify(nb) }));
      const j = await r.json().catch(() => null);
      sent += (j && Number(j.sent)) || 0;
      if (apiNoExpo(j)) noExpo = true;
    } catch (e) {}
  }));
  try { sent += await fcmMirror(Object.assign({}, b, { role: undefined, _ids: ids }), auth, env, noExpo); } catch (e) {}
  return jres({ ok: true, sent, fair: true, users: ids.length });
}

/* 10/12: إشعار ينطلق من تلفون (طلب جديد للمحل، طلبك جاهز، عرض...) — leemak-api يدزه لرموز Expo بس.
   بعد ما leemak-api يقبله (يعني مسموح)، نفس الإشعار يروح لأجهزة FCM (تطبيق الأندرويد الجديد) لنفس الناس. */
const PICK = ['type', 'order_id', 'shop_id', 'total', 'customer', 'shop', 'addr'];
const apiNoExpo = j => !!(j && Number(j.sent || 0) === 0 && ('legacy_expo_unsupported' in j || 'fcm_pending' in j));
/* 11/12: leemak-api (عزوز غيّره) صار ما يدز لـ Expo أبد («legacy_expo_unsupported») — فالآيفون ما چان يوصله شي.
   expo=true ← إحنا ندز لرموز Expo مال الآيفون هم (نفس صوت الطلب القديم). أندرويد Expo نتركه — رموزه أصلاً تفشل (InvalidCredentials) */
async function fcmMirror(b, auth, env, expo) {
  if (!b || !env.PUSH) return 0;
  const idx = await pushIndex(env);
  let any = !!expo;
  if (!any) for (const [, L] of idx) if (L.some(e => String(e[0]).startsWith('uf:'))) { any = true; break; }
  if (!any) return 0;
  const ty = String((b.data && b.data.type) || b.tag || '');
  let ids = [];
  if (Array.isArray(b._ids)) ids = b._ids;
  else if (UUID_RE.test(String(b.user_id || ''))) ids = [String(b.user_id)];
  else if (b.role === 'driver' && (ty === 'ready' || ty === 'special')) {
    const r = await fetch(SB_URL + '/rest/v1/rpc/drivers_for_broadcast', { method: 'POST',
      headers: { apikey: SB_PUB, Authorization: auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ p_type: ty }), signal: AbortSignal.timeout(4000) });
    const el = r.ok ? await r.json().catch(() => null) : null;
    if (!Array.isArray(el)) return 0;
    ids = el.map(x => String((x && typeof x === 'object') ? (x.drivers_for_broadcast || x.id) : x));
  } else if (['customer', 'store', 'driver', 'admin'].includes(b.role)) {
    for (const [u, L] of idx) if (L.some(e => e[2] === b.role)) ids.push(u);
  }
  const data = { url: (/^\/(?!\/)/.test(String(b.url || '')) ? String(b.url) : '/').slice(0, 200), tag: String(b.tag || 'lw').slice(0, 60) };
  const ex = (b.data && typeof b.data === 'object') ? b.data : {};
  PICK.forEach(k => { if (ex[k] != null && ex[k] !== '') data[k] = String(ex[k]).slice(0, 120); });
  const msgs = [];
  for (const u of new Set(ids.filter(x => UUID_RE.test(x)))) for (const e of (idx.get(u) || [])) {
    const k0 = String(e[0]), okF = k0.startsWith('uf:'), okE = !!expo && k0.startsWith('u:') && e[1] !== 'android';
    if (!(okF || okE) || (b.role && e[2] !== b.role && b.role !== 'driver')) continue;
    let tag = ''; try { tag = await acctTag(env, idx, e, u, ty, ''); } catch (x) {}
    if (tag === null) continue;
    const t = await env.PUSH.get(e[0]); if (!t) continue;
    const ring = ['new_order', 'ready', 'special'].includes(data.type || data.tag);   /* نفس قاعدة leemak-api */
    msgs.push({ to: t, title: (tag + String(b.title || 'واصل ليمَك')).slice(0, 100), body: String(b.body || '').slice(0, 400), data,
      priority: 'high', sound: ring ? 'new_order.wav' : 'default', ...(ring ? { interruptionLevel: 'time-sensitive' } : {}), _p: e[1] || '' });
  }
  return msgs.length ? expoSendSafe(msgs, 'mirror') : 0;
}

/* 10/12: إلغاء رمز FCM عند تسجيل الخروج (leemak-api يعرف رموز Expo بس) */
async function fcmUnreg(req, env) {
  let b = null; try { b = await req.clone().json(); } catch (e) { return null; }
  const token = String((b && b.token) || '');
  if (EXPO_RE.test(token) || !FCM_RE.test(token)) return null;
  const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
  const ur = jwt ? await fetch(SB_URL + '/auth/v1/user', { headers: { apikey: SB_PUB, Authorization: 'Bearer ' + jwt } }) : null;
  const u = ur && ur.ok ? await ur.json().catch(() => null) : null;
  if (!u || !UUID_RE.test(String(u.id || ''))) return jres({ error: 'invalid_token' }, 401);
  const h = await tokHash(token);
  if ((await env.PUSH.get('t:' + h)) === u.id) { await env.PUSH.delete('uf:' + u.id + ':' + h); await env.PUSH.delete('t:' + h); }
  return jres({ ok: true });
}

async function nudge(req, env) {
  if (req.method !== 'POST') return jres({ error: 'POST only' }, 405);
  if (!env.PUSH) return jres({ error: 'kv not bound' }, 500);
  let b = {};
  try { b = await req.json(); } catch (e) {}
  const ids = (Array.isArray(b.ids) ? b.ids : []).map(String).filter(x => UUID_RE.test(x)).slice(0, 20);
  if (b.kind === 'drv') return driverWave(ids, env);
  if (b.kind === 'note') return notePush(ids, env);
  /* إذا اكو أكثر من طلب لنفس المحل بنفس اللحظة: إشعار واحد «عندك 3 طلبات» بدل 3 إشعارات ورا بعض */
  const byTok = new Map(); let checked = 0, sent = 0;
  for (const id of ids) {
    let info = null;
    try {
      const r = await fetch(SB_URL + '/rest/v1/rpc/order_nudge_check', {
        method: 'POST',
        headers: { apikey: SB_PUB, Authorization: 'Bearer ' + SB_PUB, 'Content-Type': 'application/json' },
        body: JSON.stringify({ p_order: id })
      });
      if (r.ok) info = await r.json();
    } catch (e) {}
    if (!info || !Array.isArray(info.users) || !info.users.length) continue;
    checked++;
    const users = info.users.map(String).filter(x => UUID_RE.test(x)).slice(0, 10);
    const idx = await pushIndex(env);
    for (const u of users) {
      for (const e of (idx.get(u) || [])) { const [kn, kp] = e; const k = { name: kn, metadata: { p: kp } };
        const t = await env.PUSH.get(k.name);
        if (!t) continue;
        const g = byTok.get(t) || { orders: [], total: 0, shop: String(info.shop_id || ''), p: (k.metadata || {}).p, tags: [] };
        if (!g.orders.includes(id)) { g.orders.push(id); g.total += Number(info.total || 0); }
        g.tags.push(await acctTag(env, idx, e, u, 'new_order', String(info.shop_id || '')));
        byTok.set(t, g);
      }
    }
  }
  const msgs = [];
  for (const [t, g] of byTok) {
    const n = g.orders.length, first = g.orders[0];
    const tg = (g.tags || []).includes('') ? '' : ((g.tags || []).find(x => x) || '');   /* إذا واحد من حسابات التلفون هو المفتوح: بدون بادئة */
    const m = {
      to: t,
      title: tg + (n > 1 ? '⏰ عندك ' + n + ' طلبات تنتظر قبولك' : '⏰ طلب ينتظر قبولك'),
      body: n > 1 ? 'الزبائن ينتظرون — اقبلها هسه' : 'طلب بقيمة ' + g.total.toLocaleString('en-US') + ' د.ع — الزبون ينتظر، اقبله هسه',
      priority: 'high', channelId: 'orders', sound: 'new_order.wav', interruptionLevel: 'time-sensitive',
      data: { url: '/?nof=' + encodeURIComponent(first), tag: 'new_order', type: 'new_order', order_id: first,
              shop_id: g.shop, total: String(g.total), count: String(n) }
    };
    /* v390: تطبيق الأندرويد بعده ما مسوي قناة «orders» — إشعار بقناة مو موجودة التلفون يرميه والشاشة مسدودة.
       لحد ما عزوز يضيفها: نخليه على القناة العادية (تنخلق وحدها) حتى يوصل ويرن */
    if (g.p === 'android') { delete m.channelId; m.sound = 'default'; }
    m._p = g.p || '';
    msgs.push(m);
  }
  sent = await expoSendSafe(msgs, 'nudge');
  return jres({ ok: true, orders: ids.length, checked, devices: msgs.length, sent });
}

/* v373: كم جهاز مسجّل بتطبيق المتجر (أعداد بس — بدون أي اسم أو رقم) */
async function pushStats(env) {
  if (!env.PUSH) return jres({ error: 'kv not bound' }, 500);
  const by = {}, plat = {}; let total = 0, cursor;
  do {
    const r = await env.PUSH.list({ prefix: 'u:', cursor });
    for (const k of r.keys) { total++; const m = k.metadata || {}; const role = m.r || '?', p = m.p || '?';
      by[role] = (by[role] || 0) + 1; plat[p] = (plat[p] || 0) + 1; }
    cursor = r.list_complete ? undefined : r.cursor;
  } while (cursor);
  return jres({ ok: true, devices: total, by_role: by, by_platform: plat });
}

/* v373 (فحص مؤقت): إشعار تجربة لأجهزة الإدارة بس — مرة بالدقيقة كحد أقصى — ويرجّع جواب Expo (نجح/السبب) */
async function pushTestAdmin(env) {
  if (!env.PUSH) return jres({ error: 'kv not bound' }, 500);
  if (await env.PUSH.get('diag:last')) return jres({ error: 'wait a minute' }, 429);
  await env.PUSH.put('diag:last', '1', { expirationTtl: 60 });
  const toks = []; let cursor;
  do {
    const r = await env.PUSH.list({ prefix: 'u:', cursor });
    for (const k of r.keys) if (k.metadata && k.metadata.r === 'admin') { const t = await env.PUSH.get(k.name); if (t) toks.push({ t, p: k.metadata.p || '?' }); }
    cursor = r.list_complete ? undefined : r.cursor;
  } while (cursor);
  if (!toks.length) return jres({ ok: true, devices: 0 });
  const r = await fetch(EXPO_SEND, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(toks.map(x => ({ to: x.t, title: '🔔 تجربة من السيرفر', body: 'إذا وصلك هذا، إشعارات تطبيق المتجر شغّالة ✓',
      priority: 'high', channelId: 'orders', sound: 'default', data: { type: 'test', url: '/' } }))) });
  const j = await r.json().catch(() => null);
  const res = ((j && j.data) || []).map((x, i) => ({ platform: toks[i] && toks[i].p, status: x.status, error: x.details && x.details.error, message: x.message && String(x.message).slice(0, 120) }));
  return jres({ ok: true, devices: toks.length, http: r.status, results: res, top: j && j.errors });
}

/* v373 (فحص مؤقت): إشعار صامت (ما يبين للشخص) لجهاز آيفون واحد — سائق أو محل — حتى نعرف إذا مفتاح Apple مضبوط */
async function pushTestIos(env) {
  if (!env.PUSH) return jres({ error: 'kv not bound' }, 500);
  if (await env.PUSH.get('diag:ios')) return jres({ error: 'wait a minute' }, 429);
  await env.PUSH.put('diag:ios', '1', { expirationTtl: 60 });
  let pick = null, any = null, cursor;
  do {
    const r = await env.PUSH.list({ prefix: 'u:', cursor });
    for (const k of r.keys) { const m = k.metadata || {}; if (m.p !== 'ios') continue;
      if (!any) any = k; if (!pick && (m.r === 'store' || m.r === 'driver' || m.r === 'admin')) pick = k; }
    cursor = r.list_complete ? undefined : r.cursor;
  } while (cursor && !pick);
  const k = pick || any; if (!k) return jres({ ok: true, ios_devices: 0 });
  const t = await env.PUSH.get(k.name);
  const r = await fetch(EXPO_SEND, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify([{ to: t, _contentAvailable: true, priority: 'normal', data: { type: 'diag' } }]) });
  const j = await r.json().catch(() => null);
  const tk = j && j.data && j.data[0];
  let receipt = null;
  if (tk && tk.id) {
    await new Promise(z => setTimeout(z, 4000));
    const rr = await fetch('https://exp.host/--/api/v2/push/getReceipts', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ ids: [tk.id] }) });
    const jj = await rr.json().catch(() => null);
    receipt = jj && jj.data && jj.data[tk.id] || null;
  }
  return jres({ ok: true, role: (k.metadata || {}).r, ticket: tk && { status: tk.status, error: tk.details && tk.details.error, message: tk.message && String(tk.message).slice(0, 140) },
                receipt: receipt && { status: receipt.status, error: receipt.details && receipt.details.error, message: receipt.message && String(receipt.message).slice(0, 140) } });
}

/* v390 (فحص مؤقت): أجهزة شخص واحد بتطبيق المتجر — كم جهاز ونوعه (بدون الرموز نفسها).
   مع send=1: إشعار تجربة ظاهر لأجهزته (مرة بالدقيقة كحد أقصى) ويرجّع جواب Expo و Apple */
async function pushTestUser(env, uid, send, opt) {
  opt = opt || {};
  if (!env.PUSH) return jres({ error: 'kv not bound' }, 500);
  if (!UUID_RE.test(uid)) return jres({ error: 'bad uid' }, 400);
  const L = await env.PUSH.list({ prefix: 'u:' + uid + ':' });
  const devs = L.keys.map(k => ({ key: k.name, r: (k.metadata || {}).r, p: (k.metadata || {}).p, s: (k.metadata || {}).s ? 'yes' : 'no' }));
  if (!send || !devs.length) return jres({ ok: true, devices: devs.map(d => ({ role: d.r, platform: d.p, shop: d.s })) });
  if (await env.PUSH.get('diag:u')) return jres({ error: 'wait a minute' }, 429);
  await env.PUSH.put('diag:u', '1', { expirationTtl: 60 });
  const toks = [];
  for (const d of devs) { if (opt.p && d.p !== opt.p) continue; const t = await env.PUSH.get(d.key); if (t) toks.push({ t, d }); }
  const r = await fetch(EXPO_SEND, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(toks.map(x => { const m = { to: x.t, title: '🔔 تجربة من السيرفر', body: 'إذا وصلك هذا وانسمع، إشعارات الطلبات شغّالة ✓',
      priority: 'high', channelId: 'orders', sound: 'new_order.wav', interruptionLevel: 'time-sensitive', data: { type: 'test', url: '/' } };
      if (opt.noch) { delete m.channelId; m.sound = 'default'; m.title = '🔔 تجربة ٢ من السيرفر'; }
      return m; })) });
  const j = await r.json().catch(() => null);
  const tks = (j && j.data) || [];
  const ids = tks.map(x => x && x.id).filter(Boolean);
  let rc = {};
  if (ids.length) {
    await new Promise(z => setTimeout(z, 4000));
    const rr = await fetch('https://exp.host/--/api/v2/push/getReceipts', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ ids }) });
    const jj = await rr.json().catch(() => null);
    rc = (jj && jj.data) || {};
  }
  return jres({ ok: true, devices: toks.map((x, i) => {
    const tk = tks[i] || {}, re = tk.id ? rc[tk.id] : null;
    return { role: x.d.r, platform: x.d.p, ticket: tk.status, ticket_err: tk.details && tk.details.error, msg: tk.message && String(tk.message).slice(0, 140),
             receipt: re && re.status, receipt_err: re && re.details && re.details.error, receipt_msg: re && re.message && String(re.message).slice(0, 140) };
  }) });
}

/* ═══ v387: شيل خلفية صورة المنتج — Cloudflare Images (segment=foreground، ذكاء اصطناعي)
   ناخذ بس روابط صورنا العامة (Supabase /images/) — ما نقبل صور من برّة، حتى محد يستغله.
   يرجّع المنتج بخلفية شفافة (webp)، والتطبيق يقص حواليه ويحطه بالنص على أبيض.
   الحساب المجاني: 5,000 صورة بالشهر — نفس الصورة ما تنحسب مرتين بنفس الشهر. */
const IMG_PATH = '/storage/v1/object/public/images/';
function b64(buf) {
  const u = new Uint8Array(buf); let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
  return btoa(s);
}
async function bgRemove(req, env, url) {
  let src = url.searchParams.get('u') || '';
  if (req.method === 'POST') { try { const b = await req.json(); src = String((b && b.url) || ''); } catch (e) { src = ''; } }
  else if (req.method !== 'GET') return jres({ error: 'method' }, 405);
  let su = null;
  try { su = new URL(src); } catch (e) {}
  if (!su || su.origin !== SB_URL || !su.pathname.startsWith(IMG_PATH) || su.search || su.pathname.length > 300)
    return jres({ error: 'bad url' }, 400);
  if (!env.IMAGES) return jres({ error: 'images not bound' }, 501);
  let r;
  try { r = await fetch(su.toString()); } catch (e) { return jres({ error: 'fetch' }, 502); }
  if (!r.ok || !r.body) return jres({ error: 'source ' + r.status }, 404);
  if (Number(r.headers.get('content-length') || 0) > 8e6) return jres({ error: 'too big' }, 413);
  try {
    const pw = Math.min(400, Math.max(64, Number(url.searchParams.get('w')) || 0));   /* فحص: نسخة صغيرة */
    let h = env.IMAGES.input(r.body)
      .transform({ width: 1200, height: 1200, fit: 'scale-down', segment: 'foreground' });
    if (url.searchParams.get('b64') && url.searchParams.get('w')) h = h.transform({ width: pw, height: pw, fit: 'scale-down' });
    const out = (await h.output({ format: 'image/webp', quality: 90 })).response();
    const type = out.headers.get('content-type') || 'image/webp';
    if (url.searchParams.get('b64')) {   /* فحص من السيرفر: نفس الصورة بس كنص */
      const buf = await out.arrayBuffer();
      return jres({ ok: true, type, bytes: buf.byteLength, b64: b64(buf) });
    }
    return new Response(out.body, { headers: { 'Content-Type': type, 'Cache-Control': 'private, max-age=600' } });
  } catch (e) {
    return jres({ error: 'transform', message: String((e && e.message) || e).slice(0, 200) }, 502);
  }
}

/* v520: صفحة التطبيق (index.html) كانت تنرجع بدون أي علامة نسخة، فكل فتحة تنزّلها كاملة (~620KB) حتى لو ما تغيّرت —
   بالنت الضعيف هذا هو «يحتاج نت قوي». هسه نحط Last-Modified بوقت النشر، وإذا التلفون عنده نفس النسخة نرد 304 (بدون محتوى).
   (جربنا ETag أول — Cloudflare يشيله من صفحات HTML، أما Last-Modified يوصل.)
   أي خلل هنا ← نرجع الصفحة مثل قبل بالضبط. */
async function serveDoc(req, env) {
  const res = await env.ASSETS.fetch(req);
  try {
    const meta = env.CF_VERSION_METADATA;
    const ts = meta && meta.timestamp ? Date.parse(meta.timestamp) : NaN;
    if (!(ts > 0) || res.status !== 200) return res;
    const lm = new Date(Math.floor(ts / 1000) * 1000);
    const lmStr = lm.toUTCString();
    const ims = Date.parse(req.headers.get('If-Modified-Since') || '');
    if (ims > 0 && ims === lm.getTime()) {   /* نفس النسخة بالضبط بس — حتى لو رجعنا نسخة قديمة توصل للكل */
      return new Response(null, { status: 304, headers: { 'Last-Modified': lmStr, 'Cache-Control': res.headers.get('Cache-Control') || 'public, max-age=0, must-revalidate' } });
    }
    const out = new Response(res.body, res);
    out.headers.set('Last-Modified', lmStr);
    return out;
  } catch (e) { return res; }
}

/* ═══ v531: قائمة المحلات «الخفيفة» + منيو المحل الكبير لما ينفتح ═══
   /_api/feed : نفس /_api/shops بالضبط، بس المحل اللي بيه أكثر من 300 مادة (سوبرماركت) يجي بعيّنة 8 مواد للكارت
                + menu_n (عدد المواد) + menu_v (نسخة المنيو). الزبون يسحبها كل دقيقة — فلازم تبقى خفيفة.
   /_api/menu?id=…&v=… : المنيو الكامل لمحل واحد ({v, products}) — ينجاب بس لما الزبون يفتح المحل.
   الاثنين بالمفتاح العام (نفس صلاحيات أي زائر) ومخزّنين بالذاكرة 30 ثانية حتى ما كل تلفون يضرب القاعدة.
   هذوله ينمسكون هنا قبل ممر /_api ← فما يوصلون لـ leemak-api. */
const SBH = { apikey: SB_PUB, Authorization: 'Bearer ' + SB_PUB, 'Content-Type': 'application/json' };
let _feed = { at: 0, body: '' }, _feedBusy = null;
async function shopsFeed() {
  const out = (h) => new Response(_feed.body, { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=20', 'X-Cache': h } });
  if (_feed.body && Date.now() - _feed.at < 30000) return out('HIT');
  if (!_feedBusy) _feedBusy = (async () => {
    const r = await fetch(SB_URL + '/rest/v1/rpc/shops_feed', { method: 'POST', headers: SBH, body: '{}' });
    if (!r.ok) throw new Error('feed ' + r.status);
    const t = await r.text();
    if (t.charAt(0) !== '[' || t.length < 10) throw new Error('feed empty');
    _feed = { at: Date.now(), body: t };
  })().finally(() => { _feedBusy = null; });
  try { await _feedBusy; } catch (e) { return _feed.body ? out('STALE') : jres({ error: 'upstream' }, 502); }
  return out('MISS');
}
const _menu = new Map(), _menuBusy = new Map();
async function shopMenu(url) {
  const id = url.searchParams.get('id') || '';
  if (!UUID_RE.test(id)) return jres({ error: 'bad id' }, 400);
  const want = (url.searchParams.get('v') || '').slice(0, 20);
  const out = (m, h) => new Response(m.body, { headers: { 'Content-Type': 'application/json', 'Cache-Control': want && m.v === want ? 'public, max-age=600' : 'no-store', 'X-Cache': h } });
  const m0 = _menu.get(id);
  if (m0 && ((want && m0.v === want) || Date.now() - m0.at < 30000)) return out(m0, 'HIT');
  let p = _menuBusy.get(id);
  if (!p) { p = (async () => {
    const r = await fetch(SB_URL + '/rest/v1/rpc/shop_menu', { method: 'POST', headers: SBH, body: JSON.stringify({ p_id: id }) });
    if (!r.ok) throw new Error('menu ' + r.status);
    const t = await r.text();
    const j = JSON.parse(t);
    if (!j || !Array.isArray(j.products)) return null;
    if (_menu.size > 40) _menu.clear();
    const m = { at: Date.now(), v: String(j.v || ''), body: t };
    _menu.set(id, m); return m;
  })().finally(() => { _menuBusy.delete(id); }); _menuBusy.set(id, p); }
  let m;
  try { m = await p; } catch (e) { m = null; }
  if (m) return out(m, 'MISS');
  if (m0) return out(m0, 'STALE');
  return jres({ error: 'not found' }, 404);
}

/* ═══ v601: تلفون بيه أكثر من حساب (محل + شخصي) ← إشعارات الحسابات كلها توصل لنفس التلفون ═══
   نفس /push/register مال leemak-api (نفس مفاتيح KV)، بس ما يمسح حسابات التلفون الثانية إذا انذكرت بـ keep.
   ما نثق بـ keep: يخلّي بس ربط موجود (انسوى من قبل بتوكن صاحبه على نفس التلفون)، وما يسوي ربط جديد لغير صاحب التوكن. */
const EXPO_RE = /^Expo(nent)?PushToken\[[^\]]+\]$/;
async function tokHash(t) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t));
  return [...new Uint8Array(d)].slice(0, 12).map(b => b.toString(16).padStart(2, '0')).join('');
}
async function pushRegMulti(req, env) {
  const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
  if (!jwt) return jres({ error: 'invalid_token' }, 401);
  let b = {}; try { b = await req.json(); } catch (e) {}
  const token = String(b.token || '');
  const isF = b.platform === 'fcm' && FCM_RE.test(token) && !EXPO_RE.test(token);   /* 10/12: تطبيق الأندرويد الجديد */
  if (!isF && !EXPO_RE.test(token)) return jres({ error: 'bad_token' }, 400);
  const P = isF ? 'uf:' : 'u:';
  const H = { apikey: SB_PUB, Authorization: 'Bearer ' + jwt };
  const ur = await fetch(SB_URL + '/auth/v1/user', { headers: H });
  if (!ur.ok) return jres({ error: 'invalid_token' }, 401);
  const u = await ur.json().catch(() => null);
  if (!u || !UUID_RE.test(String(u.id || ''))) return jres({ error: 'invalid_token' }, 401);
  let pr = null;
  try { const r = await fetch(SB_URL + '/rest/v1/profiles?id=eq.' + u.id + '&select=role,shop_id', { headers: H }); if (r.ok) pr = (await r.json())[0] || null; } catch (e) {}
  const h = await tokHash(token);
  const keep = new Set((Array.isArray(b.keep) ? b.keep : []).map(String).filter(x => UUID_RE.test(x) && x !== u.id).slice(0, 4));
  let was = []; try { was = JSON.parse((await env.PUSH.get('m:' + h)) || '[]'); } catch (e) {}
  const prev = await env.PUSH.get('t:' + h);
  if (prev) was.push(prev);
  const kept = [];
  for (const x of new Set(was.map(String).filter(x => UUID_RE.test(x) && x !== u.id))) {
    if (keep.has(x)) kept.push(x); else await env.PUSH.delete(P + x + ':' + h);
  }
  await env.PUSH.put(P + u.id + ':' + h, token, { metadata: {
    r: (pr && pr.role) || 'customer', s: (pr && pr.shop_id) || null, p: isF ? 'fcm' : b.platform === 'android' ? 'android' : 'ios'
  }});
  await env.PUSH.put('t:' + h, u.id);
  await env.PUSH.put('m:' + h, JSON.stringify([...kept, u.id]));
  return jres({ ok: true, kept: kept.length });
}

/* v533: فحص «كلمة المرور مشهورة؟» قبل ما ندز رمز الواتساب. التلفون يحسب SHA-1 ويدز أول 5 حروف بس
   (ما تطلع كلمة المرور ولا الهاش كامل)، وإحنا نجيب القائمة من pwnedpasswords — نفس الفحص اللي يسويه Supabase.
   قبل: التلفون يطلبها مباشرة وأحياناً ما توصل بالعراق ← الرفض يصير بعد الرمز. */
async function pwRange(url) {
  const pre = url.pathname.slice('/_api/pw/'.length).toUpperCase();
  if (!/^[0-9A-F]{5}$/.test(pre)) return jres({ error: 'bad prefix' }, 400);
  const key = new Request('https://leemak.app/_api/pw/' + pre);
  const c = caches.default;
  try { const hit = await c.match(key); if (hit) return hit; } catch (e) {}
  const r = await fetch('https://api.pwnedpasswords.com/range/' + pre, { headers: { 'Add-Padding': 'true', 'User-Agent': 'leemak-app' } });
  if (!r.ok) return jres({ error: 'upstream' }, 502);
  const res = new Response(await r.text(), { headers: { 'Content-Type': 'text/plain', 'Cache-Control': 'public, max-age=86400' } });
  try { await c.put(key, res.clone()); } catch (e) {}
  return res;
}

/* v880: قياس الخريطة — نرجّع شركة الإنترنت (ASN) وجزء من الرقم بس (‎/24) حتى نعرف المشكلة بأي شركة نت.
   إذا الطلب جاي من أمازون (بالمفتاح)، الـ cf هنا مال أمازون، فناخذ رقم الزبون من رؤوسها ونقصّه. */
function cfNet(req, env) {
  const cf = req.cf || {};
  const h = req.headers;
  let asn = cf.asn || null, org = cf.asOrganization || '', colo = cf.colo || '', ip = h.get('CF-Connecting-IP') || '', via = '';
  if (env.PROXY_KEY && h.get('x-leemak-proxy') === env.PROXY_KEY) {
    via = 'cfr';
    let cip = h.get('x-leemak-client-ip') || '';
    const va = h.get('CloudFront-Viewer-Address') || '';
    if (!cip && va) cip = va.slice(0, va.lastIndexOf(':')).replace(/^\[|\]$/g, '');
    if (!cip) { const xs = (h.get('X-Forwarded-For') || '').split(',').map(x => x.trim()).filter(Boolean);
      if (xs.length && xs[xs.length - 1] === ip) xs.pop();
      cip = xs.length ? xs[xs.length - 1] : ''; }
    ip = cip;
    const va2 = h.get('CloudFront-Viewer-ASN');
    asn = va2 && /^\d+$/.test(va2) ? +va2 : null; org = '';
  }
  let pfx = '';
  if (/^\d+\.\d+\.\d+\.\d+$/.test(ip)) pfx = ip.split('.').slice(0, 3).join('.') + '.0';
  else if (ip.includes(':')) pfx = ip.split(':').slice(0, 3).join(':') + '::';
  return new Response(JSON.stringify({ asn, org, colo, pfx, via, cc: cf.country || '' }),
    { headers: { 'content-type': 'application/json', 'cache-control': 'no-store, private' } });
}


/* v882 (عبد 16/12): رابط الوصل القصير leemak.app/r/<اسم>
   الواتساب (وأي برنامج يطلّع معاينة) يوصل هنا ← صفحة صغيرة بـ og:image = صورة الوصل، فتطلع المعاينة بالمحادثة.
   المتصفح لما يفتح الرابط يوصل لصفحة التطبيق (single-page-application) — وهناك سكربت أول الصفحة يوديه للصورة. */
function rcptPage(url) {
  const id = url.pathname.slice(3).replace(/\/$/, '');
  if (!/^\d{10,16}_[a-z0-9]{4,10}$/.test(id)) return new Response('Not found', { status: 404 });
  const img = SB_URL + '/storage/v1/object/public/images/rcpt/' + id + '.jpg';
  const no = String(url.searchParams.get('n') || '').replace(/[^0-9A-Za-z\u0660-\u0669-]/g, '').slice(0, 20);
  const t = 'وصل واصل ليمَك' + (no ? ' رقم ' + no : '');
  const html = '<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
    + '<title>' + t + '</title><meta name="robots" content="noindex">'
    + '<meta property="og:type" content="website"><meta property="og:site_name" content="واصل ليمَك">'
    + '<meta property="og:title" content="' + t + '"><meta property="og:description" content="اضغط تشوف الوصل">'
    + '<meta property="og:image" content="' + img + '"><meta property="og:image:type" content="image/jpeg"><meta name="twitter:card" content="summary_large_image">'
    + '<meta http-equiv="refresh" content="0;url=' + img + '">'
    + '<style>body{margin:0;background:#F4F2F9;text-align:center}img{max-width:100%;height:auto}</style></head>'
    + '<body><a href="' + img + '"><img src="' + img + '" alt="' + t + '"></a></body></html>';
  return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=3600', 'x-robots-tag': 'noindex' } });
}

export default {
  async fetch(req, env, ctx) {
    _env = env;
    const url = new URL(req.url);
    if (url.pathname === '/_via') return new Response(JSON.stringify({ k: !!(env.PROXY_KEY && req.headers.get('x-leemak-proxy') === env.PROXY_KEY) }), { headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });   /* v606: هل الطلب جاي من باب أمازون بالمفتاح الصحيح (صح/غلط بس) */
    if (url.pathname === '/_api/cf') return cfNet(req, env);   /* v880: شركة الإنترنت للقياس (بدون حفظ الرقم الكامل) */
    if (url.pathname === '/_api/feed' && req.method === 'GET') return shopsFeed();   /* v531 */
    if (url.pathname === '/_api/menu' && req.method === 'GET') return shopMenu(url);   /* v531 */
    if (url.pathname.startsWith('/_api/pw/') && req.method === 'GET') return pwRange(url);   /* v533 */
    if (url.pathname === '/_api/push/register-multi' && req.method === 'POST') return pushRegMulti(req, env);   /* v601 */
    if (url.pathname === '/_api/push/unregister' && req.method === 'POST') { const r = await fcmUnreg(req, env).catch(() => null); if (r) return r; }   /* 10/12 */
    if ((url.pathname === '/' || url.pathname === '/index.html') && (req.method === 'GET' || req.method === 'HEAD')) {
      try { return await serveDoc(req, env); } catch (e) { return env.ASSETS.fetch(req); }
    }
    /* v586: الملفات الموجودة (صور /m/ وملفات الفرق /u/) Cloudflare يخدمها قبل ما يوصل هنا. اللي يوصل هنا = ملف ناقص.
       قبل: env.ASSETS يرجّع صفحة التطبيق كاملة (2.5MB) بدل الصورة الناقصة — بالنت الضعيف هذا ياكل الخط دقايق */
    if (url.pathname.startsWith('/m/') || url.pathname.startsWith('/u/')) return new Response('', { status: 404, headers: { 'Cache-Control': 'no-store' } });
    if (url.pathname.startsWith('/r/') && (req.method === 'GET' || req.method === 'HEAD')) return rcptPage(url);   /* v882: رابط الوصل القصير (معاينة الواتساب) */
    if (url.pathname === '/_bg') return bgRemove(req, env, url);
    if (url.pathname === '/_nudge') return nudge(req, env);
    if (url.pathname.startsWith('/_train/')) return train(req, env, url.pathname.slice(7));   /* v454: تدريب السواق */
    /* 10/12: فحص إشعارات FCM (تطبيق الأندرويد الجديد) — مقفول بمفتاح بقاعدة D1 (diag_key)، ينطلق من Supabase (pg_net).
       يرجّع أجهزة الشخص، وإذا send=1 يدز إشعار عادي، وإذا ring=1 يدز رنة طلب */
    if (url.pathname === '/_fcmtest') {
      let ok = false;
      try { const r = env.SEC ? await env.SEC.prepare("SELECT v FROM sec WHERE k='diag_key'").first() : null; ok = !!(r && r.v && url.searchParams.get('k') === r.v); } catch (e) {}
      if (!ok) return new Response('Not found', { status: 404 });
      const uid = String(url.searchParams.get('u') || '');
      const L = await env.PUSH.list({ prefix: 'uf:' + uid + ':' });
      const out = { devices: L.keys.map(k => k.metadata || {}), sent: 0 };
      const msgs = [];
      for (const k of L.keys) {
        const t = await env.PUSH.get(k.name); if (!t) continue;
        if (url.searchParams.get('send') === '1') msgs.push({ to: t, title: '🔔 تجربة إشعار', body: 'إذا وصلك هذا والتطبيق مسكّر، الإشعارات شغالة ✅', data: { type: 'test', url: '/' } });
        if (url.searchParams.get('ring') === '1') msgs.push({ to: t, title: '🔔 طلب جديد (تجربة)', body: 'هذي تجربة رنة — ماكو طلب حقيقي', interruptionLevel: 'time-sensitive', data: { type: 'new_order', url: '/' } });
      }
      if (msgs.length) { const errs = [], okP = []; out.sent = await fcmSendAll(msgs, errs, okP); out.errs = errs; }
      return jres(out);
    }
    /* v447: صفحات الفحص مسدودة — تشتغل بس إذا بالرابط مفتاح سرّي (DIAG_KEY بإعدادات Cloudflare). بدونه: 404 */
    if ((url.pathname === '/_pushstats' || url.pathname === '/_pushtest') &&
        !(env.DIAG_KEY && url.searchParams.get('k') === env.DIAG_KEY)) return new Response('Not found', { status: 404 });
    if (url.pathname === '/_pushstats') return pushStats(env);
    if (url.pathname === '/_pushtest') return url.searchParams.get('u') ? pushTestUser(env, url.searchParams.get('u'), url.searchParams.get('send') === '1',
                                                { p: url.searchParams.get('p') || '', noch: url.searchParams.get('ch') === '0' })
                                            : (url.searchParams.get('ios') ? pushTestIos(env) : pushTestAdmin(env));
    /* v668: المحلات «نسطر راسهم» — تلفون الزبون جان يدز «⏰ طلب ينتظر قبولك» كل 45 ثانية، وما يدري إذا المحل قبل
       (تطبيقه بالخلفية) فيضل يرن حتى بعد القبول. التذكير هسه من السيرفر بس (nudge_due — يعرف حالة الطلب).
       هنا نرمي تذكيرات تلفونات الزباين القديمة اللي بعدها ما تحدّثت. */
    if ((url.pathname === '/_api/push' || url.pathname === '/_otp/push') && req.method === 'POST') {
      let b = null; try { b = await req.clone().json(); } catch (e) {}
      if (b && b.tag === 'new_order' && /ينتظر قبولك/.test(String(b.title || ''))) return jres({ ok: true, sent: 0, skipped: 'nudge' });
    }
    if (url.pathname === '/_api/push' && req.method === 'POST') {   /* 9/12: موظف بدون «الطلبات» ما يوصله «طلب جديد» */
      const sk = await staffNoOrders(req).catch(() => null);
      if (sk) return sk;
    }
    if (url.pathname === '/_api/push' && req.method === 'POST') {   /* v671: إشعارات الفلوس بصوت عادي */
      const qr = await quietPush(req, env).catch(() => null);
      if (qr) return qr;
    }
    if (url.pathname === '/_api/push' && req.method === 'POST') {   /* 2/12: إشعار السواق العادل */
      const fr = await fairDriverPush(req, env).catch(() => null);
      if (fr) return fr;
    }
    let mir = null;   /* 10/12: نفس الإشعار لأجهزة FCM بعد ما leemak-api يقبله */
    if (url.pathname === '/_api/push' && req.method === 'POST') { try { mir = await req.clone().json(); } catch (e) {} }
    for (const pre in MAP) {
      if (url.pathname !== pre && !url.pathname.startsWith(pre + '/')) continue;
      const svc = env[MAP[pre]];
      if (!svc) return new Response('service not bound', { status: 502 });
      const u = new URL(req.url);
      u.pathname = url.pathname.slice(pre.length) || '/';
      const h = new Headers(req.headers);
      if (h.has('Origin')) h.set('Origin', OLD_ORIGIN);
      /* v591: الباب الثاني (mirror/main.ts على Deno) يوصل من رقم واحد لكل الزباين.
         إذا الطلب جاي منه فعلاً (المفتاح PROXY_KEY يطابق)، ناخذ رقم الزبون الحقيقي — حتى حد رسائل الواتساب يبقى لكل زبون.
         بدون المفتاح: رؤوس الباب الثاني تنشال وما نثق بيها. */
      { const pk = h.get('x-leemak-proxy');
        if (env.PROXY_KEY && pk === env.PROXY_KEY) {
          /* رقم الزبون: من الباب الثاني مباشرة، أو من أمازون (CloudFront-Viewer-Address = رقم:منفذ)،
             أو من X-Forwarded-For (أمازون تضيف رقم الزبون بالآخر، وCloudflare تضيف بعده رقم أمازون) */
          let cip = h.get('x-leemak-client-ip') || '';
          const va = h.get('CloudFront-Viewer-Address') || '';
          if (!cip && va) cip = va.slice(0, va.lastIndexOf(':')).replace(/^\[|\]$/g, '');
          if (!cip) { const xs = (h.get('X-Forwarded-For') || '').split(',').map(x => x.trim()).filter(Boolean);
            if (xs.length && xs[xs.length - 1] === (req.headers.get('CF-Connecting-IP') || '')) xs.pop();
            cip = xs.length ? xs[xs.length - 1] : ''; }
          if (/^[0-9a-fA-F:.]{3,45}$/.test(cip)) h.set('CF-Connecting-IP', cip);
        }
        h.delete('x-leemak-proxy'); h.delete('x-leemak-client-ip'); }
      const init = { method: req.method, headers: h, redirect: 'manual' };
      if (req.method !== 'GET' && req.method !== 'HEAD') init.body = req.body;
      let res;
      try { res = await svc.fetch(new Request(u.toString(), init)); }
      catch (e) { return new Response('upstream: ' + (e && e.message || e), { status: 502 }); }
      if (mir && res.ok && ctx) { const rc = res.clone(), au = req.headers.get('Authorization') || '';
        ctx.waitUntil(rc.json().catch(() => null).then(j => fcmMirror(mir, au, env, apiNoExpo(j))).catch(() => {})); }
      const out = new Response(res.body, res);
      out.headers.delete('Access-Control-Allow-Origin');   /* نفس العنوان — ما نحتاجها */
      out.headers.set('x-leemak-via', pre.slice(2));
      return out;
    }
    return env.ASSETS.fetch(req);   /* باقي الصفحات: نفس قبل (index.html للتنقل) */
  }
};
