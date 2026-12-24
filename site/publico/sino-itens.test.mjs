import test from 'node:test';
import assert from 'node:assert/strict';
import { artigoDe, com, sujeito, agenteDe, itemDoPedido, itemDoAvisoDeProspeccao, itemDoCardEsperando, CARD_NO_SINO, cardNoSino, itemDosEnvios, itemDaPendenciaDeProspeccao, itemDoAviso, itemDaProposta, itemDaConfiguracao, ordenar, linkSeguro, venceEm } from './sino-itens.mjs';
import { versaoDe, dispensado } from './sino-dispensa.mjs';

const agora = Date.UTC(2026, 11, 16, 15);
const agentes = { revy: { nome: 'Revy', personagem: 'revy' }, desenvolvedor: { nome: 'Desenvolvedor', personagem: 'trabalho' }, prospeccao: { nome: 'Prospecção', personagem: 'prospeccao' } };
const ctx = { agentes, agora };

test('artigo e preposição no gênero do agente; nome plural ou composto fica sem artigo', () => {
  assert.equal(sujeito(agenteDe('revy', agentes)), 'A Revy');
  assert.equal(sujeito(agenteDe('desenvolvedor', agentes)), 'O Desenvolvedor');
  assert.equal(com('por', agenteDe('revy', agentes)), 'pela Revy');
  assert.equal(com('a', agenteDe('desenvolvedor', agentes)), 'ao Desenvolvedor');
  assert.equal(com('de', agenteDe('prospeccao', agentes)), 'da Prospecção');
  assert.equal(artigoDe('Vendas', 'vendas'), '');
  assert.equal(artigoDe('Agente de vendas', 'x'), '');
  assert.equal(com('por', agenteDe('vendas', { vendas: { nome: 'Vendas' } })), 'por Vendas');
  assert.equal(agenteDe('desenvolvedor', agentes).cor, 'trabalho');
  assert.equal(agenteDe('sumido').cor, 'revy');
});

test('pedido comum: a pergunta vira frase de quem pede; linhas curtas na citação, o e-mail inteiro recolhido; vence acende até 1 h', () => {
  const a = { id: 'a1', agente: 'revy', caminho: 'telegram', titulo: 'Você quer mandar um e-mail para ana@x.com?', onde: 'Gmail', criado: agora, expira: agora + 21 * 60e3,
    detalhes: [['Conta', 'gustavo@x.dev'], ['Assunto', 'Proposta'], ['Conteúdo', 'Oi Ana, segue a proposta.']] };
  const m = itemDoPedido(a, ctx);
  assert.equal(m.titulo, 'A Revy quer mandar um e-mail para ana@x.com.');
  assert.equal(m.fazer, 'Aprove aqui ou responda sim no Telegram.');
  assert.equal(m.citacao, 'Proposta');
  assert.equal(m.mais.rotulo, 'Ver o e-mail inteiro');
  assert.equal(m.mais.linhas.length, 3);
  assert.deepEqual(m.vence, { texto: 'vence em 21 min', urgente: true });
  assert.deepEqual([m.pri.rotulo, m.sec.rotulo], ['Aprovar', 'Recusar']);
  assert.equal(m.feito.aceitar, 'Aprovado. A Revy continua pelo Telegram.');
  assert.equal(venceEm(agora + 23 * 3600e3, agora).urgente, false);
});

test('pedido de colaborador: quem pediu, à Revy (no gênero certo), com o rosto da pessoa', () => {
  const m = itemDoPedido({ id: 'a2', agente: 'revy', aprovador: 'gustavo', pessoa: 'vanusa', pessoaNome: 'Vanusa', caminho: 'delegado', titulo: 'Você quer criar o evento "Reunião" na agenda?', criado: agora, expira: agora + 60e3, detalhes: [] }, ctx);
  assert.equal(m.titulo, 'Vanusa pediu à Revy para criar o evento "Reunião" na agenda.');
  assert.equal(m.quem.cor, 'pessoa');
  assert.doesNotMatch(m.titulo, /pelo Revy/);
});

