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
// plugin na config. Na conversa pelo Telegram só o agente manda mensagem.
//
// O OpenClaw carrega este arquivo com require(), que não aceita módulo com await no topo
// (os de ops/ têm, no trecho de linha de comando). Por isso ops/operacao/consumo.mjs entra por
// import() e pelo caminho inteiro (medido em 10 out 2026).
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { pastaDoEstado } from "./estado.js";

// Código vem do motor (BRAIN_MOTOR, senão a pasta deste repo); dado vem do workspace (BRAIN_WORKSPACE, senão a mesma).
// Sem import de ops/ aqui: o OpenClaw carrega o plugin com require() (ver ops/operacao/consumo.test.mjs).
const MOTOR = resolve(process.env.BRAIN_MOTOR || fileURLToPath(new URL("../../..", import.meta.url)));
const WORKSPACE = resolve(process.env.BRAIN_WORKSPACE || MOTOR);

const ESTADO = () => pastaDoEstado(process.env, homedir());
// O mesmo nome do remendo (ops/agente/openclaw-remendo.mjs): um Set global de funções (runId, pedaço de texto cru).
const TEXTO_CRU = "brain.texto-cru";

export default {
  id: "brain-tetos",
  name: "Tetos do brain",
  description: "Teto de chamadas de tool por turno e de gasto por pessoa por dia.",
  register(api) {
    const ultimoRun = new Map();
    // O agentId do gateway é a entrada: a pessoa (a Revy dela) ou pessoa--agente. Regra de pessoa lê a pessoa; sessão fica com o id cru.
    // A entrada do gateway (`ana` ou `ana--financas`): é com ela que os pedidos de aprovação são gravados e decididos.
    const entradaDoCtx = (ctx) => ctx?.agentId;
    const pessoaDoCtx = (ag, ctx) => (typeof ctx?.agentId === "string" ? ag.pessoaDaEntrada(ctx.agentId) : ctx?.agentId);
    // OPENCLAW_STATE_DIR é a pasta do perfil que o próprio gateway está usando.
    const guarda = import(pathToFileURL(join(MOTOR, "ops", "operacao", "consumo.mjs")).href)
      .then((m) => m.criarGuarda({ raiz: WORKSPACE, estado: process.env.OPENCLAW_STATE_DIR || m.estadoDoOpenClaw() }));
    // Se a guarda não carregar, os ganchos deixam passar e o motivo fica no log do gateway.
    guarda.catch((erro) => api.logger?.error?.(`brain-tetos: tetos desligados, ops/operacao/consumo.mjs não carregou: ${erro?.message}`));
    const com = (fn) => async (evento, ctx) => {
      let g;
      try { g = await guarda; } catch { return undefined; }
      return fn(g, evento, ctx);
    };
    api.on("before_agent_reply", com(async (g, evento, ctx) => {
      const r = await g.antesDaResposta({ agentId: ctx?.agentId, corpo: evento?.cleanedBody });
      if (r?.handled) turnos?.teto(sessao(ctx ?? {}), ctx ?? {}, evento, r.reply?.text);
      return r;
    }));

    // RULES, WORKSPACE e SKILLS no prompt: o OpenClaw não injeta esses nomes (ops/agente/contexto.mjs).
    const contexto = import(pathToFileURL(join(MOTOR, "ops", "agente", "contexto.mjs")).href);
    contexto.catch((erro) => api.logger?.error?.(`brain-tetos: contexto extra desligado, ops/agente/contexto.mjs não carregou: ${erro?.message}`));
    // "Aprende com você": memória geral da pessoa (agente que não é a Revy) e, com a chave ligada, a instrução (ops/empresa/preferencias.mjs).
    const preferencias = import(pathToFileURL(join(MOTOR, "ops", "empresa", "preferencias.mjs")).href);
    preferencias.catch((erro) => api.logger?.error?.(`brain-tetos: preferências desligadas, ops/empresa/preferencias.mjs não carregou: ${erro?.message}`));
    // Em que idioma responder (ops/agente/idioma.mjs): vazio em português.
    const idiomas = import(pathToFileURL(join(MOTOR, "ops", "agente", "idioma.mjs")).href).catch(() => null);
    const idiomaDe = async (ctx) => { try { return (await idiomas).idiomaDaPessoa(WORKSPACE, pessoaDoCtx(await modulo("agente/agentes.mjs"), ctx)); } catch { return "pt"; } };
    const idiomaDoTurno = async (ctx) => { try { return (await idiomas).regraDeIdioma(WORKSPACE, pessoaDoCtx(await modulo("agente/agentes.mjs"), ctx)); } catch { return ""; } };
    const nomeDoTurno = async (ctx) => { try { return (await modulo("agente/nome-do-agente.mjs")).notaDoNome(WORKSPACE, (await modulo("agente/agentes.mjs")).agenteDaEntrada(String(entradaDoCtx(ctx) ?? ""))); } catch { return ""; } };
    const preferenciasDoTurno = async (ctx) => { try { return (await preferencias).contextoDePreferencias(WORKSPACE, entradaDoCtx(ctx)); } catch { return ""; } };
    // No WhatsApp vai junto o pedido de narrar as etapas (ops/agente/progresso-zap.mjs, notaDaNarracao).
    const notaNarracao = import(pathToFileURL(join(MOTOR, "ops", "agente", "progresso-zap.mjs")).href).then((m) => m.notaDaNarracao).catch(() => () => "");
    const quedas = import(pathToFileURL(join(MOTOR, "ops", "conexoes", "quedas.mjs")).href).catch(() => null);
    const guia = import(pathToFileURL(join(MOTOR, "ops", "agente", "guia-tools.mjs")).href).catch(() => null);
    // Por último, para o resto do prompt continuar em cache. Qualquer falha aqui: sem aviso.
    const avisoDeQuedaDoTurno = async (ctx) => {
      try {
        const q = await quedas;
        if (!q) return "";
        return (await contexto).avisoDeQueda(q.integracoesFora(WORKSPACE), (await contexto).permissoesDoPerfil(ESTADO(), entradaDoCtx(ctx)).allow);
      } catch { return ""; }
    };
    // Guardar como skill (ops/agente/oferta-skill.mjs): o cálculo ligado/delegada/rotina/pessoa fica num lugar só, para o
    // prompt e o "sim" não divergirem. Devolve { canal, pessoa } ou null. A consulta de rotina vai ao banco, então só roda
    // depois dos filtros baratos (módulo, formato da chave, jobId/trigger, delegação). Se ela falhar: "oferecer" trata como
    // conversa (oferecer é inofensivo); "ligar" trata como rotina (nunca ligar o "sim" da skill numa rotina).
    const oferta = import(pathToFileURL(join(MOTOR, "ops", "agente", "oferta-skill.mjs")).href).catch(() => null);
    const contextoDaConversa = async (ctx, { emDuvida = "oferecer" } = {}) => {
      try {
        if (!(await cliente).moduloLigado("guardarSkill", WORKSPACE)) return null;
        const o = await oferta, dl = await delegacao;
        if (!o || !dl) return null;
        if (!o.conversaComPessoa(ctx)) return null;
        const delegada = dl.sessaoDelegada(WORKSPACE, String(ctx.agentId ?? ""), sessao(ctx));
        let rotina;
        try { rotina = !!(await (await aprovacao).vinculos.daSessao(sessao(ctx))); } catch { rotina = emDuvida === "ligar"; }
        const canal = o.conversaComPessoa(ctx, { delegada, rotina });
        if (!canal) return null;
        const pessoa = pessoaDoCtx(await modulo("agente/agentes.mjs"), ctx);
        // Reflexão, promoção e perfis de teste de skill (skills-*) não são pessoa: sem pessoa cadastrada, sem oferta.
        if (pessoa === (await modulo("pessoas/pessoa-base.mjs")).PERFIL_REFLEXAO) return null;
        if (!Object.hasOwn((await modulo("pessoas/pessoa.mjs")).lerPessoas(WORKSPACE), String(pessoa))) return null;
        return { canal, pessoa };
      } catch { return null; }
    };
    const regraDoTurno = async (ctx, ev) => {
      // Cron, reflexão e promoção levam o PREAMBULO ("Não faça perguntas nem ofertas"): mesmo sem banco, ficam fora.
      if (String(ev?.prompt ?? "").startsWith((await modulo("aprovacao/crons.mjs")).PREAMBULO)) return "";
      const c = await contextoDaConversa(ctx);
      return c ? (await oferta).regraDaOferta(c.pessoa, await idiomaDe(ctx)) : "";
    };
    // Quem usa cada skill (Ajustes): a linha some do prompt e a leitura é barrada para o agente que não a tem.
    const semSkills = async (ctx) => { try { return (await modulo("skills/quem-usa.mjs")).skillsForaDoAgente(WORKSPACE, (await modulo("agente/agentes.mjs")).agenteDaEntrada(String(entradaDoCtx(ctx) ?? ""))); } catch { return []; } };
    api.on("before_tool_call", async (ev = {}, ctx = {}) => {
      try { return (await modulo("skills/quem-usa.mjs")).barrarSkill(WORKSPACE, (await modulo("agente/agentes.mjs")).agenteDaEntrada(String(ctx.agentId ?? "")), ev.toolName, ev.params); } catch {
        // Sem conseguir conferir, não abre arquivo de skill.
        return /skills[\\/]/i.test(String(ev.params?.caminho ?? ev.params?.path ?? ev.params?.file_path ?? "")) ? { block: true, blockReason: "Não consegui conferir quem usa esta skill, então não abri." } : undefined;
      }
    });
    api.on("before_prompt_build", async (ev, ctx) => {
      try {
        const doZap = /^agent:[^:]+:whatsapp:/.test(String(ctx?.sessionKey ?? "")) && !ctx?.jobId;
        const texto = [(await contexto).contextoExtra(ctx?.workspaceDir, { semSkills: await semSkills(ctx) }), await nomeDoTurno(ctx), await regraDoTurno(ctx, ev), (await guia)?.guiaDoPerfil({ estado: ESTADO(), raiz: WORKSPACE, entrada: entradaDoCtx(ctx), chave: ctx?.sessionKey }) ?? "", doZap ? (await notaNarracao)(await idiomaDe(ctx)) : "", await preferenciasDoTurno(ctx), await idiomaDoTurno(ctx), await avisoDeQuedaDoTurno(ctx)].filter(Boolean).join("\n\n");
        return texto ? { appendSystemContext: texto } : undefined;
      } catch { return undefined; }
    });
    api.on("before_tool_call", com((g, evento, ctx) => g.antesDaTool({ agentId: ctx?.agentId, runId: ctx?.runId ?? evento?.runId, toolName: evento?.toolName })));
    api.on("agent_end", com((g, evento, ctx) => g.fimDoTurno({ runId: ctx?.runId ?? evento?.runId })));

    // Passos ao vivo para o painel. Observar nunca pode quebrar o turno.
    const passos = import(pathToFileURL(join(MOTOR, "ops", "agente", "passos.mjs")).href).then((m) => ({ m }));
    passos.catch((erro) => api.logger?.error?.(`brain-tetos: passos desligados, ops/agente/passos.mjs não carregou: ${erro?.message}`));
    // Para o rótulo "Perguntei ao <nome>": a delegação resolve o agente como a tool resolve (nome do registro, ou recusa).
    const moduloDelegacao = import(pathToFileURL(join(MOTOR, "ops", "agente", "delegacao.mjs")).href).catch(() => null);
    // `quem`: o agente desta entrada (a Revy em `ana`, o agente em `ana--x`), que não pergunta a si mesmo.
    const opcoesDoPasso = async (ev, ctx, modelo) => {
      const d = await moduloDelegacao, pessoa = /^brain_([a-z0-9-]+)__perguntar_ao_agente$/.exec(String(ev?.toolName ?? ""))?.[1];
      const ent = String(ctx?.agentId ?? ""), quem = ent.includes("--") ? ent.slice(ent.indexOf("--") + 2) : "revy";
      return { modelo, ...(d && pessoa && { alvoDe: (pedido) => d.alvoDaDelegacao(WORKSPACE, pessoa, pedido, { quem }) }) };
    };
    const observa = (fn) => async (evento, ctx) => { try { const p = await passos; fn(p, evento ?? {}, ctx ?? {}); } catch { /* sem passos */ } return undefined; };
    // A sessão do turno, para passos, texto ao vivo, aprovações e o resto deste plugin: o id da sessão do gateway. Na chave do
    // painel (`agent:<entrada>:explicit:<conversa>`) vale a conversa quando a sessão tem outro id: a voz (talk.client.create)
    // cria a sessão da chave com id próprio, e o que ela faz tem de cair na conversa. O CLI (--session-id), a delegação, a
    // rotina e o turno digitado usam o próprio id na chave, então nada muda para eles; Telegram e WhatsApp não têm essa chave.
    const sessao = (ctx) => {
      const id = ctx.sessionId, conversa = /^agent:[^:]+:explicit:([^:]+)$/i.exec(String(ctx.sessionKey ?? ""))?.[1];
      return conversa && (!id || String(id).toLowerCase() !== conversa.toLowerCase()) ? conversa : (id ?? ctx.sessionKey);
    };
    const chave = (ctx) => ctx.sessionKey ?? sessao(ctx);
    // `agora`: a hora que o evento já usou (o `desde` do fim do passo); sem ela, o `t` do arquivo lê o relógio de novo.
    const gravar = (p, ctx, e, agora) => { turnos?.passo(sessao(ctx), e, agora); return p.m.registrarPasso(ESTADO(), sessao(ctx), e, agora === undefined ? {} : { agora }); };
    // Uma linha por resposta para a tela Monitor (ops/observabilidade/turnos-do-gateway.mjs). Nenhum gancho espera por ela, e
    // nada dela lança: sem o módulo ou sem o banco, só não há linha.
    let turnos = null;
    import(pathToFileURL(join(MOTOR, "ops", "observabilidade", "turnos-do-gateway.mjs")).href)
      .then((m) => { turnos = m.criarTurnosDoGateway({ raiz: WORKSPACE, vinculoDaSessao: async (sess) => (await aprovacao).vinculos.daSessao(sess) }); })
      .catch((erro) => api.logger?.warn?.(`brain-tetos: registro de respostas desligado, ops/observabilidade/turnos-do-gateway.mjs não carregou: ${erro?.message}`));
    // Só a hora da mensagem: é ela que diz se foi a pessoa que cortou o turno em curso no Telegram ou no WhatsApp.
    api.on("message_received", (_ev, ctx) => { turnos?.chegou(ctx?.sessionKey); });
    const medidores = new Map(); // sessão -> medidor do turno (ops/agente/passos.mjs, criarMedidor)
    // Chamadas barradas esperando o "sim" (ops/agente/passos.mjs, criarEsperas): o fim delas não é falha.
    let esperas = null;
    const esperasDe = (p) => (esperas ??= p.m.criarEsperas());
    // Texto ao vivo: os eventos `assistant` do gateway trazem o runId, não a sessão; os ganchos trazem os dois (sessaoDoRun).
    // `ditos`: o texto entre passos já gravado no turno, para o do before_tool_call e o do llm_output não saírem duas vezes.
    let parciais = null;
    const sessaoDoRun = new Map(), ditos = new Map();
    const chaveDoDito = (t) => String(t ?? "").replace(/\s+/g, " ").trim();
    const gravarDito = (p, ctx, texto) => {
      const sess = sessao(ctx), k = chaveDoDito(texto);
      if (!k || ditos.get(sess)?.has(k)) return;
      if (!ditos.has(sess)) ditos.set(sess, new Set());
      ditos.get(sess).add(k);
      gravar(p, ctx, { tipo: "texto", texto });
    };
    passos.then((p) => { parciais = p.m.criarParciais?.({ gravar: (sess, e) => { turnos?.passo(sess, e); p.m.registrarPasso(ESTADO(), sess, e); } }) ?? null; }, () => {});
    // `thinking` (o raciocínio, acumulado em `data.text`) chega aos poucos em todo modelo que pensa. `assistant` só chega aos
    // poucos em modelo que não pensa: no openai-completions (DeepSeek, Ember) o OpenClaw 2026.9.6 segura o texto que vem depois
    // do raciocínio até o fim da mensagem. Esse texto chega pelos remendos de ops/agente/openclaw-remendo.mjs: o stream do
    // modelo chama as funções de TEXTO_CRU com o runId e cada pedaço cru, que só vale na chamada em que o modelo pensou (nas
    // outras o `assistant` já chega aos poucos, limpo). `crus`: runId -> { texto, pensou } da chamada ao modelo em curso.
    const crus = new Map();
    const sessaoDoEvento = (ev) => sessaoDoRun.get(ev.runId) ?? (typeof ev.sessionId === "string" && ev.sessionId ? sessao(ev) : null);
    const ouvirEventos = api.runtime?.events?.onAgentEvent;
    if (typeof ouvirEventos === "function") {
      try {
        ouvirEventos((ev) => {
          try {
            if (ev?.stream === "lifecycle") return turnos?.ciclo(ev);
            if (!parciais || (ev?.stream !== "assistant" && ev?.stream !== "thinking")) return;
            const sess = sessaoDoEvento(ev);
            if (!sess) return;
            if (ev.stream === "assistant") return parciais.escreveu(sess, ev.data?.text);
            const cru = crus.get(ev.runId);
            if (cru) cru.pensou = true;
            parciais.pensou(sess, ev.data?.text);
          } catch { /* o texto ao vivo nunca derruba o turno */ }
        });
      } catch (erro) { api.logger?.warn?.(`brain-tetos: sem texto ao vivo no painel: ${erro?.message}`); }
    }
    let textoCruVisivel = (t) => t;
    passos.then((p) => { if (p.m.textoCruVisivel) textoCruVisivel = p.m.textoCruVisivel; }, () => {});
    (globalThis[Symbol.for(TEXTO_CRU)] ??= new Set()).add((runId, pedaco) => {
      try {
        const cru = crus.get(runId), sess = sessaoDoRun.get(runId);
        if (!cru || !sess || !parciais || typeof pedaco !== "string") return;
        cru.texto += pedaco;
        if (cru.pensou) parciais.escreveu(sess, textoCruVisivel(cru.texto));
      } catch { /* idem */ }
    });
    const esquecerRuns = (sess) => { for (const [run, s] of sessaoDoRun) if (s === sess) { sessaoDoRun.delete(run); crus.delete(run); } };
    // Fim do turno: fecha a chamada que ficou aberta, grava o resumo e o `fim`. No OpenClaw 2026.9.6 o agent_end vem ANTES
    // do llm_output da mesma tentativa (attempt.ts dispara o agent_end; o llm_output sai depois, na finalização), e os dois
    // sem espera. Por isso o agent_end só marca o fim: quem fecha é o llm_output que ainda vem, ou, se ele não vier
    // (tentativa com erro não roda o llm_output), o relógio, com o usage da última resposta que o agent_end trouxe.
    const ESPERA_DO_LLM_OUTPUT = 1500;
    const fecharTurno = (p, ctx, sess) => {
      const medidor = medidores.get(sess);
      if (!medidor?.acabou) return;
      clearTimeout(medidor.relogio);
      medidores.delete(sess);
      if (medidor.aberta()) { const e = medidor.modeloFim(p.m.ultimaResposta(medidor.acabou.mensagens)); if (e) gravar(p, ctx, e); }
      gravar(p, ctx, medidor.resumo());
      parciais?.encerrar(sess);
      gravar(p, ctx, { tipo: "fim", ok: medidor.acabou.ok });
      turnos?.fechar(sess);
      ultimoRun.delete(sess); ditos.delete(sess); esquecerRuns(sess);
    };
    api.on("llm_input", observa((p, ev, ctx) => {
      if (medidores.get(sessao(ctx))?.acabou) fecharTurno(p, ctx, sessao(ctx)); // o turno anterior não pode ficar sem fim
      if (ctx.runId) { sessaoDoRun.set(ctx.runId, sessao(ctx)); crus.set(ctx.runId, { texto: "", pensou: false }); }
      parciais?.abrir(sessao(ctx)); // cada volta do modelo escreve do zero
      if (ctx.runId && ctx.runId === ultimoRun.get(sessao(ctx))) return; // uma volta do modelo por tool; o turno começa uma vez
      ultimoRun.set(sessao(ctx), ctx.runId);
      ditos.delete(sessao(ctx));
      const quando = Date.now(); // a mesma hora nos passos e na linha da resposta: a tela acha uns pela outra
      gravar(p, ctx, { tipo: "inicio", run: ctx.runId ?? null }, quando);
      turnos?.abrir(sessao(ctx), ctx, ev, quando);
      medidores.set(sessao(ctx), p.m.criarMedidor());
    }));
    // Trace do painel: cada volta do modelo (llm_input até llm_output) vira um evento `modelo` com o tempo e os tokens dela.
    api.on("llm_input", observa((p, ev, ctx) => { const m = medidores.get(sessao(ctx)); if (m) gravar(p, ctx, m.modeloInicio()); }));
    api.on("llm_output", observa((p, ev, ctx) => {
      const m = medidores.get(sessao(ctx)), e = m?.modeloFim(ev.lastAssistant, ev.usage);
      if (e) gravar(p, ctx, e);
      turnos?.saida(sessao(ctx), ev);
      // Pensamento e texto entre passos antes do `fim`: o chat para de ler no `fim` (na VPS o agent_end já chegou).
      const texto = p.m.pensamentoDe(ev.lastAssistant);
      if (texto) gravar(p, ctx, { tipo: "pensamento", texto });
      // Texto antes de uma tool é "texto entre passos"; a resposta final (sem tool) o runner entrega.
      if (p.m.chamouTool(ev.lastAssistant)) { const falado = p.m.textoDe(ev.lastAssistant); if (falado) gravarDito(p, ctx, falado); }
      if (m?.acabou) fecharTurno(p, ctx, sessao(ctx));
    }));
    // O ctx do before_tool_call não traz o modelo; o do before_agent_reply traz (sonda do card 4). Vai no passo do ajudante.
    const modeloDaSessao = new Map();
    api.on("before_agent_reply", observa((p, ev, ctx) => { if (ctx.modelId) modeloDaSessao.set(sessao(ctx), ctx.modelId); }));
    // O texto que o modelo escreveu antes da tool vira "texto entre passos" antes do passo (o parcial dele sai da tela).
    api.on("before_tool_call", async (ev, ctx) => {
      try {
        const p = await passos, c = ctx ?? {};
        if (c.runId) sessaoDoRun.set(c.runId, sessao(c));
        // A chamada ao modelo acabou na tool: o texto cru da próxima começa do zero (o llm_input não vem a cada chamada).
        const cru = crus.get(c.runId);
        if (cru) { cru.texto = ""; cru.pensou = false; }
        const falado = parciais?.fechar(sessao(c));
        if (falado) gravarDito(p, c, falado);
        esperasDe(p).comecou(c.runId, ev?.toolName);
        gravar(p, c, p.m.eventoDeTool("inicio", ev ?? {}, await opcoesDoPasso(ev, ctx, modeloDaSessao.get(sessao(c)))));
      } catch { /* sem passos */ }
      return undefined;
    });
    // Nome do print/PDF do navegador sem pasta: devolve params que o OpenClaw junta aos da chamada.
    api.on("before_tool_call", async (ev) => { try { return (await passos).m.arquivoDoNavegador(ev ?? {}); } catch { return undefined; } });
    // Toda tool do brain leva o selo de quem chamou (ops/agente/quem-chama.mjs): é ele que decide que projetos ela mostra. O OpenClaw
    // fica com os params do último gancho, inteiros, então todo gancho daqui que devolve params de tool do brain passa por comSelo.
    // Sem conseguir selar a chamada segue sem selo, e o MCP fecha o que depende dele.
    const comSelo = (gancho) => async (ev, ctx) => {
      const r = await gancho(ev, ctx);
      if (!r?.params) return r;
      try {
        const q = await modulo("agente/quem-chama.mjs"), tool = q.toolDoBrain(ev?.toolName);
        return tool ? { ...r, params: q.selar(WORKSPACE, r.params, { entrada: ctx?.agentId, sessao: sessao(ctx ?? {}), tool }) } : r;
      } catch (erro) { api.logger?.warn?.(`brain-tetos: tool do brain sem selo de quem chamou: ${erro?.message}`); return r; }
    };
    api.on("before_tool_call", comSelo(async (ev) => (/^brain(_[a-z0-9-]+)?__/.test(String(ev?.toolName ?? "")) ? { params: ev.params ?? {} } : undefined)));
    // perguntar_ao_agente: a chave, a sessão e o turno reais entram nos params, por cima do que o modelo mandar (a tool só
    // entrega a agente da própria pessoa e lê a corrente dos arquivos). Params devolvidos juntam aos da chamada; os outros
    // ganchos devolvem só block ou undefined. Sem o gancho a tool é barrada: a chave nunca fica a do modelo.
    api.on("before_tool_call", comSelo(async (ev, ctx) => {
      try { return (await modulo("agente/delegacao.mjs")).paramsComChave(ev ?? {}, ctx ?? {}); } catch {
        return /^brain_[a-z0-9-]+__perguntar_ao_agente$/.test(String(ev?.toolName ?? "")) ? { block: true, blockReason: "Não consegui identificar esta conversa, então não passei o pedido." } : undefined;
      }
    }));
    // tarefa_*: a conversa vem do contexto, nunca do modelo; o painel confere nela a fala do dono. Sem o gancho a tool é barrada.
    api.on("before_tool_call", comSelo(async (ev, ctx) => {
      if (!/^brain_[a-z0-9-]+__tarefa_/.test(String(ev?.toolName ?? ""))) return undefined;
      try { return (await modulo("esteira/tarefas-tools.mjs")).paramsDaTarefa(ev, ctx ?? {}) ?? { block: true, blockReason: "Ferramenta desconhecida." }; } catch {
        return { block: true, blockReason: "Não consegui identificar esta conversa, então não mexi na tarefa." };
      }
    }));
    // aprender: a entrada (de que agente é a anotação) vem do contexto, nunca do modelo. Sem o gancho a tool é barrada, não adivinhada.
    api.on("before_tool_call", comSelo(async (ev, ctx) => {
      try { return (await modulo("empresa/preferencias.mjs")).paramsComEntrada(ev ?? {}, ctx ?? {}); } catch {
        return /^brain_[a-z0-9-]+__aprender$/.test(String(ev?.toolName ?? "")) ? { block: true, blockReason: "Não consegui identificar o agente desta conversa, então não anotei." } : undefined;
      }
    }));
    // propor_cron: o agente em que a rotina roda (a entrada) vem do contexto, nunca do modelo. Sem o gancho a tool é barrada.
    api.on("before_tool_call", comSelo(async (ev, ctx) => {
      try { return (await modulo("rotinas/dono-da-rotina.mjs")).paramsComEntradaDaRotina(ev ?? {}, ctx ?? {}); } catch {
        return /^brain_[a-z0-9-]+__propor_cron$/.test(String(ev?.toolName ?? "")) ? { block: true, blockReason: "Não consegui identificar o agente desta conversa, então não criei a rotina." } : undefined;
      }
    }));
    // propor_skill: a conversa de onde a proposta nasceu vem do contexto, nunca do modelo. Fora de conversa com a pessoa
    // (módulo desligado, rotina, delegação, job, outro canal) vai `conversa: null`, porque params omitidos não apagam os do modelo.
    // Na dúvida sobre rotina o contexto não liga (emDuvida: "ligar" trata como rotina).
    // Quem escreve (a entrada) vai junto: o OpenClaw fica com os params do último gancho, inteiros, e os do gancho de cima se perdem.
    api.on("before_tool_call", comSelo(async (ev, ctx) => {
      // Mesmo nome que PROPOR_SKILL_RE de skill-na-conversa.mjs (propor_skill e recusou_skill). Fica aqui, antes do import,
      // para que um import quebrado nunca ponha nulos nos params das outras tools.
      if (!/^brain_[a-z0-9-]+__(?:propor_skill|recusou_skill)$/.test(String(ev?.toolName ?? ""))) return undefined;
      try {
        const sk = await modulo("empresa/skill-na-conversa.mjs");
        const c = await contextoDaConversa(ctx ?? {}, { emDuvida: "ligar" });
        const params = (await modulo("rotinas/dono-da-rotina.mjs")).paramsComEntradaDaRotina(ev, ctx ?? {})?.params ?? ev.params;
        return sk.paramsComConversa({ ...ev, params }, ctx ?? {}, { ligado: !!c, delegada: false, rotina: false });
      } catch { return { params: { ...(ev?.params ?? {}), entrada: null, conversa: null, sessao: null } }; }
    }));
    // GitHub num pedido passado adiante: a conexão é de quem foi chamado, mas quem espera a resposta pode não ver todos os projetos
    // (semGithub, ops/conexoes/conexoes-da-entrada.mjs).
    api.on("before_tool_call", async (ev = {}, ctx = {}) => {
      if (!/^(composio[a-z0-9_-]*__github|github__)/i.test(String(ev?.toolName ?? ""))) return undefined;
      try {
        const m = await modulo("conexoes/conexoes-da-entrada.mjs"), entrada = String(ctx?.agentId ?? ""), esperando = (await modulo("agente/delegacao.mjs")).quemEspera(WORKSPACE, entrada, sessao(ctx ?? {}));
        return m.semGithub(WORKSPACE, esperando ? [...esperando, (await modulo("agente/agentes.mjs")).agenteDaEntrada(entrada)] : []) ? { block: true, blockReason: m.SEM_GITHUB } : undefined;
      } catch { return { block: true, blockReason: "Não consegui conferir quem pediu, então não usei o GitHub." }; }
    });
    api.on("after_tool_call", async (ev, ctx) => {
      try {
        const p = await passos, c = ctx ?? {};
        const opcoes = await opcoesDoPasso(ev, c, modeloDaSessao.get(sessao(c))), agora = Date.now();
        const sim = ev?.error ? esperasDe(p).doFim(c.runId, ev) : null;
        const fim = p.m.eventoDeTool("fim", ev ?? {}, { ...opcoes, agora, ...(sim && { sim }) });
        gravar(p, c, fim, agora);
        medidores.get(sessao(c))?.tool(fim.ok || Boolean(fim.sim)); // esperando o sim não é erro
        const print = p.m.eventoDePrint(ev ?? {});
        if (print) gravar(p, c, print);
      } catch { /* sem passos */ }
      return undefined;
    });

    // Aprovação antes de ação com efeito (regra em ops/aprovacao/aprovacao.mjs). A tool com efeito é barrada até
    // quem pediu aceitar no painel ou responder "sim" no Telegram; aí o agente refaz e ela passa uma vez.
    // Os pedidos moram no banco do brain (ops/comum/banco.mjs, que traz o `pg` do node_modules do repositório).
    // Rotina (ops/aprovacao/rotinas.mjs): o timer marca a sessão antes de rodar; aqui a lista aprovada decide.
    const modulo = (nome) => import(pathToFileURL(join(MOTOR, "ops", nome)).href);
    // Permissão por pessoa (regra em ops/aprovacao/permissoes.mjs): barra integração sem liberação, escrita sobre
    // liberação de leitura e liberação vencida, antes do pedido de "sim". Cada tool chamada entra no
    // registro de uso (ops/operacao/uso.mjs). O gancho de aprovação marca aqui a tool que ele barrou.
    const barrados = new Set();
    // Como a ação com efeito passou ("sozinho", "sempre", "aprovado") e de qual conta saiu, para o registro de uso. Mesma chave de barrados.
    const passadas = new Map();
    // A mesma conta de chaveDaChamada (permissoes.mjs): o gancho marca mesmo quando a regra não carrega.
    const daChamada = (ctx, ev) => (ev?.toolCallId ? `id:${ev.toolCallId}` : ctx?.runId ? `${ctx.runId}:${ev?.toolName ?? ""}` : null);
    const marcarPassada = (ctx, ev, r) => { const c = daChamada(ctx, ev), passou = r.modo ?? (r.id ? "aprovado" : null); if (!c || !passou) return; barrados.delete(c); if (passadas.size > 500) passadas.delete(passadas.keys().next().value); passadas.set(c, { passou, conta: r.conta?.apelido || r.conta?.id }); };
    const marcarBarrado = (ctx, ev) => { const c = daChamada(ctx, ev); if (c) barrados.add(c); turnos?.barrou(sessao(ctx ?? {}), ev?.toolCallId); };
    const porteiro = Promise.all([modulo("aprovacao/permissoes.mjs"), modulo("pessoas/pessoa.mjs"), modulo("operacao/uso.mjs"), modulo("comum/banco.mjs"), modulo("agente/agentes.mjs")])
      .then(([perm, p, u, b, ag]) => ({ ...perm.criarPorteiro({ pessoas: () => p.lerPessoas(WORKSPACE), uso: u.usoNoBanco(b.bancoPreguicoso({ raiz: WORKSPACE, motor: MOTOR })), barrados, passadas }), pessoaDe: (ctx) => pessoaDoCtx(ag, ctx), agenteDe: (ctx) => (typeof ctx?.agentId === "string" ? ag.agenteDaEntrada(ctx.agentId) : undefined) }));
    porteiro.catch((erro) => api.logger?.error?.(`brain-tetos: permissões desligadas, ops/aprovacao/permissoes.mjs não carregou (integração fica barrada): ${erro?.message}`));
    api.on("before_tool_call", async (ev = {}, ctx = {}) => {
      let p;
      try { p = await porteiro; } catch {
        const nome = String(ev.toolName ?? "");
        return /__/.test(nome) && !/^brain(_[a-z0-9-]+)?__/i.test(nome) ? { block: true, blockReason: "Não consegui conferir as permissões desta pessoa, então a ação não foi feita." } : undefined;
      }
      return p.antes({ agente: p.pessoaDe(ctx), toolName: ev.toolName, params: ev.params, doAgente: p.agenteDe(ctx) });
    });
    api.on("after_tool_call", async (ev = {}, ctx = {}) => {
      try { await (await porteiro).depois({ agente: (await porteiro).pessoaDe(ctx), toolName: ev.toolName, params: ev.params, error: ev.error, runId: ctx.runId, toolCallId: ev.toolCallId, doAgente: (await porteiro).agenteDe(ctx) }); } catch { /* registro de uso é melhor esforço */ }
      return undefined;
    });

    // Para o agente delegado: de onde veio a conversa da Revy (ops/agente/delegacao.mjs). Sem o módulo, o pedido segue como painel.
    const delegacao = modulo("agente/delegacao.mjs").catch(() => null);
    const aprovacao = Promise.all([modulo("aprovacao/aprovacao.mjs"), modulo("comum/banco.mjs"), modulo("aprovacao/rotinas.mjs"), modulo("aprovacao/crons.mjs"), modulo("pessoas/pessoa.mjs"), modulo("operacao/push.mjs"), modulo("empresa/sinais.mjs"), modulo("empresa/aprendizado.mjs"), modulo("empresa/brain.mjs"), modulo("skills/scripts-execucao.mjs"), modulo("agente/agentes.mjs"), modulo("agente/ajudantes.mjs"), modulo("aprovacao/autonomia.mjs"), modulo("aprovacao/autonomia-banco.mjs")])
      .then(([a, b, r, c, p, push, s, ap, br, se, ag, aj, au, aub]) => {
        const abrir = b.bancoPreguicoso({ raiz: WORKSPACE, motor: MOTOR });
        const bancoDaAutonomia = aub.naTabela(abrir);
        return { ...a, liberarSempre: (por, pedido) => aub.liberarSempre({ raiz: WORKSPACE, banco: bancoDaAutonomia, por, pedido, acao: au.nomeDaAcao(pedido.tool), frase: a.fraseDaTool(pedido.tool) }), autonomia: au.autonomiaDe({ raiz: WORKSPACE, banco: bancoDaAutonomia }), ajudantes: aj, rotinas: r, lerCrons: c.lerCrons, lerPessoas: p.lerPessoas, lerAgentes: ag.lerAgentes, registro: a.registroNoBanco(abrir), vinculos: r.vinculosNoBanco(abrir), push: push.criarPush({ raiz: WORKSPACE, abrirBanco: abrir }), sinais: s.sinaisNoBanco(abrir), aprendizado: ap, brain: br, scripts: se, pessoaDe: (ctx) => pessoaDoCtx(ag, ctx), entradaDe: entradaDoCtx };
      });
    // Pedido novo também vai por push para quem está sem o painel aberto (ops/operacao/push.mjs). Falhar aqui não muda a decisão.
    // Pedido de colaborador ou de um agente delegado: a conversa dele o dono não abre, então o aviso leva à Equipe (a página inicial), onde ele decide.
    const avisarPorPush = (a, pessoa, pedido) => a.push.avisar(pessoa, { ...a.avisoDoPedido(pedido), url: pedido.aprovador || pedido.conversa ? "/" : pedido.sessao ? `/conversa?abrir=${encodeURIComponent(pedido.sessao)}` : "/conversa", tag: `aprov-${pedido.id}` })
      .catch((e) => api.logger?.warn?.(`brain-tetos: push do pedido falhou: ${e?.message}`));
    aprovacao.catch((erro) => api.logger?.error?.(`brain-tetos: aprovação desligada, ops/aprovacao/aprovacao.mjs ou ops/comum/banco.mjs não carregou (ação com efeito fica barrada): ${erro?.message}`));
    // No gancho de tool o OpenClaw pode não mandar `channel`: o canal vem em `requester.channel`, e `channelId` pode
    // chegar com o id de quem fala, por isso ele fica por último.
    // A chave da sessão ("agent:<pessoa>:telegram:direct:<id>") sempre chega e traz canal e id do chat.
    const daChave = (ctx) => String(ctx.sessionKey ?? "").match(/^agent:[^:]+:([^:]+):direct:(.+)$/);
    const canalDe = (ctx) => ctx.channel ?? ctx.messageProvider ?? ctx.requester?.channel ?? ctx.turnSourceChannel ?? daChave(ctx)?.[1] ?? ctx.channelId ?? null;
    const semPessoa = (ctx) => !!ctx.jobId || /^(cron|heartbeat)$/.test(String(ctx.trigger ?? ""));
    // Propostas de card do Dev na conversa solta pelo Telegram, por conversa: { pedido, em }. Uma por processo, como as ofertas.
    const propostasDeCard = (globalThis[Symbol.for("brain.proposta-de-card")] ??= new Map());
    // O dono escreve ao bot do Desenvolvedor ou da Prospecção: a mensagem vai ao painel antes do modelo, e o painel cria e toca o
    // card (ou roda o turno da Prospecção) pelas mesmas funções da tela (ops/canal/telegram-painel.mjs). Colaborador, outro agente,
    // outro canal ou o painel fora do ar: segue o gateway, como antes.
    api.on("before_agent_reply", async (ev = {}, ctx = {}) => {
      try {
        if (canalDe(ctx) !== "telegram" || semPessoa(ctx)) return undefined;
        const ponte = await modulo("canal/telegram-painel.mjs");
        const entrada = entradaDoCtx(ctx);
        if (!ponte.entradaDoPainel(WORKSPACE, entrada)) return undefined;
        // A proposta de card da resposta anterior do Dev vale para esta mensagem só (ops/canal/proposta-de-card.mjs).
        const guardada = propostasDeCard.get(chave(ctx));
        propostasDeCard.delete(chave(ctx));
        const { propostaViva } = await modulo("canal/proposta-de-card.mjs");
        const proposta = propostaViva(guardada) ? { pedido: guardada.pedido } : null;
        const r = await ponte.entregarAoPainel({ raiz: WORKSPACE, entrada, texto: ev.cleanedBody, proposta });
        // O "sim" ficou ambíguo (um card também espera o dono): o painel perguntou qual, e a proposta segue para a próxima mensagem.
        if (r?.manterProposta && proposta) propostasDeCard.set(chave(ctx), guardada);
        if (!r) return undefined;
        return r.resposta ? { handled: true, reply: { text: r.resposta } } : { handled: true };
      } catch (erro) { api.logger?.warn?.(`brain-tetos: a mensagem do Telegram não foi ao painel: ${erro?.message}`); return undefined; }
    }, { priority: 100, eligibleTriggers: ["user"] });
    // Mensagem fora da conversa vai ao privado do dono pela Bot API ou, com telegramMultipessoa, ao privado de quem
    // conversava (ops/aprovacao/fora-da-conversa.mjs). O token vem do ambiente do gateway (TELEGRAM_BOT_TOKEN).
    const telegram = Promise.all([modulo("canal/telegram.mjs"), modulo("pessoas/pessoa.mjs")]);
    telegram.catch((erro) => api.logger?.error?.(`brain-tetos: envio pelo Telegram desligado: ${erro?.message}`));
    const enviarAoDono = async (texto) => {
      const [t, p] = await telegram;
      const cfg = t.configDoTelegram(process.env, p.lerPessoas(WORKSPACE));
      if (!cfg) throw new Error("Telegram não configurado");
      await t.enviarTelegram(cfg, { para: "dono", texto });
    };
    // Envio pelo WhatsApp (ops/canal/whatsapp.mjs): pergunta de rotina, "Não fiz" e narração.
    const zap = modulo("canal/whatsapp.mjs");
    zap.catch((erro) => api.logger?.error?.(`brain-tetos: envio pelo WhatsApp desligado: ${erro?.message}`));
    const enviarPeloZap = async (destino, texto) => (await zap).enviarWhatsapp(destino, texto, { raiz: WORKSPACE });
    // Para quem vai a mensagem fora da conversa. Se o módulo não carregar, vale o caminho de antes (dono ou número).
    const fora = modulo("aprovacao/fora-da-conversa.mjs");
    fora.catch((erro) => api.logger?.error?.(`brain-tetos: fora da conversa só pelo caminho antigo: ${erro?.message}`));
    // Na conversa pelo Telegram só o agente manda mensagem: a pergunta de aprovação troca o texto da resposta
    // final dele (ops/aprovacao/troca.mjs, uma lista por processo). Sem troca, sai o texto do agente como veio.
    // A troca vai no reply_payload_sending: o message_sending não roda na resposta do agente (teste de 24 out).
    const troca = modulo("aprovacao/troca.mjs").then((m) => m.troca);
    troca.catch((erro) => api.logger?.error?.(`brain-tetos: troca da pergunta desligada, ops/aprovacao/troca.mjs não carregou: ${erro?.message}`));
    // Uma por processo, como a troca: o gancho que vê a oferta e o que lê o "sim" podem cair em registros diferentes.
    const ofertasVistas = (globalThis[Symbol.for("brain.oferta-vista")] ??= new Map());
    // Skills cujo resumo chegou à pessoa (ou foi mostrado pelo "sim") e os resumos que esperam a troca. Também uma por processo.
    const skillsVistas = (globalThis[Symbol.for("brain.skills-vistas")] ??= new Set());
    const resumosEmTroca = (globalThis[Symbol.for("brain.resumos-em-troca")] ??= new Map());
    api.on("reply_payload_sending", async (ev = {}, ctx = {}) => {
      try {
        const saiu = (await troca).retirar({ sessao: ev.sessionKey ?? ctx.sessionKey, numeros: [ctx.conversationId, ctx.senderId], kind: ev.kind }), texto = saiu?.texto ?? null;
        // O "sim" escrito decide a pergunta que saiu. Sem a marca (banco fora), ele vai ao agente e a pergunta sai de novo.
        if (saiu?.id) try { const a = await aprovacao; await a.marcarPerguntado(a.registro, saiu.id); } catch (e) { api.logger?.warn?.(`brain-tetos: a pergunta saiu sem a marca: ${e?.message}`); }
        // Última fala do bot foi a oferta de guardar como skill (e não uma pergunta de aprovação): o próximo "sim" é dela.
        // Só no Telegram direto: o painel não passa pelo before_agent_reply e a marca nunca sairia do mapa.
        const sessaoDaOferta = ev.sessionKey ?? ctx.sessionKey;
        if (!texto && ev.kind === "final" && sessaoDaOferta && /^agent:[^:]+:telegram:direct:/.test(String(sessaoDaOferta)) && (await guardarSkillLigado())) {
          if ((await modulo("agente/oferta-skill.mjs")).OFERTA_RE.test(String(ev.payload?.text ?? ""))) ofertasVistas.set(sessaoDaOferta, Date.now());
        }
        // O resumo de uma skill só conta como visto quando a troca o levou na resposta.
        if (texto && ev.kind === "final") for (const [id, r] of resumosEmTroca) {
          if (texto.includes(r.resumo)) { skillsVistas.add(id); resumosEmTroca.delete(id); }
          else if (Date.now() - r.em > 5 * 60 * 1000) resumosEmTroca.delete(id);
        }
        if (texto) return { payload: { ...ev.payload, text: texto } };
        return await comPropostaDeCard(ev, ctx);
      } catch { return undefined; }
    });
    // O bloco ```card da resposta do Dev ao dono no Telegram: sai do texto, vira a pergunta fixa e fica guardado até a próxima
    // mensagem dele (ops/canal/proposta-de-card.mjs). O card só nasce com o "sim", no painel.
    async function comPropostaDeCard(ev, ctx) {
      const sessaoDaResposta = ev.sessionKey ?? ctx.sessionKey;
      const doTelegram = /^agent:([^:]+):telegram:direct:/.exec(String(sessaoDaResposta ?? ""));
      const fala = ev.payload?.text;
      if (!doTelegram || typeof fala !== "string" || !fala.includes("```card")) return undefined;
      const [ponte, pc] = await Promise.all([modulo("canal/telegram-painel.mjs"), modulo("canal/proposta-de-card.mjs")]);
      if (ponte.entradaDoPainel(WORKSPACE, ctx.agentId ?? doTelegram[1])?.tipo !== "desenvolvedor") return undefined;
      const { texto, pedido } = pc.lerPropostaDeCard(fala);
      if (pedido) propostasDeCard.set(sessaoDaResposta, { pedido, em: Date.now() });
      return { payload: { ...ev.payload, text: pedido ? pc.textoComProposta(texto, pedido) : texto } };
    }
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
        const semNome = a.cliqueSemNome(ev.toolName, ev.params);
        if (semNome) { marcarBarrado(ctx, ev); return { block: true, blockReason: semNome }; }
        // brain__rodar com script de nível 3 ainda não liberado pede "sim"; níveis 1 e 2 passam.
        const simRodar = a.ehRodar(ev.toolName) ? a.scripts.simDoScript(WORKSPACE, ev.params?.skill, ev.params?.acao, ev.params?.entrada) : null;
        const dl = await delegacao, quemEspera = dl?.quemEspera ?? (() => null);
        // O chat das tarefas, e o agente que ele chama, só leem: ali "Age sozinho" e "Sempre deixar" não valem.
        const autonomia = dl?.turnoSoLe(WORKSPACE, a.entradaDe(ctx), sessao(ctx)) ? a.autonomia.soLendo() : a.autonomia;
        // O agente que age sozinho pergunta também pela ferramenta sem cartão que gasta, apaga ou muda acesso. Não deu para saber: como antes.
        const simPronto = simRodar ?? await a.simDoTema({ entrada: a.entradaDe(ctx), raiz: WORKSPACE, quemEspera, autonomia, toolName: ev.toolName, params: ev.params, sessao: sessao(ctx) }).catch(() => null);
        const sim = simPronto ?? a.precisaDeSim(ev.toolName, ev.params);
        if (!sim) return undefined;
        // Ajudante não tem conversa para o cartão: barra antes do registro, sem pedido nem aviso; quem chamou pede o "sim".
        const doAjudante = a.ajudantes.decidir({ tool: ev.toolName, sessao: { chave: ctx.sessionKey }, sim: { titulo: a.acaoDoTitulo(sim.titulo) } });
        if (!doAjudante.ok) { marcarBarrado(ctx, ev); return { block: true, blockReason: doAjudante.motivo }; }
        const vinculo = await a.vinculos.daSessao(sessao(ctx));
        const cron = vinculo ? a.lerCrons(WORKSPACE).find((c) => c.id === vinculo.cron) : null;
        const regra = { entrada: a.entradaDe(ctx), pessoas: a.lerPessoas(WORKSPACE), raiz: WORKSPACE, quemEspera, autonomia: cron?.soLe === true ? a.autonomia.soLendo() : autonomia };
        // O agente que age sozinho age também na rotina (ops/aprovacao/autonomia.mjs); os outros seguem a lista aprovada.
        // Rotina apagada no meio do turno: ele para de agir por ela.
        if (vinculo ? cron : semPessoa(ctx)) {
          const livre = await a.semPerguntar(a.registro, { ...regra, daRotina: true, chamada: { chave: chave(ctx), sessao: sessao(ctx), toolName: ev.toolName, params: ev.params, sim: simPronto } });
          if (livre.recusa) { marcarBarrado(ctx, ev); return { block: true, blockReason: livre.recusa }; }
          if (livre.passa) { marcarPassada(ctx, ev, livre); return undefined; }
        }
        if (vinculo) return await naRotina(a, vinculo, ev, ctx, simPronto);
        if (semPessoa(ctx)) { marcarBarrado(ctx, ev); return { block: true, blockReason: "Rotina automática não faz ação com efeito (enviar, clicar em confirmar, criar, apagar): não há quem aprove. Registre o que faria e pare." }; }
        const canal = canalDe(ctx);
        const destino = canal === "telegram" ? { chat: ctx.chatId ?? daChave(ctx)?.[2] ?? ctx.senderId ?? ctx.requester?.senderId, conta: ctx.accountId ?? ctx.requester?.accountId }
          : canal === "whatsapp" ? { chat: ctx.chatId ?? ctx.senderId ?? ctx.requester?.senderId ?? daChave(ctx)?.[2], conta: ctx.accountId ?? ctx.requester?.accountId } : null;
        // Quem não é dono pede ao dono: o pedido segue a entrada e a chamada, e só o painel dele decide (ops/aprovacao/retomar-pedido.mjs retoma a conversa).
        // `lerAgentes` é lida só quando o aviso ao dono precisa do nome do agente: arquivo quebrado não barra o pedido.
        const r = await a.avaliarChamada(a.registro, { ...regra, lerAgentes: () => a.lerAgentes(WORKSPACE), chaveDaSessao: dl?.chaveDaSessao, viaDaSessao: dl?.viaDaSessao, destinoDaChave: dl?.destinoDaChave, chamada: { chave: chave(ctx), sessao: sessao(ctx), toolName: ev.toolName, params: ev.params, canal, destino, sim: simPronto } });
        if (r.recusa) { marcarBarrado(ctx, ev); return { block: true, blockReason: r.recusa }; }
        const aprovador = r.aprovador;
        if (r.passa) { marcarPassada(ctx, ev, r); if (simRodar && r.id) a.scripts.contarScript(WORKSPACE, ev.params.skill, ev.params.acao); return undefined; }
        // O cartão do painel vem junto dos passos do turno; a cada novo bloqueio ele aparece de novo.
        // `passo`: a chamada que o pedido segura, para o painel mostrar "esperando seu sim" nela e não "falhou".
        try { const p = await passos; gravar(p, ctx, { ...a.eventoDaAprovacao(r.aprovacao), passo: String(ev.toolCallId ?? "") }); esperasDe(p).barrou(ctx.runId, ev.toolName, r.aprovacao.id); } catch { /* sem passos: o pedido segue no registro */ }
        // Pedido de um agente chamado por outro: o cartão vai também à conversa do painel onde a pessoa está (a origem da corrente).
        try {
          const origem = /^agent:[^:]+:explicit:([0-9a-f-]+)$/i.exec(String(r.aprovacao.conversa ?? ""))?.[1];
          if (origem && origem !== String(sessao(ctx))) (await passos).m.registrarPasso(ESTADO(), origem, a.eventoDaAprovacao(r.aprovacao));
        } catch { /* sem o cartão na origem: o sino e a Equipe ainda mostram o pedido */ }
        if (aprovador) {
          if (r.nova) {
            avisarPorPush(a, aprovador, r.aprovacao);
            enviarAoDono(r.avisoAoDono).catch((e) => api.logger?.warn?.(`brain-tetos: aviso ao dono falhou: ${e?.message}`));
          }
          marcarBarrado(ctx, ev);
          return { block: true, blockReason: r.motivo };
        }
        if (r.nova) avisarPorPush(a, a.pessoaDe(ctx), r.aprovacao);
        // Pedido novo ou ainda aberto: a mensagem do agente vira a pergunta nos dois casos.
        // Chamado por outro agente, a resposta que leva a pergunta é a da conversa de quem começou a corrente.
        const { conversa: origem, canal: canalDaOrigem, destino: chatDaOrigem } = r.aprovacao;
        const onde = destino?.chat ? { chave: chave(ctx), canal, chat: destino.chat } : origem && chatDaOrigem?.chat ? { chave: origem, canal: canalDaOrigem, chat: chatDaOrigem.chat } : null;
        if (onde) try { (await troca).guardar(onde.chave, onde.chat, onde.canal === "whatsapp" ? a.perguntaDoWhatsApp(r.aprovacao) : a.perguntaDoTelegram(r.aprovacao), { id: r.aprovacao.id }); } catch { /* sem troca: sai o texto do agente */ }
        // "Não fiz" vai à conversa onde a pessoa responde: na sessão aberta por outro agente, a da origem da corrente
        // (r.aprovacao.conversa, com canal e destino dela), pelo bot daquela conversa.
        const aviso30 = a.avisoDoNaoFiz(r.aprovacao, { chave: ctx.sessionKey, canal, destino });
        if (r.nova && aviso30) {
          const id = r.aprovacao.id, minutos = a.minutosDoPedido(r.aprovacao);
          setTimeout(async () => {
            try { if ((await a.lerAprovacao(a.registro, id))?.estado !== "pendente") return; } catch { return; }
            const aviso = await modulo("comum/texto.mjs").then((t) => t.noIdiomaDe(a.pessoaDe(ctx), () => t.tx`Não fiz: ${t.txFrase(r.aprovacao.titulo)}. Não houve resposta em ${minutos} min.`)).catch(() => `Não fiz: ${r.aprovacao.titulo}. Não houve resposta em ${minutos} min.`);
            const antigo = () => (aviso30.canal === "whatsapp" ? enviarPeloZap(aviso30.destino, aviso) : enviarAoDono(aviso));
            // Conversa com o bot de um agente: o aviso sai pelo mesmo bot (fora-da-conversa.mjs) e nunca cai no privado do dono.
            const doBotDoAgente = /^agent:[^:]+--[^:]+:telegram:direct:/.test(aviso30.chave);
            let envio;
            try {
              const f = await fora;
              envio = f.enviarForaDaConversa(WORKSPACE, { canal: aviso30.canal, pessoa: a.pessoaDe(ctx), destino: aviso30.destino, entrada: f.entradaDoBotDaChave(aviso30.chave) }, aviso, { enviarAoDono, enviarPeloZap });
            } catch { envio = doBotDoAgente ? Promise.reject(new Error("fora-da-conversa.mjs não carregou")) : antigo(); }
            envio.catch((e) => api.logger?.warn?.(`brain-tetos: "Não fiz" não saiu: ${e?.message}`));
          }, r.aprovacao.expira - r.aprovacao.criado + 1000).unref?.();
        }
        marcarBarrado(ctx, ev);
        return { block: true, blockReason: a.motivoDoBloqueio(r) };
      } catch (erro) {
        api.logger?.error?.(`brain-tetos: aprovação falhou: ${erro?.message}${erro?.cause ? ` (causa: ${erro.cause.code ?? ""} ${String(erro.cause.message ?? erro.cause).slice(0, 200)})` : ""}`);
        marcarBarrado(ctx, ev);
        return { block: true, blockReason: "Não consegui registrar o pedido de aprovação, então a ação não foi feita." };
      }
    });
    // propor_skill no Telegram: o resumo da proposta recém-criada vira a resposta final do agente (mesma troca da pergunta de
    // aprovação), para a pessoa ver os passos e dizer "sim" ali. Só proposta desta conversa, de menos de 2 min, com o módulo ligado.
    api.on("after_tool_call", async (ev = {}, ctx = {}) => {
      try {
        if (!/^brain_[a-z0-9-]+__propor_skill$/.test(String(ev.toolName ?? "")) || ev.error) return undefined;
        if (canalDe(ctx) !== "telegram" || semPessoa(ctx) || !(await guardarSkillLigado())) return undefined;
        const chat = daChave(ctx)?.[2];
        if (!chat) return undefined;
        const a = await aprovacao, sk = await modulo("empresa/skill-na-conversa.mjs"), br = await modulo("empresa/brain.mjs");
        const pessoa = a.pessoaDe(ctx);
        const p = (await br.filaDe(WORKSPACE).daConversa({ conversa: chave(ctx) }))
          .filter((x) => x.tipo === "skill" && x.estado === "pendente" && x.conversa === chave(ctx) && x.pessoa === pessoa && Date.now() - Date.parse(x.criadaEm) < 2 * 60 * 1000).at(-1);
        if (!p) return undefined;
        const resumo = sk.resumoDaSkill(p, { podeAprovar: br.ehDono(WORKSPACE, pessoa) });
        (await troca).guardar(chave(ctx), chat, resumo, { resumo: true });
        // A troca guarda um resumo por conversa: o de antes (de outra skill) não vai mais sair.
        for (const [id, r] of resumosEmTroca) if (r.chave === chave(ctx)) resumosEmTroca.delete(id);
        resumosEmTroca.set(p.id, { chave: chave(ctx), resumo, em: Date.now() });
      } catch { /* sem o resumo, sai o texto do agente */ }
      return undefined;
    });
    // Ajudantes (regra em ops/agente/ajudantes.mjs): abrir e esperar só na conversa do painel, com modulos.subagentes.
    // Painel, rotina do timer e delegação têm a mesma forma de chave: o vínculo de rotina (banco) e o arquivo da
    // delegação separam. Sem conseguir conferir, barra.
    const cliente = modulo("comum/cliente.mjs");
    api.on("before_tool_call", async (ev = {}, ctx = {}) => {
      // Os nomes ficam aqui (e não em TOOLS_DE_AJUDANTE) para barrar mesmo quando a regra não carrega.
      if (!/^(sessions_spawn|agents_wait)$/.test(String(ev.toolName ?? ""))) return undefined;
      const barrar = (motivo) => { marcarBarrado(ctx, ev); return { block: true, blockReason: motivo }; };
      try {
        const a = await aprovacao, dl = await delegacao;
        if (!dl) throw new Error("ops/agente/delegacao.mjs não carregou");
        const base = { ligado: (await cliente).moduloLigado("subagentes", WORKSPACE), tool: ev.toolName, params: ev.params };
        const s = { chave: ctx.sessionKey, jobId: ctx.jobId, gatilho: ctx.trigger, delegada: dl.sessaoDelegada(WORKSPACE, String(ctx.agentId ?? ""), sessao(ctx)) };
        const antes = a.ajudantes.decidir({ ...base, sessao: s });
        if (!antes.ok) return barrar(antes.motivo);
        // O banco só é consultado quando o resto já deixou.
        const d = a.ajudantes.decidir({ ...base, sessao: { ...s, rotina: !!(await a.vinculos.daSessao(sessao(ctx))) } });
        return d.ok ? undefined : barrar(d.motivo);
      } catch (erro) {
        api.logger?.warn?.(`brain-tetos: ajudante barrado, não deu para conferir a conversa: ${erro?.message}`);
        return barrar("Não consegui conferir se esta conversa é do painel, então não abri o ajudante.");
      }
    });
    // Sessão aberta por outro agente (perguntar_ao_agente): comando na máquina, script e prospecção, que têm efeito fora sem
    // passar pelo "sim", ficam barrados. Segunda camada: a config já nega isso às entradas de agente, a Revy chamada
    // (pessoa--revy) inclusive. O padrão fica aqui também: sem a regra carregada, barra.
    api.on("before_tool_call", async (ev = {}, ctx = {}) => {
      if (!/^(exec|process|code_execution|bash|wait|tool_search_code)$|^brain_[a-z0-9-]+__(rodar|prospeccao_.+)$/i.test(String(ev.toolName ?? ""))) return undefined;
      try {
        const dl = await delegacao;
        if (!dl) throw new Error("ops/agente/delegacao.mjs não carregou");
        if (!dl.sessaoDelegada(WORKSPACE, String(ctx.agentId ?? ""), sessao(ctx))) return undefined;
        const motivo = dl.barradoNaDelegacao(ev.toolName);
        if (!motivo) return undefined;
        marcarBarrado(ctx, ev);
        return { block: true, blockReason: motivo };
      } catch (erro) {
        api.logger?.warn?.(`brain-tetos: ${ev.toolName} barrado, não deu para conferir se o pedido veio de outro agente: ${erro?.message}`);
        marcarBarrado(ctx, ev);
        return { block: true, blockReason: "Não consegui conferir se este pedido veio de outro agente, então não fiz." };
      }
    });
    // O agente a quem o chat das tarefas pergunta não grava (barradoPeloChat): esse chat só lê, e o pedido não dá a volta por aqui.
    api.on("before_tool_call", async (ev = {}, ctx = {}) => {
      if (!/^(write|edit|apply_patch)$|^brain_/i.test(String(ev.toolName ?? ""))) return undefined;
      const motivo = (await delegacao.catch(() => null))?.barradoPeloChat(WORKSPACE, String(ctx.agentId ?? ""), sessao(ctx), ev.toolName);
      if (!motivo) return undefined;
      marcarBarrado(ctx, ev);
      return { block: true, blockReason: motivo };
    });
    // Ação com efeito numa rotina. Na lista aprovada passa; fora dela é pulada sem abrir pedido (o timer
    // pergunta no fim se a pessoa quer liberar); arriscada nas primeiras execuções pede o "sim" da pessoa
    // dona da rotina, pelo Telegram e pelo sino, e o timer retoma a rotina depois do "sim".
    async function naRotina(a, vinculo, ev, ctx, sim = null) {
      const cron = a.lerCrons(WORKSPACE).find((c) => c.id === vinculo.cron);
      const d = cron ? a.rotinas.decidirNaRotina(cron, ev.toolName, ev.params) : "pular";
      if (d === "passa") return undefined;
      if (d === "pular") {
        await a.vinculos.pular(vinculo.sessao, ev.toolName);
        marcarBarrado(ctx, ev);
        return { block: true, blockReason: "Esta rotina não tem aprovação para esta ação. Pule esta ação e continue o resto da rotina. No fim, a pessoa dona da rotina recebe a pergunta se quer liberar." };
      }
      const dona = a.lerPessoas(WORKSPACE)[cron.pessoa];
      let destino = dona?.dono && dona.telegram ? { chat: String(dona.telegram.id) } : null, canal = destino ? "telegram" : null;
      let enviar = null;
      try {
        // Cada pessoa no próprio Telegram (com o módulo); sem Telegram, a dona com número recebe pelo WhatsApp.
        enviar = await fora;
        ({ canal, destino } = enviar.destinoDaRotina(WORKSPACE, cron.pessoa, { estado: ESTADO() }));
      } catch {
        enviar = null;
        // Sem o módulo novo, o caminho de antes.
        if (!destino && dona?.numero) {
          try { const z = await zap; if (z.whatsappAtivo(WORKSPACE)) { destino = { chat: z.numeroParaEnvio(ESTADO(), dona.numero) }; canal = "whatsapp"; } } catch { /* sem o canal, como hoje */ }
        }
      }
      const r = await a.conferir(a.registro, { agente: a.entradaDe(ctx), chave: chave(ctx), sessao: sessao(ctx), toolName: ev.toolName, params: ev.params, canal, destino, cron: cron.id, sim });
      if (r.recusa) { marcarBarrado(ctx, ev); return { block: true, blockReason: r.recusa }; }
      if (r.passa) { marcarPassada(ctx, ev, r); a.rotinas.contarArriscada(WORKSPACE, cron.id, ev.toolName, ev.params); return undefined; }
      await a.vinculos.aguardar(vinculo.sessao, r.aprovacao.id);
      if (r.nova) avisarPorPush(a, cron.pessoa, r.aprovacao);
      if (r.nova && canal && destino) {
        const texto = canal === "whatsapp" ? a.perguntaDoWhatsApp(r.aprovacao) : a.perguntaDoTelegram(r.aprovacao);
        const envio = enviar ? enviar.enviarForaDaConversa(WORKSPACE, { canal, pessoa: cron.pessoa, destino }, texto, { enviarAoDono, enviarPeloZap }) : canal === "whatsapp" ? enviarPeloZap(destino, texto) : enviarAoDono(texto);
        envio.catch((e) => api.logger?.warn?.(`brain-tetos: pergunta da rotina no ${canal === "whatsapp" ? "WhatsApp" : "Telegram"} falhou: ${e?.message}`));
      }
      marcarBarrado(ctx, ev);
      return { block: true, blockReason: `Ação arriscada desta rotina espera o "sim" de @${cron.pessoa} (pedido ${r.aprovacao.id}). Pare aqui e diga em uma linha o que ia fazer; depois do "sim" a rotina continua.` };
    }
    const doMensageiro = (canal) => canal === "telegram" || canal === "whatsapp";
    // A pergunta de rotina chega à pessoa fora da sessão: sem esta nota, um "pq?" depois dela fica sem contexto.
    api.on("before_prompt_build", async (ev = {}, ctx = {}) => {
      const canal = canalDe(ctx);
      if (!doMensageiro(canal) || ctx.jobId || !ctx.agentId) return undefined;
      const partes = [];
      try {
        const a = await aprovacao, nota = await a.notaDosPedidosDeRotina(a.registro, a.entradaDe(ctx));
        // Pedido de agente que a pessoa recebeu direto no canal: a Revy precisa saber o que fazer com o "sim" (ops/aprovacao/aprovacao.mjs).
        let agentes = {};
        try { agentes = a.lerAgentes(WORKSPACE); } catch { /* sem nomes: vale o id */ }
        partes.push(nota, await a.notaDosPedidosDelegados(a.registro, a.entradaDe(ctx), chave(ctx), Date.now(), agentes));
      } catch { /* sem as notas de pedido, a do canal ainda vale */ }
      // No Telegram: escolha por número feita no "Qual?" (a nota vale uma vez), a nota do Desenvolvedor e a proposta de skill esperando o "sim" desta conversa.
      if (canal === "telegram") {
        try { partes.push((await modulo("aprovacao/escolha-do-sim.mjs")).escolhas().nota(chave(ctx))); } catch { /* sem a nota da escolha */ }
        // Quem fala com o Desenvolvedor no Telegram: card, spec e PR são feitos no painel (ops/agente/nota-do-canal.mjs).
        try {
          const entrada = String(entradaDoCtx(ctx) ?? ""), id = entrada.includes("--") ? entrada.slice(entrada.indexOf("--") + 2) : "";
          const [{ lerAgentes }, { notaDoDesenvolvedor, notaDaProspeccao }] = await Promise.all([modulo("agente/agentes.mjs"), modulo("agente/nota-do-canal.mjs")]);
          const ponte = await modulo("canal/telegram-painel.mjs");
          if (id && ponte.entradaDoPainel(WORKSPACE, entrada)?.tipo === "desenvolvedor") {
            // O dono com o Dev: conversa solta, e o pedido de trabalho vira proposta de card (ops/canal/proposta-de-card.mjs).
            // Com o chat das tarefas ligado, ele cria e cuida delas com as ferramentas tarefa_* (ops/esteira/tarefas-tools.mjs).
            const { REGRA_DA_PROPOSTA } = await modulo("canal/proposta-de-card.mjs"), { REGRA_DO_CHAT, chatLigado } = await modulo("esteira/tarefas-tools.mjs");
            partes.push(chatLigado(WORKSPACE, id) ? REGRA_DO_CHAT : REGRA_DA_PROPOSTA, await ponte.contextoDoPainel({ raiz: WORKSPACE, entrada }));
          } else if (id) {
            const agente = lerAgentes(WORKSPACE)[id], dominio = process.env.PAINEL_DOMINIO;
            partes.push(notaDoDesenvolvedor({ agente, id, dominio }), notaDaProspeccao({ agente, id, dominio }));
          }
        } catch { /* sem a nota, o resto segue */ }
        try {
          if (await guardarSkillLigado()) partes.push((await modulo("empresa/skill-na-conversa.mjs")).notaDasSkills(await skillsPendentes(await aprovacao, ctx), { vista: (id) => skillsVistas.has(id) }));
        } catch { /* sem a nota das skills */ }
      }
      const texto = partes.filter(Boolean).join("\n\n");
      return texto ? { appendSystemContext: texto } : undefined;
    });
    // "sim"/"não" de quem pediu, no Telegram: decide o pedido mais recente desta conversa antes de o
    // modelo ler a mensagem. O modelo vê o "sim" e refaz a chamada; o "não", e pergunta o que mudar.
    // Sem pedido na conversa, vale para o pedido de rotina mais recente da pessoa (o primeiro "sim" vale).
    // O fluxo mora em ops/aprovacao/sim-no-canal.mjs (o mesmo da branch de guardar como skill); aqui só se montam as
    // fontes, a cada mensagem (aprovacao.mjs decidirPeloTexto). No Telegram, com o módulo rotinasEvento ligado, entra a
    // fonte do review: "manda" o decide e, com mais de um pedido, o bot pergunta qual (ops/aprovacao/escolha-do-sim.mjs).
    // Com o módulo guardarSkill ligado o mesmo "sim" também decide a proposta de skill da conversa. Módulo desligado:
    // só a fonte de aprovações, que decide o pedido mais recente da conversa como sempre.
    const rotinasEventoLigado = async () => { try { return (await cliente).moduloLigado("rotinasEvento", WORKSPACE) === true; } catch { return false; } };
    const guardarSkillLigado = async () => { try { return (await cliente).moduloLigado("guardarSkill", WORKSPACE) === true; } catch { return false; } };
    // Propostas de skill pendentes desta conversa para o dono (as mesmas que a fonte do "sim" listaria).
    const skillsPendentes = async (a, ctx) => {
      const [sk, br] = await Promise.all([modulo("empresa/skill-na-conversa.mjs"), modulo("empresa/brain.mjs")]);
      const ids = new Set((await sk.fonteDeSkills({ raiz: WORKSPACE, entrada: a.entradaDe(ctx), chave: chave(ctx) }).candidatos()).map((c) => c.id));
      if (!ids.size) return [];
      return (await br.filaDe(WORKSPACE).daConversa({ conversa: chave(ctx) })).filter((p) => ids.has(p.id));
    };
    api.on("before_agent_reply", async (ev = {}, ctx = {}) => {
      try {
        const canal = canalDe(ctx);
        if (!doMensageiro(canal) || semPessoa(ctx)) return undefined;
        const a = await aprovacao;
        const telegramComSkill = canal === "telegram" && await guardarSkillLigado();
        const [esc, sim, sk] = await Promise.all([modulo("aprovacao/escolha-do-sim.mjs"), modulo("aprovacao/sim-no-canal.mjs"), telegramComSkill ? modulo("empresa/skill-na-conversa.mjs") : null]);
        // O "sim" pela fonte tem o mesmo efeito do "sim" de antes: registra a recusa e libera a ação da rotina.
        const aoDecidir = async (d) => {
          if (d.erro) return; // corrida: já decidido por outro caminho
          if (d.aprovacao?.estado === "recusado") a.sinais.registrar({ pessoa: a.pessoaDe(ctx), tipo: "recusa_sim", conversa: d.aprovacao.sessao ?? null, detalhe: { titulo: d.aprovacao.titulo, onde: d.aprovacao.onde, tool: d.aprovacao.tool, canal } }).catch(() => {});
          if (d.sempre && a.lerPessoas(WORKSPACE)[a.pessoaDe(ctx)]?.dono === true) await a.liberarSempre(a.pessoaDe(ctx), d.aprovacao).catch((e) => api.logger?.warn?.(`brain-tetos: "sempre deixar" não foi guardado: ${e?.message}`));
          if (d.aprovacao?.estado === "aceito" && d.aprovacao.tipo === "liberar") a.rotinas.liberarAcao(WORKSPACE, d.aprovacao.cron, d.aprovacao.tool);
        };
        const review = canal === "telegram" && await rotinasEventoLigado();
        const { decisao, fontes, responder } = a.decidirPeloTexto(a.registro, { agente: a.entradaDe(ctx), chave: chave(ctx), texto: ev.cleanedBody, escolhas: esc.escolhas(), aoDecidir, review });
        // Com o módulo ligado, o "sim" logo depois da oferta de skill não aprova pedido que já esperava antes dela
        // (a oferta é a pergunta mais recente). A marca vale para uma mensagem só e por 30 min.
        const vista = ofertasVistas.get(chave(ctx));
        ofertasVistas.delete(chave(ctx));
        const daOferta = telegramComSkill && vista && Date.now() - vista < 30 * 60 * 1000 ? vista : null;
        // "envia" (palavra do review) não pode aceitar sozinho a oferta de skill: a fonte de skills só vê candidatos em "sim"/"não".
        if (telegramComSkill) {
          const f = sk.fonteDeSkills({ raiz: WORKSPACE, entrada: a.entradaDe(ctx), chave: chave(ctx), vista: (id) => skillsVistas.has(id), marcarVista: (id) => skillsVistas.add(id) });
          fontes.push({ ...f, candidatos: async () => (a.respostaDeTexto(ev.cleanedBody) ? f.candidatos() : []) });
        }
        return await sim.tratarMensagem({
          quem: a.entradaDe(ctx), canal, texto: ev.cleanedBody, decisao, chave: chave(ctx), fontes, escolhas: esc.escolhas(), responder, desde: daOferta,
          pedeTextoInteiro: telegramComSkill ? sk.pedeTextoInteiro : undefined,
          textoDaSkill: telegramComSkill ? async () => { const p = (await skillsPendentes(a, ctx)).at(-1); return p ? sk.textoInteiro(p) : null; } : null,
          colheita: () => respostaDaColheita(a, ev, ctx),
        });
      } catch (erro) { api.logger?.warn?.(`brain-tetos: resposta de aprovação não foi lida: ${erro?.message}`); }
      return undefined;
    });
    // "1, 3" do dono no Telegram: aprova as propostas desses números da última colheita entregue
    // (ops/empresa/aprendizado.mjs). Responde sozinho, sem o modelo; o commit sai na rodada seguinte do timer.
    async function respostaDaColheita(a, ev, ctx) {
      const numeros = a.aprendizado.numerosDaResposta(ev.cleanedBody);
      if (!numeros || a.lerPessoas(WORKSPACE)[a.pessoaDe(ctx)]?.dono !== true) return undefined;
      const alvos = a.aprendizado.propostasDosNumeros(WORKSPACE, numeros);
      if (!alvos) return undefined;
      const { tx, txFrase } = await modulo("comum/texto.mjs"), feitas = [], fora = [];
      for (const { n, id } of alvos) {
        if (!id) { fora.push(`${n} (${tx("não é proposta")})`); continue; }
        try { await a.brain.aprovar(WORKSPACE, id, { por: a.pessoaDe(ctx) }); feitas.push(String(n)); }
        catch (e) { fora.push(`${n} (${txFrase(e.message)})`); }
      }
      const texto = [feitas.length ? tx`Aprovei: ${feitas.join(", ")}.` : "", fora.length ? tx`Não aprovei: ${fora.join("; ")}.` : ""].filter(Boolean).join(" ");
      return { handled: true, reply: { text: texto } };
    }
    // WhatsApp: anota a forma do número que chegou (o envio da rotina usa essa) e narra as etapas
    // (ops/agente/progresso-zap.mjs). Um narrador por processo, como a troca: os ganchos podem cair em registros diferentes.
    const formas = Promise.all([zap, modulo("pessoas/pessoa.mjs")]);
    formas.catch((erro) => api.logger?.error?.(`brain-tetos: anotação de número desligada: ${erro?.message}`));
    const narrador = Promise.all([modulo("agente/progresso-zap.mjs"), zap]).then(([m, z]) => ({ m, n: (globalThis[Symbol.for("brain.narrador-zap")] ??= m.criarNarrador({ enviar: (d, t) => z.enviarWhatsapp(d, t, { raiz: WORKSPACE }) })) }));
    narrador.catch((erro) => api.logger?.error?.(`brain-tetos: narração no WhatsApp desligada: ${erro?.message}`));
    api.on("llm_input", async (ev = {}, ctx = {}) => {
      try {
        if (canalDe(ctx) !== "whatsapp") return undefined;
        const [z, p] = await formas;
        z.anotarNumero(ESTADO(), p.lerPessoas(WORKSPACE), ctx.senderId ?? ctx.requester?.senderId);
      } catch { /* sem anotação, o envio usa o número do cadastro */ }
      try {
        if (canalDe(ctx) !== "whatsapp" || semPessoa(ctx)) return undefined;
        const chat = ctx.chatId ?? ctx.senderId ?? ctx.requester?.senderId ?? daChave(ctx)?.[2];
        (await narrador).n.comecar(chave(ctx), { chat, conta: ctx.accountId ?? ctx.requester?.accountId });
      } catch { /* melhor esforço */ }
      return undefined;
    });
    api.on("llm_output", async (ev = {}, ctx = {}) => {
      try {
        if (canalDe(ctx) !== "whatsapp") return undefined;
        const { m, n } = await narrador;
        if (n.ativo(chave(ctx))) n.narrar(chave(ctx), m.narracaoDe(ev.lastAssistant)).catch(() => {});
      } catch { /* melhor esforço */ }
      return undefined;
    });
    api.on("agent_end", async (ev = {}, ctx = {}) => {
      try { if (canalDe(ctx) === "whatsapp") (await narrador).n.fim(chave(ctx)); } catch { /* melhor esforço */ }
      return undefined;
    });
    api.on("agent_end", observa((p, ev, ctx) => {
      const sess = sessao(ctx), medidor = medidores.get(sess);
      parciais?.encerrar(sess); // o texto que ainda chegar deste turno não sai depois do `fim`
      turnos?.acabou(sess, ctx, ev);
      if (!medidor) { gravar(p, ctx, { tipo: "fim", ok: ev.success !== false }); turnos?.fechar(sess); ultimoRun.delete(sess); ditos.delete(sess); esquecerRuns(sess); return; }
      medidor.acabou = { ok: ev.success !== false, mensagens: ev.messages };
      // Chamada já fechada (llm_output antes do agent_end): fecha agora. Aberta: espera o llm_output que ainda vem.
      if (!medidor.aberta()) return fecharTurno(p, ctx, sess);
      medidor.relogio = setTimeout(() => fecharTurno(p, ctx, sess), ESPERA_DO_LLM_OUTPUT);
      medidor.relogio.unref?.();
    }));
  },
};
