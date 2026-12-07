// Claude Code no seletor do Chat: rota por modelo e a bolinha de estado (logado / login expirou / binário ausente).
export const CLAUDE_CODE = 'claude-code';
export const ehClaudeCode = ref => ref === CLAUDE_CODE;
export const rotaDaMensagem = ref => ehClaudeCode(ref) ? '/api/claude-code/mensagem' : '/api/agente/mensagem';
export const rotaDeCancelar = claudeCode => claudeCode ? '/api/claude-code/cancelar' : '/api/agente/cancelar';

// O Claude Code só leva texto, conversa e esforço: anexos, skill, projeto e criação são do agente.
export const corpoDoClaudeCode = ({ texto, conversa, esforco }) => ({ texto, conversa, ...(esforco && { esforco }) });

const ROTULOS = {
  logado: ['logado', 'Claude Code logado na VPS.'],
  expirou: ['login expirou', 'O login do Claude Code expirou: rode /login na VPS.'],
  ausente: ['binário ausente', 'O binário claude não está instalado na VPS.'],
};
// Estado desconhecido ou torto vale "login expirou" (mesma regra do servidor).
export function bolinha(estado) {
  const chave = Object.hasOwn(ROTULOS, estado?.estado) ? estado.estado : 'expirou';
  const [rotulo, dica] = ROTULOS[chave];
  return { chave, classe: `cv-cc-${chave}`, rotulo, dica: chave === 'logado' ? dica : (typeof estado?.dica === 'string' && estado.dica ? estado.dica : dica) };
}
export const podeEnviar = estado => estado?.estado === 'logado';

// "Liberar escrita": a conversa começa só lendo; o clique do dono deixa o Claude editar e o servidor commitar e empurrar.
// Um interruptor só (o botão não muda de lugar): o rótulo diz o estado, o clique troca.
export const escritaNoChat = escrita => escrita === true
  ? { ligada: true, rotulo: 'Escrita liberada', ligar: false, dica: 'Ligada: o Claude Code edita, roda testes e o servidor commita e empurra. Clique para voltar a só ler.' }
  : { ligada: false, rotulo: 'Só leitura', ligar: true, dica: 'O Claude Code só lê. Clique para liberar editar, commitar e empurrar.' };

// Uso de uma janela da conta, como o seletor mostra: "5h 34% · renova 21h". No mesmo dia vale a hora;
// em outro dia, o dia. Leitura com mais de 1 h avisa há quanto tempo foi lida.
const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const emSaoPaulo = (ms, opcoes) => Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Sao_Paulo', ...opcoes }).formatToParts(new Date(ms)).map((p) => [p.type, p.value]));
export function textoDoLimite({ janela, lidoEm } = {}, { rotulo = '', agora = Date.now() } = {}) {
  if (!janela || !Number.isFinite(janela.uso) || !Number.isFinite(janela.renovaEm)) return `${rotulo} sem dado`;
  const pct = Math.round(janela.uso * 100);
  const r = emSaoPaulo(janela.renovaEm, { day: 'numeric', month: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', hourCycle: 'h23' });
  const hoje = emSaoPaulo(agora, { day: 'numeric', month: 'numeric', year: 'numeric' });
  const mesmoDia = r.day === hoje.day && r.month === hoje.month && r.year === hoje.year;
  const renova = mesmoDia ? `${Number(r.hour)}h${r.minute === '00' ? '' : r.minute}` : `${Number(r.day)} ${MESES[Number(r.month) - 1]}`;
  const horas = Math.floor((agora - lidoEm) / 3_600_000);
  const lido = Number.isFinite(lidoEm) && agora - lidoEm > 3_600_000 ? ` · lido há ${horas} h` : '';
  return `${rotulo} ${pct}% · renova ${renova}${lido}`;
}
