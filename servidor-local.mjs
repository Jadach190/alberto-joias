// Servidor para testar o site e o painel no computador (não vai para o Netlify).
// Uso: node servidor-local.mjs   →   http://localhost:8080  e  http://localhost:8080/admin
// O que você salvar no painel aqui fica na pasta .dados-locais e NÃO aparece no site publicado.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUB = path.join(ROOT, "public");
const DATA = path.join(ROOT, ".dados-locais");
const PORT = Number(process.env.PORT) || 8080;

// Carrega a mesma função do Netlify, trocando o armazenamento do Netlify por arquivos locais.
const src = fs.readFileSync(path.join(ROOT, "netlify", "functions", "api.mjs"), "utf8")
  .replace(/^import \{ getStore \} from "@netlify\/blobs";\s*$/m, "")
  .replace(/^export default makeHandler\(.*$/m, "");
const { makeHandler } = await import("data:text/javascript;base64," + Buffer.from(src).toString("base64"));

function fileStore(name) {
  const dir = path.join(DATA, name);
  fs.mkdirSync(dir, { recursive: true });
  const f = (k) => path.join(dir, encodeURIComponent(k));
  return {
    async get(k, o = {}) {
      if (!fs.existsSync(f(k))) return null;
      const b = fs.readFileSync(f(k));
      return o.type === "json" ? JSON.parse(b.toString("utf8")) : b.toString("utf8");
    },
    async setJSON(k, v) { fs.writeFileSync(f(k), JSON.stringify(v)); },
    async list(o = {}) {
      const p = o.prefix || "";
      const blobs = fs.readdirSync(dir).filter((n) => !n.endsWith(".meta")).map((n) => decodeURIComponent(n)).filter((k) => k.startsWith(p)).map((key) => ({ key }));
      return { blobs };
    },
    async delete(k) { for (const x of [f(k), f(k) + ".meta"]) if (fs.existsSync(x)) fs.unlinkSync(x); },
    async set(k, buf, o = {}) {
      fs.writeFileSync(f(k), typeof buf === "string" ? buf : Buffer.from(buf));
      if (o.metadata) fs.writeFileSync(f(k) + ".meta", JSON.stringify(o.metadata));
    },
    async getWithMetadata(k) {
      if (!fs.existsSync(f(k))) return null;
      const b = fs.readFileSync(f(k));
      const m = fs.existsSync(f(k) + ".meta") ? JSON.parse(fs.readFileSync(f(k) + ".meta", "utf8")) : {};
      return { data: b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), metadata: m };
    },
  };
}
const api = makeHandler(fileStore);

// Lê os cabeçalhos de public/_headers para o teste local ficar igual ao site publicado.
const HEADERS = [];
{
  let cur = null;
  const file = path.join(PUB, "_headers");
  for (const line of (fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "").split(/\r?\n/)) {
    if (!line.trim() || line.trim().startsWith("#")) continue;
    if (!/^\s/.test(line)) { cur = { for: line.trim(), values: {} }; HEADERS.push(cur); continue; }
    const m = /^\s+([A-Za-z0-9-]+):\s*(.*)$/.exec(line);
    if (cur && m) cur.values[m[1]] = m[2].trim();
  }
}
const headersFor = (p) => Object.assign({}, ...HEADERS.filter((x) => x.for.endsWith("*") ? p.startsWith(x.for.slice(0, -1)) : p === x.for).map((x) => x.values));

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp", ".svg": "image/svg+xml", ".ico": "image/x-icon" };

http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host || "") ? req.headers.host : "localhost:" + PORT}`);
    if (url.pathname.startsWith("/api/")) {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const body = chunks.length && !["GET", "HEAD"].includes(req.method) ? Buffer.concat(chunks) : undefined;
      const r = await api(new Request(url, { method: req.method, headers: req.headers, body }), { ip: req.socket.remoteAddress });
      res.writeHead(r.status, { ...headersFor(url.pathname), ...Object.fromEntries(r.headers) });
      res.end(Buffer.from(await r.arrayBuffer()));
      return;
    }
    let p = path.normalize(path.join(PUB, decodeURIComponent(url.pathname)));
    if (p !== PUB && !p.startsWith(PUB + path.sep)) { res.writeHead(403); res.end(); return; }
    if (fs.existsSync(p) && fs.statSync(p).isDirectory()) {
      if (!url.pathname.endsWith("/")) { res.writeHead(301, { location: url.pathname + "/" }); res.end(); return; }
      p = path.join(p, "index.html");
    }
    if (!fs.existsSync(p) || path.basename(p) === "_headers") { res.writeHead(404); res.end("Não encontrado"); return; }
    res.writeHead(200, { ...headersFor(url.pathname), "content-type": TYPES[path.extname(p).toLowerCase()] || "application/octet-stream", "cache-control": "no-store" });
    fs.createReadStream(p).pipe(res);
  } catch (e) {
    console.error(e);
    res.writeHead(500); res.end("Erro no servidor local");
  }
}).listen(PORT, "127.0.0.1", () => console.log(`Site: http://localhost:${PORT}  |  Painel: http://localhost:${PORT}/admin`));
