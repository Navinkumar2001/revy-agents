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
