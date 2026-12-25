// A tela Monitor (/monitor): a visão geral, a lista do que falhou e o passo a passo de uma resposta. Só leitura e só do dono, que o
// server.mjs confere antes. As contas vêm da tabela `turnos` (ops/observabilidade/leitura.mjs); aqui elas se juntam ao que já estava
// em arquivo: as rotinas (crons.log) e o registro de erros (estado/erros-*.log). Texto de conversa, pedido e saída não saem, e a
// conversa de uma falha só aparece para quem é dono dela.
import { idValido, pessoaDaEntrada, REVY } from '../../ops/agente/agentes.mjs';
import { rotuloDaTool } from '../../ops/agente/passos.mjs';
import { estadoDoBanco } from '../../ops/comum/banco.mjs';
import { lerErros } from '../../ops/comum/erros.mjs';
import { diaLocal, instanteLocal } from '../../ops/comum/fuso.mjs';
import { erro } from '../../ops/comum/util.mjs';
import { coberturaDosErros, errosDeFerramenta, errosDeResposta, falhasDeRotina, janela, MAX_GRUPOS, PERIODOS, resumoDoPeriodo, somarDias, umTurno } from '../../ops/observabilidade/leitura.mjs';
import { passosDoTurno } from '../../ops/observabilidade/passos-do-turno.mjs';
import { rotinasEExecucoes } from './rotinas-tela.mjs';

const DIA_MS = 86_400_000, MIN = 60_000;
const FONTES = ['resposta', 'ferramenta', 'rotina', 'sistema'];
const SEM_BANCO = { sem: 'O Monitor guarda os números no banco de dados, e esta instalação está sem ele.', fora: 'O banco de dados não respondeu. Os números voltam quando ele voltar.' };

// ---- o pedido ----
function pedido(q) {
  const v = (nome) => q.get(nome) || null, periodo = Number(v('periodo') ?? 7), agente = v('agente'), dia = v('dia'), fonte = v('fonte');
  if (!PERIODOS.includes(periodo)) throw erro(400, 'Período inválido.');
  if (agente !== null && !idValido(agente)) throw erro(400, 'Agente inválido.');
  // 30 de fevereiro casa com o formato, mas não é um dia.
  if (dia !== null && !(/^\d{4}-\d\d-\d\d$/.test(dia) && Number.isFinite(Date.parse(`${dia}T00:00:00Z`)) && somarDias(dia, 0) === dia)) throw erro(400, 'Dia inválido.');
  if (fonte !== null && !FONTES.includes(fonte)) throw erro(400, 'Fonte inválida.');
  return { periodo, agente, dia, fonte };
}
// Sem banco, zeros seriam mentira: quem precisa dele diz por que não há números. `sem`: nunca foi ligado; `fora`: não respondeu.
async function comBanco(abrirBanco, fazer) {
  try { return { ok: await fazer(await abrirBanco()) }; } catch (e) {
    if (e?.status !== 503) throw e;
    const banco = (await estadoDoBanco(abrirBanco)) === 'sem' ? 'sem' : 'fora';
    return { banco, resposta: { status: 503, corpo: { erro: SEM_BANCO[banco], banco } } };
  }
}

// ---- a visão geral ----
// 7 dias por rotina: `falhou` se alguma execução do dia falhou. A desligada e o lembrete de uma vez só aparecem se rodaram: "não rodou" neles não é falta.
function diasDasRotinas({ rotinas, execucoes }, { agente, agora }) {
  const hoje = diaLocal(agora), dias = Array.from({ length: 7 }, (_, i) => somarDias(hoje, i - 6));
  return rotinas.filter((r) => !agente || r.agente === agente).flatMap((r) => {
    const doDia = new Map();
    for (const x of execucoes.get(r.id) ?? []) { const d = diaLocal(x.instante); doDia.set(d, x.resultado === 'falha' || doDia.get(d) === 'falhou' ? 'falhou' : 'ok'); }
    const lista = dias.map((d) => doDia.get(d) ?? 'sem');
    return (r.ligada && !r.deUmaVez) || lista.some((d) => d !== 'sem') ? [{ id: r.id, nome: r.nome, agente: r.agente, dias: lista }] : [];
  });
}
async function visaoGeral({ raiz, q, abrirBanco, eu, agora }) {
  const { periodo, agente, dia } = pedido(q);
  const r = await comBanco(abrirBanco, (banco) => resumoDoPeriodo(banco, { janela: janela({ periodo, dia, agora }), agente, eu }));
  if (r.banco) return r.resposta;
  const { fabrica, ...resto } = r.ok;
  return { status: 200, corpo: { periodo, ...resto, rotinas: diasDasRotinas(rotinasEExecucoes(raiz, instanteLocal(somarDias(diaLocal(agora), -6))), { agente, agora }), fabrica } };
}

