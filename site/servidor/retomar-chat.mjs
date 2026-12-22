// Retomar depois de reiniciar, no chat comum (spec "agentes iguais", item 9). Vale para todo agente e para os dois motores.
//
// O painel (brain-painel) reinicia num deploy, numa queda ou quando o app de desktop fecha. O turno que estava no meio morria:
// a página via a resposta cortada ou um erro. Agora cada turno em curso tem um arquivo em estado/turnos-do-chat/<id>.json,
// do começo da rota até a troca ir para o banco: quem, conversa, agente, motor, o pedido e o que mais o envio precisa para
// rodar de novo, o pid do painel e a hora. O painel que morre deixa o arquivo; na subida, o de pid morto é órfão. Para cada um:
//
//   OpenClaw: o turno roda no gateway. O painel manda o turno pelo WebSocket (agente.mjs): o painel que morre só derruba o
//     socket, e o gateway não aborta turno de quem caiu. Com BRAIN_CHAT_PELO_CLI=1, o CLI fica num scope próprio e também
//     não morre com o painel. Nos dois, o gateway segue: a retomada espera ele acabar e copia a resposta da sessão
//     (ops/agente/turno-no-gateway.mjs). Gateway que cortou o turno (reiniciou junto, ou o CLI morreu e abortou) ou que nem
//     o recebeu: roda de novo na mesma sessão, com a nota de reinício.
//   Claude Code: o processo morre (a subida para os scopes órfãos, pararEscoposOrfaos). No desktop, sem systemd, ele pode
//     seguir vivo: a retomada o mata pelo pid gravado (só se ainda for aquele claude) antes de rodar de novo na mesma sessão
//     (--resume) com a nota. As mensagens do meio do turno vão para a conversa; as que ele não chegou a ler entram na nota.
//     No aviso de interrompido, elas ficam guardadas para o Continuar (notaDoContinuar), fora da bolha do dono.
//   Não deu (agente apagado, sem login, painel fora do ar por muito tempo, reiniciou de novo no meio da retomada, erro): a
//     conversa ganha a pergunta e um aviso com o botão Continuar.
//
// Enquanto retoma, o turno aparece no andamento como qualquer outro (a página que voltou segue acompanhando) e o marcador de
// ocupado segura o deploy (`durante`). O botão de parar vale também aqui.
import { randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { mkdirSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { gravarAtomico, lerJson } from "../../ops/comum/util.mjs";
import { TEMPO_MAX_DO_TURNO_MS } from "../../ops/claude-code/tempo-do-turno.mjs";

export const PASTA_DOS_TURNOS = (raiz) => join(raiz, "estado", "turnos-do-chat");
export const NOTA_REINICIO = "[Painel: o painel reiniciou no meio do seu turno anterior e a resposta não chegou ao dono. Continue de onde parou, sem refazer o que já está feito; se já tinha terminado, dê de novo só a resposta final. A mensagem do dono é a de baixo.]";
export const AVISO_INTERROMPIDO = "O painel reiniciou no meio desta resposta e não consegui continuar sozinho.";
export const PEDIDO_CONTINUAR = "Continue de onde parou.";
export const PARADO = "_Parado a pedido._";
export const MOTIVO_DE_NOVO = "O painel reiniciou de novo enquanto eu retomava.";
export const MOTIVO_VELHO = "O painel ficou fora do ar por muito tempo.";
const ARQUIVO = /^[0-9a-f-]{36}\.json$/;
const CONVERSA = /^[0-9a-f-]{36}$/i;

const processoVivo = (pid) => {
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; }
};

// As do meio que o processo antigo não leu: a nota leva o texto delas, para nada do que o dono escreveu se perder.
export function notaDoReinicio(meio = []) {
  const naoLidas = meio.filter((m) => !m.lida && typeof m.texto === "string" && m.texto.trim());
  if (!naoLidas.length) return NOTA_REINICIO;
  return `${NOTA_REINICIO}\n[Painel: enquanto você trabalhava, o dono mandou também isto, que você ainda não tinha lido:]\n${naoLidas.map((m) => m.texto.trim()).join("\n\n")}`;
}
const naoLidasDe = (meio = []) => meio.filter((m) => !m.lida && typeof m.texto === "string" && m.texto.trim());
// O Continuar do aviso: a bolha do dono diz só PEDIDO_CONTINUAR; as do meio que o agente não leu vão nesta nota, que a rota
// põe antes do pedido (como a de reinício) e não aparece na conversa.
export function notaDoContinuar(meio = []) {
  const naoLidas = naoLidasDe(meio);
  if (!naoLidas.length) return null;
  return `[Painel: o dono pediu para continuar a resposta que o reinício do painel cortou. Antes do reinício ele mandou também isto, que você não chegou a ler:]\n${naoLidas.map((m) => m.texto.trim()).join("\n\n")}`;
}

// Um arquivo por turno. Falha de disco nunca derruba o turno: sem o arquivo, só não há o que retomar.
export function criarTurnosEmCurso({ pasta, pid = process.pid, vivo = processoVivo } = {}) {
  const caminho = (id) => join(pasta, `${id}.json`);
  const doContinuar = (conversa) => join(pasta, "continuar", `${String(conversa).toLowerCase()}.json`);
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
    // As do meio não lidas de um turno que virou aviso, até o dono tocar em Continuar (a rota lê com `continuar: true`).
    guardarContinuar(dono, conversa, meio) {
      if (!CONVERSA.test(String(conversa))) return;
      try { mkdirSync(join(pasta, "continuar"), { recursive: true }); gravarAtomico(doContinuar(conversa), JSON.stringify({ dono, meio })); } catch { /* sem elas, o Continuar segue só com o pedido */ }
    },
    lerContinuar(dono, conversa) {
      if (!CONVERSA.test(String(conversa))) return [];
      const g = lerJson(doContinuar(conversa));
      return g?.dono === dono && Array.isArray(g.meio) ? g.meio : [];
    },
    apagarContinuar(conversa) { if (CONVERSA.test(String(conversa))) { try { rmSync(doContinuar(conversa), { force: true }); } catch { /* fica */ } } },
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
// gateway que ficou rodando (o CLI parado aborta o turno no gateway). `abortarNoGateway(turno)`: o chat.abort da sessão, para o
// turno que veio pelo WebSocket e não tem processo a parar.
export function criarRetomada({
  turnos, agora = Date.now, lerGateway, rodar, gravar, marcar = () => {}, pararUnidade = async () => {}, abortarNoGateway = async () => {}, matarOrfao = async () => {}, durante = (fn) => fn(),
  esperar = (ms) => new Promise((ok) => setTimeout(ok, ms)), log = (m) => console.error(m),
  // O teto do turno do chat é de 2 horas nos dois motores (TEMPO_MAX_DO_TURNO_MS): o turno mais velho que isso já acabou ou foi
  // cortado, e o que ainda roda no gateway é esperado até ele (mais a folga do agent.wait) antes de ser abortado.
  tetoMs = TEMPO_MAX_DO_TURNO_MS, esperaGatewayMs = TEMPO_MAX_DO_TURNO_MS + 2 * 60_000, intervaloMs = 3000, tentativas = 12, esperaTentativaMs = 15_000, maxRetomadas = 2,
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
  // O guardado do Continuar é sempre o desta interrupção: sem não lidas, o de uma interrupção antiga sai (senão o próximo
  // Continuar levaria mensagens velhas).
  const interrompido = async (t, motivo) => {
    const naoLidas = naoLidasDe(t.meio);
    if (naoLidas.length) turnos.guardarContinuar(t.dono, t.conversa, naoLidas);
    else turnos.apagarContinuar?.(t.conversa);
    return gravar(t, comMeio(t, { mensagem: motivo ? `${AVISO_INTERROMPIDO}\n\n${motivo}` : AVISO_INTERROMPIDO, interrompido: true, continuar: PEDIDO_CONTINUAR }));
  };
  // Turno que terminou (respondido ou parado) não deixa guardado de Continuar: o aviso dele já não é a última fala.
  const parado = (t) => { turnos.apagarContinuar?.(t.conversa); return gravar(t, comMeio(t, { mensagem: PARADO, parado: true })); };
  const marcarSeguro = async (t, modo, lidas = []) => { try { await marcar(t, modo, lidas); } catch { /* sem a linha, a tela só não diz */ } };

  async function retomarUm(k, p) {
    const t = p.turno;
    const h = turnos.abrir({ ...t, retomadas: (t.retomadas ?? 0) + 1 }, t.id);
    // O turno com as do meio de agora: as que chegaram durante a retomada (aoMeio) entram, com o lida que o envio de novo deu.
    // As de antes do reinício ficam como estavam: a nota as levou a um envio que falhou, e quem não as tinha lido segue sem ler.
    const atual = () => {
      const antes = new Set((t.meio ?? []).map((m) => m.id));
      const novas = (h.dados().meio ?? []).filter((m) => m && !antes.has(m.id));
      return novas.length ? { ...t, meio: [...(t.meio ?? []), ...novas] } : t;
    };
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
            // Ainda rodando (passou do teto, ou Parar): o turno é abortado no gateway antes de qualquer coisa nova. O do CLI, parando
            // o scope; o do WebSocket (e o do CLI que não parou), pelo chat.abort da sessão.
            if (g.estado === "rodando") {
              if (t.unidade) await pararUnidade(t.unidade);
              try { await abortarNoGateway(t); } catch { /* melhor esforço */ }
            }
            if (p.cancelado) return await parado(t);
            if (g.estado === "pronto") { turnos.apagarContinuar?.(t.conversa); return await gravar(t, comMeio(t, { mensagem: g.texto, modelo: g.modelo ?? t.escolha?.modelo ?? null, recuperada: true })); }
          }
          if (p.cancelado) return await parado(t);
          // Nunca dois rodando na mesma sessão: o que sobrou do painel morto sai antes. OpenClaw: o scope do CLI (o CLI parado
          // aborta o turno que o gateway ainda tivesse). Claude Code no desktop, sem scope: o processo pelo pid gravado.
          if (t.motor === "openclaw" && t.unidade) await pararUnidade(t.unidade);
          if (t.motor === "claude-code" && t.processo?.pid) await matarOrfao(t);
          const meioAntes = (t.meio ?? []).map((m) => ({ ...m, lida: true }));
          await marcarSeguro(t, "retomou", (t.meio ?? []).filter((m) => !m.lida).map((m) => m.id));
          p.fase = "rodando";
          const nota = [notaDoReinicio(t.meio ?? []), typeof t.nota === "string" && t.nota ? t.nota : null].filter(Boolean).join("\n");
          let r;
          for (let i = 0; ; i++) {
            const unidade = t.motor === "openclaw" ? `brain-chat-${randomUUID()}` : null;
            h.atualizar({ desde: agora(), ...(unidade && { unidade }) });
            try {
              r = await rodar({ ...t, ...(unidade && { unidade }) }, { nota, meioAntes, unidade, aoMeio: (meio) => h.atualizar({ meio }), aoProcesso: (processo) => h.atualizar({ processo }) });
              break;
            } catch (e) {
              // 503 passageiro: o gateway ainda subindo, a conversa ocupada ou sem vaga para o claude. Espera e tenta de novo; o Parar
              // apertado na espera vale. O 503 `fixo` (sem chave, sem login, login expirado, chave recusada) não passa sozinho.
              if (e?.status === 503 && e.fixo !== true && i < tentativas && !p.cancelado) {
                await esperar(esperaTentativaMs);
                if (p.cancelado) return await parado(atual());
                continue;
              }
              throw e;
            }
          }
          turnos.apagarContinuar?.(t.conversa);
          return await gravar(t, comMeio(t, r));
        } catch (e) {
          if (p.cancelado || e?.status === 499 || e?.cancelado) return await parado(atual());
          log(`Painel: não retomei o turno da conversa ${t.conversa}: ${e?.message ?? e}`);
          // O motivo vai ao aviso quando é frase para o dono: todo 4xx, e o 5xx com frase de produto (`paraODono`).
          return await interrompido(atual(), e?.status && (e.status < 500 || e.paraODono === true) ? e.message : null);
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

// O `claude` que o painel morto deixou rodando, no desktop (sem systemd o filho não morre com o painel). Antes de matar,
// confere que o pid ainda é aquele claude: a linha de comando tem "claude" e o id da sessão (a conversa, em --resume ou
// --session-id). Pid reaproveitado por outro processo não passa. Espera ele sumir, para nunca rodar dois na mesma sessão.
// Devolve "sem-pid", "acabou", "outro", "matou" ou "nao-morreu". `nome`: o que procurar no lugar de "claude" (a checagem do card).
export async function matarClaudeOrfao({ pid, marca, nome = 'claude', plataforma = process.platform, linhaDe = linhaDoProcesso, matar = matarPorPid, esperar = (ms) => new Promise((ok) => setTimeout(ok, ms)), tentativas = 25 }) {
  if (!Number.isInteger(pid) || pid <= 0 || pid === process.pid || typeof marca !== "string" || !marca) return "sem-pid";
  const linha = await linhaDe(pid, plataforma);
  if (!linha) return "acabou";
  const l = linha.toLowerCase();
  if (!l.includes(nome) || !l.includes(marca.toLowerCase())) return "outro";
  matar(pid, plataforma);
  for (let i = 0; i < tentativas; i++) {
    const ainda = await linhaDe(pid, plataforma);
    if (!ainda || !ainda.toLowerCase().includes(marca.toLowerCase())) return "matou";
    await esperar(200);
  }
  return "nao-morreu";
}

// A linha de comando do pid, ou null se não há processo. Linux: /proc; macOS: ps; Windows: o CIM pelo PowerShell.
export function linhaDoProcesso(pid, plataforma = process.platform) {
  if (plataforma === "linux") {
    try { return readFileSync(`/proc/${pid}/cmdline`, "utf8").replaceAll("\0", " ").trim() || null; } catch { return null; }
  }
  const [cmd, args] = plataforma === "win32"
    ? ["powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", `(Get-CimInstance Win32_Process -Filter 'ProcessId=${Number(pid)}').CommandLine`]]
    : ["ps", ["-p", String(Number(pid)), "-o", "command="]];
  return new Promise((ok) => execFile(cmd, args, { timeout: 15_000, windowsHide: true }, (erro, saida) => ok(erro ? null : String(saida).trim() || null)));
}

// O claude sem scope nasceu líder do próprio grupo no POSIX (execucao.mjs): o sinal vai ao grupo. Windows: a árvore pelo pid.
function matarPorPid(pid, plataforma = process.platform) {
  try {
    if (plataforma === "win32") execFile("taskkill", ["/pid", String(pid), "/T", "/F"], { windowsHide: true }, () => {});
    else { try { process.kill(-pid, "SIGKILL"); } catch { process.kill(pid, "SIGKILL"); } }
  } catch { /* já tinha acabado */ }
}
