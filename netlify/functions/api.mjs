import { getStore } from "@netlify/blobs";

// =============================================================================
// Painel Carlos Alberto Joias: servidor
// Proteções:
//  1. Senha guardada só como impressão digital (PBKDF2 600 mil rodadas), nunca a senha.
//  2. Verificação em duas etapas obrigatória (código de 6 dígitos de um app autenticador)
//     + 8 códigos de recuperação de uso único.
//  3. Tentativas limitadas: 5 erradas por endereço / 100 no total a cada 15 min.
//  4. Sessão curta: expira após 20 min sem uso e no máximo 8 h; presa ao aparelho/navegador.
//     Sair (ou trocar a senha) encerra a sessão em todos os aparelhos.
//  5. Histórico de acessos e alterações (com aparelho e parte do IP).
//  6. Cópia automática a cada salvamento (últimas 30) e restauração pelo painel.
//  7. Troca de senha pelo painel (a senha nova não fica no código).
//  8. Só o próprio site pode enviar alterações; limite de salvamentos e de fotos.
//  9. Fotos verificadas (JPG/PNG/WEBP de verdade) e textos limpos antes de salvar.
// 10. Campo-armadilha contra robôs no login.
// =============================================================================

const enc = new TextEncoder();
const CATS = ["aneis", "formatura", "aliancas", "cordoes", "pulseiras", "brincos", "pingentes", "outros"];
const b64u = (buf) =>
  btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fromB64u = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

// Senha inicial (entregue ao dono no arquivo SENHA-DO-PAINEL.txt).
// Ordem de prioridade: variável ADMIN_PASSWORD no Netlify > senha trocada pelo painel > esta.
const PW_SALT = "F5ugLpegInFfFv2TVDftUA";
const PW_HASH = "UBw9WoLCy8k_MufrogI_2quZrcyOGz6QJJpZWqXxgfI";
const PW_ITER = 600000;

const WINDOW_MS = 15 * 60 * 1000; // janela de contagem: 15 minutos
const MAX_PER_IP = 5; // senhas/códigos errados por endereço na janela
const MAX_GLOBAL = 100; // somando todos os endereços
const MAX_SAVES = 60; // salvamentos por janela
const MAX_UPLOADS = 40; // fotos por janela
const IDLE_MS = 20 * 60 * 1000; // sessão cai após 20 min sem uso
const SESSION_MS = 8 * 3600 * 1000; // e dura no máximo 8 horas
const KEEP_VERSIONS = 30;
const AUDIT_DAYS = 90;
const ISSUER = "Carlos Alberto Joias";

async function pbkdf2(password, salt, iter = PW_ITER) {
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: iter }, key, 256));
}
const sameBytes = (a, b) => {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a[i] ^ b[i];
  return r === 0;
};
const sameStr = (a, b) => sameBytes(enc.encode(String(a)), enc.encode(String(b)));
async function sha(s, n = 22) {
  return b64u(await crypto.subtle.digest("SHA-256", enc.encode(s))).slice(0, n);
}
async function hmac(data, secret) {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64u(await crypto.subtle.sign("HMAC", key, enc.encode(data)));
}

