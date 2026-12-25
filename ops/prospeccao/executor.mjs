// O executor da rodada de respostas: roda no painel (é dele a vaga do `claude`). O serviço grava a rodada `respostas` em
// `prospeccao_rodadas` (`na-fila`) e avisa com NOTIFY; aqui um LISTEN numa conexão própria acorda na hora e um tique de reserva
// pega o que o aviso perdeu. A rodada vira `rodando` com token, toma a vaga PRIORITÁRIA, roda o `claude` no modo restrito (só o MCP
// da rodada, perfil `respostas`) com o modelo do bloco do agente (DeepSeek) e fecha `pronta`/`falhou`/`interrompida`; a vaga
// sai num `finally`. O Claude só roda quando o dono o escolhe no bloco (`modelo: "claude-code"`): aí vai pela assinatura, na pasta da
// conta do bloco (padrão `pessoal1`), sem provedor e sem chave de API. Modelo fora da lista falha a rodada; nunca cai no Claude sozinho.
//
// Nada de lead vai a log, ao `erro` da rodada ou ao prompt: o prompt leva só ids; o resto o agente lê pelas tools.
import { randomUUID } from "node:crypto";
import { homedir } from "node:os";
import { join } from "node:path";
import pg from "pg";
import { lerAgentes } from "../agente/agentes.mjs";
import { CLAUDE_CODE, PROVEDORES_CLAUDE_CODE } from "../agente/modelo.mjs";
import { configuracaoRestrita } from "../claude-code/permissoes.mjs";
import { lerContas, prepararPasta, prepararPastaDoOpencode } from "../claude-code/contas.mjs";
import { urlDoBanco } from "../comum/banco.mjs";
import { lerCliente, moduloLigado } from "../comum/cliente.mjs";
import { criarTurnoDoClaude } from "../observabilidade/turnos-do-claude.mjs";
import { lerPessoas } from "../pessoas/pessoa.mjs";
import { CONTA_DA_PROSPECCAO, pastaDaProspeccao } from "./config.mjs";
import { configMcp } from "./mcp.mjs";
import { montarPromptDasRespostas, prepararRespostas } from "./prompt.mjs";
import { CANAL_DA_RODADA, fecharExecucao, pegarRodada } from "./rodadas.mjs";
import { nomesDasTools } from "./tools.mjs";

const TIQUE_MS = 5000, RECONECTAR_MS = 3000;
/** Tempo máximo do `claude` de uma rodada: o token vale 31 min (rodadas.mjs), o `rodar` corta aos 25. */
const TEMPO_MAX_MS = 25 * 60_000;

/** Uma conexão `pg` só para o LISTEN (o pool não serve: a conexão precisa ficar presa). */
export const abrirEscutaDoBanco = ({ raiz, env = process.env }) => async () => {
  const cliente = new pg.Client({ connectionString: urlDoBanco({ raiz, env }), connectionTimeoutMillis: 3000, keepAlive: true });
  cliente.on("error", () => {});
  await cliente.connect();
  return cliente;
};

