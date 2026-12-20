// O sino em frases: cada coisa que chega vira um item com o rosto de quem pede, uma frase do que aconteceu, uma linha do
// que fazer e uma ação só. As funções `item*` são puras (o teste roda no node); `montarItem` monta o <li> no navegador.
// Todo texto que vem de fora (título de pedido, nome de lead, texto de rotina) só entra por textContent.
import { PERSONAGENS } from './personagens.mjs';
import { linhasDoPedido, maiuscula } from './decidir-aprovacao.mjs';
import { prazoDoPedido } from './pedido-rotulos.mjs';
import { linkDaPR } from './link-pr.mjs';

const minuscula = (t) => { const x = String(t ?? ''); return x.charAt(0).toLowerCase() + x.slice(1); };
const ponto = (t) => { const x = String(t ?? '').trim(); return /[.!?…:]$/.test(x) ? x : `${x}.`; };
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

// ---------- quem pede ----------
// Artigo do nome para a frase ("A Revy quer", "pelo Desenvolvedor"). Os do motor são fixos; nome no plural ou com espaço
// fica sem artigo ("Vendas quer"), que é melhor que errar o gênero.
const ARTIGO = { revy: 'a', desenvolvedor: 'o', prospeccao: 'a' };
export function artigoDe(nome, id) {
  if (ARTIGO[id]) return ARTIGO[id];
  const n = String(nome ?? '').trim().toLowerCase();
  if (!n || /\s/.test(n) || /s$/.test(n)) return '';
  if (/(a|ção|são|dade|gem)$/.test(n)) return 'a';
  if (/(o|or|ento)$/.test(n)) return 'o';
  return '';
}
// `agentes`: { id: { nome, personagem } } de /api/agentes; sem ele, o id vira nome e a cor é a da Revy.
export function agenteDe(id, agentes = {}, nome) {
  const a = agentes?.[id], n = nome || a?.nome || (!id || id === 'revy' ? 'Revy' : maiuscula(id));
  const cor = PERSONAGENS.includes(a?.personagem) ? a.personagem : PERSONAGENS.includes(id) ? id : 'revy';
  return { nome: n, artigo: artigoDe(n, id), cor, ini: n.charAt(0).toUpperCase() };
}
export const ROTINA = Object.freeze({ nome: 'Rotina', artigo: 'a', cor: 'rotina', ini: '↻' });
export const pessoaDe = (nome) => { const n = maiuscula(nome || 'Alguém'); return { nome: n, artigo: '', cor: 'pessoa', ini: n.charAt(0) }; };
// "A Revy" no começo da frase; "pela Revy", "à Revy", "da Revy" no meio.
export const sujeito = (q) => (q.artigo ? `${q.artigo === 'a' ? 'A' : 'O'} ${q.nome}` : q.nome);
const CONTRAI = { por: { a: 'pela', o: 'pelo' }, a: { a: 'à', o: 'ao' }, de: { a: 'da', o: 'do' } };
export const com = (prep, q) => (q.artigo ? `${CONTRAI[prep][q.artigo]} ${q.nome}` : `${prep} ${q.nome}`);
const pronome = (q) => (q.artigo === 'a' ? 'ela' : q.artigo === 'o' ? 'ele' : '');

// ---------- tempo ----------
export function ha(quando, agora = Date.now()) {
  const t = typeof quando === 'number' ? quando : Date.parse(quando ?? '');
  if (!Number.isFinite(t)) return '';
  const min = Math.max(0, Math.floor((agora - t) / 60000));
  if (min < 1) return 'agora';
  if (min < 60) return `há ${min} min`;
  if (min < 24 * 60) return `há ${Math.floor(min / 60)} h`;
  return new Date(t).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
}
// "vence em 21 min" acende em âmbar até 1 h; depois disso é só informação.
export function venceEm(expira, agora = Date.now()) {
  if (!Number.isFinite(expira)) return null;
  return { texto: prazoDoPedido(expira, agora), urgente: expira - agora <= 3600e3 };
}

