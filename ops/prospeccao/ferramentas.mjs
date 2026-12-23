// As tools da prospecção que a Revy do dono tem no MCP do brain (ops/empresa/brain-mcp.mjs).
import { ehDono } from "../empresa/brain.mjs";
import { pausarAgente } from "./pausa.mjs";
import { chamarServico, pastaDoServico } from "./servico-comum.mjs";

export function ferramentasDaProspeccao({ raiz: RAIZ, pessoa: PESSOA, abrirBanco, texto }) {
  const soDono = () => { if (!ehDono(RAIZ, PESSOA)) throw new Error("só o dono pode usar a prospecção"); };
  return [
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
  ];
}