// ---- o passo a passo ----
async function umaResposta({ q, abrirBanco, eu, estado }) {
  const id = q.get('id') ?? '';
  if (!/^\d{1,15}$/.test(id)) throw erro(400, 'Resposta inválida.');
  const r = await comBanco(abrirBanco, (banco) => umTurno(banco, { id: Number(id), eu }));
  if (r.banco) return r.resposta;
  if (!r.ok) throw erro(404, 'Essa resposta não existe mais.');
  const { sessao, ...turno } = r.ok;
  return { status: 200, corpo: { ...turno, passos: passosDoTurno(estado(), { sessao, ...turno }, { comErro: turno.conversa !== null }) } };
}

// ---- a lista do que falhou ----
const RESOLVER = { login: 'login', conexao: 'conexao', limite: 'limite', teto: 'limite' };
// O app por trás do rótulo da ferramenta. null: é de uma conexão, mas o rótulo não diz qual (Gmail ou Outlook).
const APP_DO_ROTULO = {
  'Olhando o GitHub': 'github', 'Mexendo no GitHub': 'github', 'Olhando o Linear': 'linear', 'Olhando o LinkedIn': 'linkedin', 'Olhando o seu WhatsApp': 'whatsapp', 'Mandando a mensagem no WhatsApp': 'whatsapp',
  'Lendo o e-mail': null, 'Mandando o e-mail': null, 'Olhando a agenda': null, 'Mexendo na agenda': null, 'Olhando o Drive': null,
};
// O app de uma falha de conexão: só quando um único app deu erro naquela resposta. Com dois, ou com um que o rótulo não diz qual é, não dá para saber.
function appQueCaiu(erraram) {
  const apps = new Set(erraram.filter((nome) => Object.hasOwn(APP_DO_ROTULO, nome)).map((nome) => APP_DO_ROTULO[nome]));
  return apps.size === 1 ? [...apps][0] : null;
}
const iso = (ms) => new Date(ms).toISOString();
const NADA = { agente: null, canal: null, nome: null, motivo: null, erro: null, turnos: [], conversa: null, resolver: null, alvo: null };

// Quanto a hora do crons.log e a da resposta podem ficar longe uma da outra, sem a conversa para casar as duas.
const FOLGA_DA_ROTINA = 5 * MIN;
/** As execuções que falharam, uma vez cada: a linha do log e a resposta em `turnos` são a mesma execução quando a conversa é a mesma
 * ou, sem conversa num dos lados, quando os horários se encostam. A resposta sem linha no log também é uma execução. */
