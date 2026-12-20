// Retoma o agente no Telegram ou no WhatsApp depois que o dono decide um pedido pelo sino do painel.
import { spawn } from 'node:child_process';
import { caminhoDaDecisao, textoDaRetomada } from '../../ops/aprovacao/aprovacao.mjs';
import { entradaDoBotDaChave } from '../../ops/aprovacao/fora-da-conversa.mjs';
import { contaDaEntrada } from '../../ops/canal/telegram-pessoas.mjs';
import { contaDoZapDaEntrada, numeroParaEnvio } from '../../ops/canal/whatsapp.mjs';
import { estadoDoOpenClaw } from '../../ops/operacao/consumo.mjs';
import { ambienteComRaizes, scriptDoMotor } from "../../ops/comum/raizes.mjs";

const DEZ_MIN = 600_000;

// Mesmo caminho do agente do painel: ops/agente/gateway.sh pelo bash do Git (o do PATH, no Windows, costuma ser o WSL).
// O texto começa com "Aprovado"/"Recusei", nunca com "/", então o bash não o converte em caminho.
// Conversa com o bot de um agente: --reply-account leva a conta dele junto do canal e do chat. Sem ela, o OpenClaw 2026.9.6
// entrega pela conta padrão (o bot da Revy) mesmo na sessão do bot do agente. Se a conta saiu do gateway (bot desconectado,
// módulo desligado), a retomada não sai: nunca pelo bot da Revy. A Revy segue sem conta, como sempre.
// `iniciar` existe para o teste apontar para um processo falso.
export function retomarNoTelegram(raiz, r, decisao, { iniciar = spawn } = {}) {
  const chat = /:telegram:direct:(\d+)$/.exec(r.chave)?.[1];
  if (!chat) return Promise.reject(new Error('chave sem chat do Telegram'));
  const doBot = entradaDoBotDaChave(r.chave);
  const conta = doBot ? contaDaEntrada(raiz, doBot) : null;
  if (doBot && (doBot !== r.agente || !conta)) return Promise.reject(new Error('conversa com o bot de um agente que não está no gateway: a retomada não sai pelo bot da Revy'));
  const args = [scriptDoMotor('ops/agente/gateway.sh', { barra: true }), 'agent', '--agent', r.agente, '--session-key', r.chave, '--message', textoDaRetomada(r, decisao), '--deliver', '--reply-channel', 'telegram', ...(conta ? ['--reply-account', conta] : []), '--reply-to', chat];
  return new Promise((resolve, reject) => {
    const filho = iniciar('bash', args, { cwd: raiz, env: ambienteComRaizes(raiz), timeout: DEZ_MIN, killSignal: 'SIGKILL', stdio: 'ignore' });
    filho.on('error', reject);
    filho.on('close', (codigo) => (codigo === 0 ? resolve() : reject(new Error(`saiu com ${codigo}`))));
  });
}

// Igual à do Telegram, com o número da chave (e a forma dele que o WhatsApp aceita) como destino.
// Conversa com o número de um agente (agent:<pessoa>--<agente>:whatsapp:direct:<n>): sai pela conta dele (--reply-account);
// sem a conta no gateway, não sai, e nunca pelo número da Revy.
// `estado` e `iniciar` existem para o teste apontar para um estado e um processo falsos.
export function retomarNoWhatsapp(raiz, r, decisao, { estado = estadoDoOpenClaw(), iniciar = spawn } = {}) {
  const numero = /(\+\d+)$/.exec(r.chave)?.[1];
  if (!numero) return Promise.reject(new Error('chave sem número'));
  const doAgente = /^agent:([^:]+--[^:]+):whatsapp:direct:\+\d+$/.exec(r.chave)?.[1];
  const conta = doAgente ? contaDoZapDaEntrada(raiz, doAgente) : null;
  if (doAgente && (doAgente !== r.agente || !conta)) return Promise.reject(new Error('conversa com o número de um agente que não está no gateway: a retomada não sai pelo número da Revy'));
  const args = [scriptDoMotor('ops/agente/gateway.sh', { barra: true }), 'agent', '--agent', r.agente, '--session-key', r.chave, '--message', textoDaRetomada(r, decisao), '--deliver', '--reply-channel', 'whatsapp', ...(conta ? ['--reply-account', conta] : []), '--reply-to', numeroParaEnvio(estado, numero)];
  return new Promise((resolve, reject) => {
    const filho = iniciar('bash', args, { cwd: raiz, env: ambienteComRaizes(raiz), timeout: DEZ_MIN, killSignal: 'SIGKILL', stdio: 'ignore' });
    filho.on('error', reject);
    filho.on('close', (codigo) => (codigo === 0 ? resolve() : reject(new Error(`saiu com ${codigo}`))));
  });
}

// O canal sai da chave do pedido: o mesmo que o painel usa para decidir se o servidor retoma.
export function retomarNoCanal(raiz, r, decisao, opcoes) {
  return caminhoDaDecisao(r) === 'whatsapp' ? retomarNoWhatsapp(raiz, r, decisao, opcoes) : retomarNoTelegram(raiz, r, decisao, opcoes);
}
