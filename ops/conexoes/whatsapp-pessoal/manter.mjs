// O que o timer faz pelo WhatsApp pessoal: a cada minuto, se alguém está conectado e o serviço não está de pé (o
// computador religou, o processo caiu), liga o serviço; a cada 15 minutos, apaga o que passou dos 90 dias.
// Sem ninguém conectado, nada sobe.
import { moduloLigado } from "../../comum/cliente.mjs";
import { subir as subirDeVerdade } from "../../operacao/servico.mjs";
import { lerServico, lerSituacoes, MODULO, pastaDoServico, SERVICO } from "./comum.mjs";
import { limparVelhas } from "./guarda.mjs";

export function servicoVivo(pasta) {
  const pid = lerServico(pasta)?.pid;
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e?.code === "EPERM"; }
}

export function manterServico(raiz, { pasta = pastaDoServico(raiz), vivo = servicoVivo, subir = subirDeVerdade } = {}) {
  if (!moduloLigado(MODULO, raiz)) return "desligado";
  if (!Object.values(lerSituacoes(raiz)).some((s) => s?.situacao === "ligada")) return "ninguem";
  if (vivo(pasta)) return "de-pe";
  return subir(SERVICO, { raiz }) ? "subiu" : "nao-subiu";
}

// A limpeza roda mesmo com o módulo desligado: quem desligou ainda pode ter mensagens guardadas.
export const limparDoTimer = (abrirBanco) => async (agora) => limparVelhas(await abrirBanco(), agora);