function falhasPorRotina(execucoes, linhas, { de, ate }) {
  const por = new Map();
  for (const [id, grupos] of execucoes) por.set(id, grupos.filter((x) => x.resultado === 'falha' && x.instante >= de && x.instante < ate).map((x) => ({ de: x.instante, ate: x.fim, conversa: x.conversa?.toLowerCase() ?? null, texto: x.texto === 'Falhou' ? null : x.texto, respostas: [] })));
  for (const l of linhas) {
    const lista = por.get(l.rotina) ?? por.set(l.rotina, []).get(l.rotina);
    const perto = (x) => !x.respostas.length && !(x.conversa && l.conversa) && l.quando <= x.ate + FOLGA_DA_ROTINA && l.ate >= x.de - FOLGA_DA_ROTINA;
    const achada = lista.find((x) => l.conversa && x.conversa === l.conversa) ?? lista.filter(perto).sort((a, b) => Math.abs(a.de - l.quando) - Math.abs(b.de - l.quando))[0];
    if (achada) achada.respostas.push(l); else lista.push({ de: l.quando, ate: l.ate, conversa: l.conversa, texto: null, respostas: [l] });
  }
  return new Map([...por].filter(([, lista]) => lista.length).map(([id, lista]) => [id, lista.sort((a, b) => b.de - a.de)]));
}
function itensDeRotina({ rotinas, execucoes }, { linhas, minhas }, { de, ate, agente }) {
  const conhecidas = new Map(rotinas.map((r) => [r.id, r]));
  return [...falhasPorRotina(execucoes, linhas, { de, ate })].flatMap(([id, lista]) => {
    const rotina = conhecidas.get(id), respostas = lista.flatMap((x) => x.respostas.toReversed()), dona = rotina?.agente ?? respostas[0]?.agente ?? null;
    if (agente && dona !== agente) return [];
    // Da falha mais nova que diz alguma coisa: a frase que a pessoa viu ou, sem ela, a frase fixa da tela de rotinas.
    const dita = lista.map((x) => ({ motivo: x.respostas.at(-1)?.motivo ?? null, erro: x.respostas.at(-1)?.erro ?? x.texto, erraram: x.respostas.at(-1)?.erraram ?? [] })).find((x) => x.erro ?? x.motivo) ?? { motivo: null, erro: null, erraram: [] };
    // O botão resolve a causa; sem uma causa que tenha botão, abre a rotina, se ela ainda existe.
    const resolver = RESOLVER[dita.motivo] ?? (rotina ? 'rotina' : null), alvo = resolver === 'rotina' ? id : resolver === 'conexao' ? appQueCaiu(dita.erraram) : null;
    return [{ ...NADA, fonte: 'rotina', agente: dona, canal: 'rotina', nome: rotina?.nome ?? id, motivo: dita.motivo, erro: dita.erro, n: lista.length, primeira: iso(lista.at(-1).de), ultima: iso(lista[0].de),
      turnos: respostas.slice(0, 5).map((r) => r.id), conversa: minhas.has(lista[0].conversa) ? lista[0].conversa : null, resolver, alvo, rotina: rotina ? id : null }];
  });
}

// Estas falhas só existem no crons.log com a hora que a rotina perdeu, e no registro de erros com a hora em que alguém notou.
const NOTADAS_DEPOIS = ['parou no meio', 'não rodou, o servidor estava parado'];
/** O registro de erros do período, sem o que já aparece como rotina, resposta ou ferramenta. */
async function errosDoSistema({ raiz, banco, execucoes, de, ate, agora }) {
  const meses = new Set();
  for (let d = diaLocal(de), fim = diaLocal(Math.min(ate - 1, agora)); d <= fim; d = somarDias(d, 1)) meses.add(d.slice(0, 7));
  const daRotina = [...execucoes.values()].flat().flatMap((x) => x.linhas).filter((l) => Object.hasOwn(l, 'erro')).map((l) => ({ quando: Date.parse(l.quando), pessoa: l.pessoa ?? null, erro: l.erro }));
  const jaERotina = (e) => e.origem === 'cron' && daRotina.some((l) => (!l.pessoa || !e.pessoa || l.pessoa === e.pessoa) && (Math.abs(l.quando - e.em) <= 5000 || (NOTADAS_DEPOIS.includes(l.erro) && l.erro === e.frase && l.quando <= e.em)));
  const linhas = [...meses].flatMap((mes) => { try { return lerErros(raiz, { mes }); } catch { return []; } }).map((e) => ({ ...e, em: Date.parse(e.quando) })).filter((e) => e.em >= de && e.em < ate && !jaERotina(e));
  // O que pode ser a mesma falha de uma linha de `turnos`, e onde procurar.
  const caso = (e) => {
    const pessoa = e.pessoa && pessoaDaEntrada(e.pessoa), dia = diaLocal(e.em);
    if (!pessoa) return null;
    if (e.origem === 'agente' && e.tipo === 'painel' && e.frase === 'gateway não respondeu ao painel') return { tipo: 'resposta', pessoa, de: e.em, ate: e.em };
    if (e.origem === 'agente' && e.tipo === 'teto-dia') return { tipo: 'teto', pessoa, de: instanteLocal(dia), ate: instanteLocal(somarDias(dia, 1)) };
    if (e.origem === 'tool') return { tipo: 'ferramenta', pessoa, nome: rotuloDaTool(`brain_${pessoa}__${e.tipo}`), de: e.em, ate: e.em };
    return null;
  };
  const candidatas = linhas.map((e) => ({ e, caso: caso(e) })).filter((x) => x.caso);
  const cobertas = banco ? await coberturaDosErros(banco, candidatas.map((x) => x.caso)) : new Set(), fora = new Set(candidatas.filter((_, i) => cobertas.has(i)).map((x) => x.e));
  // Como em Ajustes > Monitor: a origem e o tipo. No lugar do tipo, a frase, só das origens em que ela é fixa no código: a de
  // ferramenta e a do timer podem trazer a mensagem crua do erro.
  const grupos = Map.groupBy(linhas.filter((e) => !fora.has(e)).map((e) => ({ ...e, frase: ['agente', 'mcps'].includes(e.origem) ? e.frase : null })), (e) => JSON.stringify([e.origem, e.tipo, e.frase]));
  return [...grupos.values()].map((g) => {
    const horas = g.map((e) => e.em).sort((a, b) => a - b), { origem, tipo, frase } = g[0];
    return { ...NADA, fonte: 'sistema', canal: 'sistema', nome: origem, erro: frase ?? tipo, n: g.length, primeira: iso(horas[0]), ultima: iso(horas.at(-1)), resolver: origem === 'mcps' ? 'conexao' : tipo === 'teto-dia' || tipo === 'teto-tools' ? 'limite' : null, alvo: tipo === 'whatsapp-pessoal' ? 'whatsapp' : null };
  });
}

