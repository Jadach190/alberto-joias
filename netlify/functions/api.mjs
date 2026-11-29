import { getStore } from "@netlify/blobs";

const enc = new TextEncoder();
const CATS = ["aneis", "formatura", "aliancas", "cordoes", "pulseiras", "brincos", "pingentes", "outros"];
const b64u = (buf) =>
  btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fromB64u = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

// ---------------------------------------------------------------------------
// Senha do painel
// O código guarda só uma "impressão digital" da senha (PBKDF2), nunca a senha em si.
// Senha atual: a que está no arquivo SENHA-DO-PAINEL.txt (entregue ao dono do site). Para trocar sem mexer no código, crie a variável
// ADMIN_PASSWORD no Netlify (ela passa a valer no lugar desta).
// ---------------------------------------------------------------------------
const PW_SALT = "2jsIwqzT32l7_i75iLIIyw";
const PW_HASH = "v5-DocuDXcxytul-oI0xRaEzhhYIpTnkbbHHKYxxE9c";
const PW_ITER = 310000;

// Limites contra quem tenta adivinhar a senha
const WINDOW_MS = 15 * 60 * 1000; // janela de 15 minutos
const MAX_PER_IP = 5; // 5 tentativas erradas por endereço a cada 15 min
const MAX_GLOBAL = 100; // tentativas erradas somando todos os endereços a cada 15 min
const SESSION_MS = 8 * 3600 * 1000; // sessão dura 8 horas

async function pbkdf2(password, salt) {
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: PW_ITER }, key, 256));
}
const sameBytes = (a, b) => {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a[i] ^ b[i];
  return r === 0;
};
async function checkPassword(pw) {
  const salt = fromB64u(PW_SALT);
  const got = await pbkdf2(pw, salt);
  const want = process.env.ADMIN_PASSWORD ? await pbkdf2(process.env.ADMIN_PASSWORD, salt) : fromB64u(PW_HASH);
  return sameBytes(got, want);
}
// muda quando a senha muda: sessões antigas deixam de valer sozinhas
async function pwFingerprint() {
  const src = process.env.ADMIN_PASSWORD ? "env:" + process.env.ADMIN_PASSWORD : "hash:" + PW_HASH;
  return b64u(await crypto.subtle.digest("SHA-256", enc.encode(src))).slice(0, 16);
}
async function sha(s) {
  return b64u(await crypto.subtle.digest("SHA-256", enc.encode(s))).slice(0, 22);
}
async function hmac(data, secret) {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64u(await crypto.subtle.sign("HMAC", key, enc.encode(data)));
}
const sameStr = (a, b) => sameBytes(enc.encode(String(a)), enc.encode(String(b)));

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

export function makeHandler(stores) {
  const sec = () => stores("security");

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
  async function version() {
    return (await sec().get("version")) || "1";
  }
  async function makeToken() {
    const exp = String(Date.now() + SESSION_MS);
    const data = exp + "." + (await version()) + "." + (await pwFingerprint());
    return exp + "." + (await hmac(data, await secret()));
  }
  async function authed(req) {
    const t = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
    const m = /^(\d{13})\.([A-Za-z0-9_-]{43})$/.exec(t);
    if (!m || Number(m[1]) < Date.now() || Number(m[1]) > Date.now() + SESSION_MS + 60000) return false;
    const data = m[1] + "." + (await version()) + "." + (await pwFingerprint());
    return sameStr(m[2], await hmac(data, await secret()));
  }

  // tentativas erradas: cada uma vira um registro próprio (não dá para "furar" com pedidos simultâneos)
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

    try {
      if (path === "/api/login" && req.method === "POST") {
        if (!sameOrigin) return json({ error: "Origem não permitida." }, 403);
        // IP real informado pelo Netlify (cabeçalhos enviados pelo visitante são ignorados)
        const ip = await sha(String(context.ip || "desconhecido"));
        const busy = () => json({ error: "Muitas tentativas erradas. Aguarde 15 minutos e tente de novo." }, 429, { "retry-after": "900" });
        if ((await recent("f/" + ip + "/")) >= MAX_PER_IP * 3) return busy();
        // registra a tentativa ANTES de conferir a senha; se acertar, o registro é apagado
        const key = "f/" + ip + "/" + Date.now() + "-" + b64u(crypto.getRandomValues(new Uint8Array(6)));
        await sec().set(key, "1");
        if ((await recent("f/" + ip + "/")) > MAX_PER_IP || (await recent("f/")) > MAX_GLOBAL) return busy();

        const { password } = await req.json().catch(() => ({}));
        const ok = typeof password === "string" && password.length <= 200 && (await checkPassword(password));
        if (!ok) {
          await new Promise((r) => setTimeout(r, 600 + Math.random() * 400));
          return json({ error: "Senha incorreta." }, 401);
        }
        const { blobs } = await sec().list({ prefix: "f/" + ip + "/" });
        await Promise.all(blobs.map((b) => sec().delete(b.key).catch(() => {})));
        return json({ token: await makeToken() });
      }

      if (path === "/api/logout" && req.method === "POST") {
        if (!sameOrigin) return json({ error: "Origem não permitida." }, 403);
        if (await authed(req)) await sec().set("version", String(Date.now()));
        return json({ ok: true });
      }

      if (path === "/api/pecas" && req.method === "GET") {
        const d = await stores("catalog").get("pecas", { type: "json" });
        return json(d ? { exists: true, pecas: d } : { exists: false, pecas: [] });
      }

      if (path === "/api/pecas" && req.method === "PUT") {
        if (!sameOrigin) return json({ error: "Origem não permitida." }, 403);
        if (!(await authed(req))) return json({ error: "Sessão expirada. Entre de novo." }, 401);
        if (!/^application\/json\b/.test(req.headers.get("content-type") || "")) return json({ error: "Dados inválidos." }, 415);
        const raw = await req.text();
        if (raw.length > 2 * 1024 * 1024) return json({ error: "Dados grandes demais." }, 413);
        let body = null;
        try { body = JSON.parse(raw); } catch {}
        if (!body || !Array.isArray(body.pecas) || body.pecas.length > 500) return json({ error: "Dados inválidos." }, 400);
        const list = body.pecas.map(cleanPiece);
        if (list.some((x) => !x)) return json({ error: "Há peça sem nome ou com categoria inválida." }, 400);
        await stores("catalog").setJSON("pecas", list);
        return json({ ok: true, count: list.length });
      }

      if (path === "/api/upload" && req.method === "POST") {
        if (!sameOrigin) return json({ error: "Origem não permitida." }, 403);
        if (!(await authed(req))) return json({ error: "Sessão expirada. Entre de novo." }, 401);
        const type = (req.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
        if (!["image/jpeg", "image/png", "image/webp"].includes(type)) return json({ error: "Envie uma imagem JPG, PNG ou WEBP." }, 400);
        const buf = await req.arrayBuffer();
        if (buf.byteLength > 4 * 1024 * 1024) return json({ error: "Imagem muito grande (máximo 4 MB)." }, 400);
        if (!isImage(buf, type)) return json({ error: "O arquivo não é uma imagem válida." }, 400);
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
