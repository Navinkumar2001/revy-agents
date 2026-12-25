// Respostas inventadas de /api/monitor, /api/monitor/erros, /api/monitor/turno e /api/estado, no formato exato das rotas,
// para os testes de tela do Monitor. "Hoje" é 24 dez 2026, no fuso do painel.
export const AGORA = Date.parse('2026-12-24T18:00:00.000Z');
const conv = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
// dia, respostas, falhas, tempo normal (s), dólares
const DIAS = [['11-25', 0, 0, null, 0], ['11-26', 0, 0, null, 0], ['11-27', 0, 0, null, 0], ['11-28', 0, 0, null, 0], ['11-29', 1, 0, 3.9, 0.01], ['11-30', 10, 0, 18.6, 0.1], ['12-01', 28, 0, 42.6, 0.27], ['12-02', 23, 0, 33.6, 0.22], ['12-03', 7, 1, 81.7, 0.1], ['12-04', 3, 0, 154.5, 0.1],
  ['12-05', 2, 0, 68.4, 0.05], ['12-06', 2, 0, 211.2, 0.12], ['12-07', 31, 0, 33.6, 0.3], ['12-08', 3, 0, 241.3, 0.15], ['12-09', 18, 0, 42.5, 0.18], ['12-10', 3, 0, 360.9, 0.21], ['12-11', 8, 1, 17.3, 0.08], ['12-12', 6, 0, 215.2, 0.16], ['12-13', 16, 0, 21.5, 0.15], ['12-14', 17, 1, 59.3, 0.18],
  ['12-15', 3, 1, 579.3, 0.32], ['12-16', 43, 1, 11.2, 0.39], ['12-17', 10, 1, 136, 0.16], ['12-18', 17, 0, 59.3, 0.18], ['12-19', 13, 0, 102.3, 0.17], ['12-20', 77, 1, 9.5, 0.7], ['12-21', 52, 1, 25.9, 0.48], ['12-22', 162, 24, 5.3, 1.46], ['12-23', 34, 0, 45.3, 0.33], ['12-24', 82, 0, 25.7, 0.75]]
  .map(([d, n, falhas, t, custo]) => ({ dia: `2026-${d}`, n, falhas, tempo: t === null ? null : t * 1000, custo, tokens: n * 73_000 }));
const POR_HORA = { 1: [3, 17.2], 2: [2, 1415], 4: [7, 47.7], 6: [7, 49], 8: [1, 225.2], 9: [1, 405], 13: [1, 10.5], 15: [4, 23.3], 16: [2, 186.3], 17: [5, 29.5], 18: [6, 92.2], 19: [30, 25], 20: [8, 5.9], 21: [3, 12.1], 22: [1, 106.9], 23: [1, 176.1] };
const HORAS = Array.from({ length: 24 }, (_, hora) => ({ hora, n: POR_HORA[hora]?.[0] ?? 0, falhas: 0, tempo: POR_HORA[hora] ? POR_HORA[hora][1] * 1000 : null, custo: Math.round((POR_HORA[hora]?.[0] ?? 0) * 0.9) / 100, tokens: (POR_HORA[hora]?.[0] ?? 0) * 73_000 }));
const PARTES = [['revy', 0.46], ['desenvolvedor', 0.22], ['divulgacao', 0.17], ['horta', 0.15]];
const soma = (l, k) => l.reduce((n, x) => n + (x[k] ?? 0), 0);

