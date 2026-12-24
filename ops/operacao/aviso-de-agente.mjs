// Aviso de agente: o ponto único que decide para onde vai o que um agente tem a dizer ao dono fora da conversa (resposta
// pronta, pergunta do card, PR pronta, travou, conferir, no ar, lead esperando, rotina que terminou). Vale igual para todo
// agente, inclusive os criados depois: nada aqui olha nome nem tipo.
//
// - Push: o nome e o rosto do agente, um título curto e o link para a conversa (ou para o card, que é uma conversa). Passa pelo
//   "Me avisar" da pessoa para aquele agente (`tudo`, `precisa`, `nada`; sem escolha gravada, `precisa`). O aparelho que está
//   com a conversa aberta e visível não recebe: ele já está vendo. Os outros aparelhos recebem, também o que tem o painel
//   aberto em outra tela.
// - Sino: os eventos de estado (`noSino`), com o rosto do agente, em "Para saber"; vários da mesma conversa ainda não lidos
//   viram um item só. O que espera uma ação do dono (pergunta do card, plano, PR pronta, card travado, lead) nunca entra por aqui: o sino o
//   lê do estado (cards esperando, avisos da Prospecção), em "Precisa de você", e o item sai sozinho quando a ação é feita.
// - Telegram: quem chama passa o envio de sempre (`telegram`), que roda primeiro e do mesmo jeito; o resto nunca o segura.
//
// Sem barulho: vários avisos da mesma conversa em menos de `janelaMs` viram um push só, que sai no fim da janela com o título
// do mais importante deles (o que pede o dono antes do informativo; entre iguais, o mais recente) e quantos vieram. A `tag` é
// a da conversa, então o aparelho troca a notificação velha em vez de empilhar; o informativo tem tag própria e nunca troca
// um que pede o dono, e o que pede o dono com `assunto` (o lead) não troca o de outro assunto.
import { lerAgentes, PERSONAGENS, REVY } from "../agente/agentes.mjs";
import { bancoPreguicoso, urlDoBanco } from "../comum/banco.mjs";
import { registrarAviso } from "./avisos.mjs";
import { criarPush } from "./push.mjs";
import { noIdiomaDe, tx } from "../comum/texto.mjs";

export const NIVEIS = Object.freeze(["tudo", "precisa", "nada"]);
export const NIVEL_PADRAO = "precisa";
// Os eventos que pedem o dono: saem no "Quando precisar de você". Os outros (resposta pronta, no ar, rotina que terminou) só no "Tudo".
export const PEDEM_O_DONO = Object.freeze(["pergunta", "plano", "travou", "pr-pronta", "conferir", "deploy-falhou", "lead", "rotina-falhou", "interrompida"]);
// O que o sino lê do estado (site/publico/notificacoes.js): não entra no estado/avisos.json, senão aparece duas vezes.
export const SINO_PELO_ESTADO = Object.freeze(["pergunta", "plano", "pr-pronta", "travou", "lead"]);
// O nome curto do evento: é o que fica no "Antes:" do sino quando vários avisos da mesma conversa viram um item.
export const ROTULO_DO_EVENTO = Object.freeze({ pergunta: "Pergunta", plano: "Plano para aprovar", "pr-pronta": "PR pronta", travou: "Travou", conferir: "Conferir no ar", "no-ar": "No ar", "deploy-falhou": "Deploy falhou", resposta: "Respondeu", rotina: "Rotina", "rotina-falhou": "Rotina falhou", lead: "Lead", interrompida: "Resposta interrompida" });
export const JANELA_MS = 60_000;
// A resposta pronta do chat: o push diz o agente no título e isto no corpo. O texto da resposta nunca vai (tela bloqueada).
export const RESPONDEU = "Respondeu. Toque para ler.";
// A resposta que o reinício do painel cortou (evento `interrompida`): espera o dono tocar em Continuar.
export const INTERROMPIDA = "O painel reiniciou no meio da resposta. Toque para continuar.";
const MAX_TITULO = 140;

// A falha do pedido feito por voz, depois de a chamada acabar: pede o dono (passa no "Quando precisar de você").
export const VOZ_NAO_TERMINOU = "O pedido feito por voz não terminou. Toque para ver.";
const curto = (t, max = MAX_TITULO) => { const s = String(t ?? "").replace(/\s+/g, " ").trim(); return s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s; };
const LINK_DO_PAINEL = /^\/(?!\/)[^\s\\]{0,300}$/;

// O agente do aviso: nome e personagem do registro. Sem agente é a Revy; agente que sumiu ou registro ilegível: "O agente".
export function quemAvisa(raiz, agente) {
  const id = agente ?? REVY;
  let a = null;
  try { a = lerAgentes(raiz)[id] ?? null; } catch { /* registro ilegível */ }
  const nome = typeof a?.nome === "string" && a.nome.trim() ? a.nome.trim() : tx("O agente");
  const personagem = PERSONAGENS.includes(a?.personagem) ? a.personagem : REVY;
  return { id, nome, personagem };
}

