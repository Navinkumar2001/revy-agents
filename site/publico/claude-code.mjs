// Claude Code no seletor do Chat: rota por modelo e a bolinha de estado (logado / login expirou / binário ausente).
export const CLAUDE_CODE = 'claude-code';
// O mesmo Claude Code com o DeepSeek do OpenCode Go: sem conta nem login (a chave fica na VPS), então sem bolinha e sem seletor de conta.
export const CLAUDE_CODE_DEEPSEEK = 'claude-code-deepseek';
export const CLAUDE_CODE_EMBER = 'claude-code-ember';
export const ehClaudeCode = ref => ref === CLAUDE_CODE || ref === CLAUDE_CODE_DEEPSEEK || ref === CLAUDE_CODE_EMBER;
export const usaConta = ref => ref === CLAUDE_CODE;
export const rotaDaMensagem = ref => ehClaudeCode(ref) ? '/api/claude-code/mensagem' : '/api/agente/mensagem';
export const rotaDeCancelar = claudeCode => claudeCode ? '/api/claude-code/cancelar' : '/api/agente/cancelar';
export const rotaDoResumo = ref => ehClaudeCode(ref) ? '/api/claude-code/resumir' : '/api/agente/resumir';

// O Claude Code leva o que o chat do agente leva: texto, anexos, a skill escolhida (sempre chamada, como no gateway), o projeto
// da conversa e o resumo da conversa que ela continua. Criação, tela e navegador seguem só no gateway.
// A conta só vai quando as contas estão ligadas (o seletor existe); sem ela o servidor usa a pessoal.
// O modelo só vai quando não é o Claude Code de sempre (o servidor assume 'claude-code').
export const corpoDoClaudeCode = ({ texto, conversa, esforco, conta, anexos, modelo, agente, skill, projeto, resumo }) => ({ texto, conversa, ...(agente && { agente }), ...(esforco && { esforco }), ...(conta && { conta }), ...(anexos?.length && { anexos }), ...(skill && { skill, chamada: true }), ...(projeto && { projeto }), ...(resumo && { resumo }), ...(modelo && modelo !== CLAUDE_CODE && { modelo }) });
// O pedido de resumo de uma conversa do Claude Code: a mesma conversa, agente, conta e modelo do envio.
export const corpoDoResumoClaudeCode = ({ conversa, conta, modelo, agente }) => ({ conversa, ...(agente && { agente }), ...(conta && { conta }), ...(modelo && modelo !== CLAUDE_CODE && { modelo }) });

const ROTULOS = {
  logado: ['logado', 'Claude Code conectado.'],
  expirou: ['login expirou', 'O login do Claude Code expirou. Entre de novo em Meu perfil, Contas do Claude.'],
  ausente: ['não instalado', 'O Claude Code não está instalado. Avise quem instalou a Revy.'],
};
// Estado desconhecido ou torto vale "login expirou" (mesma regra do servidor).
export function bolinha(estado) {
  const chave = Object.hasOwn(ROTULOS, estado?.estado) ? estado.estado : 'expirou';
  const [rotulo, dica] = ROTULOS[chave];
  return { chave, classe: `cv-cc-${chave}`, rotulo, dica: chave === 'logado' ? dica : (typeof estado?.dica === 'string' && estado.dica ? estado.dica : dica) };
}
export const podeEnviar = estado => estado?.estado === 'logado';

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

// Qual conta a conversa usa: escolha à mão > skill > projeto > padrão geral > pessoal. Conta que sumiu do registro
// é pulada com aviso. A mesma regra de ops/claude-code/contas.mjs (contaEfetiva), aqui para o navegador.
const NOME_CONTA = /^[a-z0-9][a-z0-9-]{0,30}$/;
export function contaDaConversa({ contas, padrao, escolhida, skill, projeto } = {}) {
  const nomes = new Set(['pessoal']);
  for (const c of Array.isArray(contas) ? contas : []) if (typeof c?.nome === 'string' && NOME_CONTA.test(c.nome)) nomes.add(c.nome);
  const pedidos = [escolhida, skill, projeto, padrao].filter((v) => typeof v === 'string' && v.trim() !== '');
  const conta = pedidos.find((v) => nomes.has(v)) ?? 'pessoal';
  const i = pedidos.indexOf(conta);
  const perdida = (i === -1 ? pedidos : pedidos.slice(0, i)).find((v) => !nomes.has(v));
  return { conta, aviso: perdida ? `A conta ${perdida} não existe mais; usando ${conta}.` : null };
}

// A opção do seletor: "trabalho · 5 horas: 34% · semana: 65%"; janela sem leitura fica de fora.
export function rotuloDaConta(conta) {
  const j = conta?.limites?.janelas ?? {};
  const pct = (janela, rotulo) => (Number.isFinite(janela?.uso) ? `${rotulo}: ${Math.round(janela.uso * 100)}%` : null);
  return [conta?.nome ?? '', pct(j.cincoHoras, '5 horas'), pct(j.seteDias, 'semana')].filter(Boolean).join(' · ');
}