// ---------- pedidos de aprovação (/api/aprovacoes/pendentes) ----------
// "Você quer mandar um e-mail para ana?" -> "mandar um e-mail para ana"; título antigo ("Clicar em…") só perde a maiúscula.
const acaoDoTitulo = (t) => minuscula(String(t ?? '').trim().replace(/^Você quer /, '').replace(/\?$/, ''));
const LONGO = /^(Conteúdo|Mensagem|Texto|Código|Conta)$/;
// Linhas curtas viram a citação ("Acme · Revisão do quadro · Horas: 3"); as longas (o corpo do e-mail) vão recolhidas.
function citacaoEMais(linhas, onde) {
  const longa = ([r, v]) => v.length > 70 || LONGO.test(r);
  const curtas = linhas.filter((l) => !longa(l));
  const citacao = curtas.slice(0, 3).map(([r, v]) => (/^\d+([.,]\d+)?$/.test(v) ? `${r}: ${v}` : v)).join(' · ') || null;
  const sobra = linhas.length > curtas.slice(0, 3).length;
  const rotulo = onde === 'Gmail' ? 'Ver o e-mail inteiro' : linhas.some(([r]) => r === 'Mensagem') ? 'Ver a mensagem inteira' : 'Ver os detalhes';
  return { citacao, mais: sobra ? { rotulo, linhas } : null };
}
const meta = (onde, vence) => ({ onde: onde || '', vence });

export function itemDoPedido(a, { agentes = {}, agora = Date.now() } = {}) {
  const agente = agenteDe(a.agente, agentes), linhas = linhasDoPedido(a), valor = (r) => linhas.find(([x]) => x === r)?.[1];
  const base = { chave: `aprov-${a.id}`, tipo: 'pedido', pedido: a, quem: agente, criado: a.criado, expira: a.expira, ...meta(a.onde, venceEm(a.expira, agora)) };
  if (a.tipo === 'review') {
    const rv = a.review ?? {}, numero = Number.isInteger(rv.numero) ? rv.numero : /#(\d+)/.exec(String(a.titulo ?? ''))?.[1];
    const autor = /^#\d+ de (.+)$/.exec(valor('PR') ?? '')?.[1];
    const n = Array.isArray(rv.comentarios) ? rv.comentarios.length : Number(valor('Comentários')) || 0;
    const explica = typeof rv.explicacao === 'string' && rv.explicacao.trim() ? rv.explicacao.trim() : null;
    return { ...base, autor, numero,
      titulo: `${sujeito(agente)} revisou a PR${numero ? ` #${numero}` : ''}${autor ? ` de ${autor}` : ''}${n ? ` e achou ${plural(n, 'ponto', 'pontos')}` : ''}.`,
      fazer: 'Leia a review e escolha o que mandar ao GitHub.', citacao: explica, mais: null,
      pri: { rotulo: 'Ver review', acao: 'review' }, sec: null, github: linkDaPR(rv.slug, rv.numero) };
  }
  if (a.tipo === 'liberar') {
    const nome = valor('Rotina') ?? 'sem nome', acao = valor('Ação que ficou de fora') ?? '', crua = !acao || /^[\w-]+$/.test(acao.replace(/__/g, '_')) && /_/.test(acao);
    return { ...base, quem: ROTINA,
      titulo: crua ? `A rotina ${nome} pulou uma ação: falta a sua permissão.` : `A rotina ${nome} não pôde ${acao}: falta a sua permissão.`,
      fazer: crua ? 'Libere para ela fazer isso daqui para frente.' : `Libere para ela ${acao} daqui para frente.`, citacao: null, mais: null,
      pri: { rotulo: 'Liberar', acao: 'aceitar' }, sec: { rotulo: 'Agora não', acao: 'recusar' },
      feito: { aceitar: 'Liberado. Na próxima vez ela faz.', recusar: 'Ficou como estava.' } };
  }
  if (a.tipo === 'atrasados') {
    const nome = valor('Rotina') ?? 'sem nome', n = Number(valor('Itens que já esperavam')) || 0;
    return { ...base, quem: ROTINA,
      titulo: `A rotina ${nome} começou e achou ${plural(n, 'item', 'itens')} de antes dela.`,
      fazer: n === 1 ? 'Quer que ela cuide desse também?' : 'Quer que ela cuide desses também?', citacao: null, mais: null,
      pri: { rotulo: n === 1 ? 'Fazer esse também' : `Fazer os ${n}`, acao: 'aceitar' }, sec: { rotulo: 'Só os novos', acao: 'recusar' },
      feito: { aceitar: n === 1 ? 'Combinado. Ela faz esse também.' : `Combinado. Ela faz os ${n}.`, recusar: 'Combinado. Só os novos.' } };
  }
  const acao = acaoDoTitulo(a.titulo), { citacao, mais } = citacaoEMais(linhas, a.onde);
  const pessoa = a.aprovador ? pessoaDe(a.pessoaNome || a.pessoa) : null;
  const titulo = pessoa ? `${pessoa.nome} pediu ${com('a', agente)} para ${acao}.` : `${sujeito(agente)} quer ${acao}.`;
  const fazer = pessoa ? `Aprove se estiver certo. ${pessoa.nome} fica sabendo.`
    : a.caminho === 'telegram' ? 'Aprove aqui ou responda sim no Telegram.'
    : a.caminho === 'whatsapp' ? 'Aprove aqui ou responda sim no WhatsApp.'
    : a.caminho === 'painel' ? 'Decidir abre a conversa, onde o pedido continua.'
    : a.caminho === 'claude-code' ? 'O Claude está esperando a sua resposta.'
    : 'Confira e aprove se estiver certo.';
  const segue = a.caminho === 'telegram' ? ` ${sujeito(agente)} continua pelo Telegram.` : a.caminho === 'whatsapp' ? ` ${sujeito(agente)} continua por lá.` : pessoa ? ` ${pessoa.nome} fica sabendo.` : '';
  return { ...base, quem: pessoa ?? agente, titulo: ponto(titulo), fazer, citacao, mais,
    pri: { rotulo: 'Aprovar', acao: 'aceitar' }, sec: { rotulo: 'Recusar', acao: 'recusar' },
    feito: { aceitar: `Aprovado.${segue}`, recusar: `Recusado.${pessoa ? segue : ''}` } };
}

