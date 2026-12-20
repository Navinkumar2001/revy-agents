// Retomar depois de reiniciar, no chat comum (spec "agentes iguais", item 9). Vale para todo agente e para os dois motores.
//
// O painel (brain-painel) reinicia num deploy, numa queda ou quando o app de desktop fecha. O turno que estava no meio morria:
// a página via a resposta cortada ou um erro. Agora cada turno em curso tem um arquivo em estado/turnos-do-chat/<id>.json,
// do começo da rota até a troca ir para o banco: quem, conversa, agente, motor, o pedido e o que mais o envio precisa para
// rodar de novo, o pid do painel e a hora. O painel que morre deixa o arquivo; na subida, o de pid morto é órfão. Para cada um:
//
//   OpenClaw: o turno roda no gateway. O CLI que o painel chama fica num scope próprio (agente.mjs) e não morre com o painel,
//     então o gateway segue: a retomada espera ele acabar e copia a resposta da sessão (ops/agente/turno-no-gateway.mjs).
//     Gateway que cortou o turno (reiniciou junto, ou o CLI morreu e abortou) ou que nem o recebeu: roda de novo na mesma
//     sessão, com a nota de reinício.
//   Claude Code: o processo morre (a subida para os scopes órfãos, pararEscoposOrfaos). Roda de novo na mesma sessão
//     (--resume) com a nota. As mensagens do meio do turno vão para a conversa; as que ele não chegou a ler entram na nota.
//   Não deu (agente apagado, sem login, painel fora do ar por muito tempo, reiniciou de novo no meio da retomada, erro): a
//     conversa ganha a pergunta e um aviso com o botão Continuar.
//
// Enquanto retoma, o turno aparece no andamento como qualquer outro (a página que voltou segue acompanhando) e o marcador de
// ocupado segura o deploy (`durante`). O botão de parar vale também aqui.
import { randomUUID } from "node:crypto";
import { mkdirSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { gravarAtomico, lerJson } from "../../ops/comum/util.mjs";

export const PASTA_DOS_TURNOS = (raiz) => join(raiz, "estado", "turnos-do-chat");
export const NOTA_REINICIO = "[Painel: o painel reiniciou no meio do seu turno anterior e a resposta não chegou ao dono. Continue de onde parou, sem refazer o que já está feito; se já tinha terminado, dê de novo só a resposta final. A mensagem do dono é a de baixo.]";
export const AVISO_INTERROMPIDO = "O painel reiniciou no meio desta resposta e não consegui continuar sozinho.";
export const PEDIDO_CONTINUAR = "Continue de onde parou.";
export const PARADO = "_Parado a pedido._";
export const MOTIVO_DE_NOVO = "O painel reiniciou de novo enquanto eu retomava.";
export const MOTIVO_VELHO = "O painel ficou fora do ar por muito tempo.";
const ARQUIVO = /^[0-9a-f-]{36}\.json$/;

const processoVivo = (pid) => {
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; }
};

// As do meio que o processo antigo não leu: a nota leva o texto delas, para nada do que o dono escreveu se perder.
export function notaDoReinicio(meio = []) {
  const naoLidas = meio.filter((m) => !m.lida && typeof m.texto === "string" && m.texto.trim());
  if (!naoLidas.length) return NOTA_REINICIO;
  return `${NOTA_REINICIO}\n[Painel: enquanto você trabalhava, o dono mandou também isto, que você ainda não tinha lido:]\n${naoLidas.map((m) => m.texto.trim()).join("\n\n")}`;
}
export function pedidoDeContinuar(meio = []) {
  const naoLidas = meio.filter((m) => !m.lida && typeof m.texto === "string" && m.texto.trim());
  return naoLidas.length ? `${PEDIDO_CONTINUAR}\n\nEnquanto você trabalhava, mandei também:\n\n${naoLidas.map((m) => m.texto.trim()).join("\n\n")}` : PEDIDO_CONTINUAR;
}

