// Um painel por banco faz o trabalho de fundo (esteira, rotinas, prospecção). Em 22/12/2026 o QA de um card subiu uma cópia do
// painel para testar uma tela; a cópia herdou o banco de verdade, "recuperou" o card dele mesmo e abriu outro QA, que subiu
// outra cópia. A trava é do Postgres (sessão): some sozinha quando o processo morre, então o reinício nunca fica preso.
import { createRequire } from "node:module";
import { urlDoBanco } from "./banco.mjs";

const TRAVA_DO_PAINEL = 4_207_191;
const abrirCliente = (url) => new (createRequire(import.meta.url)("pg").Client)({ connectionString: url, connectionTimeoutMillis: 3000, keepAlive: true });

// Chama `comecar` uma vez, quando este processo pega a trava. Sem URL de banco começa na hora (não há o que dividir). Banco
// fora do ar ou trava com outro painel: tenta de novo a cada `intervalo`, então o fundo só começa com o banco respondendo.
// Conexão que cai depois: o trabalho segue e a trava é pedida de novo. Devolve `soltar()`.
export function quandoForOPainel(comecar, { raiz, env = process.env, intervalo = 5_000, avisar = console.log, cliente = abrirCliente } = {}) {
  const url = urlDoBanco({ raiz, env });
  if (!url) { comecar(); return () => {}; }
  const esquema = String(env.BRAIN_DB_ESQUEMA ?? "");
  let atual = null, comecou = false, fechado = false, relogio = null, avisou = false, avisouBanco = false;
  const largar = (c) => { if (atual === c) atual = null; Promise.resolve(c.end()).catch(() => {}); };
  const depois = () => { if (fechado) return; clearTimeout(relogio); relogio = setTimeout(tentar, intervalo); relogio.unref?.(); };
  async function tentar() {
    if (fechado || atual) return;
    const c = cliente(url);
    atual = c;
    // Conexão que cai não derruba o painel; volta a pedir a trava.
    c.on("error", () => { if (atual === c) { largar(c); depois(); } });
    try {
      await c.connect();
      const r = await c.query("select pg_try_advisory_lock($1, hashtext($2)) as minha", [TRAVA_DO_PAINEL, esquema]);
      if (fechado) return largar(c);
      if (!r.rows[0].minha) {
        if (!avisou) { avisou = true; avisar("Painel: outro painel já cuida deste banco; aqui não rodam cards, rotinas nem prospecção."); }
        largar(c); return depois();
      }
      if (!comecou) { comecou = true; comecar(); }
    } catch {
      if (!comecou && !avisouBanco) { avisouBanco = true; avisar("Painel: o banco não respondeu; cards, rotinas e prospecção começam quando ele voltar."); }
      largar(c); depois();
    }
  }
  tentar();
  return () => { fechado = true; clearTimeout(relogio); if (atual) largar(atual); };
}