// Os dados no formato do servidor para um período, um agente e um dia.
export function monitor({ periodo = 7, agente = null, dia = null } = {}) {
  const fatia = agente ? PARTES.find(([id]) => id === agente)?.[1] ?? 0 : 1;
  const serie = (periodo === 1 ? HORAS : DIAS.slice(-periodo)).map((x) => ({ ...x, n: Math.round(x.n * fatia), falhas: Math.round(x.falhas * fatia), custo: x.custo * fatia, tokens: x.tokens * fatia }));
  const vale = dia ? serie.filter((x) => x.dia === dia) : serie, n = soma(vale, 'n'), falhas = soma(vale, 'falhas');
  const resumo = { 1: [25_700, 179_400], 7: [12_400, 180_400], 30: [16_500, 264_000] }[periodo];
  const motivos = falhas ? [
    { agente: 'revy', motivo: 'tempo', n: Math.max(1, falhas - 7), ultimo: { id: 812, quando: '2026-12-22T22:10:00.000Z', conversa: conv(1), titulo: 'Compara esses três planos de celular para mim' } },
    { agente: 'desenvolvedor', motivo: 'login', n: 5, ultimo: { id: 790, quando: '2026-12-22T21:02:00.000Z', conversa: conv(2), titulo: 'Por que o build da loja está falhando?' } },
    { agente: 'horta', motivo: 'conexao', n: 2, ultimo: { id: 777, quando: '2026-12-21T13:40:00.000Z', conversa: null, titulo: null } }].filter((f) => !agente || f.agente === agente) : [];
  return {
    periodo, inicio: '2026-11-29T12:00:00.000Z',
    total: { n, falhas, tempo: dia ? vale[0]?.tempo ?? null : resumo[0], p90: resumo[1], custo: soma(vale, 'custo'), tokens: soma(vale, 'tokens') },
    anterior: periodo === 30 ? null : { n: periodo === 7 ? Math.round(103 * fatia) : 34, falhas: 1, tempo: 59_000, p90: 400_000, custo: 1.2, tokens: 900_000 },
    serie,
    agentes: PARTES.filter(([id]) => !agente || id === agente).map(([id, p], i) => ({ id, n: Math.round(n * (agente ? 1 : p)), falhas: i ? Math.round(falhas * 0.1) : falhas - 3 * Math.round(falhas * 0.1), tempo: [12_000, 41_000, 20_000, 7_400][i], custo: soma(vale, 'custo') * (agente ? 1 : p), tokens: Math.round(soma(vale, 'tokens') * (agente ? 1 : p)) })),
    ferramentas: [{ nome: 'Olhando o GitHub', n: 188, erros: 41 }, { nome: 'Lendo as anotações', n: 565, erros: 64 }, { nome: 'Procurando nos arquivos', n: 199, erros: 21 }, { nome: 'Lendo arquivos', n: 548, erros: 25 }, { nome: 'Rodando um comando', n: 933, erros: 38 }],
    falhas: motivos,
    rotinas: [{ id: 'r1', nome: 'Resumo da manhã', agente: 'revy', dias: ['ok', 'ok', 'ok', 'ok', 'ok', 'ok', 'ok'] }, { id: 'r2', nome: 'Conferir os posts', agente: 'divulgacao', dias: ['sem', 'sem', 'ok', 'ok', 'falhou', 'ok', 'ok'] },
      { id: 'r3', nome: 'Regar a horta e conferir a umidade de cada canteiro', agente: 'horta', dias: ['sem', 'sem', 'sem', 'sem', 'ok', 'sem', 'sem'] }, { id: 'r4', nome: 'Revisar PRs novas', agente: 'desenvolvedor', dias: ['ok', 'ok', 'ok', 'ok', 'falhou', 'ok', 'ok'] }].filter((r) => !agente || r.agente === agente),
    fabrica: !agente || agente === 'desenvolvedor' ? { cards: 3, etapas: [['grill', 6], ['produto', 4], ['design', 9], ['dev', 31], ['review', 8], ['seguranca', 3], ['qa', 12]].map(([etapa, min]) => ({ etapa, ms: min * 60_000 })) } : null,
  };
}
// Instalação nova: a tabela vazia.
export const VAZIO = { periodo: 7, inicio: null, total: { n: 0, falhas: 0, tempo: null, p90: null, custo: null, tokens: 0 }, anterior: null, serie: DIAS.slice(-7).map((x) => ({ dia: x.dia, n: 0, falhas: 0, tempo: null, custo: 0, tokens: 0 })), agentes: [], ferramentas: [], falhas: [], rotinas: [], fabrica: null };

