// O print da prévia de cada lead novo, gerado antes de ele responder: a vitrine (vitrine.mjs) com o site do molde do nicho,
// o nome, a nota e a foto da loja, assinada pelo dono (`nome` dele em config/pessoas.json) ou, sem ele, pela persona do agente.
// Um lead por vez por instalação, pelo relógio de 60 s do serviço. O PNG fica em <pasta da prospecção>/prints/<id do lead>.png
// (nunca o nome da loja) e o lead guarda só `<id>.png`. O molde vem de `moldeDe`, que confere o caminho; o navegador filho
// (print.mjs) roda travado, sem JavaScript e sem rede.
import { existsSync, mkdirSync, readdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { lerCliente } from "../comum/cliente.mjs";
import { avisar } from "./avisos.mjs";
import { nomeSeguro } from "./chegada.mjs";
import { pastaDaProspeccao } from "./config.mjs";
import { guardarPrint } from "./etapas.mjs";
import { lerLead, mudarLead } from "./leads.mjs";
import { lerListas, listarNichos } from "./nichos.mjs";
import { nomeDoDono } from "../pessoas/pessoa.mjs";
import { gerarPrint as gerarPrintDeVerdade, moldeDe } from "./print.mjs";
import { assinaturaSegura } from "./vitrine.mjs";

const VITRINE = fileURLToPath(new URL("./vitrine.mjs", import.meta.url));

/** Quem assina a vitrine: o nome do dono da instalação; sem ele, a persona do agente (se for um nome curto); senão ninguém. */
export function assinaturaDaVitrine(raiz, listas) {
  return assinaturaSegura(nomeDoDono(raiz)) ?? assinaturaSegura(listas?.persona);
}

/**
 * @param {{ banco: object, raiz: string, casa?: string, agora?: () => number, gerarPrint?: Function, pastaDePrints?: (agente: string) => string }} opcoes
 */
export function criarPrints({
  banco, raiz, casa = homedir(), agora = Date.now, gerarPrint = gerarPrintDeVerdade,
  pastaDePrints = (agente) => join(pastaDaProspeccao(lerCliente(raiz), casa, agente), "prints"),
}) {
  let gerando = false;

  // Leads que podem precisar de print: do agente, WhatsApp, com abertura na fila ou já abordados, nicho com prévia "print".
  async function candidatos(agente, slugs) {
    const { rows } = await banco.consultar(
      `select l.id from prospeccao_leads l
       where l.agente = $1 and l.canal = 'whatsapp' and l.nicho = any($2) and l.grupo is distinct from 'site-fraco'
         and l.nota is not null and l.avaliacoes is not null and not l.assumida and l.etapa <> 'perdido'
         and (l.etapa in ('abordada', 'respondeu') or exists (
           select 1 from prospeccao_envios e where e.lead = l.id and e.tipo = 'abertura' and e.estado in ('na-fila', 'ensaio')))
         and not exists (select 1 from prospeccao_avisos a where a.lead = l.id and a.tipo = 'sem-print')
       order by l.id`, [agente, slugs]);
    return rows.map((r) => Number(r.id));
  }

  /** Gera o print de um lead (se algum precisa). Devolve `gerou`, `falhou` (duas falhas, aviso aberto), `molde`, `nada` ou `ocupado`. */
  async function passo(agente) {
    if (gerando) return "ocupado";
    gerando = true;
    try {
      const nichos = (await listarNichos(banco, agente, { estados: ["ativo"] })).filter((n) => n.previa === "print" && n.molde);
      if (!nichos.length) return "nada";
      const pasta = pastaDePrints(agente);
      const moldeRuim = new Set();
      for (const id of await candidatos(agente, nichos.map((n) => n.slug))) {
        const lead = await lerLead(banco, id);
        if (!lead || moldeRuim.has(lead.nicho)) continue;
        if (typeof lead.print === "string" && existsSync(join(pasta, lead.print))) continue;
        let pastaMolde;
        try { pastaMolde = moldeDe(raiz, nichos.find((n) => n.slug === lead.nicho).molde); } catch { continue; }
        const listas = await lerListas(banco, agente);
        const nome = nomeSeguro(lead, listas);
        const saida = join(pasta, `${id}.png`);
        let r = { ok: false, motivo: "falha" };
        if (nome) {
          mkdirSync(pasta, { recursive: true });
          const dados = { nome, nota: lead.nota, avaliacoes: lead.avaliacoes, cidade: lead.cidade ?? "", foto: lead.foto || null, assinatura: assinaturaDaVitrine(raiz, listas) };
          r = await gerarPrint({ pastaMolde, dados, saida });
          if (!r.ok && r.motivo !== "molde") r = await gerarPrint({ pastaMolde, dados: r.motivo === "foto" ? { ...dados, foto: null } : dados, saida });
        }
        if (r.ok) {
          await mudarLead(banco, id, (l) => guardarPrint(l, `${id}.png`));
          return "gerou";
        }
        if (r.motivo === "molde") {
          // O molde do nicho não passou na conferência: avisa o dono uma vez (sem dado de lead) e segue para os outros nichos.
          moldeRuim.add(lead.nicho);
          await avisar(banco, { agente, tipo: "molde-ruim", agora: new Date(agora()) });
          continue;
        }
        await avisar(banco, { agente, lead: id, tipo: "sem-print", agora: new Date(agora()) });
        return "falhou";
      }
      return moldeRuim.size ? "molde" : "nada";
    } finally { gerando = false; }
  }

  /** Um passo para cada agente, em fila: um print por vez na instalação. */
  async function rodada(agentes) {
    for (const agente of agentes) if ((await passo(agente)) === "gerou") return;
  }

  // Uma geração por agente e molde de cada vez (pedidos juntos dividem a mesma promessa); a falha vale por 30 s sem subir o Chromium de novo.
  const emAndamento = new Map(), falhas = new Map();
  const FALHA_MS = 30_000;

  /**
   * O print de amostra do molde ("Loja Exemplo", 4,8, 120 avaliações), guardado por molde e refeito se o molde mudou. Com `rascunho`
   * (a pasta já conferida de um molde que o agente propôs, `nome` = a pasta dele), a amostra é desse rascunho.
   */
  function amostra({ agente, molde, cidade, rascunho = null }) {
    const chave = `${agente}\n${rascunho ? `rascunho:${molde}` : molde}`;
    const falhou = falhas.get(chave);
    if (falhou && falhou.ate > agora()) return falhou.erro === undefined ? Promise.resolve(null) : Promise.reject(falhou.erro);
    if (!emAndamento.has(chave)) {
      const feito = gerarAmostra({ agente, molde, cidade, rascunho }).then(
        (arq) => { if (!arq) falhas.set(chave, { ate: agora() + FALHA_MS }); return arq; },
        (erro) => { falhas.set(chave, { ate: agora() + FALHA_MS, erro }); throw erro; },
      ).finally(() => emAndamento.delete(chave));
      emAndamento.set(chave, feito);
    }
    return emAndamento.get(chave);
  }
  async function gerarAmostra({ agente, molde, cidade, rascunho }) {
    const pastaMolde = rascunho ?? moldeDe(raiz, molde);
    const saida = join(pastaDePrints(agente), "..", "amostras", `${rascunho ? `rascunho-${molde}` : molde}.png`);
    // Refeito se o molde ou o desenho da vitrine mudou.
    const mudou = Math.max(statSync(VITRINE).mtimeMs, ...readdirSync(pastaMolde).filter((n) => /^(index\.html|styles\.css|molde\.json)$/.test(n)).map((n) => statSync(join(pastaMolde, n)).mtimeMs));
    if (existsSync(saida) && statSync(saida).mtimeMs >= mudou) return saida;
    mkdirSync(join(saida, ".."), { recursive: true });
    const assinatura = assinaturaDaVitrine(raiz, await lerListas(banco, agente));
    const r = await gerarPrint({ pastaMolde, dados: { nome: "Loja Exemplo", nota: 4.8, avaliacoes: 120, cidade: cidade ?? "", foto: null, assinatura }, saida });
    return r.ok ? saida : null;
  }

  return { passo, rodada, amostra };
}