// ---------- Prospecção ----------
const FAZ_DO_AVISO = {
  respondeu: () => ['Leia a resposta e siga a conversa com o lead.', 'Ver o lead'],
  esperando: (q) => [`${sujeito(q)} passou esse lead para você responder.`, 'Ver o lead'],
  desistiu: () => ['Responda você ao lead.', 'Ver o lead'],
  'nao-enviado': () => ['Veja o lead e decida se manda você.', 'Ver o lead'],
  'sem-print': () => ['Sem o print, a prévia não sai.', 'Ver o lead'],
  desconectado: () => ['Nenhuma mensagem sai até você ler o QR de novo.', 'Conectar de novo'],
};
export function itemDoAvisoDeProspeccao(a, { agentes = {}, agora = Date.now() } = {}) {
  const quem = agenteDe(a.agente, agentes, a.nomeDoAgente), [fazer, rotulo] = (FAZ_DO_AVISO[a.tipo] ?? (() => ['', 'Abrir']))(quem);
  return { chave: `prosp-aviso-${a.id}`, tipo: 'prosp-aviso', aviso: a, quem, titulo: ponto(a.texto), fazer, citacao: null, mais: null,
    pri: linkSeguro(a.link) ? { rotulo, acao: 'link', href: linkSeguro(a.link) } : null, sec: null, dispensa: true,
    onde: ha(a.atualizado ?? a.criado, agora), vence: null, criado: Date.parse(a.criado ?? '') || 0 };
}
// Card que espera o dono (GET /api/esteira/esperando): pergunta aberta, plano para aprovar, PR pronta (com ou sem comentário) e
// card travado. Vem do estado do card, então sai sozinho quando a pergunta é respondida, o plano aprovado, a PR vai para a main
// ou fecha, o card retoma ou é cancelado. O card que o próprio dono parou (`parado`) não entra: foi ele quem parou. Conferir
// fica em "Para saber", pelo aviso de agente. Vale para qualquer agente de esteira: o rosto vem do registro.
const DO_CARD = {
  pergunta: (c) => [`Tem uma pergunta: ${c.titulo}`, 'Responda na conversa do card.'],
  aprovar: (c) => [`Plano pronto para aprovar: ${c.titulo}`, c.comTela === true ? 'Leia o plano, veja a tela e aprove na conversa.' : 'Leia o plano e aprove na conversa.'],
  'pr-pronta': (c) => [`PR pronta: ${c.titulo}`, 'Revise e mande para a main na conversa do card.'],
  comentario: (c) => [`Comentário na PR: ${c.titulo}`, 'Alguém comentou na PR. Veja na conversa do card.'],
  travou: (c) => [`Travou: ${c.titulo}`, 'Veja o motivo na conversa do card e retome.'],
};
export const CARD_NO_SINO = Object.freeze(Object.keys(DO_CARD));
export const cardNoSino = (c) => Boolean(c) && CARD_NO_SINO.includes(c.tipo) && !(c.tipo === 'travou' && c.parado === true);
export function itemDoCardEsperando(c, { agentes = {}, agora = Date.now() } = {}) {
  const rosto = agenteDe(c.agente, agentes), quem = { ...rosto, foto: `/personagens/${rosto.cor}-rosto.png` };
  const [titulo, fazer] = DO_CARD[c.tipo](c), criado = Date.parse(c.atualizado ?? '') || 0, quando = ha(c.atualizado, agora);
  const conversa = typeof c.conversa === 'string' && /^[0-9a-f-]{8,64}$/i.test(c.conversa) ? c.conversa : null;
  return { chave: `card-${c.numero}-${c.tipo}`, tipo: 'card', quem, titulo: ponto(titulo), fazer, citacao: null, mais: null,
    pri: { rotulo: 'Abrir conversa', acao: 'link', href: conversa ? `/conversa?abrir=${encodeURIComponent(conversa)}` : '/conversa' }, sec: null,
    onde: quando ? `${quem.nome} · ${quando}` : quem.nome, vence: null, criado, card: { numero: c.numero, atualizado: c.atualizado ?? null } };
}
// Link do servidor: só caminho deste painel ("/prospeccao?…"), nunca outro site nem javascript:.
export const linkSeguro = (l) => (typeof l === 'string' && /^\/(?!\/)/.test(l) && !/[\s\\]/.test(l) ? l : null);