async function listaDeErros({ raiz, q, abrirBanco, eu, agora }) {
  const { periodo, agente, fonte } = pedido(q), j = janela({ periodo, agora });
  // Uma semana a mais de log: a rotina perdida no fim de semana é notada na segunda (NOTADAS_DEPOIS).
  const rotinas = rotinasEExecucoes(raiz, j.de - 7 * DIA_MS);
  const conversas = [...rotinas.execucoes.values()].flat().filter((x) => x.resultado === 'falha' && x.instante >= j.de).map((x) => x.conversa).filter(Boolean);
  const doBanco = (banco) => Promise.all([errosDeResposta(banco, { janela: j, agente, eu }), errosDeFerramenta(banco, { janela: j, agente, eu }), falhasDeRotina(banco, { janela: j, eu, conversas }),
    agente ? [] : errosDoSistema({ raiz, banco, execucoes: rotinas.execucoes, ...j, agora })]);
  const r = await comBanco(abrirBanco, doBanco);
  const vazio = { total: 0, grupos: [] }, [respostas, ferramentas, deRotina, sistema] = r.ok ?? [vazio, vazio, { linhas: [], minhas: new Set() }, agente ? [] : await errosDoSistema({ raiz, banco: null, execucoes: rotinas.execucoes, ...j, agora })];
  const itens = {
    resposta: respostas.grupos.map((g) => ({ ...NADA, fonte: 'resposta', ...g, resolver: RESOLVER[g.motivo] ?? null })),
    ferramenta: ferramentas.grupos.map((g) => ({ ...NADA, fonte: 'ferramenta', ...g, ...(Object.hasOwn(APP_DO_ROTULO, g.nome) && { resolver: 'conexao', alvo: APP_DO_ROTULO[g.nome] }) })),
    rotina: itensDeRotina(rotinas, deRotina, { ...j, agente }),
    sistema,
  };
  const soma = (lista) => lista.reduce((s, i) => s + i.n, 0);
  return { status: 200, corpo: {
    contagem: { resposta: respostas.total, ferramenta: ferramentas.total, rotina: soma(itens.rotina), sistema: soma(itens.sistema) },
    itens: (fonte ? itens[fonte] : FONTES.flatMap((f) => itens[f])).sort((a, b) => b.ultima.localeCompare(a.ultima) || b.n - a.n).slice(0, MAX_GRUPOS),
    ...(r.banco && { banco: r.banco }), // sem ele, só o que está em arquivo
  } };
}

const ROTAS = { '/api/monitor': visaoGeral, '/api/monitor/erros': listaDeErros, '/api/monitor/turno': umaResposta };
/** { status, corpo } de uma leitura da tela. `eu`: quem pergunta, já conferido como dono. `estado()`: a pasta dos arquivos de passos. */
export async function monitor({ caminho, ...pedidoDaTela }) {
  if (!Object.hasOwn(ROTAS, caminho)) throw erro(404, 'Página não encontrada.');
  return ROTAS[caminho](pedidoDaTela);
}