test('review: frase com a PR, o autor e os pontos; a explicação em português é a citação; a ação é Ver review', () => {
  const m = itemDoPedido({ id: 'r1', tipo: 'review', agente: 'desenvolvedor', caminho: 'rotina', titulo: 'Enviar o review da #540', onde: 'GitHub', criado: agora, expira: agora + 6 * 864e5,
    detalhes: [['PR', '#540 de elio-dev'], ['Comentários', '3']], review: { numero: 540, explicacao: 'Dois pontos antes do merge.', comentarios: [{}, {}, {}] } }, ctx);
  assert.equal(m.titulo, 'O Desenvolvedor revisou a PR #540 de elio-dev e achou 3 pontos.');
  assert.equal(m.citacao, 'Dois pontos antes do merge.');
  assert.equal(m.pri.acao, 'review');
  assert.equal(m.sec, null);
  assert.equal(m.vence.texto, 'vence em 6 dias');
});

test('rotina: liberar e atrasados falam da rotina, sem nome de tool nem arquivo', () => {
  const l = itemDoPedido({ id: 'l1', tipo: 'liberar', agente: 'gustavo', caminho: 'rotina', titulo: 'x', criado: agora, expira: agora + 864e5, detalhes: [['Rotina', 'Resumo das horas'], ['Ação que ficou de fora', 'mandar um e-mail pelo Gmail']] }, ctx);
  assert.equal(l.titulo, 'A rotina Resumo das horas não pôde mandar um e-mail pelo Gmail: falta a sua permissão.');
  assert.deepEqual([l.pri.rotulo, l.sec.rotulo], ['Liberar', 'Agora não']);
  const velho = itemDoPedido({ id: 'l2', tipo: 'liberar', agente: 'gustavo', titulo: 'x', criado: agora, expira: agora + 864e5, detalhes: [['Rotina', 'R'], ['Ação que ficou de fora', 'GMAIL_SEND_EMAIL']] }, ctx);
  assert.doesNotMatch(velho.titulo + velho.fazer, /GMAIL_SEND_EMAIL/);
  const t = itemDoPedido({ id: 't1', tipo: 'atrasados', agente: 'gustavo', titulo: 'x', criado: agora, expira: agora + 864e5, detalhes: [['Rotina', 'Responder formulários'], ['Itens que já esperavam', '12']] }, ctx);
  assert.equal(t.titulo, 'A rotina Responder formulários começou e achou 12 itens de antes dela.');
  assert.deepEqual([t.pri.rotulo, t.sec.rotulo], ['Fazer os 12', 'Só os novos']);
});

