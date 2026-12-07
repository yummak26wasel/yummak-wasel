/* ═══════════════════════════════════════════════════
   طبقة الدخول — Supabase Auth حقيقي
   واصل ليمَك · v4

   يعتمد على SB_URL و SB_KEY من sb-layer.js
   ويوفّر window.__waselToken() ← sb-layer يقرأ منها
   التوكن الحي (يتجدّد تلقائياً كل ساعة)
   ═══════════════════════════════════════════════════ */

const _SESS = 'wasel_session';
const _DOM  = '@wasel.app';

let _sb = null;
let _live = null;          /* آخر توكن حي */
let _selfOut = false;      /* v445: إحنا اللي طلّعنا المستخدم (زر خروج) — مو انتهاء جلسة */

/* ── v774: «يطلعني من التطبيق وحدي» ──
   مكتبة Supabase تمسح الجلسة إذا تجديد التوكن رجع أي خطأ غير 502/503/504 — حتى لو الخطأ مو من السيرفر
   (صفحة خطأ من الجسر/أمازون/شبكة الموبايل، 500، 429، 52x...). النتيجة: الزبون يطلع لشاشة الدخول بدون سبب.
   هسه: بس الرفض الحقيقي من سيرفر الدخول (التوكن مرفوض فعلاً) يطلّع. أي خطأ ثاني = «النت ضعيف» والمكتبة تعيد المحاولة.
   وكمان نعرف إذا التجديد شغّال هسه (__tokBusy) حتى التحديث التلقائي ما يقطعه بالنص */
window.__tokBusy = 0;
function _tokFetch(input, init){
  const url = typeof input === 'string' ? input : ((input && (input.href || input.url)) || '');
  const isTok = /\/auth\/v1\/token\?grant_type=refresh_token/.test(url);
  if(!isTok) return window.fetch(input, init);
  window.__tokBusy++;
  const done = () => { window.__tokBusy = Math.max(0, window.__tokBusy - 1) };
  return window.fetch(input, init).then(async r => {
    done();
    if(r.ok) return r;
    let j = null;
    try{ j = await r.clone().json() }catch(e){}
    const txt = j ? [j.error_code, j.code, j.error, j.msg, j.message, j.error_description].filter(Boolean).join(' ') : '';
    const real = !!j && r.status >= 400 && r.status < 500 && r.status !== 429 && r.status !== 408 &&
                 /refresh.?token|invalid_grant|session_(not_found|expired)|user_(not_found|banned)|banned/i.test(txt);
    if(real) return r;
    return new Response(JSON.stringify({ message: 'temporary ' + r.status }), { status: 503, headers: { 'Content-Type': 'application/json' } });
  }, e => { done(); throw e });
}

/* ── تحميل SDK وتهيئة العميل ── */
async function _client(){
  if(_sb) return _sb;

  if(!window.supabase){
    /* v529: من موقعنا أول (نفس النسخة 2.45.4)، وإذا فشل من النت بنسخة ثابتة — قبل: @2 بدون رقم = أي نسخة تنزل */
    const load = src => new Promise((ok, no) => {
      const s = document.createElement('script');
      s.src = src; s.onload = ok; s.onerror = no;
      document.head.appendChild(s);
    });
    await load('/supabase.js').catch(() => load('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.js'));
  }

  _sb = window.supabase.createClient(SB_URL, SB_KEY, {
    auth: { persistSession: true, autoRefreshToken: true },
    global: { fetch: _tokFetch }
  });

  /* أي تغيّر بالجلسة (دخول · تجديد · خروج) نحدّث التوكن */
  _sb.auth.onAuthStateChange((_e, session) => {
    _live = session ? session.access_token : null;
    /* v445: الجلسة انتهت أو انسحبت (مثلاً تجديدها انرفض) — قبل كان التطبيق يكمل «بدون حساب» بصمت:
       المحل يشوف قائمة طلبات فاضية وما يرن. هسه نرجّعه لشاشة الدخول ويا رسالة واضحة */
    if(_e === 'SIGNED_OUT' && !_selfOut && _load()){
      _accForget((_load() || {}).uid);
      _clear();
      try{ sessionStorage.setItem('lw_sess_exp','1') }catch(e){}
      try{ localStorage.removeItem('lw_boot_v1') }catch(e){}
      setTimeout(() => { try{ location.reload() }catch(e){} }, 300);
      return;
    }
    if(session){
      _save({
        uid: session.user.id,
        email: session.user.email,
        token: session.access_token
      });
      setTimeout(_accSnap, 0);
    }
  });

  /* جلسة محفوظة من زيارة سابقة */
  try{
    const { data } = await _sb.auth.getSession();
    if(data && data.session){
      _live = data.session.access_token;
      _save({
        uid: data.session.user.id,
        email: data.session.user.email,
        token: data.session.access_token
      });
    }
  }catch(e){}

  return _sb;
}

