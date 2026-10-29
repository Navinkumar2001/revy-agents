// Retoma o agente no WhatsApp depois que o dono decide um pedido pelo sino do painel.
import { spawn } from 'node:child_process';
import { numeroParaEnvio } from '../../ops/whatsapp/whatsapp.mjs';
import { estadoDoOpenClaw } from '../../ops/operacao/consumo.mjs';
import { textoDaRetomada } from '../../ops/aprovacao/aprovacao.mjs';

const DEZ_MIN = 600_000;

// Mesmo caminho do agente do painel: ops/agente/gateway.sh pelo bash do Git (o do PATH, no Windows, costuma ser o WSL).
// O texto começa com "Aprovado"/"Recusei", nunca com "/", então o bash não o converte em caminho.
export function retomarNoWhatsapp(raiz, r, decisao) {
  const numero = /(\+\d+)$/.exec(r.chave)?.[1];
  if (!numero) return Promise.reject(new Error('chave sem número'));
  const args = ['ops/agente/gateway.sh', 'agent', '--agent', r.agente, '--session-key', r.chave, '--message', textoDaRetomada(r, decisao), '--deliver', '--reply-channel', 'whatsapp', '--reply-to', numeroParaEnvio(estadoDoOpenClaw(), numero)];
  return new Promise((resolve, reject) => {
    const filho = spawn('bash', args, { cwd: raiz, timeout: DEZ_MIN, killSignal: 'SIGKILL', stdio: 'ignore' });
    filho.on('error', reject);
    filho.on('close', (codigo) => (codigo === 0 ? resolve() : reject(new Error(`saiu com ${codigo}`))));
  });
}
