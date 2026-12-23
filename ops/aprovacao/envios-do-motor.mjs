// Os envios fora da conversa para quem roda fora do gateway (painel, timer e o processo da delegação). Fica à parte para
// retomar-pedido.mjs e ops/agente/delegacao.mjs usarem os mesmos sem um importar o outro.
import { configDoTelegram, enviarTelegram } from "../canal/telegram.mjs";
import { enviarAPessoaNoTelegram, enviarPeloBotDoAgente } from "../canal/telegram-pessoas.mjs";
import { enviarWhatsapp } from "../canal/whatsapp.mjs";
import { lerVariaveis } from "../comum/env-arquivo.mjs";
import { lerPessoas } from "../pessoas/pessoa.mjs";

// O processo da delegação herda o ambiente do MCP do brain, que o OpenClaw não enche com o do gateway: o token do bot só está no
// .env do workspace (como o banco, que também cai no .env). Do .env entram só as variáveis TELEGRAM_* (o que configDoTelegram lê);
// o ambiente do processo vence.
function ambienteComEnv(raiz, ambiente) {
  let doArquivo = {};
  try { doArquivo = Object.fromEntries(Object.entries(lerVariaveis(raiz)).filter(([nome]) => /^TELEGRAM_/.test(nome))); } catch { /* sem .env */ }
  return { ...doArquivo, ...ambiente };
}

// Os mesmos envios que o gancho do plugin entrega a enviarForaDaConversa.
export function enviosDoMotor(raiz, { ambiente = process.env } = {}) {
  const env = ambienteComEnv(raiz, ambiente);
  return {
    // `cru` (opcional): sem Markdown nem prévia de link (texto de terceiro; ops/canal/telegram.mjs).
    enviarAoDono: async (texto, { cru = false } = {}) => {
      const cfg = configDoTelegram(env, lerPessoas(raiz));
      if (!cfg) throw new Error("Telegram não configurado");
      await enviarTelegram(cfg, { para: "dono", texto, cru });
    },
    enviarAPessoa: (alvo, texto) => enviarAPessoaNoTelegram(raiz, alvo, texto, { ambiente: env }),
    enviarPeloBot: (alvo, texto, mais = {}) => enviarPeloBotDoAgente(raiz, alvo, texto, { ...mais, ambiente: env }),
    enviarPeloZap: (destino, texto) => enviarWhatsapp(destino, texto, { raiz, env: ambiente }),
  };
}
