/* ═══════════════════════════════════════════════════════════
   الباب الثاني لـ leemak.app — يشتغل على Deno Deploy (شبكة غوغل)
   ليش؟ Cloudflare تحط leemak.app على أرقام (188.114.96.x / 97.x) بعض شبكات العراق تسدها.
   هذا الكود ياخذ طلب الزبون ويوصّله للتطبيق على Cloudflare من برا العراق (هناك ماكو حجب)،
   ويرجّع الجواب مثل ما هو. التطبيق نفسه ما تغيّر.

   إعدادات Deno Deploy (Environment Variables):
     PROXY_KEY = نفس القيمة اللي بـ Cloudflare (leemak-app → Settings → Variables → PROXY_KEY)
                 حتى السيرفر يعرف رقم الزبون الحقيقي (حد رسائل الواتساب لكل زبون، مو للكل سوا)
     ORIGIN    = (اختياري) عنوان التطبيق على Cloudflare
   ═══════════════════════════════════════════════════════════ */

const ORIGIN = (Deno.env.get("ORIGIN") || "https://leemak-app.dhifvmy.workers.dev").replace(/\/+$/, "");
const KEY = Deno.env.get("PROXY_KEY") || "";
const OHOST = new URL(ORIGIN).host;

/* رؤوس ما تنعبر (تخص الاتصال نفسه) */
const HOP = ["connection", "keep-alive", "proxy-authenticate", "proxy-authorization", "proxy-connection",
  "te", "trailer", "transfer-encoding", "upgrade", "host", "content-length"];

function clientIp(req: Request, info: Deno.ServeHandlerInfo): string {
  const a = info.remoteAddr as Deno.NetAddr;
  return (a && a.hostname) || "";
}

Deno.serve(async (req, info) => {
  const u = new URL(req.url);

  /* فحص: هل الباب الثاني يوصل؟ (التطبيق يفحصه بصمت قبل ما نحوّل الكل) */
  if (u.pathname === "/_mirror/health") {
    return new Response(JSON.stringify({ ok: true, via: "mirror", t: Date.now() }), {
      headers: { "content-type": "application/json", "cache-control": "no-store", "access-control-allow-origin": "*" },
    });
  }

  const h = new Headers(req.headers);
  for (const k of HOP) h.delete(k);
  /* أي رأس ثقة يجي من برا ينشال — بس احنا نحطه */
  h.delete("x-leemak-proxy");
  h.delete("x-leemak-client-ip");
  const ip = clientIp(req, info);
  if (KEY && ip) {
    h.set("x-leemak-proxy", KEY);
    h.set("x-leemak-client-ip", ip);
  }
  h.set("x-forwarded-host", u.host);
  h.set("x-forwarded-proto", "https");

  const init: RequestInit & { duplex?: string } = { method: req.method, headers: h, redirect: "manual" };
  if (req.method !== "GET" && req.method !== "HEAD" && req.body) {
    init.body = req.body;
    init.duplex = "half";
  }

  let r: Response;
  try {
    r = await fetch(ORIGIN + u.pathname + u.search, init);
  } catch (_e) {
    return new Response("upstream error", { status: 502, headers: { "cache-control": "no-store" } });
  }

  const out = new Headers(r.headers);
  /* Deno يفك ضغط الجواب وحده، فنشيل رؤوس الضغط القديمة (Deno.serve يضغط من جديد) */
  out.delete("content-encoding");
  out.delete("content-length");
  for (const k of ["transfer-encoding", "connection", "keep-alive"]) out.delete(k);
  /* تحويلة (redirect) لعنوان Cloudflare ← نرجّعها لنفس العنوان اللي فتحه الزبون */
  const loc = out.get("location");
  if (loc) {
    try {
      const l = new URL(loc, ORIGIN);
      if (l.host === OHOST) out.set("location", "https://" + u.host + l.pathname + l.search + l.hash);
    } catch (_e) { /* نخليها مثل ما هي */ }
  }
  out.set("x-leemak-door", "2");
  return new Response(req.method === "HEAD" ? null : r.body, { status: r.status, statusText: r.statusText, headers: out });
});
