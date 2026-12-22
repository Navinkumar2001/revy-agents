// Claude Code no seletor do Chat: rota por modelo e a bolinha de estado (logado / login expirou / binário ausente).
import { tx } from './idioma.mjs';
import { textoUsado } from './limites-formato.mjs';
import { FUSO } from './fuso.mjs';
export const CLAUDE_CODE = 'claude-code';
// O mesmo Claude Code com o DeepSeek do OpenCode Go: sem conta nem login (a chave fica na VPS), então sem bolinha e sem seletor de conta.
export const CLAUDE_CODE_DEEPSEEK = 'claude-code-deepseek';
export const CLAUDE_CODE_EMBER = 'claude-code-ember';
export const ehClaudeCode = ref => ref === CLAUDE_CODE || ref === CLAUDE_CODE_DEEPSEEK || ref === CLAUDE_CODE_EMBER;
export const usaConta = ref => ref === CLAUDE_CODE;
export const rotaDaMensagem = ref => ehClaudeCode(ref) ? '/api/claude-code/mensagem' : '/api/agente/mensagem';
export const rotaDeCancelar = claudeCode => claudeCode ? '/api/claude-code/cancelar' : '/api/agente/cancelar';

// O Claude Code leva o que o chat do agente leva: texto, anexos, a skill escolhida (sempre chamada, como no gateway), o projeto
// da conversa e o resumo da conversa que ela continua. Criação, tela e navegador seguem só no gateway.
// A conta só vai quando as contas estão ligadas (o seletor existe); sem ela o servidor usa a pessoal.
// O modelo só vai quando não é o Claude Code de sempre (o servidor assume 'claude-code').
export const corpoDoClaudeCode = ({ texto, conversa, esforco, conta, anexos, modelo, agente, skill, projeto, resumo }) => ({ texto, conversa, ...(agente && { agente }), ...(esforco && { esforco }), ...(conta && { conta }), ...(anexos?.length && { anexos }), ...(skill && { skill, chamada: true }), ...(projeto && { projeto }), ...(resumo && { resumo }), ...(modelo && modelo !== CLAUDE_CODE && { modelo }) });

const ROTULOS = {
  logado: ['logado', tx('Claude conectado.')],
  expirou: [tx('login expirou'), tx('O login do Claude expirou. Entre de novo em Meu perfil, Contas do Claude.')],
  ausente: [tx('não instalado'), tx('O Claude não está instalado. Avise quem instalou a Revy.')],
};
const SEM_LOGIN = [tx('ainda não entrou'), tx('Entre na sua conta do Claude em Configurações.')];
// Estado desconhecido ou torto vale "login expirou" (mesma regra do servidor).
export function bolinha(estado) {
  const chave = Object.hasOwn(ROTULOS, estado?.estado) ? estado.estado : 'expirou';
  const [rotulo, dica] = chave === 'expirou' && estado?.nunca ? SEM_LOGIN : ROTULOS[chave];
  return { chave, classe: `cv-cc-${chave}`, rotulo, dica: chave === 'logado' ? dica : (typeof estado?.dica === 'string' && estado.dica ? estado.dica : dica) };
}
export const podeEnviar = estado => estado?.estado === 'logado';

// Uso de uma janela da conta, como o seletor mostra: "5h 34% · renova 21h". No mesmo dia vale a hora;
// em outro dia, o dia. Leitura com mais de 1 h avisa há quanto tempo foi lida.
const MESES = [tx('jan'), tx('fev'), tx('mar'), tx('abr'), tx('mai'), tx('jun'), tx('jul'), tx('ago'), tx('set'), tx('out'), tx('nov'), tx('dez')];
const noFuso = (ms, opcoes) => Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: FUSO, ...opcoes }).formatToParts(new Date(ms)).map((p) => [p.type, p.value]));
export function textoDoLimite({ janela, lidoEm } = {}, { rotulo = '', agora = Date.now() } = {}) {
  if (!janela || !Number.isFinite(janela.uso) || !Number.isFinite(janela.renovaEm)) return tx`${rotulo} sem dado`;
  const pct = Math.round(janela.uso * 100);
  const r = noFuso(janela.renovaEm, { day: 'numeric', month: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', hourCycle: 'h23' });
  const hoje = noFuso(agora, { day: 'numeric', month: 'numeric', year: 'numeric' });
  const mesmoDia = r.day === hoje.day && r.month === hoje.month && r.year === hoje.year;
  const renova = mesmoDia ? `${Number(r.hour)}h${r.minute === '00' ? '' : r.minute}` : `${Number(r.day)} ${MESES[Number(r.month) - 1]}`;
  const horas = Math.floor((agora - lidoEm) / 3_600_000);
  const lido = Number.isFinite(lidoEm) && agora - lidoEm > 3_600_000 ? tx` · lido há ${horas} h` : '';
  return tx`${rotulo} ${pct}% · renova ${renova}${lido}`;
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
  return { conta, aviso: perdida ? tx`A conta ${perdida} não existe mais; usando ${conta}.` : null };
}

// A opção do seletor, no mesmo formato da barra lateral: "trabalho · 5 horas: 34% usado · semana: 65% usado"; janela sem leitura fica de fora.
// A conta que já vem com a instalação se chama "pessoal" nos dados; as outras têm o nome que a pessoa deu.
export const nomeDoLogin = (nome) => (nome === 'pessoal' ? tx('pessoal') : nome);
export function rotuloDaConta(conta) {
  const j = conta?.limites?.janelas ?? {};
  return [nomeDoLogin(conta?.nome ?? ''), textoUsado(tx('5 horas'), j.cincoHoras?.uso), textoUsado(tx('semana'), j.seteDias?.uso)].filter(Boolean).join(' · ');
}