/* ── sb-layer ينادي هذي عند كل طلب ── */
window.__waselToken = function(){
  if(_live) return _live;
  try{
    const s = JSON.parse(localStorage.getItem(_SESS));
    return (s && s.token) || null;
  }catch(e){ return null }
};

/* ── sb-layer ينادي هذي لمن يوصلها خطأ "توكن منتهي" —
   نطلب من Supabase تجديد الجلسة صراحة، ونحدّث التوكن الحي
   والمحفوظ محلياً. ترجع true لو التجديد نجح. ── */
/* v774: ترجع true (تجدد) · 'net' (النت ضعيف — الجلسة بعدها سليمة، لا تطلّعه) · false (الجلسة ماتت فعلاً).
   failedTok = التوكن اللي انرفض: إذا التوكن الحي صار غيره (تجدد بطلب ثاني) ما نجدد مرة ثانية.
   وإذا أكثر من طلب يطلب تجديد بنفس اللحظة، تجديد واحد يخدمهم كلهم (قبل: كل طلب يجدد = توكنات تتبدل بسرعة) */
let _rfP = null;
window.__waselRefresh = function(failedTok){
  if(failedTok && _live && _live !== failedTok) return Promise.resolve(true);
  if(_rfP) return _rfP;
  _rfP = _refreshOnce().then(r => { setTimeout(() => { _rfP = null }, 1500); return r });
  return _rfP;
};
async function _refreshOnce(){
  try{
    const sb = await _client();
    const { data, error } = await sb.auth.refreshSession();
    if(error){
      const st = Number(error.status) || 0;
      if(error.name === 'AuthRetryableFetchError' || st === 0 || st >= 500 || st === 429 || st === 408) return 'net';
      return false;
    }
    if(!data || !data.session) return false;
    _live = data.session.access_token;
    _save({
      uid: data.session.user.id,
      email: data.session.user.email,
      token: _live
    });
    return true;
  }catch(e){ return 'net' }
}

/* ── توحيد الرقم: أي صيغة ← 964XXXXXXXXX ── */
function _norm(v){
  let p = String(v || '').replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 1632)).replace(/[۰-۹]/g, d => String(d.charCodeAt(0) - 1776)).replace(/\D/g, '');
  if(p.startsWith('00964')) p = p.slice(5);
  if(p.startsWith('964'))   p = p.slice(3);
  p = p.replace(/^0+/, '');
  return '964' + p;
}

function _phoneOf(v){ return _norm(String(v).split('@')[0]) }
function _mail(phone){ return phone + _DOM }

function _save(u){ try{ localStorage.setItem(_SESS, JSON.stringify(u)) }catch(e){} }
function _load(){ try{ return JSON.parse(localStorage.getItem(_SESS)) }catch(e){ return null } }
function _clear(){ try{ localStorage.removeItem(_SESS) }catch(e){} }

/* ── v601: أكثر من حساب على نفس التلفون (مثلاً محل + حساب شخصي) ──
   نحفظ نسخة جلسة Supabase لكل حساب، والتبديل يحطها بمكانها ويعيد فتح التطبيق (بدون كلمة سر).
   ما ننادي signOut عند التبديل، لأن signOut يلغي الجلسة بالسيرفر. */
const _ACC = 'wl_accts';
const _SBK = 'sb-' + new URL(SB_URL).hostname.split('.')[0] + '-auth-token';
function _accList(){ try{ const a = JSON.parse(localStorage.getItem(_ACC)); return Array.isArray(a) ? a : [] }catch(e){ return [] } }
function _accSet(a){ try{ localStorage.setItem(_ACC, JSON.stringify(a.slice(-5))) }catch(e){} }
function _accForget(id){ if(id) _accSet(_accList().filter(x => x.uid !== id)) }
function _accSnap(extra){
  try{
    const raw = localStorage.getItem(_SBK); if(!raw) return;
    const ss = JSON.parse(raw), id = ss && ss.user && ss.user.id;
    if(!id || !ss.refresh_token) return;
    const a = _accList(), i = a.findIndex(x => x.uid === id);
    const row = Object.assign({}, i > -1 ? a[i] : {}, extra || {}, { uid: id, email: ss.user.email, sb: raw });
    if(i > -1) a[i] = row; else a.push(row);
    _accSet(a);
  }catch(e){}
}
window.__waselAccts = {
  list(){ const cur = (_load() || {}).uid;
    return _accList().map(x => ({ uid: x.uid, phone: _phoneOf(x.email || ''), name: x.name || '', role: x.role || '', pic: x.pic || '', current: x.uid === cur })) },
  meta(o){ _accSnap(o) },
  switchTo(id){
    _accSnap();
    const t = _accList().find(x => x.uid === id); if(!t || !t.sb) return false;
    try{ const ss = JSON.parse(t.sb); localStorage.setItem(_SBK, t.sb); _save({ uid: t.uid, email: t.email, token: ss.access_token }) }catch(e){ return false }
    return true;
  },
  add(){ _accSnap(); try{ localStorage.removeItem(_SBK) }catch(e){} _clear(); return true }
};

