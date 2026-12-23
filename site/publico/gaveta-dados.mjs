// Gaveta de ajustes do chat (gaveta-ajustes.mjs): o que ela mostra, sem `document`. A cor da conversa, o corpo do salvar das
// instruções (o mesmo da tela Configurar) e as linhas de resumo, cada uma só quando há o que dizer.
import { tx } from './idioma.mjs';
import { rotuloDaEtapa } from './esteira-conversa.mjs';
import { nomeDaConta } from './nomes-contas.mjs';

export const CORES = Object.freeze([
  { nome: tx('Azul'), cor: '#4f7df3' }, { nome: tx('Violeta'), cor: '#8b5cf6' }, { nome: 'Verde-mar', cor: '#14b8a6' }, { nome: tx('Petróleo'), cor: '#0ea5c6' },
  { nome: tx('Rosa'), cor: '#e25c9e' }, { nome: tx('Âmbar'), cor: '#e0a020' }, { nome: tx('Coral'), cor: '#ef6b4d' }, { nome: tx('Grafite'), cor: '#8a8f98' },
]);
const HEX = /^#[0-9a-f]{6}$/i;
// Sem escolha: azul no agente que trabalha por cards, grafite no resto (a Revy incluída) e no Desenvolvedor com o chat ligado, onde a cor
// é só a de quem está com a tarefa (chat-tarefas.css).
export const corDoAgente = (a) => (typeof a?.cor === 'string' && HEX.test(a.cor) ? a.cor.toLowerCase() : a?.esteira && a.esteira.chat !== true ? '#4f7df3' : '#8a8f98');
export const nomeDaCor = (cor) => CORES.find((c) => c.cor === String(cor).toLowerCase())?.nome ?? tx('Outra');

// O salvar de /api/agentes/salvar com as instruções novas. Esteira, prospecção, papel, grupo, aprende e cor não vão: o servidor
// mantém os gravados.
export const salvarInstrucoes = (a, instrucoes) => ({ nome: a.nome, personagem: a.personagem, faz: a.faz ?? '', instrucoes: String(instrucoes).trim(), contas: (a.contas ?? []).map((c) => c.id) });

const contar = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
// As linhas de resumo da gaveta: { chave, rotulo, valor }. `rotinas` null é o módulo desligado (a linha some).
export function linhasDaGaveta(a, { rotinas = null } = {}) {
  const linhas = [];
  const etapas = a?.esteira?.etapas;
  if (etapas && typeof etapas === 'object') {
    const ligadas = Object.entries(etapas).filter(([, v]) => v === true).map(([id]) => rotuloDaEtapa(id));
    if (ligadas.length) linhas.push({ chave: 'trabalha', rotulo: tx('Como ele trabalha'), valor: ligadas.join(', ') });
  }
  if (Array.isArray(rotinas)) {
    const n = rotinas.filter((r) => r?.agente === a.id || (a.revy && r?.agente == null)).length;
    if (n) linhas.push({ chave: 'rotinas', rotulo: tx('Rotinas'), valor: contar(n, tx('rotina'), tx('rotinas')) });
  }
  const contas = (a?.contas ?? []).map(nomeDaConta);
  linhas.push({ chave: 'contas', rotulo: tx('Contas'), valor: contas.length ? contas.join(', ') : tx('Nenhuma') });
  linhas.push({ chave: 'canais', rotulo: tx('Canais'), valor: a?.telegram?.usuario ? tx`Telegram @${a.telegram.usuario}` : tx('Só o painel') });
  const quem = (a?.quem ?? []).map((q) => q.nome).filter(Boolean);
  linhas.push({ chave: 'quem', rotulo: tx('Quem fala com ele'), valor: quem.length ? quem.join(', ') : tx('Só você') });
  linhas.push({ chave: 'permissoes', rotulo: tx('Permissões'), valor: tx('Acesso completo') });
  return linhas;
}

// O caderno do agente na memória do dono (/api/perfil/memoria). `agenteId` null é a Revy. Agente de cards não tem caderno.
export const cadernoDoAgente = (memoria, agenteId) => (Array.isArray(memoria?.agentes) ? memoria.agentes.find((c) => c.id === (agenteId ?? 'revy')) ?? null : null);

// "Me avisar" (o push deste agente para quem está no painel; ops/operacao/aviso-de-agente.mjs). A ordem é a da tela.
export const NIVEIS_DE_AVISO = Object.freeze([
  { nivel: 'tudo', rotulo: tx('Tudo'), explica: tx('Cada resposta pronta e cada novidade, como PR pronta ou no ar.') },
  { nivel: 'precisa', rotulo: tx('Quando precisar de você'), explica: tx('Só o que espera você: pergunta, plano para aprovar, PR pronta, travou.') },
  { nivel: 'nada', rotulo: tx('Nada'), explica: tx('Nenhum push deste agente. O sino e o Telegram continuam.') },
]);
// Sem escolha gravada vale "Quando precisar de você", para todo agente (o mesmo NIVEL_PADRAO do servidor, aviso-de-agente.mjs).
export const NIVEL_PADRAO_DE_AVISO = 'precisa';
export const rotuloDoNivel = (nivel) => (NIVEIS_DE_AVISO.find((n) => n.nivel === nivel) ?? NIVEIS_DE_AVISO.find((n) => n.nivel === NIVEL_PADRAO_DE_AVISO)).rotulo;
