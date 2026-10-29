// Plugin do gateway que aplica os tetos de config/tetos.json. Roda dentro do processo do
// OpenClaw, carregado por plugins.load.paths (ops/agente/config.mjs). Aqui só tem a ligação com
// os ganchos: a regra está em criarGuarda, de ops/operacao/consumo.mjs, e é testada lá.
//
//   before_agent_reply   antes de chamar o modelo: quem estourou o gasto do dia recebe a frase fixa
//   before_tool_call     antes de cada tool: passou do teto do turno, a chamada é recusada
//   before_prompt_build  põe RULES, WORKSPACE e SKILLS no prompt (ops/agente/contexto.mjs)
//
// O mesmo plugin também grava os passos do turno para o painel (ops/agente/passos.mjs) e barra ação
// com efeito até quem pediu aprovar (ops/aprovacao/aprovacao.mjs). Ficam aqui para não criar outro
// plugin na config. Na conversa pelo WhatsApp só o agente manda mensagem.
//
// O OpenClaw carrega este arquivo com require(), que não aceita módulo com await no topo
// (os de ops/ têm, no trecho de linha de comando). Por isso ops/operacao/consumo.mjs entra por
// import() e pelo caminho inteiro (medido em 10 out 2026).
import { execFile } from "node:child_process";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const RAIZ = resolve(process.env.BRAIN_WORKSPACE || resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", ".."));

const ESTADO = () => process.env.OPENCLAW_STATE_DIR || join(homedir(), `.openclaw-${process.env.BRAIN_PERFIL || "vanusa"}`);

// Mensagem fora de conversa (pergunta de rotina, "Não fiz" depois de 30 min) vai pelo CLI do mesmo
// perfil, por ops/agente/gateway.sh como o timer: no Windows o execFile não
// acha o openclaw.cmd sem shell ("spawn openclaw ENOENT", 24 out 2026). BRAIN_CONFIG_GERAR=0 não
// reescreve a config com o gateway de pé.
function enviarPeloCli({ chat, conta }, texto) {
  const perfil = (ESTADO().split(/[\\/]/).pop() || "").replace(/^\.openclaw-/, "") || "vanusa";
  const args = [join(RAIZ, "ops", "agente", "gateway.sh"), "message", "send", "--channel", "whatsapp", "--target", chat, "--message", texto, ...(conta ? ["--account", conta] : [])];
  const env = { ...process.env, BRAIN_PERFIL: perfil, BRAIN_CONFIG_GERAR: "0" };
  return new Promise((ok, falha) => execFile("bash", args, { cwd: RAIZ, env, timeout: 180_000 }, (e) => (e ? falha(e) : ok())));
}

export default {
  id: "brain-tetos",
  name: "Tetos do brain",
  description: "Teto de chamadas de tool por turno e de gasto por pessoa por dia.",
  register(api) {
    const ultimoRun = new Map();
    // OPENCLAW_STATE_DIR é a pasta do perfil que o próprio gateway está usando.
    const guarda = import(pathToFileURL(join(RAIZ, "ops", "operacao", "consumo.mjs")).href)
      .then((m) => m.criarGuarda({ raiz: RAIZ, estado: process.env.OPENCLAW_STATE_DIR || m.estadoDoOpenClaw() }));
    // Se a guarda não carregar, os ganchos deixam passar e o motivo fica no log do gateway.
    guarda.catch((erro) => api.logger?.error?.(`brain-tetos: tetos desligados, ops/operacao/consumo.mjs não carregou: ${erro?.message}`));
    const com = (fn) => async (evento, ctx) => {
      let g;
      try { g = await guarda; } catch { return undefined; }
      return fn(g, evento, ctx);
    };
    api.on("before_agent_reply", com((g, evento, ctx) => g.antesDaResposta({ agentId: ctx?.agentId, corpo: evento?.cleanedBody })));

    // RULES, WORKSPACE e SKILLS no prompt: o OpenClaw não injeta esses nomes (ops/agente/contexto.mjs).
    const contexto = import(pathToFileURL(join(RAIZ, "ops", "agente", "contexto.mjs")).href);
    contexto.catch((erro) => api.logger?.error?.(`brain-tetos: contexto extra desligado, ops/agente/contexto.mjs não carregou: ${erro?.message}`));
    api.on("before_prompt_build", async (ev, ctx) => {
      try {
        const texto = (await contexto).contextoExtra(ctx?.workspaceDir);
        return texto ? { appendSystemContext: texto } : undefined;
      } catch { return undefined; }
    });
    api.on("before_tool_call", com((g, evento, ctx) => g.antesDaTool({ agentId: ctx?.agentId, runId: ctx?.runId ?? evento?.runId, toolName: evento?.toolName })));
    api.on("agent_end", com((g, evento, ctx) => g.fimDoTurno({ runId: ctx?.runId ?? evento?.runId })));

    // Passos ao vivo para o painel. Observar nunca pode quebrar o turno.
    const passos = import(pathToFileURL(join(RAIZ, "ops", "agente", "passos.mjs")).href).then((m) => ({ m }));
    passos.catch((erro) => api.logger?.error?.(`brain-tetos: passos desligados, ops/agente/passos.mjs não carregou: ${erro?.message}`));
    const observa = (fn) => async (evento, ctx) => { try { const p = await passos; fn(p, evento ?? {}, ctx ?? {}); } catch { /* sem passos */ } return undefined; };
    const sessao = (ctx) => ctx.sessionId ?? ctx.sessionKey;
    const chave = (ctx) => ctx.sessionKey ?? sessao(ctx);
    const gravar = (p, ctx, e) => p.m.registrarPasso(ESTADO(), sessao(ctx), e);
    api.on("llm_input", observa((p, ev, ctx) => {
      if (ctx.runId && ctx.runId === ultimoRun.get(sessao(ctx))) return; // uma volta do modelo por tool; o turno começa uma vez
      ultimoRun.set(sessao(ctx), ctx.runId);
      gravar(p, ctx, { tipo: "inicio", run: ctx.runId ?? null });
    }));
    api.on("before_tool_call", observa((p, ev, ctx) => gravar(p, ctx, p.m.eventoDeTool("inicio", ev))));
    // Nome do print/PDF do navegador sem pasta: devolve params que o OpenClaw junta aos da chamada.
    api.on("before_tool_call", async (ev) => { try { return (await passos).m.arquivoDoNavegador(ev ?? {}); } catch { return undefined; } });
    api.on("after_tool_call", observa((p, ev, ctx) => {
      gravar(p, ctx, p.m.eventoDeTool("fim", ev));
      const print = p.m.eventoDePrint(ev);
      if (print) gravar(p, ctx, print);
    }));
    api.on("llm_output", observa((p, ev, ctx) => {
      const texto = p.m.pensamentoDe(ev.lastAssistant);
      if (texto) gravar(p, ctx, { tipo: "pensamento", texto });
    }));

    // Aprovação antes de ação com efeito (regra em ops/aprovacao/aprovacao.mjs). A tool com efeito é barrada até
    // quem pediu aceitar no painel ou responder "sim" no WhatsApp; aí o agente refaz e ela passa uma vez.
    // Os pedidos moram no banco do brain (ops/comum/banco.mjs, que traz o `pg` do node_modules do repositório).
    // Rotina (ops/aprovacao/rotinas.mjs): o timer marca a sessão antes de rodar; aqui a lista aprovada decide.
    const modulo = (nome) => import(pathToFileURL(join(RAIZ, "ops", nome)).href);
    // Permissão por pessoa (regra em ops/aprovacao/permissoes.mjs): barra integração sem liberação, escrita sobre
    // liberação de leitura e liberação vencida, antes do pedido de "sim". Cada tool chamada entra no
    // registro de uso (ops/operacao/uso.mjs). O gancho de aprovação marca aqui a tool que ele barrou.
    const barrados = new Set();
    const marcarBarrado = (ctx, ev) => { const chave = ctx?.runId ? `${ctx.runId}:${ev?.toolName ?? ""}` : null; if (chave) barrados.add(chave); };
    const porteiro = Promise.all([modulo("aprovacao/permissoes.mjs"), modulo("pessoas/pessoa.mjs"), modulo("operacao/uso.mjs"), modulo("comum/banco.mjs")])
      .then(([perm, p, u, b]) => perm.criarPorteiro({ pessoas: () => p.lerPessoas(RAIZ), uso: u.usoNoBanco(b.bancoPreguicoso({ raiz: RAIZ })), barrados }));
    porteiro.catch((erro) => api.logger?.error?.(`brain-tetos: permissões desligadas, ops/aprovacao/permissoes.mjs não carregou (integração fica barrada): ${erro?.message}`));
    api.on("before_tool_call", async (ev = {}, ctx = {}) => {
      let p;
      try { p = await porteiro; } catch {
        const nome = String(ev.toolName ?? "");
        return /__/.test(nome) && !/^(brain|timesheet)(_[a-z0-9-]+)?__/i.test(nome) ? { block: true, blockReason: "Não consegui conferir as permissões desta pessoa, então a ação não foi feita." } : undefined;
      }
      return p.antes({ agente: ctx.agentId, toolName: ev.toolName, params: ev.params });
    });
    api.on("after_tool_call", async (ev = {}, ctx = {}) => {
      try { await (await porteiro).depois({ agente: ctx.agentId, toolName: ev.toolName, params: ev.params, error: ev.error, runId: ctx.runId }); } catch { /* registro de uso é melhor esforço */ }
      return undefined;
    });

    const aprovacao = Promise.all([modulo("aprovacao/aprovacao.mjs"), modulo("comum/banco.mjs"), modulo("aprovacao/rotinas.mjs"), modulo("aprovacao/crons.mjs"), modulo("pessoas/pessoa.mjs"), modulo("operacao/push.mjs"), modulo("empresa/sinais.mjs"), modulo("empresa/aprendizado.mjs"), modulo("empresa/brain.mjs"), modulo("skills/scripts-execucao.mjs")])
      .then(([a, b, r, c, p, push, s, ap, br, se]) => {
        const abrir = b.bancoPreguicoso({ raiz: RAIZ });
        return { ...a, rotinas: r, lerCrons: c.lerCrons, lerPessoas: p.lerPessoas, registro: a.registroNoBanco(abrir), vinculos: r.vinculosNoBanco(abrir), push: push.criarPush({ raiz: RAIZ, abrirBanco: abrir }), sinais: s.sinaisNoBanco(abrir), aprendizado: ap, brain: br, scripts: se };
      });
    // Pedido novo também vai por push para quem está sem o painel aberto (ops/operacao/push.mjs). Falhar aqui não muda a decisão.
    const avisarPorPush = (a, pessoa, pedido) => a.push.avisar(pessoa, { titulo: "Precisa da sua aprovação", corpo: `${pedido.titulo}${pedido.onde ? ` · ${pedido.onde}` : ""}`, url: pedido.sessao ? `/conversa?abrir=${encodeURIComponent(pedido.sessao)}` : "/conversa", tag: `aprov-${pedido.id}` })
      .catch((e) => api.logger?.warn?.(`brain-tetos: push do pedido falhou: ${e?.message}`));
    aprovacao.catch((erro) => api.logger?.error?.(`brain-tetos: aprovação desligada, ops/aprovacao/aprovacao.mjs ou ops/comum/banco.mjs não carregou (ação com efeito fica barrada): ${erro?.message}`));
    // No gancho de tool o OpenClaw não manda `channel`: o canal vem em `requester.channel`, e `channelId` chega
    // com o número de quem fala (teste vivo de 24 out 2026), por isso ele fica por último.
    // A chave da sessão ("agent:<pessoa>:whatsapp:direct:+55…") sempre chega e traz canal e número.
    const daChave = (ctx) => String(ctx.sessionKey ?? "").match(/^agent:[^:]+:([^:]+):direct:(.+)$/);
    const canalDe = (ctx) => ctx.channel ?? ctx.messageProvider ?? ctx.requester?.channel ?? ctx.turnSourceChannel ?? daChave(ctx)?.[1] ?? ctx.channelId ?? null;
    const semPessoa = (ctx) => !!ctx.jobId || /^(cron|heartbeat)$/.test(String(ctx.trigger ?? ""));
    // Anota a forma do número que o WhatsApp usou (ops/whatsapp/whatsapp.mjs); o envio da rotina usa essa.
    const formas = Promise.all([modulo("whatsapp/whatsapp.mjs"), modulo("pessoas/pessoa.mjs")]);
    formas.catch((erro) => api.logger?.error?.(`brain-tetos: anotação de número desligada: ${erro?.message}`));
    api.on("llm_input", async (ev = {}, ctx = {}) => {
      try {
        if (canalDe(ctx) !== "whatsapp") return undefined;
        const [n, p] = await formas;
        n.anotarNumero(ESTADO(), p.lerPessoas(RAIZ), ctx.senderId ?? ctx.requester?.senderId);
      } catch { /* sem anotação, o envio usa o número do cadastro */ }
      return undefined;
    });
    // Na conversa pelo WhatsApp só o agente manda mensagem: a pergunta de aprovação troca o texto da resposta
    // final dele (ops/aprovacao/troca.mjs, uma lista por processo). Sem troca, sai o texto do agente como veio.
    // A troca vai no reply_payload_sending: o message_sending não roda na resposta do agente (teste de 24 out).
    const troca = modulo("aprovacao/troca.mjs").then((m) => m.troca);
    troca.catch((erro) => api.logger?.error?.(`brain-tetos: troca da pergunta desligada, ops/aprovacao/troca.mjs não carregou: ${erro?.message}`));
    api.on("reply_payload_sending", async (ev = {}, ctx = {}) => {
      try {
        const texto = (await troca).tirar({ sessao: ev.sessionKey ?? ctx.sessionKey, numeros: [ctx.conversationId, ctx.senderId], kind: ev.kind });
        return texto ? { payload: { ...ev.payload, text: texto } } : undefined;
      } catch { return undefined; }
    });
    const paraEnvio = async (numero) => { try { return (await formas)[0].numeroParaEnvio(ESTADO(), numero); } catch { return numero; } };
    api.on("before_tool_call", async (ev = {}, ctx = {}) => {
      let a;
      try { a = await aprovacao; } catch {
        // Sem a regra, falha fechada para o que pode ter efeito: navegador e MCP de fora.
        const nome = String(ev.toolName ?? "");
        if (/^playwright__/.test(nome) || (/__/.test(nome) && !/^brain(_[a-z0-9-]+)?__/i.test(nome))) {
          marcarBarrado(ctx, ev);
          return { block: true, blockReason: "Não consegui conferir a aprovação desta ação, então ela não foi feita." };
        }
        return undefined;
      }
      try {
        // brain__rodar com script de nível 3 ainda não liberado pede "sim"; níveis 1 e 2 passam.
        const simRodar = a.ehRodar(ev.toolName) ? a.scripts.simDoScript(RAIZ, ev.params?.skill, ev.params?.acao, ev.params?.entrada) : null;
        if (!simRodar && !a.precisaDeSim(ev.toolName, ev.params)) return undefined;
        const vinculo = await a.vinculos.daSessao(sessao(ctx));
        if (vinculo) return await naRotina(a, vinculo, ev, ctx);
        if (semPessoa(ctx)) { marcarBarrado(ctx, ev); return { block: true, blockReason: "Rotina automática não faz ação com efeito (enviar, clicar em confirmar, criar, apagar): não há quem aprove. Registre o que faria e pare." }; }
        const canal = canalDe(ctx);
        const destino = canal === "whatsapp" ? { chat: ctx.chatId ?? ctx.senderId ?? ctx.requester?.senderId ?? daChave(ctx)?.[2], conta: ctx.accountId ?? ctx.requester?.accountId } : null;
        const r = await a.conferir(a.registro, { agente: ctx.agentId, chave: chave(ctx), sessao: sessao(ctx), toolName: ev.toolName, params: ev.params, canal, destino, sim: simRodar });
        if (r.passa) { if (simRodar && r.id) a.scripts.contarScript(RAIZ, ev.params.skill, ev.params.acao); return undefined; }
        // O cartão do painel vem junto dos passos do turno; a cada novo bloqueio ele aparece de novo.
        try { const p = await passos; gravar(p, ctx, { tipo: "aprovacao", ...a.publica(r.aprovacao) }); } catch { /* sem passos: o pedido segue no registro */ }
        if (r.nova) avisarPorPush(a, ctx.agentId, r.aprovacao);
        // Pedido novo ou ainda aberto: a mensagem do agente vira a pergunta nos dois casos.
        if (destino?.chat) try { (await troca).guardar(chave(ctx), destino.chat, a.perguntaDoWhatsApp(r.aprovacao)); } catch { /* sem troca: sai o texto do agente */ }
        if (r.nova && destino?.chat) {
          const id = r.aprovacao.id;
          setTimeout(async () => {
            try { if ((await a.lerAprovacao(a.registro, id))?.estado !== "pendente") return; } catch { return; }
            enviarPeloCli(destino, `Não fiz: ${r.aprovacao.titulo}. Não houve resposta em 30 min.`).catch(() => {});
          }, a.VALIDADE_MS + 1000).unref?.();
        }
        marcarBarrado(ctx, ev);
        return { block: true, blockReason: a.motivoDoBloqueio(r) };
      } catch (erro) {
        api.logger?.error?.(`brain-tetos: aprovação falhou: ${erro?.message}${erro?.cause ? ` (causa: ${erro.cause.code ?? ""} ${String(erro.cause.message ?? erro.cause).slice(0, 200)})` : ""}`);
        marcarBarrado(ctx, ev);
        return { block: true, blockReason: "Não consegui registrar o pedido de aprovação, então a ação não foi feita." };
      }
    });
    // Ação com efeito numa rotina. Na lista aprovada passa; fora dela é pulada sem abrir pedido (o timer
    // pergunta no fim se a pessoa quer liberar); arriscada nas primeiras execuções pede o "sim" da pessoa
    // dona da rotina, pelo WhatsApp e pelo sino, e o timer retoma a rotina depois do "sim".
    async function naRotina(a, vinculo, ev, ctx) {
      const cron = a.lerCrons(RAIZ).find((c) => c.id === vinculo.cron);
      const d = cron ? a.rotinas.decidirNaRotina(cron, ev.toolName, ev.params) : "pular";
      if (d === "passa") return undefined;
      if (d === "pular") {
        await a.vinculos.pular(vinculo.sessao, ev.toolName);
        marcarBarrado(ctx, ev);
        return { block: true, blockReason: "Esta rotina não tem aprovação para esta ação. Pule esta ação e continue o resto da rotina. No fim, a pessoa dona da rotina recebe a pergunta se quer liberar." };
      }
      const numero = a.lerPessoas(RAIZ)[cron.pessoa]?.numero ?? null;
      const destino = numero ? { chat: await paraEnvio(numero) } : null;
      const r = await a.conferir(a.registro, { agente: ctx.agentId, chave: chave(ctx), sessao: sessao(ctx), toolName: ev.toolName, params: ev.params, canal: destino ? "whatsapp" : null, destino, cron: cron.id });
      if (r.passa) { a.rotinas.contarArriscada(RAIZ, cron.id, ev.toolName, ev.params); return undefined; }
      await a.vinculos.aguardar(vinculo.sessao, r.aprovacao.id);
      if (r.nova) avisarPorPush(a, cron.pessoa, r.aprovacao);
      if (r.nova && destino) enviarPeloCli(destino, a.perguntaDoWhatsApp(r.aprovacao)).catch((e) => api.logger?.warn?.(`brain-tetos: pergunta da rotina no WhatsApp falhou: ${e?.message}`));
      marcarBarrado(ctx, ev);
      return { block: true, blockReason: `Ação arriscada desta rotina espera o "sim" de @${cron.pessoa} (pedido ${r.aprovacao.id}). Pare aqui e diga em uma linha o que ia fazer; depois do "sim" a rotina continua.` };
    }
    // "sim"/"não" de quem pediu, no WhatsApp: decide o pedido mais recente desta conversa antes de o
    // modelo ler a mensagem. O modelo vê o "sim" e refaz a chamada; o "não", e pergunta o que mudar.
    // Sem pedido na conversa, vale para o pedido de rotina mais recente da pessoa (o primeiro "sim" vale).
    api.on("before_agent_reply", async (ev = {}, ctx = {}) => {
      try {
        if (canalDe(ctx) !== "whatsapp") return undefined;
        const a = await aprovacao, decisao = a.respostaDeTexto(ev.cleanedBody);
        if (!decisao) return await respostaDaColheita(a, ev, ctx);
        const alvo = await a.alvoDoSim(a.registro, ctx.agentId, chave(ctx));
        if (!alvo) return undefined;
        const d = await a.decidir(a.registro, { id: alvo.id, agente: ctx.agentId, decisao });
        if (d.aprovacao?.estado === "recusado") a.sinais.registrar({ pessoa: ctx.agentId, tipo: "recusa_sim", conversa: d.aprovacao.sessao ?? null, detalhe: { titulo: d.aprovacao.titulo, onde: d.aprovacao.onde, tool: d.aprovacao.tool, canal: "whatsapp" } }).catch(() => {});
        if (d.aprovacao?.estado === "aceito" && d.aprovacao.tipo === "liberar") a.rotinas.liberarAcao(RAIZ, d.aprovacao.cron, d.aprovacao.tool);
      } catch (erro) { api.logger?.warn?.(`brain-tetos: resposta de aprovação no WhatsApp não foi lida: ${erro?.message}`); }
      return undefined;
    });
    // "1, 3" do dono no WhatsApp: aprova as propostas desses números da última colheita entregue
    // (ops/empresa/aprendizado.mjs). Responde sozinho, sem o modelo; o commit sai na rodada seguinte do timer.
    async function respostaDaColheita(a, ev, ctx) {
      const numeros = a.aprendizado.numerosDaResposta(ev.cleanedBody);
      if (!numeros || a.lerPessoas(RAIZ)[ctx.agentId]?.dono !== true) return undefined;
      const alvos = a.aprendizado.propostasDosNumeros(RAIZ, numeros);
      if (!alvos) return undefined;
      const feitas = [], fora = [];
      for (const { n, id } of alvos) {
        if (!id) { fora.push(`${n} (não é proposta)`); continue; }
        try { await a.brain.aprovar(RAIZ, id, { por: ctx.agentId }); feitas.push(String(n)); }
        catch (e) { fora.push(`${n} (${e.message})`); }
      }
      const texto = [feitas.length ? `Aprovei: ${feitas.join(", ")}.` : "", fora.length ? `Não aprovei: ${fora.join("; ")}.` : ""].filter(Boolean).join(" ");
      return { handled: true, reply: { text: texto } };
    }
    api.on("agent_end", observa((p, ev, ctx) => {
      gravar(p, ctx, { tipo: "fim", ok: ev.success !== false });
      ultimoRun.delete(sessao(ctx));
    }));
  },
};
