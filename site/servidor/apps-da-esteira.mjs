// O "Abrir o app" do card que entrou na main, visto pelo painel: em que pé está o de cada card e o que o dono pode fazer com ele. Quem roda
// o app é ops/esteira/abrir-app.mjs; quem o mostra ao navegador, porta-dos-apps.mjs. As rotas são do esteira.mjs (/api/esteira/app*), com
// o portão de dono, CSRF e origem do server.mjs.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { lerCliente } from "../../ops/comum/cliente.mjs";
import { raizDoMotor } from "../../ops/comum/raizes.mjs";
import { erro } from "../../ops/comum/util.mjs";
import { pastaDeRepos, pastaDoRepo } from "../../ops/claude-code/repos.mjs";
import { guardarPedido, guardarReceita, pedidoDoRepo, receitaDoRepo } from "../../ops/esteira/app-receita.mjs";
import { lerCard, ultimosNaMain } from "../../ops/esteira/cards.mjs";
import { ehOBrain } from "../../ops/esteira/config.mjs";
import { criarAbridor } from "../../ops/esteira/abrir-app.mjs";
import { criarPortaDosApps } from "./porta-dos-apps.mjs";
import { matarClaudeOrfao } from "./retomar-chat.mjs";

export const ROTAS_POST_DO_APP = Object.freeze(["/api/esteira/app/abrir", "/api/esteira/app/entrar", "/api/esteira/app/parar", "/api/esteira/app/pedir"]);
const NOME_DE_HOST = /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9-]{2,63}$/;
const PROCURAR_DE_NOVO_MS = 5 * 60_000, MAX_SAIDA_NA_NOTA = 3000;
const NAO_ACHEI = "Card não encontrado.";
// O guia mora no repo de onde esta instalação veio: o endereço é o do instalador do servidor, num lugar só. Sem ele, a frase vai sem link.
const GUIAS = { pt: "docs/docker.md#abrir-os-apps-que-o-desenvolvedor-faz", en: "docs/en/docker.md#open-the-apps-the-developer-builds" };
let repoDoGuia;
export function guiaDosApps(idioma) {
  if (repoDoGuia === undefined) try { repoDoGuia = /^REPO=(https:\/\/github\.com\/[\w.-]+\/[\w.-]+?)(?:\.git)?$/m.exec(readFileSync(join(raizDoMotor(), "ops", "instalar-vps.sh"), "utf8"))?.[1] ?? null; } catch { repoDoGuia = null; }
  return repoDoGuia && `${repoDoGuia}/blob/main/${GUIAS[idioma] ?? GUIAS.pt}`;
}

/**
 * `abridor`: criarAbridor. `porta`: criarPortaDosApps. `escutar()`: abre a porta dos apps, se ainda não está aberta. `estadoDe(conversa)`: o
 * do ciclo, de onde sai a pasta do card.
 */
