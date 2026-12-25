// Uma vez por instalação: as respostas de antes da tabela `turnos` existir, lidas dos arquivos de passos, para a tela Monitor não
// nascer vazia. Roda no fundo, depois de o painel abrir, um arquivo por vez e com pausas.
//
// Só entra o que tem dono certo: a conversa que está no banco, ou a sessão que o gateway liga a uma pessoa no Telegram, no WhatsApp
// ou a outro agente. O arquivo antigo não diz o modelo, o custo nem por que falhou: ficam nulos, e o motivo é `outro`.
import { createReadStream, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { agenteDaEntrada, idDaEntrada, pessoaDaEntrada, REVY } from "../agente/agentes.mjs";
import { nomeDoArquivo } from "../agente/passos.mjs";
import { ficouSemSim } from "../claude-code/aprovacao-espera.mjs";
import { arquivoCronsLog, arquivoTurnosImportados } from "../comum/caminhos.mjs";
import { linhas } from "../comum/linhas.mjs";
import { gravarAtomico } from "../comum/util.mjs";
import { estadoDoOpenClaw } from "../operacao/consumo.mjs";
import { criarColetor, DIAS_RETENCAO, turnosDe } from "./turnos.mjs";
import { origemDoTurno } from "./turnos-do-gateway.mjs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LINHAS_POR_FOLEGO = 500;

// As respostas acabadas de um arquivo de passos, na ordem: { quando, fim, ok, motor, etapa, sistema, coletor }. Linha torta ou
// cortada é pulada, e a resposta que ficou sem `fim` (o processo morreu) não entra.
export async function lerRespostas(arquivo, { folego = async () => {} } = {}) {
  const prontas = [];
  let atual = null, seguiu = false, n = 0;
  const abrir = (e) => ({ quando: e.t, run: e.run ?? null, motor: Object.hasOwn(e, "run") ? "openclaw" : "claude-code", etapa: null, sistema: seguiu, coletor: criarColetor({ inicio: e.t, naoEErro: (x) => ficouSemSim(x.saida) }) });
  for await (const linha of linhas(createReadStream(arquivo))) {
    if (++n % LINHAS_POR_FOLEGO === 0) await folego();
    let e; try { e = JSON.parse(linha); } catch { continue; }
    if (!e || typeof e !== "object" || !Number.isFinite(e.t)) continue;
    if (e.tipo === "inicio") {
      const ultima = prontas.at(-1);
      // O painel reiniciou no meio e rodou o mesmo turno de novo: a resposta é uma, desde o primeiro começo.
      if (atual?.retomada) { atual.retomada = false; continue; }
      // A mesma resposta tentada de novo pelo gateway (o mesmo run).
      if (e.run && ultima?.run === e.run) { atual = prontas.pop(); continue; }
      atual = abrir(e); seguiu = false;
    } else if (e.tipo === "mais") seguiu = true; // a rodada que segue o trabalho sozinha não é outra resposta à pessoa
    else if (!atual) continue;
    else if (e.tipo === "retomada") atual.retomada = true;
    else if (e.tipo === "etapa") atual.etapa ??= e.etapa;
    else if (e.tipo === "fim") { prontas.push(Object.assign(atual, { fim: e.t, ok: e.ok !== false })); atual = null; }
    else atual.coletor.evento(e, e.t);
  }
  return prontas;
}

// As conversas que uma rotina abriu: conversa -> id da rotina (estado/crons.log).
function rotinasDasConversas(raiz) {
  const por = new Map();
  let texto = "";
  try { texto = readFileSync(arquivoCronsLog(raiz), "utf8"); } catch { return por; }
  for (const linha of texto.split("\n")) {
    try { const l = JSON.parse(linha); if (typeof l?.id === "string" && UUID.test(l.conversa)) por.set(l.conversa.toLowerCase(), l.id); } catch { /* linha torta */ }
  }
  return por;
}

// As sessões que o gateway conhece: nome do arquivo de passos -> { sessao, entrada, chave, canal }. Só leitura; sem o banco dele, nada.
export async function sessoesDoGateway(estado) {
  const por = new Map();
  let entradas = [], DatabaseSync;
  try { entradas = readdirSync(join(estado, "agents")); ({ DatabaseSync } = await import("node:sqlite")); } catch { return por; }
  for (const entrada of entradas) {
    let db = null;
    try {
      db = new DatabaseSync(join(estado, "agents", entrada, "agent", "openclaw-agent.sqlite"), { readOnly: true });
      for (const l of db.prepare("select session_id, session_key, channel from session_windows").all()) {
        if (typeof l.session_id === "string" && typeof l.session_key === "string") por.set(nomeDoArquivo(l.session_id), { sessao: l.session_id, entrada, chave: l.session_key, canal: l.channel });
      }
    } catch { /* agente sem banco, ou o banco em uso: fica sem as dele */ } finally { try { db?.close(); } catch { /* já fechou */ } }
  }
  return por;
}

const lerMarca = (raiz) => { try { return JSON.parse(readFileSync(arquivoTurnosImportados(raiz), "utf8")); } catch { return null; } };

/**
 * `consultar(sql, valores)`: o banco do painel. Devolve quantas linhas entraram, ou null se não era a vez (já feito, sem banco).
 * O corte (só entra o que é mais velho que a primeira linha gravada ao vivo) fica no disco antes de começar: o painel que
 * reiniciar no meio segue com o mesmo, e a linha repetida não entra de novo.
 */
export async function importarPassos({ raiz, consultar, estado = estadoDoOpenClaw(), turnos = turnosDe(raiz), agora = Date.now, pausaMs = 25, sessoes = sessoesDoGateway }) {
  const marca = lerMarca(raiz);
  if (!turnos || marca?.feito) return null;
  const corte = Number.isFinite(marca?.corte) ? marca.corte : (await turnos.maisVelho()) ?? agora();
  const marcar = (feito, quantas) => gravarAtomico(arquivoTurnosImportados(raiz), JSON.stringify({ corte, feito, ...(feito && { linhas: quantas, quando: new Date(agora()).toISOString() }) }) + "\n");
  marcar(false);
  const conversas = new Map((await consultar("select id, pessoa, agente from conversas where canal = 'painel'")).rows.map((c) => [String(c.id).toLowerCase(), c]));
  const cards = new Map((await consultar("select numero, conversa, pessoa, agente from esteira_cards")).rows.map((c) => [String(c.conversa).toLowerCase(), c]));
  const rotinas = rotinasDasConversas(raiz), gateway = await sessoes(estado);
  const folego = () => new Promise((r) => { setTimeout(r, pausaMs); });
  const pasta = join(estado, "passos"), limite = agora() - DIAS_RETENCAO * 86_400_000;
  let nomes = [], entraram = 0;
  try { nomes = readdirSync(pasta).filter((n) => n.endsWith(".jsonl")); } catch { /* nunca houve passos */ }

  // De quem é o arquivo, e por onde cada resposta dele foi pedida. null: não dá para saber.
  function donoDe(nome) {
    const card = cards.get(nome), conversa = conversas.get(nome), sessao = gateway.get(nome);
    if (card) return { sessao: nome, pessoa: card.pessoa, agente: card.agente, origem: (r) => ({ canal: r.etapa ? "fabrica" : "painel", conversa: nome, card: r.etapa ? Number(card.numero) : null, etapa: r.etapa }) };
    if (conversa) {
      const agente = conversa.agente ?? REVY, entrada = idDaEntrada(conversa.pessoa, agente), rotina = rotinas.get(nome);
      // A rotina abre a conversa: é dela a primeira resposta, e o resto é a pessoa continuando.
      return { sessao: nome, pessoa: conversa.pessoa, agente, origem: (r, i) => (rotina && i === 0 ? { canal: "rotina", conversa: nome, rotina } : { ...origemDoTurno({ raiz, entrada, sessao: nome, chave: `agent:${entrada}:explicit:${nome}` }), conversa: nome }) };
    }
    if (!sessao) return null;
    const origem = origemDoTurno({ raiz, entrada: sessao.entrada, sessao: sessao.sessao, chave: sessao.chave, canalDoCtx: sessao.canal });
    // Sessão do painel fora do banco: conversa apagada, avaliação ou rotina antiga. Não dá para dizer qual.
    return origem.canal === "painel" ? null : { sessao: sessao.sessao, pessoa: pessoaDaEntrada(sessao.entrada), agente: agenteDaEntrada(sessao.entrada), origem: () => origem };
  }

  for (const arquivo of nomes) {
    const nome = arquivo.slice(0, -".jsonl".length), dono = donoDe(nome.toLowerCase()) ?? donoDe(nome);
    if (!dono) continue;
    await folego();
    let respostas = [];
    try { if (statSync(join(pasta, arquivo)).mtimeMs < limite) continue; respostas = await lerRespostas(join(pasta, arquivo), { folego }); } catch { continue; }
    for (const [i, r] of respostas.entries()) {
      if (r.quando >= corte || r.quando < limite) continue;
      const origem = dono.origem(r, i);
      try {
        if (await turnos.registrar({
          quando: r.quando, sessao: dono.sessao, pessoa: dono.pessoa, agente: dono.agente ?? REVY, ...origem, ...(r.sistema && origem.canal !== "fabrica" && { canal: "sistema" }), motor: r.motor,
          duracaoMs: Math.max(0, r.fim - r.quando), primeiraMs: r.coletor.primeira(), ...(r.coletor.tokens() ?? {}), ferramentas: r.coletor.ferramentas(), resultado: r.ok ? "ok" : "falhou", motivo: "outro",
        })) entraram++;
      } catch (e) { if (e?.status === 503) throw e; /* o banco caiu: a próxima subida continua; linha torta: segue */ }
    }
  }
  marcar(true, entraram);
  return entraram;
}