// ---------- verificação em duas etapas (TOTP, padrão dos apps autenticadores) ----------
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
function b32enc(bytes) {
  let bits = 0, val = 0, out = "";
  for (const b of bytes) {
    val = ((val << 8) | b) & 0xfff; bits += 8;
    while (bits >= 5) { out += B32[(val >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += B32[(val << (5 - bits)) & 31];
  return out;
}
function b32dec(s) {
  let bits = 0, val = 0; const out = [];
  for (const c of String(s).toUpperCase()) {
    const i = B32.indexOf(c); if (i < 0) continue;
    val = ((val << 5) | i) & 0xfff; bits += 5;
    if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; }
  }
  return new Uint8Array(out);
}
async function hotp(secret, counter) {
  const buf = new ArrayBuffer(8), dv = new DataView(buf);
  dv.setUint32(0, Math.floor(counter / 2 ** 32)); dv.setUint32(4, counter >>> 0);
  const key = await crypto.subtle.importKey("raw", b32dec(secret), { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
  const h = new Uint8Array(await crypto.subtle.sign("HMAC", key, buf));
  const o = h[19] & 15;
  const n = ((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(n % 1e6).padStart(6, "0");
}
// devolve o passo de tempo aceito (para impedir reuso do mesmo código) ou 0
async function checkTotp(secret, code, lastStep = 0) {
  if (!/^\d{6}$/.test(code)) return 0;
  const step = Math.floor(Date.now() / 30000);
  let ok = 0;
  for (const d of [-1, 0, 1]) {
    const s = step + d;
    if (s > lastStep && sameStr(await hotp(secret, s), code)) ok = s;
  }
  return ok;
}
const normRecovery = (c) => String(c || "").toUpperCase().replace(/[^A-Z2-9]/g, "");
function newRecoveryCodes() {
  const A = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return Array.from({ length: 8 }, () => {
    const r = crypto.getRandomValues(new Uint8Array(8));
    const s = [...r].map((x) => A[x % A.length]).join("");
    return s.slice(0, 4) + "-" + s.slice(4);
  });
}

// ---------- limpeza dos dados de cada peça ----------
function cleanPiece(p, i) {
  const str = (v, n) => String(v == null ? "" : v).replace(/[\u0000-\u001f<>]/g, " ").trim().slice(0, n);
  if (!p || !CATS.includes(p.cat) || !str(p.title, 120)) return null;
  const id = String(p.id || "");
  const img = String(p.img || "");
  const post = String(p.post || "").trim();
  const specs = (Array.isArray(p.specs) ? p.specs : [])
    .filter((x) => Array.isArray(x) && str(x[0], 40) && str(x[1], 120))
    .slice(0, 10)
    .map((x) => [str(x[0], 40), str(x[1], 120)]);
  const tags = (Array.isArray(p.tags) ? p.tags : []).map((t) => str(t, 30)).filter(Boolean).slice(0, 8);
  return {
    id: /^[A-Za-z0-9_-]{1,60}$/.test(id) ? id : "n" + Date.now().toString(36) + i,
    // só fotos do próprio site
    img: /^(img\/[A-Za-z0-9_.-]{1,80}\.(jpe?g|png|webp)|\/api\/img\/[a-f0-9]{16})$/i.test(img) ? img : "",
    cat: p.cat,
    title: str(p.title, 120),
    kicker: str(p.kicker, 40),
    desc: String(p.desc == null ? "" : p.desc).replace(/[\u0000-\u0009\u000b-\u001f<>]/g, " ").trim().slice(0, 1000),
    specs,
    tags,
    date: str(p.date, 30),
    post: /^[A-Za-z0-9_-]{5,40}$/.test(post) ? post : "",
    alt: str(p.alt, 160),
    featured: !!p.featured,
    scene: Math.max(0, Math.min(99, Math.round(Number(p.scene) || 0))),
    home: p.home !== false,
    active: p.active !== false,
    order: Number(p.order) || i + 1,
  };
}

// confere se o arquivo é mesmo uma imagem (e não uma página disfarçada)
function isImage(buf, type) {
  const b = new Uint8Array(buf.slice(0, 12));
  if (type === "image/jpeg") return b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
  if (type === "image/png") return [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((x, i) => b[i] === x);
  if (type === "image/webp") return String.fromCharCode(...b.slice(0, 4)) === "RIFF" && String.fromCharCode(...b.slice(8, 12)) === "WEBP";
  return false;
}

// resumo do aparelho para o histórico (ex.: "Android · Chrome")
function device(ua) {
  ua = String(ua || "");
  const os = /iPhone|iPad/.test(ua) ? "iPhone/iPad" : /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows" : /Mac OS/.test(ua) ? "Mac" : /Linux/.test(ua) ? "Linux" : "Outro";
  const br = /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /SamsungBrowser/.test(ua) ? "Samsung" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "Navegador";
  return os + " · " + br;
}
function maskIp(ip) {
  ip = String(ip || "");
  if (/^\d+\.\d+\.\d+\.\d+$/.test(ip)) return ip.split(".").slice(0, 2).join(".") + ".x.x";
  if (ip.includes(":")) return ip.split(":").slice(0, 3).join(":") + ":…";
  return "?";
}

export function makeHandler(stores) {
  const sec = () => stores("security");
  const cat = () => stores("catalog");
  const aud = () => stores("audit");

  async function secret() {
    if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
    let s = await sec().get("secret");
    if (!s) {
      s = b64u(crypto.getRandomValues(new Uint8Array(32)));
      await sec().set("secret", s);
      s = (await sec().get("secret")) || s;
    }
    return s;
  }
  const version = async () => (await sec().get("version")) || "1";
  const bump = () => sec().set("version", String(Date.now()) + b64u(crypto.getRandomValues(new Uint8Array(4))));

  // senha em vigor
  async function pwRecord() {
    if (process.env.ADMIN_PASSWORD) return { env: true };
    const saved = await sec().get("pw", { type: "json" });
    if (saved && saved.salt && saved.hash) return saved;
    return { salt: PW_SALT, hash: PW_HASH, iter: PW_ITER };
  }
  async function checkPassword(pw) {
    const r = await pwRecord();
    if (r.env) {
      const salt = fromB64u(PW_SALT);
      return sameBytes(await pbkdf2(pw, salt), await pbkdf2(process.env.ADMIN_PASSWORD, salt));
    }
    return sameBytes(await pbkdf2(pw, fromB64u(r.salt), r.iter || PW_ITER), fromB64u(r.hash));
  }
  // muda quando a senha muda: sessões antigas deixam de valer sozinhas
  async function pwFingerprint() {
    const r = await pwRecord();
    return sha(r.env ? "env:" + process.env.ADMIN_PASSWORD : "hash:" + r.hash, 16);
  }

  // sessão: validade.emissão.escopo.assinatura   (escopo f = completo, s = só configurar a verificação)
  async function makeToken(req, scope, iat = Date.now()) {
    const exp = String(Math.min(Date.now() + IDLE_MS, iat + SESSION_MS));
    const ua = await sha(req.headers.get("user-agent") || "", 12);
    const data = [exp, iat, scope, await version(), await pwFingerprint(), ua].join(".");
    return [exp, iat, scope, await hmac(data, await secret())].join(".");
  }
  async function authed(req, need = "f") {
    const t = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
    const m = /^(\d{13})\.(\d{13})\.([fs])\.([A-Za-z0-9_-]{43})$/.exec(t);
    if (!m) return null;
    const exp = Number(m[1]), iat = Number(m[2]), now = Date.now();
    if (exp < now || exp > now + IDLE_MS + 60000 || iat > now + 60000 || now - iat > SESSION_MS) return null;
    if (need === "f" && m[3] !== "f") return null;
    const ua = await sha(req.headers.get("user-agent") || "", 12);
    const data = [m[1], m[2], m[3], await version(), await pwFingerprint(), ua].join(".");
    return sameStr(m[4], await hmac(data, await secret())) ? { iat, scope: m[3] } : null;
  }

  // contagem por janela: cada evento vira um registro próprio (não dá para "furar" com pedidos simultâneos)
  async function recent(prefix) {
    const { blobs } = await sec().list({ prefix });
    const now = Date.now();
    let n = 0;
    for (const b of blobs) {
      const ts = Number(b.key.split("/").pop().split("-")[0]);
      if (now - ts < WINDOW_MS) n++;
      else await sec().delete(b.key).catch(() => {});
    }
    return n;
  }
  const mark = (prefix) => sec().set(prefix + Date.now() + "-" + b64u(crypto.getRandomValues(new Uint8Array(6))), "1");

  async function log(ev, req, context, extra = {}) {
    try {
      const t = Date.now();
      await aud().setJSON("l/" + t + "-" + b64u(crypto.getRandomValues(new Uint8Array(4))), {
        t, ev, ip: maskIp(context.ip), dev: device(req.headers.get("user-agent")), ...extra,
      });
      if (Math.random() < 0.1) {
        const { blobs } = await aud().list({ prefix: "l/" });
        const old = t - AUDIT_DAYS * 864e5;
        for (const b of blobs) if (Number(b.key.slice(2).split("-")[0]) < old) await aud().delete(b.key).catch(() => {});
      }
    } catch (e) { console.error(e); }
  }

  return async (req, context = {}) => {
    const url = new URL(req.url);
    const path = url.pathname.replace(/\/+$/, "");
    const json = (o, s = 200, extra = {}) =>
      new Response(JSON.stringify(o), {
        status: s,
        headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", ...extra },
      });
    // pedidos que mudam algo só podem vir do próprio site
    const origin = req.headers.get("origin");
    const sameOrigin = !origin || origin === url.origin;
    const body = async () => {
      if (!/^application\/json\b/.test(req.headers.get("content-type") || "")) return null;
      const raw = await req.text();
      if (raw.length > 2 * 1024 * 1024) return null;
      try { return JSON.parse(raw); } catch { return null; }
    };
    const slow = () => new Promise((r) => setTimeout(r, 600 + Math.random() * 400));
    const ipKey = async () => "f/" + (await sha(String(context.ip || "desconhecido"))) + "/";
    const busy = () => json({ error: "Muitas tentativas erradas. Aguarde 15 minutos e tente de novo." }, 429, { "retry-after": "900" });
    // limita tentativas: registra ANTES de conferir; se der certo, os registros do endereço são apagados
    async function attempt() {
      const k = await ipKey();
      if ((await recent(k)) >= MAX_PER_IP * 3) return false;
      await mark(k);
      return !((await recent(k)) > MAX_PER_IP || (await recent("f/")) > MAX_GLOBAL);
    }
    async function clearFails() {
      const { blobs } = await sec().list({ prefix: await ipKey() });
      await Promise.all(blobs.map((b) => sec().delete(b.key).catch(() => {})));
    }
    // confere o código do autenticador ou um código de recuperação
    async function checkSecond(code) {
      const totp = await sec().get("totp", { type: "json" });
      if (!totp) return { ok: true, none: true };
      const c = String(code || "").trim();
      const step = await checkTotp(totp.secret, c.replace(/\s/g, ""), totp.last || 0);
      if (step) { totp.last = step; await sec().setJSON("totp", totp); return { ok: true }; }
      const rc = normRecovery(c);
      if (rc.length === 8) {
        const h = await sha("rc:" + rc, 32);
        const i = (totp.recovery || []).findIndex((x) => sameStr(x, h));
        if (i >= 0) { totp.recovery.splice(i, 1); await sec().setJSON("totp", totp); return { ok: true, recovery: true, left: totp.recovery.length }; }
      }
      return { ok: false };
    }

    try {
      // ------------------------------ entrar ------------------------------
      if (path === "/api/login" && req.method === "POST") {
        if (!sameOrigin) return json({ error: "Origem não permitida." }, 403);
        if (!(await attempt())) { await log("bloqueado", req, context); return busy(); }
        const b = (await body()) || {};
        // campo-armadilha: pessoas não veem nem preenchem; robôs costumam preencher
        if (b.website) { await slow(); await log("robô", req, context); return json({ error: "Senha incorreta." }, 401); }
        const ok = typeof b.password === "string" && b.password.length <= 200 && (await checkPassword(b.password));
        if (!ok) { await slow(); await log("senha errada", req, context); return json({ error: "Senha incorreta." }, 401); }
        const second = await checkSecond(b.code);
        if (second.none) {
          await clearFails();
          await log("entrou (falta configurar a verificação)", req, context);
          return json({ token: await makeToken(req, "s"), setup2fa: true });
        }
        if (!b.code) return json({ need2fa: true, error: "Digite o código de 6 dígitos do aplicativo autenticador." }, 401);
        if (!second.ok) { await slow(); await log("código errado", req, context); return json({ need2fa: true, error: "Código inválido ou já usado." }, 401); }
        await clearFails();
        await log(second.recovery ? "entrou com código de recuperação" : "entrou", req, context);
        return json({ token: await makeToken(req, "f"), recoveryLeft: second.recovery ? second.left : undefined });
      }

      if (path === "/api/refresh" && req.method === "POST") {
        if (!sameOrigin) return json({ error: "Origem não permitida." }, 403);
        const a = await authed(req, "s");
        if (!a) return json({ error: "Sessão expirada. Entre de novo." }, 401);
        return json({ token: await makeToken(req, a.scope, a.iat) });
      }

      if (path === "/api/logout" && req.method === "POST") {
        if (!sameOrigin) return json({ error: "Origem não permitida." }, 403);
        if (await authed(req, "s")) { await bump(); await log("saiu", req, context); }
        return json({ ok: true });
      }

      // -------------------- verificação em duas etapas --------------------
      if (path === "/api/2fa/setup" && req.method === "POST") {
        if (!sameOrigin) return json({ error: "Origem não permitida." }, 403);
        const a = await authed(req, "s");
        if (!a) return json({ error: "Sessão expirada. Entre de novo." }, 401);
        if (await sec().get("totp")) return json({ error: "A verificação em duas etapas já está ativa." }, 409);
        const s = b32enc(crypto.getRandomValues(new Uint8Array(20)));
        await sec().setJSON("totp-pending", { secret: s, t: Date.now() });
        const label = encodeURIComponent(ISSUER + ":painel");
        return json({ secret: s.replace(/(.{4})/g, "$1 ").trim(), uri: `otpauth://totp/${label}?secret=${s}&issuer=${encodeURIComponent(ISSUER)}&digits=6&period=30` });
      }
      if (path === "/api/2fa/enable" && req.method === "POST") {
        if (!sameOrigin) return json({ error: "Origem não permitida." }, 403);
        const a = await authed(req, "s");
        if (!a) return json({ error: "Sessão expirada. Entre de novo." }, 401);
        if (await sec().get("totp")) return json({ error: "A verificação em duas etapas já está ativa." }, 409);
        if (!(await attempt())) return busy();
        const p = await sec().get("totp-pending", { type: "json" });
        if (!p || Date.now() - p.t > WINDOW_MS) return json({ error: "O QR code expirou. Recarregue e escaneie de novo." }, 400);
        const b = (await body()) || {};
        const step = await checkTotp(p.secret, String(b.code || "").replace(/\s/g, ""));
        if (!step) { await slow(); await log("código errado na ativação", req, context); return json({ error: "Código inválido. Confira o horário do celular e tente o código atual." }, 400); }
        const codes = newRecoveryCodes();
        await sec().setJSON("totp", { secret: p.secret, last: step, recovery: await Promise.all(codes.map((c) => sha("rc:" + normRecovery(c), 32))), t: Date.now() });
        await sec().delete("totp-pending");
        await clearFails();
        await bump(); // a sessão provisória deixa de valer
        await log("ativou a verificação em duas etapas", req, context);
        return json({ recovery: codes, token: await makeToken(req, "f") });
      }

      // ------------------------------ senha ------------------------------
      if (path === "/api/password" && req.method === "POST") {
        if (!sameOrigin) return json({ error: "Origem não permitida." }, 403);
        if (!(await authed(req))) return json({ error: "Sessão expirada. Entre de novo." }, 401);
        if (process.env.ADMIN_PASSWORD) return json({ error: "A senha está definida no Netlify (ADMIN_PASSWORD). Troque por lá." }, 409);
        if (!(await attempt())) return busy();
        const b = (await body()) || {};
        if (typeof b.current !== "string" || !(await checkPassword(b.current))) { await slow(); await log("troca de senha: senha atual errada", req, context); return json({ error: "Senha atual incorreta." }, 401); }
        const second = await checkSecond(b.code);
        if (!second.ok) { await slow(); return json({ error: "Código do autenticador inválido." }, 401); }
        const nx = typeof b.next === "string" ? b.next : "";
        if (nx.length < 12 || nx.length > 200) return json({ error: "A senha nova precisa ter pelo menos 12 caracteres." }, 400);
        if (new Set(nx).size < 6) return json({ error: "A senha nova é fácil demais. Misture letras, números e símbolos." }, 400);
        const salt = crypto.getRandomValues(new Uint8Array(16));
        await sec().setJSON("pw", { salt: b64u(salt), hash: b64u(await pbkdf2(nx, salt)), iter: PW_ITER, t: Date.now() });
        await clearFails();
        await log("trocou a senha", req, context);
        return json({ ok: true }); // a impressão da senha mudou: todas as sessões caem
      }

      // ------------------------------ peças ------------------------------
      if (path === "/api/pecas" && req.method === "GET") {
        const d = await cat().get("pecas", { type: "json" });
        return json(d ? { exists: true, pecas: d } : { exists: false, pecas: [] });
      }

      if (path === "/api/pecas" && req.method === "PUT") {
        if (!sameOrigin) return json({ error: "Origem não permitida." }, 403);
        if (!(await authed(req))) return json({ error: "Sessão expirada. Entre de novo." }, 401);
        if ((await recent("s/")) >= MAX_SAVES) return json({ error: "Muitos salvamentos seguidos. Aguarde alguns minutos." }, 429);
        const b = await body();
        if (!b || !Array.isArray(b.pecas) || b.pecas.length > 500) return json({ error: "Dados inválidos." }, 400);
        const list = b.pecas.map(cleanPiece);
        if (list.some((x) => !x)) return json({ error: "Há peça sem nome ou com categoria inválida." }, 400);
        await mark("s/");
        // cópia de segurança da versão anterior
        const prev = await cat().get("pecas", { type: "json" });
        if (prev) {
          await cat().setJSON("hist/" + Date.now() + "-" + prev.length, prev);
          const { blobs } = await cat().list({ prefix: "hist/" });
          const keys = blobs.map((x) => x.key).sort().reverse();
          for (const k of keys.slice(KEEP_VERSIONS)) await cat().delete(k).catch(() => {});
        }
        await cat().setJSON("pecas", list);
        await log("salvou " + list.length + " peças", req, context);
        return json({ ok: true, count: list.length });
      }

      if (path === "/api/versions" && req.method === "GET") {
        if (!(await authed(req))) return json({ error: "Sessão expirada. Entre de novo." }, 401);
        const { blobs } = await cat().list({ prefix: "hist/" });
        const v = blobs.map((x) => { const [t, n] = x.key.slice(5).split("-"); return { id: x.key.slice(5), t: Number(t), count: Number(n) }; })
          .sort((a, b) => b.t - a.t);
        return json({ versions: v });
      }
      if (path === "/api/restore" && req.method === "POST") {
        if (!sameOrigin) return json({ error: "Origem não permitida." }, 403);
        if (!(await authed(req))) return json({ error: "Sessão expirada. Entre de novo." }, 401);
        const b = (await body()) || {};
        if (!/^\d{13}-\d{1,4}$/.test(String(b.id || ""))) return json({ error: "Versão inválida." }, 400);
        const old = await cat().get("hist/" + b.id, { type: "json" });
        if (!old) return json({ error: "Versão não encontrada." }, 404);
        const cur = await cat().get("pecas", { type: "json" });
        if (cur) await cat().setJSON("hist/" + Date.now() + "-" + cur.length, cur);
        await cat().setJSON("pecas", old);
        await log("restaurou a versão de " + new Date(Number(b.id.split("-")[0])).toISOString(), req, context);
        return json({ ok: true, count: old.length });
      }

      if (path === "/api/audit" && req.method === "GET") {
        if (!(await authed(req))) return json({ error: "Sessão expirada. Entre de novo." }, 401);
        const { blobs } = await aud().list({ prefix: "l/" });
        const keys = blobs.map((x) => x.key).sort().reverse().slice(0, 100);
        const items = (await Promise.all(keys.map((k) => aud().get(k, { type: "json" }).catch(() => null)))).filter(Boolean);
        const totp = await sec().get("totp", { type: "json" });
        return json({ items, recoveryLeft: totp ? (totp.recovery || []).length : null });
      }

      // ------------------------------ fotos ------------------------------
      if (path === "/api/upload" && req.method === "POST") {
        if (!sameOrigin) return json({ error: "Origem não permitida." }, 403);
        if (!(await authed(req))) return json({ error: "Sessão expirada. Entre de novo." }, 401);
        if ((await recent("u/")) >= MAX_UPLOADS) return json({ error: "Muitas fotos seguidas. Aguarde alguns minutos." }, 429);
        const type = (req.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
        if (!["image/jpeg", "image/png", "image/webp"].includes(type)) return json({ error: "Envie uma imagem JPG, PNG ou WEBP." }, 400);
        const buf = await req.arrayBuffer();
        if (buf.byteLength > 4 * 1024 * 1024) return json({ error: "Imagem muito grande (máximo 4 MB)." }, 400);
        if (!isImage(buf, type)) return json({ error: "O arquivo não é uma imagem válida." }, 400);
        await mark("u/");
        const id = crypto.randomUUID().replace(/-/g, "").slice(0, 16);
        await stores("images").set(id, buf, { metadata: { type } });
        return json({ url: "/api/img/" + id });
      }

      if (path.startsWith("/api/img/") && req.method === "GET") {
        const id = path.slice("/api/img/".length);
        if (!/^[a-f0-9]{16}$/.test(id)) return json({ error: "Não encontrada." }, 404);
        const r = await stores("images").getWithMetadata(id, { type: "arrayBuffer" });
        if (!r) return json({ error: "Não encontrada." }, 404);
        const t = r.metadata && r.metadata.type;
        return new Response(r.data, {
          headers: {
            "content-type": ["image/jpeg", "image/png", "image/webp"].includes(t) ? t : "image/jpeg",
            "cache-control": "public, max-age=31536000, immutable",
            "x-content-type-options": "nosniff",
            "content-security-policy": "default-src 'none'; sandbox",
          },
        });
      }
      return json({ error: "Não encontrado." }, 404);
    } catch (e) {
      console.error(e);
      return json({ error: "Erro no servidor." }, 500);
    }
  };
}

export default makeHandler((name) => getStore({ name, consistency: "strong" }));
export const config = { path: "/api/*" };