// O corpo do push: título é o nome do agente, o corpo o que houve, o ícone o rosto dele. O texto da conversa nunca vai
// (tela bloqueada): só o título curto que quem chama montou.
export function formatoDoAviso(quem, { titulo, url, chave, tag = `agente-${chave}` }) {
  return { titulo: quem.nome, corpo: curto(tx(titulo)), url, tag, icone: `/personagens/${quem.personagem}-rosto.png`, agente: quem.id };
}

// O nível do "Me avisar" no banco (avisos_preferencias). Banco fora ou sem a migração: vale o padrão, e gravar falha com 503.
export function preferenciasNoBanco(abrirBanco) {
  const q = async (sql, v) => (await abrirBanco()).consultar(sql, v);
  return {
    async ler(pessoa, agente) {
      try {
        const { rows } = await q("select nivel from avisos_preferencias where pessoa = $1 and agente = $2", [pessoa, agente ?? REVY]);
        return NIVEIS.includes(rows[0]?.nivel) ? rows[0].nivel : NIVEL_PADRAO;
      } catch { return NIVEL_PADRAO; }
    },
    async gravar(pessoa, agente, nivel) {
      if (!NIVEIS.includes(nivel)) throw Object.assign(new Error("Escolha tudo, precisa ou nada."), { status: 400 });
      try {
        await q("insert into avisos_preferencias (pessoa, agente, nivel) values ($1, $2, $3) on conflict (pessoa, agente) do update set nivel = excluded.nivel", [pessoa, agente ?? REVY, nivel]);
      } catch { throw Object.assign(new Error("Não consegui guardar agora. Tente de novo em instantes."), { status: 503 }); }
      return { nivel };
    },
  };
}

// O nível deixa passar o evento?
export const passaNoNivel = (nivel, evento) => nivel === "tudo" || (nivel === "precisa" && PEDEM_O_DONO.includes(evento));

// A tag do push: a da conversa (ou do agente e evento) para o que pede o dono, com o `assunto` quando há (um lead não troca o
// aviso de outro); o informativo tem a sua, para nunca trocar na tela bloqueada um aviso que pede o dono.
const ASSUNTO = /^[\w-]{1,60}$/;
export function tagDoAviso(chave, { pede, assunto = null }) {
  if (!pede) return `agente-${chave}-info`;
  return typeof assunto === "string" && ASSUNTO.test(assunto) ? `agente-${chave}-${assunto}` : `agente-${chave}`;
}

// O aviso do pedido feito por voz que ficou pronto (ou falhou) depois de a chamada acabar. A voz é da Revy. A resposta pronta
// é `resposta` (só no "Tudo"); a falha é `interrompida`, que pede o dono e passa no padrão.
export const avisoDaVoz = ({ pessoa, conversa, erro = null }) =>
  ({ pessoa, agente: null, evento: erro ? "interrompida" : "resposta", titulo: erro ? VOZ_NAO_TERMINOU : RESPONDEU, conversa });

/**
 * `push`: o de ops/operacao/push.mjs (avisar, vendo). `preferencias`: { ler(pessoa, agente) }. `sino(dados)`: registrarAviso.
 * No `avisar`: `titulo` é a linha curta do push e do sino; `tituloDoPush` (opcional) troca só a do push (a tela bloqueada);
 * `origem`: o chat onde a tarefa nasceu; quem está com ele aberto também não recebe o push.
 * `texto` (opcional) só no sino, recolhido; `link` (caminho do painel) vale no lugar da conversa; `telegram()` é o envio de
 * sempre de quem chama. `pedeODono` (opcional; sem ele, vale o evento) e `assunto` (opcional, o lead) só ordenam a janela e
 * escolhem a tag: quem passa no nível continua sendo o evento.
 * `avisar` nunca lança e devolve o que saiu: { telegram, sino, push } (push: 'saiu'; 'outros', quando um aparelho via a conversa
 * e só os outros receberam; 'junto'; 'nivel'; 'sem-pessoa').
 */
