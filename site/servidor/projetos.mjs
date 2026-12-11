// Adaptador HTTP -> ops/empresa/projetos.mjs: só valida o formato dos pedidos e devolve o que o painel precisa.
import { lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { COM_DATA, DO_CLIENTE, lerFato as lerFatoDe, situacao, TIPOS, UNICOS } from '../../ops/empresa/fatos.mjs';
import { agirFato, fatosDoArquivo, gravarFato } from '../../ops/empresa/memoria.mjs';
import { pendentes } from '../../ops/empresa/brain.mjs';
import { lerCliente } from '../../ops/comum/cliente.mjs';
import { adicionarArquivo, base64, criarProjeto, definirImagem, extensao, importarDoClaude, lerProjeto, listarColheita, listarProjetos, MAX_IMAGEM, MAX_REFERENCIA, removerArquivo, removerImagem, removerProjeto, salvarProjeto, TIPOS_IMAGEM } from '../../ops/empresa/projetos.mjs';
import { lerCrons, removerCron } from '../../ops/aprovacao/crons.mjs';
import { erro } from './skills.mjs';
import { arquivoPessoas, relativo } from "../../ops/comum/caminhos.mjs";

export const LIMITE_ARQUIVO_PROJETO = Math.ceil(MAX_REFERENCIA * 4 / 3) + 1024;
export const LIMITE_IMAGEM_PROJETO = Math.ceil(MAX_IMAGEM * 4 / 3) + 1024;

// Memória do projeto (peça 5): o cartão `_casa` é o MEMORY.md da raiz; o do projeto, o do cliente e as propostas abertas vêm juntos.
export const CASA = '_casa';
const DIA = /^\d{4}-\d{2}-\d{2}$/;
export const hojeEmSaoPaulo = agora => new Date(agora).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
const memoriaDoProjeto = slug => `Projects/${slug}/MEMORY.md`;
const memoriaDoCliente = cliente => `Spaces/${cliente}/MEMORY.md`;

// Os MEMORY.md que um projeto enxerga: o dele e o do cliente. Na `_casa`, só o da raiz.
function arquivosDe(raiz, slug) {
  if (slug === CASA) return { projeto: 'MEMORY.md', cliente: null };
  const p = projetoDe(raiz, slug);
  return { projeto: memoriaDoProjeto(slug), cliente: p.cliente ? memoriaDoCliente(p.cliente) : null };
}

const vivo = f => !f.substituido;
const comLinha = (f, caminho, hoje) => ({ ...f, caminho, linha: f.cru, situacao: situacao(f, hoje) });
const fatosDe = (raiz, caminho, hoje) => caminho ? fatosDoArquivo(raiz, caminho).map(f => comLinha(f, caminho, hoje)) : [];

// O título do MEMORY.md do cliente; sem ele, o slug em palavras ("cliente-alfa" vira "Cliente alfa"), nunca o slug cru.
const emPalavras = (slug) => { const t = String(slug).replace(/[-_]+/g, ' ').trim(); return t ? t[0].toUpperCase() + t.slice(1) : String(slug); };
function nomeDoCliente(raiz, cliente) {
  try { return /^# (.+)$/m.exec(readFileSync(join(raiz, 'Spaces', cliente, 'MEMORY.md'), 'utf8'))?.[1].trim() || emPalavras(cliente); } catch { return emPalavras(cliente); }
}

async function filaDe(raiz) {
  try { return await pendentes(raiz); } catch { return []; /* banco fora: a memória abre sem as propostas */ }
}

function propostasDe(raiz, fila, caminhos) {
  // So proposta de linha: "ainda vale?" e edicao de arquivo inteiro ficam na gaveta da fila, que mostra a diferenca.
  return fila.filter(x => (x.tipo ?? 'linha') === 'linha' && caminhos.includes(x.caminho)).map(x => {
    const atual = UNICOS.includes(x.tipoFato) && fatosDoArquivo(raiz, x.caminho).find(f => f.tipo === x.tipoFato && vivo(f) && !f.resolvido);
    const novo = lerFatoDe(x.linha);
    // Mesma busca da aprovação: linha igual, a primeira. Se sumiu, vira proposta comum.
    const velha = x.substitui && fatosDoArquivo(raiz, x.caminho).find(f => f.cru === x.substitui);
    const contradiz = velha ? { texto: velha.texto, fonte: velha.fonte ?? velha.autor ?? null, link: velha.link, ate: velha.ate, data: velha.data } : null;
    return { tipo: 'sim', caminho: x.caminho, propostaId: x.id, texto: x.linha, ...(!contradiz && atual ? { antigo: atual.texto } : {}), fonte: novo?.fonte ?? x.pessoa, ...(novo?.link ? { link: novo.link } : {}), ...(novo?.ate ? { ate: novo.ate } : {}), ...(contradiz ? { contradiz } : {}) };
  });
}

function pendenciasDe(fatos, propostas) {
  const doFato = (tipo, f) => ({ tipo, caminho: f.caminho, linha: f.linha, texto: f.texto, fonte: f.fonte ?? f.autor ?? null });
  const atrasados = fatos.filter(f => vivo(f) && f.situacao.classe === 'atrasado').map(f => doFato('atrasado', f));
  return [...atrasados, ...propostas];
}

export async function memoriaDe(raiz, slug, hoje, fila) {
  const { projeto, cliente } = arquivosDe(raiz, slug);
  const fatos = fatosDe(raiz, projeto, hoje), doCliente = fatosDe(raiz, cliente, hoje);
  const texto = (lista, tipo) => lista.find(f => f.tipo === tipo && vivo(f))?.texto ?? null;
  const prazos = fatos.filter(f => f.tipo === 'prazo' && vivo(f) && !f.resolvido && f.ate).sort((a, b) => a.ate.localeCompare(b.ate));
  const slugCliente = cliente && cliente.split('/')[1];
  const propostas = propostasDe(raiz, fila ?? await filaDe(raiz), [projeto, cliente].filter(Boolean));
  return {
    resumo: { responsavel: texto(fatos, 'responsável'), etapa: texto(fatos, 'etapa'), proximoPrazo: prazos[0] ?? null, contato: doCliente.filter(f => f.tipo === 'contato' && vivo(f)), contrato: texto(doCliente, 'contrato') },
    fatos,
    cliente: cliente ? { slug: slugCliente, nome: nomeDoCliente(raiz, slugCliente), fatos: doCliente } : null,
    pendencias: pendenciasDe([...fatos, ...doCliente], propostas),
  };
}

// Sem `memoria`, o objeto de hoje. Com ela, o cartão `_casa` vem primeiro e cada projeto ganha a contagem de pendências.
export async function estadoProjetos(raiz, { memoria = false, hoje } = {}) {
  let pessoas = {};
  try { pessoas = JSON.parse(readFileSync(arquivoPessoas(raiz), 'utf8')); } catch { /* sem pessoas */ }
  const colaboradores = Object.keys(pessoas).filter(p => !pessoas[p]?.dono);
  if (!memoria) return { projetos: listarProjetos(raiz).map(p => { const l = lerProjeto(raiz, p.slug); return { ...p, arquivos: l.arquivos.length, imagem: l.imagem }; }), pessoas: colaboradores };
  const fila = await filaDe(raiz);
  const contar = async slug => {
    const c = { atrasados: 0, sim: 0 };
    for (const x of (await memoriaDe(raiz, slug, hoje, fila)).pendencias) c[{ atrasado: 'atrasados', sim: 'sim' }[x.tipo]]++;
    return { contagem: c };
  };
  const projetos = [{ slug: CASA, nome: lerCliente(raiz).nome, arquivos: 0, imagem: null, ...await contar(CASA) }];
  for (const p of listarProjetos(raiz)) { const l = lerProjeto(raiz, p.slug); projetos.push({ ...p, arquivos: l.arquivos.length, imagem: l.imagem, ...await contar(p.slug) }); }
  return { projetos, pessoas: colaboradores, memoria: true };
}

export function projetoDe(raiz, slug) {
  const p = lerProjeto(raiz, slug);
  if (!p) throw erro(404, 'Projeto não encontrado.');
  return p;
}

// O arquivo só é achado se constar na listagem do projeto (slug e nome validados por ops/empresa/projetos.mjs).
export function arquivoDeConhecimento(raiz, slug, nome) {
  const p = lerProjeto(raiz, slug);
  if (!p || !p.arquivos.some(a => a.nome === nome)) return null;
  const caminho = join(raiz, 'Projects', slug, 'arquivos', nome);
  try { if (!lstatSync(caminho).isFile()) return null; } catch { return null; }
  return { caminho, nome, formato: extensao(nome) };
}

// A imagem do crachá: só o arquivo que lerProjeto achou (arquivo de verdade, sem symlink).
export function imagemDoProjeto(raiz, slug) {
  const im = lerProjeto(raiz, slug)?.imagem;
  return im ? { caminho: join(raiz, 'Projects', slug, im.nome), tipo: TIPOS_IMAGEM[im.formato] } : null;
}

export function colheitaDe(raiz) {
  return { colheita: listarColheita(raiz) };
}

// As rotinas (crons) amarradas a este projeto; o painel só precisa de horário, pedido,
// rótulo e quem recebe. Projeto inexistente vira 404, como no GET do próprio projeto.
export function rotinasDe(raiz, slug) {
  projetoDe(raiz, slug);
  return lerCrons(raiz)
    .filter(c => c.projeto === slug)
    .map(c => ({ id: c.id, horario: c.horario, pedido: c.pedido, nome: c.nome, enviaPara: c.enviaPara }));
}

// Só remove rotina que pertence a este projeto: id de cron solto ou de outro projeto é 404.
function removerRotina(raiz, slug, id) {
  if (typeof slug !== 'string' || typeof id !== 'string' || !lerCrons(raiz).some(c => c.id === id && c.projeto === slug)) throw erro(404, 'Rotina não encontrada neste projeto.');
  removerCron(raiz, id);
  return { id, mexidos: [relativo.crons] };
}

function novoFato(raiz, d, hoje) {
  if (!TIPOS.includes(d.tipo)) throw erro(400, 'tipo: use um dos tipos de fato.');
  if (typeof d.texto !== 'string' || !d.texto.trim() || /[\r\n]/.test(d.texto) || d.texto.length > 500) throw erro(400, 'texto: uma linha de até 500 caracteres.');
  if (d.tipo === 'prazo' && d.ate == null) throw erro(400, 'ate: prazo precisa de data (AAAA-MM-DD).');
  if (d.ate != null && (!COM_DATA.includes(d.tipo) || !DIA.test(d.ate))) throw erro(400, 'ate: AAAA-MM-DD, só em prazo e pendência.');
  const { projeto, cliente } = arquivosDe(raiz, d.slug);
  if (DO_CLIENTE.includes(d.tipo) && !cliente) throw erro(400, 'Este projeto não tem cliente.');
  const fato = { tipo: d.tipo, ate: d.ate ?? null, fonte: 'você', link: null, conferido: true, substituido: null, resolvido: null, texto: d.texto.trim(), autor: null, conf: null };
  return gravarFato(raiz, DO_CLIENTE.includes(d.tipo) ? cliente : projeto, fato, { hoje });
}

function agirNoFato(raiz, d, hoje) {
  const { projeto, cliente } = arquivosDe(raiz, d.slug);
  if (typeof d.caminho !== 'string' || ![projeto, cliente].includes(d.caminho)) throw erro(400, 'caminho: não é memória deste projeto.');
  if (typeof d.linha !== 'string') throw erro(400, 'linha: texto da linha.');
  if (['resolver', 'adiar'].includes(d.acao) && !COM_DATA.includes(lerFatoDe(d.linha)?.tipo)) throw erro(400, 'Só prazo e pendência se resolvem ou adiam.');
  if (!['conferir', 'resolver', 'adiar', 'apagar'].includes(d.acao)) throw erro(400, 'acao: conferir, resolver, adiar ou apagar.');
  return agirFato(raiz, d.caminho, { linha: d.linha, acao: d.acao }, { hoje });
}

export function acaoProjeto(raiz, acao, d, hoje) {
  if (acao === 'fato') return novoFato(raiz, d, hoje);
  if (acao === 'fato-acao') return agirNoFato(raiz, d, hoje);
  if (acao === 'criar') return criarProjeto(raiz, d);
  if (acao === 'importar') return importarDoClaude(raiz, d.nome);
  if (acao === 'salvar') { const { slug, ...resto } = d; return salvarProjeto(raiz, slug, resto); }
  if (acao === 'remover') return removerProjeto(raiz, d.slug);
  if (acao === 'arquivo') return adicionarArquivo(raiz, d.slug, d.nome, base64(d.base64, MAX_REFERENCIA));
  if (acao === 'imagem') return definirImagem(raiz, d.slug, base64(d.base64, MAX_IMAGEM));
  if (acao === 'remover-imagem') return removerImagem(raiz, d.slug);
  if (acao === 'remover-arquivo') return removerArquivo(raiz, d.slug, d.nome);
  if (acao === 'remover-rotina') return removerRotina(raiz, d.slug, d.id);
  throw erro(404, 'Não encontrado.');
}
