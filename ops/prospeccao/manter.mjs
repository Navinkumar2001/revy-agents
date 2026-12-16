// O que o timer faz pelo serviço da prospecção: a cada minuto, se algum agente está conectado e o serviço não está de pé
// (a máquina religou, o processo caiu), liga o serviço. Sem ninguém conectado, nada sobe.
import { moduloLigado } from "../comum/cliente.mjs";
import { servicoVivo } from "../conexoes/whatsapp-pessoal/manter.mjs";
import { subir as subirDeVerdade } from "../operacao/servico.mjs";
import { lerSituacoes, MODULO, pastaDoServico, SERVICO } from "./servico-comum.mjs";

// O painel usa o mesmo teste de "serviço de pé" do timer.
export { servicoVivo };

export function manterServico(raiz, { pasta = pastaDoServico(raiz), vivo = servicoVivo, subir = subirDeVerdade } = {}) {
  if (!moduloLigado(MODULO, raiz)) return "desligado";
  if (!Object.values(lerSituacoes(pasta)).some((s) => s?.situacao === "ligada")) return "ninguem";
  if (vivo(pasta)) return "de-pe";
  return subir(SERVICO, { raiz }) ? "subiu" : "nao-subiu";
}