export function criarAvisoDeAgente({ raiz, push, preferencias, agora = () => Date.now(), janelaMs = JANELA_MS, relogio = { esperar: (fn, ms) => setTimeout(fn, ms), parar: (t) => clearTimeout(t) }, sino = (dados) => registrarAviso(raiz, dados), erro = (m) => console.error(m) }) {
  // `${pessoa}|${chave}` -> { ultimo, juntos: [aviso], timer }
  const janelas = new Map();
  // `conversa`: o aparelho que está com ela na tela fica de fora na hora do envio (também no resumo do fim da janela).
  const mandar = async (pessoa, aviso, conversa) => {
    try { await push.avisar(pessoa, aviso, { agora: agora(), presenca: false, excetoVendo: conversa }); } catch (e) { erro(`aviso de agente: o push falhou: ${e?.message ?? e}`); }
  };
  const fechar = (chave) => {
    const j = janelas.get(chave);
    if (!j) return;
    j.timer = null;
    if (!j.juntos.length) { janelas.delete(chave); return; }
    // O resumo mostra o mais importante: o que pede o dono antes do informativo; entre iguais, o mais recente.
    const juntos = j.juntos.splice(0), mais = juntos.length - 1;
    const escolhido = juntos.reduce((a, b) => (b.pede || !a.pede ? b : a));
    const aviso = mais ? { ...escolhido.aviso, corpo: curto(`${escolhido.aviso.corpo} ${noIdiomaDe(escolhido.pessoa, () => (mais === 1 ? tx("E mais 1 aviso.") : tx`E mais ${mais} avisos.`))}`, 180) } : escolhido.aviso;
    j.ultimo = agora();
    j.timer = relogio.esperar(() => fechar(chave), janelaMs); j.timer?.unref?.();
    return mandar(escolhido.pessoa, aviso, escolhido.conversa);
  };

  async function avisar({ pessoa, agente = null, evento, titulo, tituloDoPush = null, texto = "", conversa = null, origem = null, link = null, noSino = false, telegram = null, pedeODono = null, assunto = null }) {
    const saida = { telegram: null, sino: false, push: null };
    // 1. O Telegram de sempre, primeiro e sem depender do resto.
    if (typeof telegram === "function") {
      try { saida.telegram = await telegram(); } catch (e) { saida.telegram = { erro: String(e?.message ?? e) }; }
    }
    try {
      const quem = quemAvisa(raiz, agente);
      const url = typeof link === "string" && LINK_DO_PAINEL.test(link) ? link : conversa ? `/conversa?abrir=${encodeURIComponent(conversa)}` : "/conversa";
      const chave = conversa ?? `${quem.id}-${evento}`;
      const abertaPor = async (c) => { if (!pessoa || !c || typeof push.vendo !== "function") return false; try { return await push.vendo(pessoa, c, { agora: agora() }); } catch { return false; } };
      const vendo = await abertaPor(conversa);
      // Quem está com o chat de onde a tarefa nasceu (`origem`) já a vê lá: o push o deixa de fora. O sino fica como é.
      const onde = conversa && origem ? [conversa, origem] : conversa;
      // 2. O sino: só os eventos de estado que o sino não lê de outro lugar; a resposta que a pessoa já está vendo não fica lá.
      if (noSino && !SINO_PELO_ESTADO.includes(evento) && !(vendo && evento === "resposta")) {
        saida.sino = Boolean(sino({ tipo: "agente", agente: quem.id, titulo: curto(titulo, 120), rotulo: ROTULO_DO_EVENTO[evento] ?? null, texto, agora: agora(), link: url, chave: `agente-${chave}` }));
      }
      // 3. O push.
      if (!pessoa) { saida.push = "sem-pessoa"; return saida; }
      const nivel = await preferencias.ler(pessoa, quem.id);
      if (!passaNoNivel(nivel, evento)) { saida.push = "nivel"; return saida; }
      const pede = typeof pedeODono === "boolean" ? pedeODono : PEDEM_O_DONO.includes(evento);
      const aviso = noIdiomaDe(pessoa, () => formatoDoAviso(quemAvisa(raiz, agente), { titulo: tituloDoPush || titulo, url, chave, tag: tagDoAviso(chave, { pede, assunto }) }));
      const id = `${pessoa}|${chave}`, j = janelas.get(id);
      if (j && agora() - j.ultimo < janelaMs) {
        j.juntos.push({ pessoa, aviso, conversa: onde, pede });
        if (!j.timer) { j.timer = relogio.esperar(() => fechar(id), Math.max(0, j.ultimo + janelaMs - agora())); j.timer?.unref?.(); }
        saida.push = "junto";
        return saida;
      }
      if (j?.timer) relogio.parar(j.timer);
      const nova = { ultimo: agora(), juntos: [], timer: null };
      janelas.set(id, nova);
      // A janela fecha sozinha: sem nada junto, ela some; com algo, o resumo sai.
      nova.timer = relogio.esperar(() => fechar(id), janelaMs); nova.timer?.unref?.();
      await mandar(pessoa, aviso, onde);
      saida.push = vendo || await abertaPor(origem) ? "outros" : "saiu";
    } catch (e) {
      erro(`aviso de agente: ${e?.message ?? e}`);
    }
    return saida;
  }

  return { avisar, janelas };
}

// O aviso de agente dos processos fora do painel (o timer das rotinas, o serviço da Prospecção): um por raiz e processo, para a
// janela de agrupar valer entre uma chamada e outra. Sem banco (testes, instalação sem Postgres): null, e quem chama segue sem push.
const doAmbiente = new Map();
export function avisoDoAmbiente(raiz, { env = process.env } = {}) {
  if (!raiz || !urlDoBanco({ raiz, env })) return null;
  if (!doAmbiente.has(raiz)) {
    const abrirBanco = bancoPreguicoso({ raiz, env });
    doAmbiente.set(raiz, criarAvisoDeAgente({ raiz, push: criarPush({ raiz, abrirBanco, env }), preferencias: preferenciasNoBanco(abrirBanco) }).avisar);
  }
  return doAmbiente.get(raiz);
}
