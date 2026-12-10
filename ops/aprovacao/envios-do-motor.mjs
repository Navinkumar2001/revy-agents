// Os envios fora da conversa para quem roda fora do gateway (painel, timer e o processo da delegação). Fica à parte para
// retomar-pedido.mjs e ops/agente/delegacao.mjs usarem os mesmos sem um importar o outro.
import { configDoTelegram, enviarTelegram } from "../canal/telegram.mjs";
import { enviarWhatsapp } from "../canal/whatsapp.mjs";
import { lerPessoas } from "../pessoas/pessoa.mjs";

// Os mesmos envios que o gancho do plugin entrega a enviarForaDaConversa.
export function enviosDoMotor(raiz, { ambiente = process.env } = {}) {
  return {
    enviarAoDono: async (texto) => {
      const cfg = configDoTelegram(ambiente, lerPessoas(raiz));
      if (!cfg) throw new Error("Telegram não configurado");
      await enviarTelegram(cfg, { para: "dono", texto });
    },
    enviarPeloZap: (destino, texto) => enviarWhatsapp(destino, texto, { raiz, env: ambiente }),
  };
}
