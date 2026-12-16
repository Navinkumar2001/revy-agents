// O que o sino do painel mostra além dos pedidos de aprovação: resultado de rotina, lembrete e alerta.
// Fica em estado/avisos.json (fora do git): os 50 mais recentes e o instante da última leitura.
// Registrar nunca derruba quem chama: o aviso do sino é cortesia, o canal real (Telegram) já saiu.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { gravarAtomico } from "../comum/util.mjs";

const MAX_AVISOS = 50;
const MAX_TEXTO = 600;
export const TIPOS = ["rotina", "lembrete", "alerta"];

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
const LINK_DO_PAINEL = /^\/(?!\/)[^\s\\]{0,300}$/;
export function registrarAviso(raiz, { tipo, titulo, texto = "", agora = Date.now(), link = null }) {
  try {
    if (!TIPOS.includes(tipo)) return null;
    const d = ler(raiz);
    const aviso = { id: `${agora.toString(36)}-${Math.random().toString(36).slice(2, 6)}`, tipo, titulo: String(titulo).slice(0, 120), texto: String(texto).slice(0, MAX_TEXTO), quando: agora, ...(typeof link === "string" && LINK_DO_PAINEL.test(link) && { link }) };
    gravarAtomico(arquivo(raiz), JSON.stringify({ ...d, avisos: [...d.avisos, aviso].slice(-MAX_AVISOS) }));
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
