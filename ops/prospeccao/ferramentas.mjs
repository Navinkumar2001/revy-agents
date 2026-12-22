// As tools da prospecção que a Revy do dono tem no MCP do brain (ops/empresa/brain-mcp.mjs). O repo aberto não leva esta pasta:
// lá o lugar deste arquivo é de uma lista vazia (ops/aberto/no-lugar/).
import { ehDono } from "../empresa/brain.mjs";
import { criarProspeccao } from "../conexoes/prospeccao.mjs";
import { pausarAgente } from "./pausa.mjs";
import { chamarServico, pastaDoServico } from "./servico-comum.mjs";

export function ferramentasDaProspeccao({ raiz: RAIZ, pessoa: PESSOA, abrirBanco, texto }) {
  // Prospecção da Lacerda (servidor local na VPS): só o dono. Recusa do serviço volta como texto normal, para o
  // modelo contar ao dono; só quem não é o dono recebe erro.
  const soDono = () => { if (!ehDono(RAIZ, PESSOA)) throw new Error("só o dono pode usar a prospecção"); };
  const quando = (iso) => {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "";
    return new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d).replace(", ", " ");
  };
  const erroDaProspeccao = (erro) => ({
    fora: "o serviço da prospecção está fora do ar",
    "sem-token": "falta o PROSPECCAO_TOKEN no .env",
    "token-invalido": "o PROSPECCAO_TOKEN está errado: confira nos dois .env (brain e servidor da prospecção)",
    "agente-desligado": "o serviço da prospecção está sem agente pronto para esse modelo (o DeepSeek não subiu? reinicie o serviço da prospecção)",
    "entrada-invalida": "o pedido veio vazio ou com modelo inválido",
  }[erro] ?? `o serviço recusou (${erro ?? "resposta-inesperada"})`);
  // Modelo que o serviço usa: o da chamada, senão o padrão do ambiente (o Claude Code do painel define), senão nenhum.
  // `padrao: false` (desligar as respostas) não aplica o do ambiente: desligar não troca o modelo.
  const MODELOS = { deepseek: "DeepSeek", claude: "Claude" };
  const modeloDe = (a, { padrao = true } = {}) => {
    const valor = a.modelo ?? (padrao ? process.env.BRAIN_MCP_MODELO_PROSPECCAO : undefined);
    return Object.hasOwn(MODELOS, valor) ? valor : undefined;
  };
  // A descrição diz o padrão de verdade: o do ambiente quando válido, senão DeepSeek.
  const PADRAO_PROSPECCAO = Object.hasOwn(MODELOS, process.env.BRAIN_MCP_MODELO_PROSPECCAO) ? process.env.BRAIN_MCP_MODELO_PROSPECCAO : "deepseek";
  const OUTRO_PROSPECCAO = PADRAO_PROSPECCAO === "claude" ? "deepseek" : "claude";
  const SCHEMA_MODELO = {
    type: "string",
    enum: Object.keys(MODELOS),
    description: `só quando o dono disser ${MODELOS[OUTRO_PROSPECCAO]}: "${OUTRO_PROSPECCAO}". Sem isso, não mande: o padrão é ${MODELOS[PADRAO_PROSPECCAO]}`,
  };
  const linhaPedido = (rotulo, p) => p ? `${rotulo}: "${p.texto}", ${p.situacao}${p.situacao === "rodando" && p.inicio ? ` desde ${quando(p.inicio)}` : ""}${p.resumo ? `. ${p.resumo}` : ""}` : "";
  return [
    {
      name: "prospeccao_pedir",
      description: "Manda ao servidor da prospecção da Lacerda o pedido do dono, com as palavras dele (\"roda a prospecção\", \"caiu o PIX de X\", \"devolve X\"). Só o dono. Devolve o recibo ou o motivo da recusa; os avisos chegam no Telegram.",
      inputSchema: { type: "object", properties: { texto: texto("o pedido do dono, literal"), modelo: SCHEMA_MODELO }, required: ["texto"] },
      rodar: async (a) => {
        soDono();
        const prospeccao = criarProspeccao({ env: process.env });
        const r = await prospeccao.pedir(String(a.texto ?? ""), modeloDe(a));
        if (r.ok && r.pedido) {
          const id = String(r.pedido.id ?? "").slice(0, 8);
          const usado = MODELOS[r.pedido.modelo];
          const recibo = [`Pedido ${id} recebido, ${r.pedido.situacao ?? "rodando"}${usado ? `, no ${usado}` : ""}.`, "Respostas ligadas."];
          if (r.substituido) recibo.push(`Parei o anterior: "${r.substituido.texto}".`);
          recibo.push("Os avisos chegam no Telegram.");
          return recibo.join(" ");
        }
        return `Não enviei: ${erroDaProspeccao(r.erro)}.`;
      },
    },
    // As duas abaixo são para a rotina de horário da Revy: efeito local (uma linha no banco), sem "sim". Só com o módulo prospeccao ligado.
    ...[["prospeccao_pausar", true, "Pausa a prospecção de um agente: nenhuma abertura nem lembrete sai; as respostas a quem já conversa continuam. Só o dono.", "pausada"],
      ["prospeccao_retomar", false, "Tira a pausa da prospecção de um agente. Só o dono.", "retomada"]].map(([name, pausado, description, feito]) => ({
      name,
      description,
      inputSchema: { type: "object", properties: { agente: texto("id do agente de prospecção, por exemplo vendas") }, required: ["agente"] },
      rodar: async (a) => {
        soDono();
        const r = await pausarAgente({ banco: await abrirBanco(), raiz: RAIZ, agente: a.agente, pausado });
        // Retomar acorda o serviço para despachar já; serviço parado, ignora.
        if (!pausado) { try { await chamarServico(pastaDoServico(RAIZ), "/acordar", { agente: r.agente }, { prazoMs: 3000 }); } catch { /* sem serviço */ } }
        return `Prospecção ${feito} no agente ${r.agente}.`;
      },
    })),
    {
      name: "prospeccao_respostas",
      description: "Liga ou desliga o agente de respostas da prospecção da Lacerda. Ligado, ele responde as lojas que escreverem (o pedido também liga). Só o dono.",
      inputSchema: {
        type: "object",
        properties: { ligar: { type: "boolean", description: "true liga, false desliga" }, modelo: SCHEMA_MODELO },
        required: ["ligar"],
      },
      rodar: async (a) => {
        soDono();
        const r = await criarProspeccao({ env: process.env }).respostas(a.ligar === true, modeloDe(a, { padrao: a.ligar === true }));
        if (r.erro) return `Não mudei as respostas: ${erroDaProspeccao(r.erro)}.`;
        if (!r.ligado) return "Respostas desligadas.";
        return `Respostas ligadas. ${Number(r.esperando) || 0} lojas esperando${MODELOS[r.modelo] ? ` (${MODELOS[r.modelo]})` : ""}.`;
      },
    },
    {
      name: "prospeccao_parar",
      description: "Para tudo na prospecção da Lacerda: o pedido, o agente de respostas e o construtor, e deixa as respostas desligadas. Só o dono.",
      inputSchema: { type: "object", properties: {} },
      rodar: async () => {
        soDono();
        const prospeccao = criarProspeccao({ env: process.env });
        const r = await prospeccao.parar();
        if (r.erro) return `Não parei: ${erroDaProspeccao(r.erro)}.`;
        const parou = r.parou ?? {};
        const partes = [];
        if (parou.pedido) {
          const p = await prospeccao.pedido();
          const texto = p.ultimo?.id === parou.pedido ? p.ultimo.texto : String(parou.pedido);
          partes.push(`pedido "${texto}"`);
        }
        if (parou.respostas) partes.push("respostas");
        if (parou.construtor) partes.push("construtor");
        return `Parei: ${partes.length ? partes.join(", ") : "nada estava rodando"}. Respostas desligadas.`;
      },
    },
    {
      name: "prospeccao_estado",
      description: "Estado da prospecção da Lacerda: WhatsApp, respostas ligadas ou não e o pedido atual ou o último. Só o dono.",
      inputSchema: { type: "object", properties: {} },
      rodar: async () => {
        soDono();
        const e = await criarProspeccao({ env: process.env }).estado();
        if (e.erro) return `Não consegui o estado: ${erroDaProspeccao(e.erro)}.`;
        if (e.whatsapp === "fora") return "A prospecção está fora do ar.";
        const zap = { conectado: "conectado", qr: "esperando leitura do QR", carregando: "carregando" }[e.whatsapp] ?? e.whatsapp;
        const linhas = [`WhatsApp ${zap}.`];
        if (e.respostas) {
          linhas.push(`Respostas ${e.respostas.ligado ? "ligadas" : "desligadas"}, ${e.respostas.esperando} lojas esperando${MODELOS[e.respostas.modelo] ? ` (${MODELOS[e.respostas.modelo]})` : ""}.`);
        }
        // Sem `pedido`, o /pedido falhou: não dá para dizer que não houve pedido.
        if (!e.pedido) {
          linhas.push("Pedido: não consegui ler o pedido no serviço; tente de novo.");
          return linhas.join("\n");
        }
        const { atual, ultimo } = e.pedido;
        linhas.push(linhaPedido("Rodando", atual) || linhaPedido("Último", ultimo) || "Nenhum pedido ainda.");
        return linhas.join("\n");
      },
    },
  ];
}