const ITENS = [
  { fonte: 'ferramenta', agente: 'desenvolvedor', canal: null, nome: 'Olhando o GitHub', motivo: null, erro: null, n: 41, primeira: '2026-12-18T12:00:00.000Z', ultima: '2026-12-24T16:20:00.000Z', turnos: [790, 788], conversa: null, resolver: 'conexao', alvo: 'github' },
  { fonte: 'rotina', agente: 'divulgacao', canal: 'rotina', nome: 'Conferir os posts', motivo: 'tempo', erro: 'O modelo demorou demais.', n: 1, primeira: '2026-12-22T11:00:00.000Z', ultima: '2026-12-22T11:00:00.000Z', turnos: [801], conversa: null, resolver: 'rotina', alvo: 'r2', rotina: 'r2' },
  { fonte: 'rotina', agente: 'desenvolvedor', canal: 'rotina', nome: 'Revisar PRs novas', motivo: 'login', erro: 'O modelo recusou o acesso.', n: 1, primeira: '2026-12-22T10:00:00.000Z', ultima: '2026-12-22T10:00:00.000Z', turnos: [], conversa: null, resolver: 'login', alvo: null, rotina: 'r4' },
  { fonte: 'resposta', agente: 'revy', canal: 'painel', nome: null, motivo: 'tempo', erro: 'O modelo demorou demais.', n: 19, primeira: '2026-12-22T20:00:00.000Z', ultima: '2026-12-22T22:10:00.000Z', turnos: [812, 811, 809], conversa: conv(1), resolver: null, alvo: null },
  { fonte: 'resposta', agente: 'desenvolvedor', canal: 'telegram', nome: null, motivo: 'login', erro: null, n: 5, primeira: '2026-12-21T20:00:00.000Z', ultima: '2026-12-22T21:02:00.000Z', turnos: [790], conversa: conv(2), resolver: 'login', alvo: null },
  { fonte: 'resposta', agente: 'desenvolvedor', canal: 'fabrica', nome: null, motivo: 'limite', erro: null, n: 1, primeira: '2026-12-22T09:00:00.000Z', ultima: '2026-12-22T09:00:00.000Z', turnos: [770], conversa: null, resolver: 'limite', alvo: null },
  { fonte: 'ferramenta', agente: 'revy', canal: null, nome: 'Lendo as anotações', motivo: null, erro: null, n: 64, primeira: '2026-12-18T09:00:00.000Z', ultima: '2026-12-22T08:00:00.000Z', turnos: [760], conversa: null, resolver: null, alvo: null },
  { fonte: 'resposta', agente: 'horta', canal: 'whatsapp', nome: null, motivo: 'outro', erro: 'O canteiro 3 não respondeu <img src=x onerror="window.__furou=1">', n: 2, primeira: '2026-12-21T13:00:00.000Z', ultima: '2026-12-21T13:40:00.000Z', turnos: [777], conversa: null, resolver: null, alvo: null },
  { fonte: 'sistema', agente: null, canal: 'sistema', nome: 'mcps', motivo: null, erro: 'Linear não respondeu', n: 1, primeira: '2026-12-20T09:00:00.000Z', ultima: '2026-12-20T09:00:00.000Z', turnos: [], conversa: null, resolver: 'conexao', alvo: null },
  { fonte: 'sistema', agente: null, canal: 'sistema', nome: 'timer', motivo: null, erro: 'backup', n: 1, primeira: '2026-12-20T03:00:00.000Z', ultima: '2026-12-20T03:00:00.000Z', turnos: [], conversa: null, resolver: null, alvo: null },
];
export function erros({ agente = null, fonte = null } = {}) {
  const l = ITENS.filter((e) => !agente || e.agente === agente), contagem = { resposta: 0, ferramenta: 0, rotina: 0, sistema: 0 };
  for (const e of l) contagem[e.fonte] += e.n;
  return { contagem, itens: l.filter((e) => !fonte || e.fonte === fonte) };
}
// Sem banco, /api/monitor e /turno respondem 503 e /erros só tem o que está em arquivo (`banco` no alto).
export const SEM_BANCO = {
  sem: { status: 503, json: { erro: 'O Monitor guarda os números no banco de dados, e esta instalação está sem ele.', banco: 'sem' } },
  fora: { status: 503, json: { erro: 'O banco de dados não respondeu. Os números voltam quando ele voltar.', banco: 'fora' } },
};
export function errosSemBanco(banco, q) {
  const { itens } = erros(q), l = itens.filter((e) => ['rotina', 'sistema'].includes(e.fonte));
  return { banco, contagem: { resposta: 0, ferramenta: 0, rotina: 2, sistema: 2 }, itens: l };
}
const passo = (nome, tipo, desde, ms, ok = true, erro) => ({ nome, tipo, desde, ms, ok, ...(erro && { erro }) });
export const TURNOS = {
  812: { id: 812, quando: '2026-12-22T22:10:00.000Z', agente: 'revy', motivo: 'tempo', erro: 'O modelo demorou demais.', resultado: 'falhou', duracao: 120_000, conversa: conv(1), titulo: 'Compara esses três planos de celular para mim',
    passos: [passo('Pensando', 'modelo', 0, 5700), passo('Editando arquivos', 'ferramenta', 5700, 400), passo('Rodando um comando', 'ferramenta', 6500, 3000), passo('Pensando', 'modelo', 9500, 110_500, false)] },
  811: { id: 811, quando: '2026-12-22T21:58:00.000Z', agente: 'revy', motivo: 'tempo', erro: null, resultado: 'falhou', duracao: 118_000, conversa: conv(1), titulo: 'Compara esses três planos de celular para mim', passos: null },
  790: { id: 790, quando: '2026-12-22T21:02:00.000Z', agente: 'desenvolvedor', motivo: 'login', erro: 'Entre de novo na conta do Claude.', resultado: 'falhou', duracao: 26_700, conversa: conv(2), titulo: '<b>Por que</b> o build da loja está falhando?',
    passos: [passo('Pensando', 'modelo', 0, 5700), passo('Lendo arquivos', 'ferramenta', 5700, 40), passo('Olhando o GitHub', 'ferramenta', 14_400, 1400, false, 'gh: HTTP 403\n<script>window.__furou=1</script>'), passo('Pensando', 'modelo', 15_800, 10_900)] },
  777: { id: 777, quando: '2026-12-21T13:40:00.000Z', agente: 'horta', motivo: 'conexao', erro: null, resultado: 'falhou', duracao: 15_300, conversa: null, titulo: null, passos: [passo('Pensando', 'modelo', 0, 5700)] },
};