test('Prospecção: pix e call têm o próprio título (antes saíam como "mudança de texto"); texto e nicho levam à conversa', () => {
  const base = { agente: 'prospeccao', nomeDoAgente: 'Prospecção', criada: new Date(agora).toISOString() };
  const pix = itemDaPendenciaDeProspeccao({ ...base, id: 1, tipo: 'pix' }, ctx), call = itemDaPendenciaDeProspeccao({ ...base, id: 2, tipo: 'call' }, ctx);
  assert.equal(pix.titulo, 'A Prospecção pede seu ok para um pagamento por PIX.');
  assert.equal(call.titulo, 'A Prospecção pede seu ok para marcar uma call.');
  for (const m of [pix, call]) { assert.doesNotMatch(m.titulo, /texto/); assert.deepEqual([m.pri.acao, m.sec.acao], ['aprovar', 'recusar']); }
  const texto = itemDaPendenciaDeProspeccao({ ...base, id: 3, tipo: 'texto', texto: { chave: 'abertura' }, link: '/conversa?agente=prospeccao' }, ctx);
  assert.equal(texto.titulo, 'A Prospecção propôs um texto novo para a primeira mensagem.');
  assert.equal(texto.fazer, 'Aprove ou ajuste na conversa com ela.');
  assert.deepEqual(texto.pri, { rotulo: 'Abrir conversa', acao: 'link', href: '/conversa?agente=prospeccao' });
  const nicho = itemDaPendenciaDeProspeccao({ ...base, id: 4, tipo: 'nicho', nicho: { nome: 'Clínicas' }, link: 'javascript:alert(1)' }, ctx);
  assert.equal(nicho.titulo, 'A Prospecção propôs um nicho novo: Clínicas.');
  assert.equal(nicho.pri.href, '/conversa?agente=prospeccao', 'link que não é deste painel cai no padrão');
  const molde = itemDaPendenciaDeProspeccao({ ...base, id: 5, tipo: 'molde', molde: { nome: 'estetica' }, link: '/conversa?agente=prospeccao' }, ctx);
  assert.equal(molde.tipo, 'prosp-proposta');
  assert.equal(molde.titulo, 'A Prospecção propôs um molde de prévia novo: estetica.');
  assert.equal(molde.fazer, 'Veja a prévia e decida na conversa com ela.');
  assert.deepEqual([molde.pri.acao, molde.sec], ['link', null], 'o sino só avisa: nada de aprovar o molde daqui');
  assert.equal(itemDaPendenciaDeProspeccao({ ...base, id: 6, tipo: 'molde', molde: { nome: 'spa', atualizar: true } }, ctx).titulo, 'A Prospecção propôs uma mudança no molde de prévia: spa.');
});

test('Prospecção: aviso com o botão concreto e Dispensar; envios viram um item só', () => {
  const a = itemDoAvisoDeProspeccao({ id: 9, agente: 'prospeccao', nomeDoAgente: 'Prospecção', tipo: 'desconectado', texto: 'O WhatsApp da prospecção desconectou.', link: '/prospeccao?agente=prospeccao', criado: new Date(agora - 18 * 60e3).toISOString() }, ctx);
  assert.equal(a.pri.rotulo, 'Conectar de novo'); assert.equal(a.dispensa, true); assert.equal(a.onde, 'há 18 min');
  const envio = (id, tipo, nome) => ({ id, agente: 'prospeccao', nomeDoAgente: 'Prospecção', tipo: 'envio', criada: new Date(agora).toISOString(), envio: { tipo, texto: 'Oi', comImagem: tipo === 'abertura', nomeExibicao: nome } });
  const m = itemDosEnvios([envio(1, 'abertura', 'A'), envio(2, 'abertura', 'B'), envio(3, 'resposta', 'Sorriso Kids')], ctx);
  assert.equal(m.titulo, 'A Prospecção escreveu 3 mensagens e espera seu ok.');
  assert.equal(m.citacao, '2 primeiras mensagens · 1 resposta para Sorriso Kids');
  assert.deepEqual(m.mensagens.map(x => x.tipo), ['primeira mensagem, com a prévia', 'primeira mensagem, com a prévia', 'resposta']);
  assert.equal(linkSeguro('//mau.com'), null); assert.equal(linkSeguro('/ok?x=1'), '/ok?x=1');
});

test('review: o link do GitHub sai só do repositório e do número guardados; nunca da url', () => {
  const pedido = (review) => itemDoPedido({ id: 'r1', tipo: 'review', agente: 'desenvolvedor', caminho: 'rotina', titulo: 'Enviar o review da #540', onde: 'GitHub', criado: agora, expira: agora + 864e5, detalhes: [], review }, ctx);
  assert.equal(pedido({ slug: 'acme/app', numero: 540 }).github, 'https://github.com/acme/app/pull/540');
  assert.equal(pedido({ numero: 540, url: 'https://github.com/acme/app/pull/540' }).github, null, 'sem slug, sem link (a url não vale)');
  assert.equal(pedido({ slug: 'evil.com/x/y', numero: 540 }).github, null);
  assert.equal(pedido({ slug: 'acme/app', numero: '540' }).github, null);
});

