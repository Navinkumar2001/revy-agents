// O socket de verdade. Só o serviço chama, e só quando alguém conecta: o Baileys é carregado aqui dentro, na hora.
import { criarPastaPrivada } from "./comum.mjs";

// O log do Baileys pode trazer o conteúdo das mensagens: fica mudo.
const nada = () => {};
const mudo = { level: "silent", trace: nada, debug: nada, info: nada, warn: nada, error: nada, fatal: nada, child: () => mudo };
const FORA = /@(broadcast|newsletter|bot)$/;

export const opcoesDoSocket = ({ auth }) => ({
  auth,
  logger: mudo,
  // Sem isto o celular para de notificar: para o WhatsApp, a pessoa estaria lendo aqui.
  markOnlineOnConnect: false,
  // Só o histórico recente que o celular manda ao parear; o completo, não.
  syncFullHistory: false,
  shouldIgnoreJid: (jid) => FORA.test(String(jid ?? "")),
});

export async function abrirSocketDeVerdade(pasta) {
  criarPastaPrivada(pasta);
  const { makeWASocket, useMultiFileAuthState } = await import("baileys");
  const { state, saveCreds } = await useMultiFileAuthState(pasta);
  const s = makeWASocket(opcoesDoSocket({ auth: state }));
  // Ao desconectar a pasta some; uma gravação atrasada falha aqui e não derruba o serviço.
  s.ev.on("creds.update", () => { saveCreds().catch(() => {}); });
  return s;
}
