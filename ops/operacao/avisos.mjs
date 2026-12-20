// O que o sino do painel mostra além dos pedidos de aprovação: resultado de rotina, lembrete, alerta e aviso de agente
// (ops/operacao/aviso-de-agente.mjs: PR pronta, travou, pergunta do card, lead esperando…, com o rosto do agente).
// Fica em estado/avisos.json (fora do git): os 50 mais recentes e o instante da última leitura.
// Registrar nunca derruba quem chama: o aviso do sino é cortesia, o canal real (Telegram) já saiu.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gravarAtomico } from "../comum/util.mjs";

const MAX_AVISOS = 50;
const MAX_TEXTO = 600;
export const TIPOS = ["rotina", "lembrete", "alerta", "agente"];
const ID_AGENTE = /^[a-z][a-z0-9-]{0,40}$/;
const MAX_ANTES = 4;

const arquivo = (raiz) => join(raiz, "estado", "avisos.json");

function ler(raiz) {
  try {
    const d = JSON.parse(readFileSync(arquivo(raiz), "utf8"));
    return { avisos: Array.isArray(d.avisos) ? d.avisos : [], lidoEm: Number(d.lidoEm) || 0 };
  } catch {
    return { avisos: [], lidoEm: 0 };
  }
}

// `link` (opcional): caminho deste painel que o sino abre ("/conversa?abrir=…"); outro site ou caminho estranho fica de fora.
// `agente` (opcional): de quem é o aviso; o sino mostra o rosto dele. `chave` (opcional): avisos com a mesma chave ainda não
// lidos viram um só, o mais novo, com o que veio antes em `antes` (vários passos do mesmo card não enchem o sino). `rotulo`
// (opcional): o nome curto do evento ("Travou"); é ele que vai para o `antes` do próximo, sem repetir o título do card.
const LINK_DO_PAINEL = /^\/(?!\/)[^\s\\]{0,300}$/;
export function registrarAviso(raiz, { tipo, titulo, texto = "", agora = Date.now(), link = null, agente = null, chave = null, rotulo = null }) {
  try {
    if (!TIPOS.includes(tipo)) return null;
    const d = ler(raiz);
    const junta = typeof chave === "string" && chave ? chave.slice(0, 120) : null;
    const velho = junta ? d.avisos.find((a) => a.chave === junta && a.quando > d.lidoEm) : null;
    const antes = velho ? [velho.rotulo ?? velho.titulo, ...(Array.isArray(velho.antes) ? velho.antes : [])].slice(0, MAX_ANTES) : [];
    const aviso = { id: `${agora.toString(36)}-${Math.random().toString(36).slice(2, 6)}`, tipo, titulo: String(titulo).slice(0, 120), texto: String(texto).slice(0, MAX_TEXTO), quando: agora,
      ...(typeof link === "string" && LINK_DO_PAINEL.test(link) && { link }), ...(typeof agente === "string" && ID_AGENTE.test(agente) && { agente }),
      ...(junta && { chave: junta }), ...(antes.length && { antes }), ...(typeof rotulo === "string" && rotulo.trim() && { rotulo: rotulo.trim().slice(0, 40) }) };
    gravarAtomico(arquivo(raiz), JSON.stringify({ ...d, avisos: [...d.avisos.filter((a) => a !== velho), aviso].slice(-MAX_AVISOS) }));
    return aviso;
  } catch {
    return null;
  }
}

// Mais recentes primeiro; `novos` conta o que chegou depois da última leitura.
export function lerAvisos(raiz) {
  const { avisos, lidoEm } = ler(raiz);
  return { avisos: [...avisos].reverse(), novos: avisos.filter((a) => a.quando > lidoEm).length };
}

export function marcarLidos(raiz, agora = Date.now()) {
  const d = ler(raiz);
  gravarAtomico(arquivo(raiz), JSON.stringify({ ...d, lidoEm: agora }));
}
