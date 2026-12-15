// O estado do Telegram para o painel: o bot responde (getMe, guardado por 5 min) e quando saiu o último aviso.
// O token fica só no ambiente do servidor; nada dele sai daqui. Sem rede própria nos testes: `buscar` entra por injeção.
import { existsSync, readFileSync } from 'node:fs';
import { consultarBot } from '../../ops/canal/telegram.mjs';
import { arquivoCronsLog } from '../../ops/comum/caminhos.mjs';

const CACHE_MS = 5 * 60_000;

// A hora (ISO) da última rotina entregue, pelo crons.log; null se não há log ou nada foi entregue.
export function ultimoEnvio(raiz) {
  const arquivo = arquivoCronsLog(raiz);
  if (!existsSync(arquivo)) return null;
  let ultimo = null;
  for (const linha of readFileSync(arquivo, 'utf8').split('\n').slice(-500)) {
    try { const x = JSON.parse(linha); if (x?.entregue === true && typeof x.quando === 'string') ultimo = x.quando; } catch { /* linha torta */ }
  }
  return ultimo;
}

export function criarTelegram({ raiz, ambiente = process.env, buscar, agora = () => Date.now() }) {
  let guardado = null; // { ate, conectado, bot }
  return {
    // O bot mudou (conectado, trocado ou tirado): o getMe guardado valia para o de antes.
    esquecer() { guardado = null; },
    async estado() {
      if (!guardado || agora() >= guardado.ate) {
        const { conectado, bot } = await consultarBot(ambiente.TELEGRAM_BOT_TOKEN?.trim(), { buscar });
        guardado = { ate: agora() + CACHE_MS, conectado, bot };
      }
      let envio = null;
      try { envio = ultimoEnvio(raiz); } catch { /* sem leitura: nenhum envio conhecido */ }
      return { conectado: guardado.conectado, bot: guardado.bot, ultimoEnvio: envio };
    },
  };
}