// Um arquivo por turno. Falha de disco nunca derruba o turno: sem o arquivo, só não há o que retomar.
export function criarTurnosEmCurso({ pasta, pid = process.pid, vivo = processoVivo } = {}) {
  const caminho = (id) => join(pasta, `${id}.json`);
  return {
    // `id`: o de um órfão que este painel adota (o pid passa a ser o dele: se cair de novo, é órfão de novo).
    abrir(dados, id = randomUUID()) {
      let atual = { ...dados, v: 1, id, pid };
      const gravar = () => { try { mkdirSync(pasta, { recursive: true }); gravarAtomico(caminho(id), JSON.stringify(atual)); } catch { /* idem */ } };
      gravar();
      return {
        id,
        dados: () => atual,
        atualizar(parcial) { atual = { ...atual, ...parcial }; gravar(); },
        fechar() { try { rmSync(caminho(id), { force: true }); } catch { /* o próximo painel o adota e grava a troca que já foi */ } },
      };
    },
    remover(id) { try { rmSync(caminho(id), { force: true }); } catch { /* fica */ } },
    // Os de painel que morreu. Arquivo ilegível sai: não há o que fazer com ele.
    orfaos() {
      let nomes;
      try { nomes = readdirSync(pasta).filter((n) => ARQUIVO.test(n)); } catch { return []; }
      const lista = [];
      for (const nome of nomes) {
        const t = lerJson(join(pasta, nome));
        if (!t || typeof t !== "object" || typeof t.conversa !== "string" || typeof t.dono !== "string" || !["openclaw", "claude-code"].includes(t.motor)) {
          try { rmSync(join(pasta, nome), { force: true }); } catch { /* fica */ }
          continue;
        }
        const dono = Number(t.pid);
        if (Number.isInteger(dono) && dono > 0 && (dono === pid || vivo(dono))) continue;
        lista.push(t);
      }
      return lista.sort((a, b) => (a.desde ?? 0) - (b.desde ?? 0));
    },
  };
}

