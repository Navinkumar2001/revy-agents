// Serve a pasta em que foi chamado, para o app que é só um index.html (abrir-app.mjs). Só GET, só em 127.0.0.1, na porta de PORT.
// Fica de fora o que começa com ponto (.git, .env), também pelo nome curto que o Windows dá a ele (GIT~1), e o atalho que sai da pasta.
// Só responde a quem o chama por um nome deste computador: um site que aponte o domínio dele para 127.0.0.1 leria a pasta daqui.
import { createReadStream, realpathSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, sep } from "node:path";

const TIPOS = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".svg": "image/svg+xml",
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif", ".ico": "image/x-icon", ".txt": "text/plain; charset=utf-8", ".wasm": "application/wasm",
  ".woff": "font/woff", ".woff2": "font/woff2", ".ttf": "font/ttf", ".mp3": "audio/mpeg", ".mp4": "video/mp4", ".pdf": "application/pdf",
};
const NOME_DAQUI = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i;
const raiz = realpathSync(process.cwd());
function achar(caminho) {
  let partes;
  try { partes = decodeURIComponent(caminho).split(/[\\/]/).filter(Boolean); } catch { return null; }
  if (partes.some((p) => p.startsWith(".") || /~\d/.test(p) || p.includes("\0") || p.includes(":"))) return null;
  try {
    let real = realpathSync(join(raiz, ...partes));
    if (statSync(real).isDirectory()) real = realpathSync(join(real, "index.html"));
    return (real.startsWith(raiz + sep) && statSync(real).isFile()) ? real : null;
  } catch { return null; }
}
createServer((pedido, resposta) => {
  if (!NOME_DAQUI.test(pedido.headers.host ?? "")) return resposta.writeHead(421).end();
  if (pedido.method !== "GET" && pedido.method !== "HEAD") return resposta.writeHead(405).end();
  const inteiro = `http://localhost${pedido.url}`; // colado, e não resolvido: em `//x` o x viraria o host
  if (!pedido.url.startsWith("/") || !URL.canParse(inteiro)) return resposta.writeHead(400).end();
  const url = new URL(inteiro), arquivo = achar(url.pathname);
  if (!arquivo) return resposta.writeHead(404, { "content-type": "text/plain; charset=utf-8" }).end("404");
  // A pasta sem a barra no fim quebraria os endereços relativos da página dela.
  if (arquivo.endsWith(`${sep}index.html`) && !url.pathname.endsWith("/") && !/index\.html$/i.test(url.pathname)) return resposta.writeHead(302, { location: `${url.pathname.replace(/^\/+/, "/")}/${url.search}` }).end();
  resposta.writeHead(200, { "content-type": TIPOS[extname(arquivo).toLowerCase()] ?? "application/octet-stream", "content-length": statSync(arquivo).size, "cache-control": "no-cache" });
  if (pedido.method === "HEAD") return resposta.end();
  createReadStream(arquivo).on("error", () => resposta.destroy()).pipe(resposta);
}).listen(Number(process.env.PORT), "127.0.0.1");