test('ordem: o que vence em até 1 h primeiro, o mais perto antes; depois Prospecção, review e rotina', () => {
  const p = (id, min, extra = {}) => itemDoPedido({ id, agente: 'revy', titulo: 'Você quer x?', criado: agora, expira: agora + min * 60e3, detalhes: [], ...extra }, ctx);
  const lista = ordenar([
    itemDoPedido({ id: 'rot', tipo: 'liberar', agente: 'g', titulo: 'x', criado: agora, expira: agora + 864e5, detalhes: [] }, ctx),
    p('rev', 6 * 1440, { tipo: 'review', agente: 'desenvolvedor' }),
    itemDoAvisoDeProspeccao({ id: 1, agente: 'prospeccao', tipo: 'respondeu', texto: 'X respondeu.' }, ctx),
    p('b', 30), p('a', 10),
  ]);
  assert.deepEqual(lista.map(m => m.chave), ['aprov-a', 'aprov-b', 'prosp-aviso-1', 'aprov-rev', 'aprov-rot']);
});

test('Para saber: alerta sem linha de comando nem .env; lembrete curto vira o título', () => {
  const al = itemDoAviso({ id: 'f2', tipo: 'alerta', titulo: 'backup noturno falhou: sem espaço no disco', texto: 'Backup noturno falhou: sem espaço no disco.\nA pasta ficou sem a cópia.\nRodar à mão: node --env-file=.env ops/operacao/backup.mjs', quando: agora });
  assert.equal(al.titulo, 'Backup noturno falhou: sem espaço no disco.');
  assert.equal(al.fazer, 'A pasta ficou sem a cópia.');
  assert.equal(al.falhou, true);
  const le = itemDoAviso({ id: 'f3', tipo: 'lembrete', titulo: 'Ligar para o contador', texto: 'Lembrete: ligar para o contador sobre o DAS.', quando: agora });
  assert.equal(le.titulo, 'Lembrete: ligar para o contador sobre o DAS.');
  assert.equal(le.fazer, '');
});

test('propostas da fila: frase com verbo concreto; rotina sem caminho de arquivo; coleta tem o próprio nome', () => {
  const memoria = itemDaProposta({ id: 'p1', pessoa: 'revy', criadaEm: new Date(agora - 3 * 3600e3).toISOString() }, { tipo: 'linha', resumo: { titulo: 'Gustavo prefere reuniões de manhã.' }, agentes, agora });
  assert.equal(memoria.titulo, 'A Revy quer guardar isto na memória.');
  assert.equal(memoria.citacao, 'Gustavo prefere reuniões de manhã.');
  assert.deepEqual([memoria.pri.rotulo, memoria.sec.rotulo], ['Guardar', 'Não guardar']);
  assert.equal(memoria.onde, 'há 3 h');
  const cron = itemDaProposta({ id: 'p2', tipo: 'cron', pessoa: 'gustavo', nome: 'Resumo das horas', quandoTexto: 'Toda sexta às 18h', pedido: 'Somar as horas.', acoes: [] }, { tipo: 'cron', resumo: { titulo: 'Resumo das horas' }, agentes, agora, multi: true });
  assert.equal(cron.titulo, 'Rotina nova para aprovar: Resumo das horas, toda sexta às 18h.');
  assert.equal(cron.pri.rotulo, 'Criar rotina');
  assert.match(cron.onde, /^pedido de Gustavo/);
  assert.doesNotMatch(JSON.stringify(cron), /crons\.json/);
  const coleta = itemDaProposta({ id: 'p3', pessoa: 'coleta' }, { tipo: 'linha', resumo: { titulo: 'Fato.' }, agentes, agora });
  assert.equal(coleta.titulo, 'A coleta achou isto para a memória.');
});

