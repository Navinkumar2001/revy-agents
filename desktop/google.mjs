// "Continuar com Google" dentro do app. A ida é no navegador do computador: o Google recusa login na janela de um aplicativo, e trocar o
// user agent para passar por navegador põe em risco o cliente que todas as instalações usam. A volta chega por uma porta deste
// computador, aberta só enquanto se espera, e traz um bilhete que o painel só aceita junto do segredo que nunca sai daqui.
import { createServer } from "node:http";
import { createHash, randomBytes } from "node:crypto";

export const ESPERA_MS = 10 * 60_000;
const DO_PAINEL = "/entrar/google/app", PRONTO = "/entrar/google/pronto";

// Só a página do painel que começa a ida: o passe vem depois do #.
export function enderecoDaIda(alvo, origem) {
  try { const u = new URL(alvo); return Boolean(origem) && u.origin === origem && u.pathname === DO_PAINEL && !u.search && /^#passe=[\w.-]{1,4096}$/.test(u.hash) ? u.href : null; } catch { return null; }
}

// `abrirNoNavegador(url)`; `voltou()`: o navegador entregou a volta, hora de trazer a janela para a frente.
export function criarGoogleDoApp({ abrirNoNavegador, voltou = () => {}, esperaMs = ESPERA_MS }) {
  let ida = null;
  function encerrar(valor = null) {
    const esta = ida;
    if (!esta) return;
    ida = null;
    clearTimeout(esta.relogio);
    esta.servidor.close(); esta.servidor.closeIdleConnections();
    esta.entregar(valor);
  }
  return {
    encerrar,
    // Abre a porta e diz ao painel onde ela está e o hash do segredo. Uma ida por vez: começar outra desiste da anterior.
    async preparar() {
      encerrar();
      const segredo = randomBytes(32).toString("base64url"), prova = createHash("sha256").update(segredo).digest("hex");
      const servidor = createServer((pedido, resposta) => {
        const url = new URL(pedido.url, "http://127.0.0.1"), bilhete = url.searchParams.get("bilhete"), desistiu = url.searchParams.has("erro");
        const nosso = ida?.servidor === servidor && ida.origem && pedido.method === "GET" && pedido.headers.host === `127.0.0.1:${ida.porta}` && url.pathname === `/${prova}`;
        resposta.setHeader("Cache-Control", "no-store"); resposta.setHeader("Referrer-Policy", "no-referrer"); resposta.setHeader("Connection", "close");
        if (!nosso || !(desistiu || /^[\w-]{43}$/.test(bilhete ?? ""))) return resposta.writeHead(404).end();
        // Só depois de o navegador receber a resposta: fechar antes cortaria a página dele.
        resposta.on("close", () => { encerrar(desistiu ? null : `${bilhete}.${segredo}`); voltou(); });
        resposta.writeHead(303, { Location: `${ida.origem}${PRONTO}` }).end();
      });
      await new Promise((ok, falhou) => { servidor.once("error", falhou); servidor.listen(0, "127.0.0.1", ok); });
      const { port: porta } = servidor.address();
      let entregar; const volta = new Promise((ok) => { entregar = ok; });
      ida = { servidor, porta, volta, entregar, origem: null, relogio: setTimeout(() => encerrar(), esperaMs) };
      ida.relogio.unref?.();
      return { porta, prova };
    },
    // Abre o navegador e espera. "<bilhete>.<segredo>", ou null: desistiu, demorou ou começou outra.
    async abrir(alvo, origem) {
      const url = enderecoDaIda(alvo, origem);
      if (!url || !ida || ida.origem) return null;
      ida.origem = origem;
      const { volta } = ida;
      await abrirNoNavegador(url);
      return volta;
    },
  };
}