const TIPO_DE_ENVIO = { abertura: ['primeira mensagem', 'primeiras mensagens'], lembrete: ['lembrete', 'lembretes'], 'follow-up': ['retomada', 'retomadas'], segunda: ['segunda mensagem', 'segundas mensagens'], resposta: ['resposta', 'respostas'] };
export const tipoDoEnvio = (t, n = 1) => (TIPO_DE_ENVIO[t] ?? ['mensagem', 'mensagens'])[n === 1 ? 0 : 1];
// Todas as mensagens em ensaio de um agente viram um item; o pop-up lista uma por uma.
export function itemDosEnvios(lista, { agentes = {}, agora = Date.now() } = {}) {
  const p0 = lista[0], quem = agenteDe(p0.agente, agentes, p0.nomeDoAgente), n = lista.length, porTipo = new Map();
  for (const p of lista) { const t = p.envio?.tipo; if (!porTipo.has(t)) porTipo.set(t, []); porTipo.get(t).push(p); }
  const citacao = [...porTipo].map(([t, ps]) => `${ps.length} ${tipoDoEnvio(t, ps.length)}${ps.length === 1 && ps[0].envio?.nomeExibicao ? ` para ${ps[0].envio.nomeExibicao}` : ''}`).join(' · ');
  const criado = Math.min(...lista.map((p) => Date.parse(p.criada ?? '') || agora));
  return { chave: `prosp-envios-${p0.agente}`, tipo: 'envios', quem, criado,
    titulo: `${sujeito(quem)} escreveu ${plural(n, 'mensagem', 'mensagens')} e espera seu ok.`, fazer: 'Confira os textos. Só sai o que você marcar.', citacao, mais: null,
    pri: { rotulo: n === 1 ? 'Revisar mensagem' : 'Revisar mensagens', acao: 'envios' }, sec: null, onde: ha(criado, agora), vence: null,
    mensagens: lista.map((p) => ({ id: p.id, para: p.envio?.nomeExibicao || 'Lead sem nome', tipo: tipoDoEnvio(p.envio?.tipo) + (p.envio?.comImagem ? ', com a prévia' : ''), texto: p.envio?.texto ?? '' })) };
}
const TEXTO_DE = { abertura: 'a primeira mensagem', lembrete: 'o lembrete', 'follow-up': 'a retomada', 'follow-up-print': 'a retomada de quem viu o print', roteiro: 'o roteiro', negociacao: 'a negociação', rotina: 'a rotina da conversa', 'pos-venda': 'o pós-venda', apresentacao: 'a apresentação', argumentos: 'os argumentos', passagem: 'a passagem do lead para você' };
// Texto, nicho e molde se decidem no chat do agente: aqui o aviso e o link. pix e call (e tipo novo) se decidem aqui.
export function itemDaPendenciaDeProspeccao(p, { agentes = {}, agora = Date.now() } = {}) {
  const quem = agenteDe(p.agente, agentes, p.nomeDoAgente), criado = Date.parse(p.criada ?? '') || 0, ele = pronome(quem);
  const base = { chave: `prosp-${p.id}`, quem, criado, citacao: null, mais: null, onde: ha(criado, agora), vence: null, pendencia: p };
  if (p.tipo === 'nicho' || p.tipo === 'texto' || p.tipo === 'molde') {
    const titulo = p.tipo === 'nicho'
      ? (p.nicho?.nome ? `${sujeito(quem)} propôs um nicho novo: ${p.nicho.nome}.` : ponto(p.aviso || `${sujeito(quem)} propôs um nicho novo`))
      : p.tipo === 'molde'
      ? (p.molde?.nome ? `${sujeito(quem)} propôs ${p.molde.atualizar ? 'uma mudança no molde de prévia' : 'um molde de prévia novo'}: ${p.molde.nome}.` : ponto(p.aviso || `${sujeito(quem)} propôs um molde de prévia`))
      : `${sujeito(quem)} propôs um texto novo para ${TEXTO_DE[p.texto?.chave] ?? (p.texto?.chave ? `o texto “${p.texto.chave}”` : 'uma mensagem')}.`;
    return { ...base, tipo: 'prosp-proposta', titulo, fazer: p.tipo === 'molde' ? `Veja a prévia e decida na conversa${ele ? ` com ${ele}` : ''}.` : `Aprove ou ajuste na conversa${ele ? ` com ${ele}` : ''}.`,
      pri: { rotulo: 'Abrir conversa', acao: 'link', href: linkSeguro(p.link) ?? `/conversa?agente=${encodeURIComponent(p.agente)}` }, sec: null };
  }
  const titulo = p.tipo === 'pix' ? `${sujeito(quem)} pede seu ok para um pagamento por PIX.` : p.tipo === 'call' ? `${sujeito(quem)} pede seu ok para marcar uma call.` : `${sujeito(quem)} pede seu ok.`;
  return { ...base, tipo: 'prosp-pendencia', titulo, fazer: 'Aprove ou recuse.',
    pri: { rotulo: 'Aprovar', acao: 'aprovar' }, sec: { rotulo: 'Recusar', acao: 'recusar' }, feito: { aprovar: 'Aprovado.', recusar: 'Recusado.' } };
}