test('aviso de rotina com a conversa dela: o botão abre a conversa; sem link, nenhum botão', () => {
  const agora = Date.parse('2026-12-17T12:05:00Z');
  const com = itemDoAviso({ id: 'r1', tipo: 'rotina', titulo: 'Prospecção da manhã', texto: 'Enfileirei 12 aberturas.', quando: agora, link: '/conversa?abrir=abc' });
  assert.deepEqual(com.pri, { rotulo: 'Abrir conversa', acao: 'link', href: '/conversa?abrir=abc' });
  assert.equal(itemDoAviso({ id: 'r2', tipo: 'rotina', titulo: 'x', texto: 'y', quando: agora, link: 'https://fora.test' }).pri, null);
  assert.equal(itemDoAviso({ id: 'r3', tipo: 'rotina', titulo: 'x', texto: 'y', quando: agora }).pri, null);
});

test('configuração pendente: placar no título, o que falta na linha de baixo e o link para o primeiro passo que falta', () => {
  const m = itemDaConfiguracao({ prontos: 1, total: 4, faltam: ['deepseek', 'composio', 'github'], sessao: 'abc123' });
  assert.equal(m.chave, 'configuracao');
  assert.equal(m.titulo, 'Termine a configuração · 1 de 4 prontos');
  assert.equal(m.fazer, 'Faltam o OpenCode, a Composio e o GitHub. Leva poucos minutos, um passo por vez.');
  assert.deepEqual(m.pri, { rotulo: 'Continuar', acao: 'link', href: '/configuracoes?passo=deepseek' });
  assert.equal(itemDaConfiguracao({ prontos: 3, total: 4, faltam: ['github'], sessao: 'x' }).fazer.startsWith('Falta ligar o GitHub.'), true);
  // Dispensado vale para a sessão (o login): no próximo login a versão muda e o item volta.
  assert.equal(versaoDe(m), 'abc123');
  assert.equal(dispensado(m, new Map([['configuracao', 'abc123']])), true);
  assert.equal(dispensado(itemDaConfiguracao({ prontos: 1, total: 4, faltam: ['deepseek'], sessao: 'outra' }), new Map([['configuracao', 'abc123']])), false);
});

test('itemDoAviso de agente: rosto e nome do agente (id inventado), os de antes só com o tipo, link para a conversa ou o Quadro', () => {
  const agentes = { 'zq-inventado-77': { nome: 'Faísca', personagem: 'ideias' } };
  const m = itemDoAviso({ id: 'x', tipo: 'agente', agente: 'zq-inventado-77', titulo: 'Está no ar: Botão', texto: '', quando: Date.parse('2026-12-20T15:04:00Z'), link: '/conversa?abrir=abc', antes: ['Conferir no ar', 'Deploy falhou'] }, { agentes });
  assert.equal(m.titulo, 'Está no ar: Botão.');
  assert.equal(m.fazer, 'Antes: Deploy falhou · Conferir no ar.', 'o título do card uma vez só; do mais velho ao mais novo');
  // Aviso gravado antes do rótulo (título inteiro no antes): fica só o tipo; repetido em seguida aparece uma vez.
  assert.equal(itemDoAviso({ id: 'w', tipo: 'agente', titulo: 'Está no ar: Botão', quando: 0, antes: ['Conferir no ar: Botão', 'Travou: Botão', 'Travou: Botão'] }).fazer, 'Antes: Travou · Conferir no ar.');
  assert.deepEqual([m.quem.nome, m.quem.cor, m.quem.foto], ['Faísca', 'ideias', '/personagens/ideias-rosto.png']);
  assert.deepEqual(m.pri, { rotulo: 'Abrir conversa', acao: 'link', href: '/conversa?abrir=abc' });
  assert.equal(m.falhou, false);
  assert.equal(itemDoAviso({ id: 't', tipo: 'agente', titulo: 'No ar', quando: 0, link: '/quadro?agente=zq&tarefa=3' }).pri.rotulo, 'Abrir a tarefa');
  const lead = itemDoAviso({ id: 'y', tipo: 'agente', agente: 'zq-sumiu', titulo: 'Lead 3 quer fechar', quando: 0, link: '/prospeccao?agente=zq-sumiu' }, { agentes });
  assert.equal(lead.pri.rotulo, 'Ver no Quadro');
  assert.equal(lead.quem.cor, 'revy', 'agente que sumiu: o rosto padrão');
  assert.equal(itemDoAviso({ id: 'z', tipo: 'agente', titulo: 'x', quando: 0, link: 'https://fora.exemplo/' }).pri, null, 'link de fora não vira botão');
});