// `rodar(turno, { nota, meioAntes, unidade, aoMeio })`: o envio de novo, pelo mesmo caminho da rota (agente.enviar ou
// claudeCode.enviar). `gravar(turno, r)`: a troca no banco, o push e a proposta de rotina, como a rota faz. `lerGateway(turno)`:
// turnoNoGateway. `marcar(turno, modo, lidas)`: a linha "o painel reiniciou" nos passos ao vivo. `pararUnidade`: corta o CLI do
// gateway que ficou rodando (o CLI parado aborta o turno no gateway).
export function criarRetomada({
  turnos, agora = Date.now, lerGateway, rodar, gravar, marcar = () => {}, pararUnidade = async () => {}, durante = (fn) => fn(),
  esperar = (ms) => new Promise((ok) => setTimeout(ok, ms)), log = (m) => console.error(m),
  tetoMs = 60 * 60_000, esperaGatewayMs = 12 * 60_000, intervaloMs = 3000, tentativas = 12, esperaTentativaMs = 15_000, maxRetomadas = 2,
}) {
  const pendentes = new Map();
  const chave = (dono, conversa) => `${dono}:${String(conversa).toLowerCase()}`;
  for (const turno of turnos.orfaos()) {
    const k = chave(turno.dono, turno.conversa);
    // Dois arquivos da mesma conversa (não devia: a trava é por conversa): vale o mais novo.
    if (pendentes.has(k)) turnos.remover(pendentes.get(k).turno.id);
    pendentes.set(k, { turno, cancelado: false, fase: "esperando" });
  }

  const comMeio = (t, r) => ({ ...r, noMeio: r.noMeio ?? (t.meio ?? []) });
  const interrompido = (t, motivo) => gravar(t, comMeio(t, {
    mensagem: motivo ? `${AVISO_INTERROMPIDO}\n\n${motivo}` : AVISO_INTERROMPIDO, interrompido: true, continuar: pedidoDeContinuar(t.meio ?? []),
  }));
  const parado = (t) => gravar(t, comMeio(t, { mensagem: PARADO, parado: true }));
  const marcarSeguro = async (t, modo, lidas = []) => { try { await marcar(t, modo, lidas); } catch { /* sem a linha, a tela só não diz */ } };

  async function retomarUm(k, p) {
    const t = p.turno;
    const h = turnos.abrir({ ...t, retomadas: (t.retomadas ?? 0) + 1 }, t.id);
    try {
      await durante(async () => {
        try {
          if ((t.retomadas ?? 0) >= maxRetomadas) return await interrompido(t, MOTIVO_DE_NOVO);
          if (!(agora() - (t.comecou ?? t.desde) <= tetoMs)) return await interrompido(t, MOTIVO_VELHO);
          if (t.motor === "openclaw") {
            let g = await lerGateway(t);
            if (g.estado === "rodando") {
              await marcarSeguro(t, "seguiu");
              while (g.estado === "rodando" && !p.cancelado && agora() - t.desde < esperaGatewayMs) { await esperar(intervaloMs); g = await lerGateway(t); }
            }
            // Ainda rodando (passou do teto, ou Parar): o CLI parado aborta o turno no gateway antes de qualquer coisa nova.
            if (g.estado === "rodando" && t.unidade) await pararUnidade(t.unidade);
            if (p.cancelado) return await parado(t);
            if (g.estado === "pronto") return await gravar(t, comMeio(t, { mensagem: g.texto, modelo: g.modelo ?? t.escolha?.modelo ?? null, recuperada: true }));
          }
          if (p.cancelado) return await parado(t);
          const meioAntes = (t.meio ?? []).map((m) => ({ ...m, lida: true }));
          await marcarSeguro(t, "retomou", (t.meio ?? []).filter((m) => !m.lida).map((m) => m.id));
          p.fase = "rodando";
          const nota = notaDoReinicio(t.meio ?? []);
          let r;
          for (let i = 0; ; i++) {
            const unidade = t.motor === "openclaw" ? `brain-chat-${randomUUID()}` : null;
            h.atualizar({ desde: agora(), ...(unidade && { unidade }) });
            try {
              r = await rodar({ ...t, ...(unidade && { unidade }) }, { nota, meioAntes, unidade, aoMeio: (meio) => h.atualizar({ meio }) });
              break;
            } catch (e) {
              // 503: o gateway ainda subindo, a conversa ocupada ou sem vaga para o claude. Espera e tenta de novo.
              if (e?.status === 503 && i < tentativas && !p.cancelado) { await esperar(esperaTentativaMs); continue; }
              throw e;
            }
          }
          return await gravar(t, comMeio(t, r));
        } catch (e) {
          if (p.cancelado || e?.status === 499 || e?.cancelado) return await parado(t);
          log(`Painel: não retomei o turno da conversa ${t.conversa}: ${e?.message ?? e}`);
          return await interrompido(t, e?.status && e.status < 500 ? e.message : null);
        }
      });
    } catch (e) {
      log(`Painel: o turno da conversa ${t.conversa} não foi gravado depois de retomar: ${e?.message ?? e}`);
    } finally {
      h.fechar();
      pendentes.delete(k);
    }
  }

  return {
    // Os turnos que esta subida achou; a tela os mostra como em andamento até a retomada acabar.
    andamento(dono) {
      return [...pendentes.values()].filter(({ turno: t }) => t.dono === dono).map(({ turno: t }) => ({
        conversa: t.conversa.toLowerCase(), texto: t.texto ?? "", desde: t.comecou ?? t.desde, retomando: true,
        ...(t.agente && { agente: t.agente }), ...(typeof t.skill === "string" && { skill: t.skill }), ...(t.anexos?.length && { anexos: t.anexos }),
        ...(t.motor === "claude-code" && { claudeCode: true }), ...(t.modelo && { modelo: t.modelo }), ...(t.escolha?.modelo && { modelo: t.escolha.modelo }),
        ...(t.esforco && { esforco: t.esforco }), ...(t.escolha?.esforco && { esforco: t.escolha.esforco }), ...(t.projeto && { projeto: t.projeto }), ...(t.conta && { conta: t.conta }),
      }));
    },
    // O botão de parar antes de o envio de novo começar (depois disso quem para é o motor). Devolve se havia o que parar.
    cancelar(dono, conversa) {
      const p = pendentes.get(chave(dono, conversa));
      if (!p || p.cancelado) return false;
      p.cancelado = true;
      return true;
    },
    // Conversa que esta subida ainda retoma: a rota não abre outro turno nela (rodariam dois na mesma sessão).
    ocupada: (dono, conversa) => pendentes.has(chave(dono, conversa)),
    quantos: () => pendentes.size,
    // Na subida, depois de parar os scopes órfãos. Cada conversa anda sozinha.
    retomar: () => Promise.all([...pendentes].map(([k, p]) => retomarUm(k, p))),
  };
}