export function criarAppsDaEsteira({ raiz, banco, abridor, porta, escutar = async () => true, estadoDe = () => null, idioma = () => "pt", env = process.env, agora = Date.now }) {
  const procurado = new Map(); // repo sem receita -> quando olhei o código dele

  // O card que entrou antes de o painel guardar receitas: vale o que o código que já está neste computador diz.
  function receitaDe(card) {
    const r = receitaDoRepo(raiz, card.repo);
    if (r) return r;
    const chave = card.repo.toLowerCase();
    if (agora() - (procurado.get(chave) ?? -Infinity) < PROCURAR_DE_NOVO_MS) return null;
    procurado.set(chave, agora());
    try {
      const repos = lerCliente(raiz).repos ?? {}, pastas = [estadoDe(card.conversa)?.worktree, join(pastaDeRepos(env), pastaDoRepo(card.repo, repos))];
      return guardarReceita({ raiz, card, codigo: pastas.find((p) => p && existsSync(p)) ?? null });
    } catch (e) { console.error(`Abrir o app: não descobri como abrir ${card.repo}: ${e?.message ?? e}`); return null; }
  }

  // Como o card aparece: { numero, estado, ... }, ou null quando não há o que abrir.
  function doCard(card) {
    if (!card.repo || ehOBrain(card.repo)) return null;
    const receita = receitaDe(card), pedido = pedidoDoRepo(raiz, card.repo), pediu = (tipo) => (pedido?.tipo === tipo && pedido.numero === card.numero ? { pedido: true } : {});
    if (!receita) return card.tela === false ? null : { numero: card.numero, estado: "descobrir", ...pediu("descobrir") };
    if (receita.abre === false) return null;
    const s = abridor.situacao(card.repo, card.numero);
    return { numero: card.numero, ...s, ...(s.estado === "erro" && pediu("arrumar")) };
  }

  /** Os apps que os cards desta lista abrem: um por repo, no card que entrou por último na main. */
  async function dosCards(cards, pessoa) {
    const ultimos = await ultimosNaMain(banco, cards.map((c) => c.repo), { pessoa });
    return cards.filter((c) => c.repo && ultimos.get(c.repo.toLowerCase()) === c.numero).map(doCard).filter(Boolean);
  }
  async function achar(numero, pessoa) {
    const n = Number(numero), card = Number.isSafeInteger(n) && n > 0 ? await lerCard(banco, n) : null;
    if (!card || card.pessoa !== pessoa || !card.repo || (await ultimosNaMain(banco, [card.repo], { pessoa })).get(card.repo.toLowerCase()) !== n) throw erro(404, NAO_ACHEI);
    return card;
  }
  const comEstado = (card) => ({ app: doCard(card) });
  // Não há por onde chegar ao app: a tela diz o que falta e leva ao trecho da documentação.
  const comFalta = (card, falta) => ({ ...comEstado(card), falta, guia: guiaDosApps(idioma()) });

  return {
    dosCards,
    ler: async (numero, pessoa) => comEstado(await achar(numero, pessoa)),
    /** `pedinte`: { host, local, vale } do pedido: por onde o dono chegou e se a sessão dele ainda vale. */
    async escrever(caminho, d, { dono, pedinte }) {
      const card = await achar(d.numero, dono);
      switch (caminho) {
        case "/api/esteira/app/abrir": {
          await escutar();
          const onde = porta.onde(pedinte); // sem por onde chegar ao app, ligá-lo não serve
          if (onde.falta) return comFalta(card, onde.falta);
          await abridor.abrir({ repo: card.repo, numero: card.numero, nome: onde.nome });
          guardarPedido(raiz, card.repo, null);
          return comEstado(card);
        }
        case "/api/esteira/app/entrar": {
          if (abridor.situacao(card.repo, card.numero).estado !== "aberto") throw erro(409, "O app não está aberto.");
          const onde = porta.onde(pedinte);
          return onde.falta ? comFalta(card, onde.falta) : { ...comEstado(card), url: porta.endereco(onde, pedinte.vale) };
        }
        case "/api/esteira/app/parar": {
          if (["abrindo", "aberto"].includes(abridor.situacao(card.repo, card.numero).estado)) await abridor.parar({ repo: card.repo });
          return comEstado(card);
        }
        // O dono vai mandar a mensagem no chat; aqui fica marcado, para a saída do app ir junto na nota do turno (paraANota).
        case "/api/esteira/app/pedir": {
          const agoraEsta = doCard(card), tipo = agoraEsta?.estado === "descobrir" ? "descobrir" : agoraEsta?.arrumar ? "arrumar" : null;
          if (!tipo) throw erro(409, "Não há o que pedir agora.");
          guardarPedido(raiz, card.repo, { tipo, numero: card.numero });
          return comEstado(card);
        }
        default: return undefined;
      }
    },
    /** O que o Desenvolvedor precisa saber dos apps que o dono pediu para arrumar: linhas de dado, com a saída já mascarada. */
    paraANota(cards) {
      const linhas = [];
      for (const c of cards) {
        const pedido = c.repo ? pedidoDoRepo(raiz, c.repo) : null;
        if (pedido?.numero !== c.numero) continue;
        if (pedido.tipo === "descobrir") { linhas.push(`O dono pediu que o app da #${c.numero} (${c.repo}) abra pelo botão Abrir o app, e o painel não sabe como subi-lo. Quem ensina é o QA da próxima tarefa neste repo, no app.json dela.`); continue; }
        const e = abridor.erroDe(c.repo, c.numero), r = receitaDoRepo(raiz, c.repo);
        if (e) linhas.push(`O app da #${c.numero} (${c.repo}) não abriu pelo botão Abrir o app. ${JSON.stringify({ motivo: e.motivo, preparo: r?.preparo ?? "", comando: r?.comando ?? "", saida: e.saida.slice(-MAX_SAIDA_NA_NOTA) })}`);
      }
      return linhas;
    },
  };
}

