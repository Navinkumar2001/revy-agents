// Claude Code no seletor do Chat: rota por modelo e a bolinha de estado (logado / login expirou / binário ausente).
export const CLAUDE_CODE = 'claude-code';
// O mesmo Claude Code com o DeepSeek do OpenCode Go: sem conta nem login (a chave fica na VPS), então sem bolinha e sem seletor de conta.
export const CLAUDE_CODE_DEEPSEEK = 'claude-code-deepseek';
export const ehClaudeCode = ref => ref === CLAUDE_CODE || ref === CLAUDE_CODE_DEEPSEEK;
export const usaConta = ref => ref === CLAUDE_CODE;
export const rotaDaMensagem = ref => ehClaudeCode(ref) ? '/api/claude-code/mensagem' : '/api/agente/mensagem';
// O modelo e o esforço que cada motor de agente usa (o servidor ignora o que o navegador mandar quando vai `agente`).
// openclaw responde com o padrão da conversa no painel; claude-code, pelo Claude Code com o DeepSeek; claude, pelo Claude Code.
export const escolhaDoAgente = (motor, padrao) => motor === 'claude-code' ? { modelo: CLAUDE_CODE_DEEPSEEK, esforco: 'high' }
  : motor === 'claude' ? { modelo: CLAUDE_CODE, esforco: 'high' } : { modelo: padrao?.modelo ?? null, esforco: padrao?.esforco ?? 'max' };
export const agenteSoClaudeCode = motor => motor === 'claude-code' || motor === 'claude';
export const rotaDeCancelar = claudeCode => claudeCode ? '/api/claude-code/cancelar' : '/api/agente/cancelar';

// O Claude Code só leva texto, conversa e esforço: anexos, skill, projeto e criação são do agente.
// A conta só vai quando as contas estão ligadas (o seletor existe); sem ela o servidor usa a pessoal.
// O modelo só vai quando não é o Claude Code de sempre (o servidor assume 'claude-code').
export const corpoDoClaudeCode = ({ texto, conversa, esforco, conta, anexos, modelo, agente }) => ({ texto, conversa, ...(agente && { agente }), ...(esforco && { esforco }), ...(conta && { conta }), ...(anexos?.length && { anexos }), ...(modelo && modelo !== CLAUDE_CODE && { modelo }) });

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

// A opção do seletor: "trabalho · 5h 34% · 7d 65%"; janela sem leitura fica de fora.
export function rotuloDaConta(conta) {
  const j = conta?.limites?.janelas ?? {};
  const pct = (janela, rotulo) => (Number.isFinite(janela?.uso) ? `${rotulo} ${Math.round(janela.uso * 100)}%` : null);
  return [conta?.nome ?? '', pct(j.cincoHoras, '5h'), pct(j.seteDias, '7d')].filter(Boolean).join(' · ');
}
