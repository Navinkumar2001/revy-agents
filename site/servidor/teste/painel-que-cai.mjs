// Painel de teste que cai no meio do turno (retomar-chat.test.mjs): os dois motores são falsos e nunca respondem, como um
// turno longo. O teste manda a mensagem, mata este processo com SIGKILL (o deploy, a queda) e sobe outro painel na mesma raiz.
// Uso: node painel-que-cai.mjs <raiz> <estado do openclaw>. Escreve {"porta":N} quando escuta.
import { criarServidor } from '../server.mjs';
import { criarAgente } from '../agente.mjs';
import { criarClaudeCode } from '../claude-code.mjs';

const [raiz, estado] = process.argv.slice(2);
const nunca = () => new Promise(() => {});
const ciclo = () => {
  const estados = new Map();
  return {
    estadoDe: (c) => estados.get(c) ?? null,
    preparar: async ({ conversa }) => { estados.set(conversa, { nome: null, repoTravado: false, iniciada: true }); return { cwd: raiz, branch: 'claude/teste', ub: false, primeira: false }; },
    iniciou: () => {}, parou: () => {}, consumirParado: () => false, guardar: async () => ({ guardou: false }), fechar: async () => ({ mudou: false }), limparParadas: async () => [], navegador: () => 'nenhum',
  };
};
// O Claude Code falso abre o turno, dá o controle do processo (para a mensagem do meio entrar) e fica trabalhando para sempre.
const rodar = (o) => { o.aoSessao?.('sess'); o.aoEvento({ tipo: 'passo', fase: 'inicio', id: 'p1', tool: 'Read', rotulo: 'Lendo arquivos' }); o.aoControle?.({ enviar: () => true, interromper: () => {} }); return nunca(); };
const conversas = new Proxy({ donaDe: async () => null, registrar: async () => ({}) }, { get: (o, k) => o[k] ?? (async () => null) });
const s = criarServidor({
  raiz, senha: 'x', env: { OPENCODE_API_KEY: 'chave-de-teste' }, estadoOpenClaw: estado, conversas, push: { avisar: async () => ({}), chavePublica: () => 'k' },
  agente: criarAgente({ raiz, perguntar: nunca, env: {} }),
  claudeCode: criarClaudeCode({ raiz, estadoPassos: () => estado, login: async () => ({ estado: 'logado', dica: '' }), rodar, ciclo: ciclo(), segredos: () => [] }),
  sincronizar: () => ({ status: 'ok' }), pausaSync: 0,
});
s.listen(0, '127.0.0.1', () => console.log(JSON.stringify({ porta: s.address().port })));