export function criarExecutor({
  raiz, banco, vagas, porta, rodar, env = process.env, home = homedir(), bin, binArgs = [], dizer = () => {},
  abrirEscuta = abrirEscutaDoBanco({ raiz, env }), tiqueMs = TIQUE_MS, reconectarMs = RECONECTAR_MS,
  pastaDaRodada = (agente, id) => join(pastaDaProspeccao(lerCliente(raiz), home, agente), "rodadas", String(id)),
  pastaDoProvedor = () => prepararPastaDoOpencode(home),
  pastaDaConta = (nome) => prepararPasta(nome, home), contas = lerContas,
}) {
  const emCurso = new Set(), controles = new Set();
  let parado = true, varrendo = false, denovo = false, escuta = null, relogio = null, religando = null;

  /**
   * Modelo do bloco -> como o `claude` roda. DeepSeek/Ember: provedor do OpenCode com a chave do ambiente, na pasta do OpenCode.
   * Claude (só se o dono escolheu): sem provedor, login da pasta da conta do bloco, que precisa existir no registro. Outro: erro fixo.
   */
  const falhaFixa = (motivo) => Object.assign(new Error(motivo), { motivo });
  function motorDoAgente(agente) {
    const registro = lerAgentes(raiz)[agente];
    const bloco = registro?.prospeccao;
    if (!bloco) throw falhaFixa("agente-sem-prospeccao");
    if (bloco.modelo === CLAUDE_CODE.ref) {
      const conta = bloco.conta ?? CONTA_DA_PROSPECCAO;
      if (!contas(raiz).contas.some((c) => c.nome === conta)) throw falhaFixa("conta-inexistente");
      return { provedor: null, configDir: pastaDaConta(conta), nome: registro.nome };
    }
    const base = PROVEDORES_CLAUDE_CODE[bloco.modelo];
    if (!base) throw falhaFixa("modelo-sem-provedor");
    const chave = env[base.chave]?.trim();
    if (!chave) throw falhaFixa("sem-chave");
    return { provedor: { ...base, chave }, configDir: pastaDoProvedor(), nome: registro.nome };
  }

  // A linha da tela Monitor: ninguém pediu esta resposta na conversa, então `sistema`, na conta do dono.
  function turnoDaRodada(agente, sessao) {
    let pessoa = null, modelo = null;
    try { pessoa = Object.entries(lerPessoas(raiz)).find(([, p]) => p?.dono === true)?.[0]; modelo = lerAgentes(raiz)[agente]?.prospeccao?.modelo; } catch { /* sem dono, sem linha */ }
    const turno = criarTurnoDoClaude({ raiz, base: { pessoa, agente, canal: "sistema", modelo, sessao } });
    turno.abrir();
    return turno;
  }

  async function executar({ id, agente, lote, token }, soltar) {
    let estado = "falhou", motivo = "erro-interno";
    const parar = new AbortController();
    controles.add(parar);
    const sessao = randomUUID(), turno = turnoDaRodada(agente, sessao);
    try {
      const { provedor, configDir, nome } = motorDoAgente(agente);
      const tools = nomesDasTools("respostas");
      const dados = await prepararRespostas({ banco, agente, lote, cobranca: lerAgentes(raiz)[agente]?.prospeccao?.cobranca ?? null });
      const { sistema, texto } = montarPromptDasRespostas({ nome, lote, ...dados });
      const r = await rodar({
        bin, binArgs, cwd: pastaDaRodada(agente, id), texto, sessao, aoEvento: turno.evento, primeira: true, restrito: true, tools,
        settings: configuracaoRestrita(tools), mcpConfig: { mcpServers: configMcp({ execucao: id, token, porta, perfil: "respostas" }) },
        sistema, provedor, env: { CLAUDE_CONFIG_DIR: configDir }, tempoMax: TEMPO_MAX_MS, sinal: parar.signal,
      });
      turno.gastou(r); turno.acabou(r);
      if (r?.erro) motivo = "o claude terminou com erro"; else { estado = "pronta"; motivo = null; }
    } catch (e) {
      turno.gastou(e); turno.falhou(e);
      if (e?.cancelado) { estado = "interrompida"; motivo = "parada"; } else if (e?.motivo) motivo = e.motivo; else motivo = "o claude não rodou";
    } finally {
      controles.delete(parar);
      turno.gravar();
      try { await fecharExecucao(banco, id, estado, motivo); } catch { dizer("falha: fechar a rodada"); }
      soltar();
    }
  }

  /** Pega rodadas na fila enquanto houver vaga. Chamadas juntas viram uma varredura só (+ uma repetição). */
  async function processar() {
    if (parado) return;
    if (varrendo) { denovo = true; return; }
    varrendo = true;
    try {
      do {
        denovo = false;
        while (!parado) {
          const soltar = vagas.tentar({ prioritaria: true });
          if (!soltar) break;
          let rodada = null;
          try { rodada = await pegarRodada(banco); } catch { dizer("falha: pegar a rodada"); }
          if (!rodada) { soltar(); break; }
          const p = executar(rodada, soltar).catch(() => {}).finally(() => emCurso.delete(p));
          emCurso.add(p);
        }
      } while (denovo && !parado);
    } finally { varrendo = false; }
  }

  async function escutar() {
    religando = null;
    if (parado) return;
    let cliente = null;
    const cair = () => {
      if (escuta === cliente) escuta = null;
      cliente?.removeAllListeners?.();
      cliente?.on?.("error", () => {});
      cliente?.end?.().catch?.(() => {});
      if (!parado && !religando) { religando = setTimeout(escutar, reconectarMs); religando.unref?.(); }
    };
    try {
      cliente = await abrirEscuta();
      cliente.on("notification", (m) => { if (m.channel === CANAL_DA_RODADA) processar().catch(() => {}); });
      cliente.on("error", cair);
      cliente.on("end", cair);
      await cliente.query(`listen ${CANAL_DA_RODADA}`);
      if (parado) { cliente.removeAllListeners(); cliente.on("error", () => {}); await cliente.end(); return; }
      escuta = cliente;
      // O que entrou na fila enquanto a escuta estava caída.
      processar().catch(() => {});
    } catch { dizer("falha: escuta"); cair(); }
  }

  function iniciar() {
    if (!parado) return;
    parado = false;
    if (!moduloLigado("prospeccao", raiz)) { parado = true; return; }
    escutar().catch(() => {});
    relogio = setInterval(() => { if (moduloLigado("prospeccao", raiz)) processar().catch(() => {}); }, tiqueMs);
    relogio.unref?.();
  }

  /** Para o tique e a escuta, corta o que está rodando (vira `interrompida`) e espera fechar. */
  async function parar() {
    parado = true;
    clearInterval(relogio);
    clearTimeout(religando);
    for (const c of controles) c.abort();
    const antiga = escuta;
    escuta = null;
    if (antiga) { antiga.removeAllListeners(); antiga.on("error", () => {}); await antiga.end().catch(() => {}); }
    await Promise.allSettled([...emCurso]);
  }

  return { iniciar, parar, processar, escutando: () => escuta !== null, ocioso: async () => { while (varrendo || emCurso.size) await new Promise((ok) => setTimeout(ok, 5)); } };
}