// ---------- configuração pendente (/api/configuracoes) ----------
// Só o dono recebe. Some quando os obrigatórios ficam prontos; dispensado, volta no próximo login (a versão é a sessão).
const NOME_DO_PASSO = { claude: 'o Claude', deepseek: 'o DeepSeek', composio: 'a Composio', github: 'o GitHub' };
const emLista = (l) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} e ${l.at(-1)}`);
export function itemDaConfiguracao({ prontos, total, faltam, sessao }) {
  const nomes = faltam.map((k) => NOME_DO_PASSO[k] ?? k);
  return { chave: 'configuracao', tipo: 'configuracao', config: { sessao }, quem: agenteDe('revy'),
    titulo: `Termine a configuração · ${prontos} de ${total} prontos`,
    fazer: `${nomes.length === 1 ? 'Falta ligar' : 'Faltam'} ${emLista(nomes)}. Leva poucos minutos, um passo por vez.`,
    citacao: null, mais: null, pri: { rotulo: 'Continuar', acao: 'link', href: `/configuracoes?passo=${encodeURIComponent(faltam[0])}` }, sec: null, onde: '', vence: null, criado: 0 };
}

// ---------- ordem do "Precisa de você" ----------
// O que vence em até 1 h vem primeiro (o que vence antes, antes); depois o lead e a Prospecção, a review, as rotinas e o resto.
const CLASSE = { 'prosp-aviso': 1, envios: 2, 'prosp-proposta': 3, 'prosp-pendencia': 3 };
const classeDe = (m) => (m.vence?.urgente ? 0 : CLASSE[m.tipo] ?? (m.pedido?.tipo === 'review' ? 4 : m.quem === ROTINA ? 5 : 4));
export const ordenar = (itens) => [...itens].sort((a, b) => classeDe(a) - classeDe(b) || (a.expira ?? Infinity) - (b.expira ?? Infinity) || (b.criado ?? 0) - (a.criado ?? 0));

// ---------- Para saber (/api/avisos) ----------
// Linha de comando, caminho de arquivo e .env não são para quem lê o aviso: saem do texto.
const TECNICO = /(\.mjs\b|\.env\b|--env-file|^\s*(node|npm|sudo|ssh|cd)\s)/i;
const mesmoTexto = (a, b) => String(a).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '') === String(b).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
// Aviso de agente (tipo `agente`, ops/operacao/aviso-de-agente.mjs): o rosto e o nome dele; os avisos de antes da mesma conversa
// (`antes`) ficam numa linha só, e o botão abre a conversa ou o card.
export function itemDoAviso(a, { novo = false, agentes = {} } = {}) {
  const hora = new Date(a.quando).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  let titulo, linhas = String(a.texto ?? '').split('\n').filter((l) => l.trim() && !TECNICO.test(l));
  if (a.tipo === 'agente') {
    const rosto = agenteDe(a.agente, agentes), quem = { ...rosto, foto: `/personagens/${rosto.cor}-rosto.png` }, antes = Array.isArray(a.antes) ? a.antes.filter((t) => typeof t === 'string' && t.trim()) : [];
    const texto = linhas.join('\n'), longo = texto.length > 180;
    // O título do card já está no título do item: o "Antes:" diz só o tipo de cada evento, do mais velho ao mais novo.
    // Aviso gravado antes do `rotulo` traz o título inteiro ("Travou: Botão"): fica a parte antes dos dois-pontos.
    const tipos = antes.map((t) => t.split(': ')[0].trim()).reverse().filter((t, i, l) => t && t !== l[i - 1]);
    const fazer = [tipos.length ? `Antes: ${tipos.join(' · ')}.` : '', longo ? `${texto.slice(0, 160).trimEnd()}…` : texto].filter(Boolean).join('\n');
    const link = linkSeguro(a.link);
    return { chave: `aviso-${a.id}`, tipo: 'aviso', quem, titulo: ponto(maiuscula(a.titulo)), fazer, citacao: null, mais: longo ? { rotulo: 'Ver tudo', texto } : null,
      pri: link ? { rotulo: /^\/prospeccao/.test(link) ? 'Ver no Quadro' : 'Abrir conversa', acao: 'link', href: link } : null, sec: null, onde: `${quem.nome} · ${hora}`, vence: null, novo, falhou: false };
  }
  if (a.tipo === 'rotina') titulo = `A rotina ${a.titulo} terminou.`;
  else if (a.tipo === 'lembrete') titulo = linhas.length === 1 && linhas[0].length <= 140 && /^lembrete/i.test(linhas[0]) ? ponto(linhas.shift()) : `Lembrete: ${ponto(minuscula(a.titulo))}`;
  else titulo = ponto(maiuscula(a.titulo));
  if (linhas.length && mesmoTexto(linhas[0], a.titulo)) linhas.shift();
  const texto = linhas.join('\n'), longo = texto.length > 180;
  return { chave: `aviso-${a.id}`, tipo: 'aviso', quem: a.tipo === 'rotina' ? ROTINA : agenteDe('revy'), titulo, fazer: longo ? `${texto.slice(0, 160).trimEnd()}…` : texto,
    citacao: null, mais: longo ? { rotulo: 'Ver tudo', texto } : null, pri: linkSeguro(a.link) ? { rotulo: 'Abrir conversa', acao: 'link', href: linkSeguro(a.link) } : null, sec: null, onde: hora, vence: null, novo, falhou: a.tipo === 'alerta' };
}
export const itemDaColheita = (resumo) => ({ chave: 'colheita', tipo: 'colheita', quem: agenteDe('revy'), titulo: 'A colheita da semana está pronta.', fazer: resumo || '',
  citacao: null, mais: null, pri: null, sec: { rotulo: 'Ver colheita', acao: 'colheita' }, onde: '', vence: null });

// ---------- propostas da fila (/api/fila) ----------
// `tipo` e `resumo` vêm de fila-modelo (tipoDe, resumoDaProposta), que o node não alcança pelo mesmo caminho do navegador.
export function itemDaProposta(p, { tipo, resumo, multi = false, agentes = {}, agora = Date.now() }) {
  const coleta = p.pessoa === 'coleta', agente = Object.hasOwn(agentes ?? {}, p.pessoa) || p.pessoa === 'revy';
  const quem = coleta ? { ...ROTINA, nome: 'Coleta' } : agenteDe(agente ? p.pessoa : 'revy', agentes);
  const de = multi && !coleta && !agente && p.pessoa ? `pedido de ${maiuscula(p.pessoa)}` : '';
  const criado = Date.parse(p.criadaEm ?? '') || Number(p.criado) || 0;
  const base = { chave: `fila-${p.id}`, tipo: 'fila', quem, citacao: null, criado, onde: [de, ha(criado, agora)].filter(Boolean).join(' · '), vence: null,
    sec: { rotulo: 'Recusar', acao: 'recusar' } };
  const arquivo = resumo.titulo;
  if (tipo === 'linha') return { ...base, titulo: coleta ? 'A coleta achou isto para a memória.' : `${sujeito(quem)} quer guardar isto na memória.`, citacao: resumo.titulo,
    fazer: p.existentes?.length ? 'Já existe algo parecido: confira antes de guardar.' : 'Guarde se estiver certo.', pri: { rotulo: 'Guardar', acao: 'aprovar' }, sec: { rotulo: 'Não guardar', acao: 'recusar' } };
  if (tipo === 'cron') {
    const dispara = Array.isArray(p.evento) ? p.evento.find(([r]) => r === 'Dispara')?.[1] : null;
    const quando = !dispara && p.quandoTexto ? `, ${minuscula(p.quandoTexto)}` : '';
    const fazer = dispara ? `Dispara: ${dispara}` : p.executorTipo === 'claude-code' ? '' : p.acoes?.length ? `Pode ${plural(p.acoes.length, 'ação', 'ações')} com efeito sem perguntar.` : 'Só lê, não mexe em nada.';
    return { ...base, titulo: `Rotina nova para aprovar: ${p.nome || 'sem nome'}${quando}.`, fazer, citacao: p.pedido || null, pri: { rotulo: 'Criar rotina', acao: 'aprovar' } };
  }
  if (tipo === 'skill') return { ...base, titulo: `Skill nova para aprovar: ${p.nome}.`, fazer: p.quando ? `Usa quando ${minuscula(p.quando)}` : '', pri: { rotulo: 'Criar skill', acao: 'aprovar' } };
  if (tipo === 'edicao') return { ...base, titulo: `${sujeito(quem)} quer mudar ${arquivo}.`, fazer: p.mudou ? 'O arquivo mudou depois desta proposta. Recuse e peça de novo.' : 'Veja o que muda antes de aplicar.', pri: { rotulo: 'Aplicar', acao: 'aprovar' } };
  if (tipo === 'arquivo') return { ...base, titulo: `${sujeito(quem)} quer guardar o anexo ${arquivo} no projeto.`, fazer: '', pri: { rotulo: 'Guardar', acao: 'aprovar' } };
  if (tipo === 'script') return { ...base, titulo: `${sujeito(quem)} quer um script novo: ${arquivo}.`, fazer: 'Leia o código antes de aprovar.', pri: { rotulo: 'Aprovar', acao: 'aprovar' } };
  if (tipo === 'arquivar') return { ...base, titulo: `Arquivar ${arquivo}${p.mudouEm ? `, sem mudança desde ${p.mudouEm}` : ''}.`, fazer: 'Só move o arquivo. Ele continua no git e pode voltar.', pri: { rotulo: 'Arquivar', acao: 'aprovar' }, sec: { rotulo: 'Manter', acao: 'recusar' } };
  return { ...base, titulo: ponto(resumo.titulo), fazer: '', pri: { rotulo: 'Aprovar', acao: 'aprovar' } };
}

// ---------- o <li> ----------
// `acoes`: { pri(modelo, botao), sec(modelo, botao), dispensar(modelo, botao), mais: Node | () => void } — cada uma opcional.
export function montarItem(m, acoes = {}) {
  const el = (tag, texto, classe) => { const n = document.createElement(tag); if (texto !== undefined && texto !== null) n.textContent = texto; if (classe) n.className = classe; return n; };
  const li = el('li', undefined, `notif-item${m.novo ? ' novo' : ''}${m.falhou ? ' falhou' : ''}`); li.dataset.chave = m.chave;
  const rosto = el('span', m.quem.foto ? undefined : m.quem.ini, `notif-rosto cor-${m.quem.cor}${m.quem.foto ? ' com-foto' : ''}`); rosto.setAttribute('aria-hidden', 'true');
  // O rosto do personagem (aviso de agente); a cor e a inicial ficam por baixo se a imagem não vier.
  if (m.quem.foto) { const img = el('img'); img.src = m.quem.foto; img.alt = ''; img.width = 32; img.height = 32; img.addEventListener('error', () => { img.remove(); rosto.textContent = m.quem.ini; rosto.classList.remove('com-foto'); }); rosto.append(img); }
  li.append(rosto, el('p', m.titulo, 'notif-titulo'));
  if (m.fazer) li.append(el('p', m.fazer, 'notif-fazer'));
  if (m.citacao) li.append(el('p', m.citacao, 'notif-citacao'));
  if (m.feitoTexto) { li.classList.add('resolvido'); li.append(el('p', m.feitoTexto, 'notif-feito')); return li; }
  if (m.mais || acoes.mais) {
    const rotulo = m.mais?.rotulo ?? 'Ver os detalhes';
    if (typeof acoes.mais === 'function') { const b = el('button', rotulo, 'notif-mais-botao'); b.type = 'button'; b.addEventListener('click', () => acoes.mais(b)); li.append(b); }
    else {
      const d = el('details', undefined, 'notif-mais'); d.append(el('summary', rotulo));
      if (acoes.mais instanceof Node) d.append(acoes.mais);
      else if (m.mais.linhas) { const dl = el('dl'); for (const [r, v] of m.mais.linhas) dl.append(el('dt', r), el('dd', v)); d.append(dl); }
      else d.append(el('p', m.mais.texto, 'notif-mais-texto'));
      li.append(d);
    }
  }
  const pe = el('div', undefined, 'notif-pe');
  if (m.pri) {
    const b = m.pri.acao === 'link' ? el('a', m.pri.rotulo, 'notif-pri') : el('button', m.pri.rotulo, 'notif-pri');
    if (m.pri.acao === 'link') b.href = m.pri.href; else { b.type = 'button'; b.addEventListener('click', () => acoes.pri?.(m, b)); }
    b.dataset.acao = m.pri.acao; pe.append(b);
  }
  // O link da PR no GitHub (só o que linkDaPR montou do repositório e do número): texto discreto, abre em outra aba.
  if (m.github) { const a = el('a', 'Abrir no GitHub', 'notif-link'); a.href = m.github; a.target = '_blank'; a.rel = 'noopener noreferrer'; pe.append(a); }
  if (m.sec) { const b = el('button', m.sec.rotulo, 'notif-sec'); b.type = 'button'; b.dataset.acao = m.sec.acao; b.addEventListener('click', () => acoes.sec?.(m, b)); pe.append(b); }
  const retorno = el('span', undefined, 'notif-retorno'); retorno.setAttribute('role', 'status'); pe.append(retorno);
  if (m.onde || m.vence) {
    const meta = el('span', m.onde || undefined, 'notif-meta');
    if (m.vence) { if (m.onde) meta.append(' · '); meta.append(el('span', m.vence.texto, m.vence.urgente ? 'urgente' : undefined)); }
    pe.append(meta);
  }
  li.append(pe);
  // O × só esconde do sino (notificacoes.js decide quem ganha um); decidir continua onde o item mora.
  if (acoes.dispensar) {
    const x = el('button', '×', 'notif-dispensar'); x.type = 'button'; x.setAttribute('aria-label', 'Dispensar'); x.title = 'Tirar do sino';
    x.addEventListener('click', () => acoes.dispensar?.(m, x)); li.append(x);
  }
  return li;
}
