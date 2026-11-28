/* ═══════════════════════════════════════════════════════════
   الباب المؤقت لـ leemak.app — Netlify Edge Function (مو على أرقام Cloudflare)
   ليش؟ Cloudflare تحط leemak.app على أرقام 188.114.96.x / 97.x وبعض شبكات العراق تسدها.
   هذا ياخذ طلب الزبون ويوصّله للتطبيق على Cloudflare من برا العراق، ويرجّع الجواب مثل ما هو.
   نفس كود mirror/main.ts (Deno Deploy سكّر التسجيل).

   Netlify → Project configuration → Environment variables:
     PROXY_KEY = نفس القيمة اللي بـ Cloudflare (leemak-app → Settings → Variables → PROXY_KEY)
                 حتى السيرفر يعرف رقم الزبون الحقيقي (حد رسائل الواتساب لكل زبون، مو للكل سوا)
     ORIGIN    = (اختياري) عنوان التطبيق على Cloudflare
   ═══════════════════════════════════════════════════════════ */
declare const Netlify: { env: { get(k: string): string | undefined } };

const ORIGIN = (Netlify.env.get("ORIGIN") || "https://leemak-app.dhifvmy.workers.dev").replace(/\/+$/, "");
const OHOST = new URL(ORIGIN).host;
const HOP = ["connection", "keep-alive", "proxy-authenticate", "proxy-authorization", "proxy-connection",
  "te", "trailer", "transfer-encoding", "upgrade", "host", "content-length"];

export default async (req: Request, context: { ip?: string }) => {
  const u = new URL(req.url);
  if (u.pathname === "/_mirror/health") {
    return new Response(JSON.stringify({ ok: true, via: "netlify", t: Date.now() }), {
      headers: { "content-type": "application/json", "cache-control": "no-store", "access-control-allow-origin": "*" },
    });
  }

  const key = Netlify.env.get("PROXY_KEY") || "";
  const h = new Headers(req.headers);
  for (const k of HOP) h.delete(k);
  for (const k of [...h.keys()]) if (k.startsWith("x-nf-") || k === "x-bb-ip" || k === "x-country") h.delete(k);
  h.delete("x-leemak-proxy");          /* أي رأس ثقة يجي من برا ينشال — بس احنا نحطه */
  h.delete("x-leemak-client-ip");
  const ip = (context && context.ip) || "";
  if (key && ip) {
    h.set("x-leemak-proxy", key);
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
  out.delete("content-encoding");      /* الجواب يوصلنا مفكوك الضغط — Netlify يضغطه من جديد */
  out.delete("content-length");
  for (const k of ["transfer-encoding", "connection", "keep-alive"]) out.delete(k);
  const loc = out.get("location");
  if (loc) {
    try {
      const l = new URL(loc, ORIGIN);
      if (l.host === OHOST) out.set("location", "https://" + u.host + l.pathname + l.search + l.hash);
    } catch (_e) { /* نخليها */ }
  }
  out.set("x-leemak-door", "netlify");
  return new Response(req.method === "HEAD" ? null : r.body, { status: r.status, statusText: r.statusText, headers: out });
};

export const config = { path: "/*" };
