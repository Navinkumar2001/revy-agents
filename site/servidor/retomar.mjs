// Retoma o agente no Telegram depois que o dono decide um pedido pelo sino do painel.
import { spawn } from 'node:child_process';
import { textoDaRetomada } from '../../ops/aprovacao/aprovacao.mjs';
import { ambienteComRaizes, scriptDoMotor } from "../../ops/comum/raizes.mjs";

const DEZ_MIN = 600_000;

// Mesmo caminho do agente do painel: ops/agente/gateway.sh pelo bash do Git (o do PATH, no Windows, costuma ser o WSL).
// O texto começa com "Aprovado"/"Recusei", nunca com "/", então o bash não o converte em caminho.
export function retomarNoTelegram(raiz, r, decisao) {
  const chat = /:telegram:direct:(\d+)$/.exec(r.chave)?.[1];
  if (!chat) return Promise.reject(new Error('chave sem chat do Telegram'));
  const args = [scriptDoMotor('ops/agente/gateway.sh', { barra: true }), 'agent', '--agent', r.agente, '--session-key', r.chave, '--message', textoDaRetomada(r, decisao), '--deliver', '--reply-channel', 'telegram', '--reply-to', chat];
  return new Promise((resolve, reject) => {
    const filho = spawn('bash', args, { cwd: raiz, env: ambienteComRaizes(raiz), timeout: DEZ_MIN, killSignal: 'SIGKILL', stdio: 'ignore' });
    filho.on('error', reject);
    filho.on('close', (codigo) => (codigo === 0 ? resolve() : reject(new Error(`saiu com ${codigo}`))));
  });
}