/**
 * A porta dos apps, pelo ambiente. PAINEL_APPS_PORT: a que escuta (a do painel + 1). PAINEL_APPS_DOMINIO: o nome próprio dela na internet.
 * No container ela escuta como o painel, e quem a fecha para a rede é o compose.yml, que a publica em 127.0.0.1:REVY_PORTA_APPS.
 */
export function enderecoDosApps(env, portaDoPainel) {
  const pedida = String(env.PAINEL_APPS_PORT ?? "").trim(), n = Number(pedida), docker = env.BRAIN_SUPERVISOR === "docker", fora = Number(env.REVY_PORTA_APPS);
  const nome = (v) => { const t = String(v ?? "").trim().toLowerCase(); return NOME_DE_HOST.test(t) ? t : null; };
  return {
    porta: pedida && Number.isInteger(n) && n >= 0 && n < 65536 ? n : portaDoPainel + 1,
    host: docker ? String(env.PAINEL_HOST ?? "").trim() || "0.0.0.0" : "127.0.0.1",
    portaDeFora: docker && Number.isInteger(fora) && fora > 0 && fora < 65536 ? fora : null,
    dominio: nome(env.PAINEL_APPS_DOMINIO), dominioDoPainel: nome(env.PAINEL_DOMINIO),
  };
}

/** Junta o abridor, a porta e as rotas. `iniciar` roda quando a porta do painel já é deste processo; `encerrar`, quando ele sai. */
export function ligarApps({ raiz, banco, env = process.env, agora = Date.now, estadoDe, portaDoPainel, abridor: dado = {} }) {
  const idioma = () => { try { return lerCliente(raiz).idioma; } catch { return "pt"; } };
  const cfg = enderecoDosApps(env, 0), aPorta = () => enderecoDosApps(env, portaDoPainel() ?? 8787).porta;
  const abridor = criarAbridor({ raiz, env, agora, portasFora: () => [portaDoPainel(), aPorta(), porta.porta()].filter(Boolean), matarOrfao: matarClaudeOrfao, aoFechar: (id) => porta.esquecer(id), ...dado });
  const porta = criarPortaDosApps({ alvo: abridor.alvo, tocar: abridor.tocar, agora, dominio: cfg.dominio, dominioDoPainel: cfg.dominioDoPainel, portaDeFora: cfg.portaDeFora, idioma });
  const escutar = () => porta.escutar(aPorta(), cfg.host);
  let saindo = null;
  return {
    apps: criarAppsDaEsteira({ raiz, banco, abridor, porta, escutar, estadoDe, idioma, env, agora }),
    iniciar: () => Promise.all([escutar(), abridor.recuperar()]).catch((e) => console.error(`Abrir o app: ${e?.message ?? e}`)),
    encerrar: () => (saindo ??= Promise.all([abridor.encerrar(), porta.fechar()])),
  };
}