test('itemDoCardEsperando: pergunta, plano, PR pronta e comentário vão ao Precisa de você com o rosto do agente (id inventado)', () => {
  const agentes = { 'zq-oficina-12': { nome: 'Oficina', personagem: 'trabalho' } };
  const agora = Date.parse('2026-12-20T15:10:00Z'), conversa = '00000000-0000-4000-8000-000000000012';
  const card = (tipo, extra = {}) => itemDoCardEsperando({ numero: 12, titulo: 'Botão de exportar', tipo, conversa, agente: 'zq-oficina-12', atualizado: '2026-12-20T15:05:00Z', ...extra }, { agentes, agora });
  assert.deepEqual(['pergunta', 'aprovar', 'pr-pronta', 'comentario'].map((t) => card(t).titulo),
    ['Tem uma pergunta: Botão de exportar.', 'Plano pronto para aprovar: Botão de exportar.', 'PR pronta: Botão de exportar.', 'Comentário na PR: Botão de exportar.']);
  const m = card('pergunta');
  assert.deepEqual([m.chave, m.tipo, m.quem.nome, m.quem.foto, m.onde], ['card-12-pergunta', 'card', 'Oficina', '/personagens/trabalho-rosto.png', 'Oficina · há 5 min']);
  assert.deepEqual(m.pri, { rotulo: 'Abrir conversa', acao: 'link', href: `/conversa?abrir=${conversa}` });
  assert.equal(card('aprovar', { comTela: true }).fazer, 'Leia o plano, veja a tela e aprove na conversa.');
  assert.equal(card('pr-pronta', { conversa: 'javascript:x' }).pri.href, '/conversa', 'conversa estranha não vira link');
  // A tarefa nascida no chat vem com o caminho dela: abre o popup, e a frase não fala da conversa do card. Link de fora não vale.
  const link = '/conversa?agente=zq&abrir=abc&popup=12';
  assert.deepEqual([card('travou', { link }).pri, card('travou', { link }).fazer], [{ rotulo: 'Abrir a tarefa', acao: 'link', href: link }, 'Veja o motivo e retome.']);
  assert.equal(card('travou', { link: '//fora.com/x' }).pri.href, `/conversa?abrir=${conversa}`);
  // Tirado do sino com o ×, volta quando o card muda (pergunta nova, outra rodada).
  assert.notEqual(versaoDe(card('pergunta')), versaoDe(card('pergunta', { atualizado: '2026-12-20T15:09:00Z' })));
  // Travado também espera o dono; o que ele mesmo parou não é alarme e fica fora. Conferir fica no Para saber.
  assert.deepEqual(CARD_NO_SINO, ['pergunta', 'aprovar', 'pr-pronta', 'comentario', 'travou']);
  assert.deepEqual([card('travou').titulo, card('travou').fazer], ['Travou: Botão de exportar.', 'Veja o motivo na conversa do card e retome.']);
  assert.deepEqual([{ tipo: 'travou' }, { tipo: 'travou', parado: true }, { tipo: 'conferir' }, null].map(cardNoSino), [true, false, false, false]);
});