const HOJE = (usd, porModelo) => ({ usd, porModelo });
export const ESTADO = {
  saude: { estado: 'atencao', resumo: 'Uma coisa pede atenção.', itens: [
    { id: 'agente', nome: 'Agente', estado: 'ok', texto: 'Respondendo. Última resposta há 4 minutos.' }, { id: 'rotinas', nome: 'Rotinas', estado: 'atencao', texto: 'Uma rotina atrasou hoje de manhã.' },
    { id: 'telegram', nome: 'Telegram', estado: 'ok', texto: 'Conectado como @revy_bot.' }, { id: 'canal-whatsapp', nome: 'WhatsApp', estado: 'problema', texto: 'O celular saiu da conta.' },
    { id: 'notificacoes', nome: 'Avisos', estado: 'sem-informacao', texto: 'Nenhum aparelho ativou os avisos.' }] },
  pessoas: [{ id: 'bruno', nome: 'Bruno Lima' }, { id: 'clara', nome: 'Clara Souza' }],
  crons: [{ id: 'c1', nome: 'Resumo da manhã', agente: 'revy' }, { id: 'c2', nome: 'Contas a pagar', agente: 'divulgacao' }],
  conexoes: [{ id: 'gmail', nome: 'Gmail' }, { id: 'drive', nome: 'Google Drive' }],
  consumo: { total: { usd: 4.31, chamadasModelo: 61 }, pessoas: [
    { id: 'bruno', hoje: HOJE(3.12, [{ modelo: 'opencode-go/deepseek-v4.1-flash', usd: 0.72, respostas: 38 }, { modelo: 'claude-code/claude-sonnet-5-6', usd: 2.4, respostas: 12 }]), teto: { usdPorDia: 10, bloqueia: false, extraHoje: 0 }, fracao: 0.31 },
    { id: 'clara', hoje: HOJE(1.19, [{ modelo: 'opencode-go/deepseek-v4.1-flash', usd: 1.19, respostas: 11 }]), teto: { usdPorDia: 1, bloqueia: true, extraHoje: 0 }, fracao: 1.19, estourou: true }],
  provedores: [{ id: 'opencode-go', papel: 'principal', modelo: 'opencode-go/deepseek-v4.1-flash', motivo: 'provedor não informa saldo' }, { id: 'deepseek', papel: 'reserva', modelo: 'deepseek/deepseek-v4.1-flash', saldo: { valor: 7.4, moeda: 'USD' } }] },
  atividade: [
    { quando: '2026-12-23T11:00:00Z', pessoa: 'bruno', origem: 'cron', cronId: 'c1', fonte: 'brain', status: 'entregue' }, { quando: '2026-12-23T10:30:00Z', pessoa: 'clara', origem: 'tool', fonte: 'gmail', status: 'entregue' },
    { quando: '2026-12-23T10:00:00Z', pessoa: 'bruno', origem: 'cron', cronId: 'c2', fonte: 'brain', status: 'falha' }, { quando: '2026-12-23T09:10:00Z', pessoa: 'bruno', origem: 'tool', fonte: 'drive', status: 'sem entrega' }, { quando: '2026-12-23T08:00:00Z', pessoa: null, origem: 'timer', fonte: 'brain', status: 'entregue' }],
  errosRepetidos: [],
};