const _watchers = [];
function _notify(u){ _watchers.forEach(f => { try{ f(u) }catch(e){} }) }

const auth = {

  get currentUser(){
    const u = _load();
    return u ? { uid: u.uid, email: u.email } : null;
  },

  onAuthStateChanged(cb){
    _watchers.push(cb);
    /* نجهّز العميل أول — عشان الجلسة المحفوظة تنقرأ قبل النداء.
       v353: إذا عنده جلسة محفوظة ما ننتظر تجديدها من النت أكثر من ثانية ونص — ندخله، والتجديد يكمل بالخلفية
       (بالنت الضعيف كان يعلّك هنا لحد 30 ثانية قبل ما يفتح أي شي. أي طلب بتوكن قديم يتجدد ويتعاد وحده) */
    let fired = false;
    const fire = () => { if(fired) return; fired = true; cb(auth.currentUser) };
    _client().then(fire).catch(fire);
    if(_load()) setTimeout(fire, 1500);
    return () => { const i = _watchers.indexOf(cb); if(i > -1) _watchers.splice(i,1) };
  },

  async signInWithEmailAndPassword(email, pass){
    const sb = await _client();
    const phone = _phoneOf(email);

    const { data, error } = await sb.auth.signInWithPassword({
      email: _mail(phone), password: pass
    });

    if(error){
      const m = String(error.message || '');
      if(m.includes('Invalid login') || m.includes('Invalid'))
        throw Object.assign(new Error('الرقم أو كلمة المرور غلط'),
          { code: 'auth/invalid-credential' });
      /* v445: كثرة المحاولات / حساب موقوف — رسالة عربية بدل الإنگليزي */
      if(/rate limit|too many/i.test(m) || error.status === 429)
        throw Object.assign(new Error('محاولات كثيرة — انتظر شوية وجرّب'), { code: 'auth/too-many-requests' });
      if(/banned/i.test(m))
        throw Object.assign(new Error('حسابك موقوف — تواصل ويا الدعم'), { code: 'auth/user-disabled' });
      throw Object.assign(new Error(m), { code: 'auth/error' });
    }

    _live = data.session.access_token;
    const u = { uid: data.user.id, email: _mail(phone), token: _live };
    _save(u); _notify(u);
    return { user: u };
  },

  async createUserWithEmailAndPassword(email, pass){
    const sb = await _client();
    const phone = _phoneOf(email);

    const { data, error } = await sb.auth.signUp({
      email: _mail(phone), password: pass
    });

    if(error){
      const m = String(error.message || '');
      if(m.includes('already') || m.includes('registered'))
        throw Object.assign(new Error('الرقم مسجّل مسبقاً'),
          { code: 'auth/email-already-in-use' });
      /* v422: باسورد مسرّب/مشهور (حماية Supabase) — رسالة واضحة */
      if((String(error.code||'')==='weak_password' && ((error.reasons||[]).includes('pwned') || /known|easy to guess|pwned|leak/i.test(m))) || /known to be weak|easy to guess|pwned/i.test(m))
        throw Object.assign(new Error('كلمة المرور مكشوفة'),
          { code: 'auth/pwned-password' });
      if(m.includes('at least') || m.includes('weak'))
        throw Object.assign(new Error('كلمة المرور ضعيفة'),
          { code: 'auth/weak-password' });
      throw Object.assign(new Error(m), { code: 'auth/error' });
    }

    _live = data.session ? data.session.access_token : null;
    const u = { uid: data.user.id, email: _mail(phone), token: _live };
    _save(u); _notify(u);
    return { user: u };
  },

  async signOut(){
    const sb = await _client();
    _selfOut = true;
    _accForget((_load() || {}).uid);
    /* v445: نطلّع هذا التلفون بس — قبل الخروج من تلفون واحد (أو تبويب غلط) يطلّع الحساب من كل التلفونات */
    try{ await sb.auth.signOut({ scope: 'local' }) }catch(e){}
    _live = null;
    _clear(); _notify(null);
  },

  async sendPasswordResetEmail(){
    throw new Error('استخدم «نسيت كلمة المرور» — يوصلك رمز بالواتساب');
  }
};
