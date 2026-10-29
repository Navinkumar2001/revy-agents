// Adaptador HTTP -> ops/empresa/projetos.mjs: só valida o formato dos pedidos e devolve o que o painel precisa.
import { lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { adicionarArquivo, base64, criarProjeto, definirImagem, extensao, importarDoClaude, lerProjeto, listarColheita, listarProjetos, MAX_IMAGEM, MAX_REFERENCIA, removerArquivo, removerImagem, removerProjeto, salvarProjeto, TIPOS_IMAGEM } from '../../ops/empresa/projetos.mjs';
import { lerCrons, removerCron } from '../../ops/aprovacao/crons.mjs';
import { erro } from './skills.mjs';
import { arquivoPessoas, relativo } from "../../ops/comum/caminhos.mjs";

export const LIMITE_ARQUIVO_PROJETO = Math.ceil(MAX_REFERENCIA * 4 / 3) + 1024;
export const LIMITE_IMAGEM_PROJETO = Math.ceil(MAX_IMAGEM * 4 / 3) + 1024;

export function estadoProjetos(raiz) {
  let pessoas = {};
  try { pessoas = JSON.parse(readFileSync(arquivoPessoas(raiz), 'utf8')); } catch { /* sem pessoas */ }
  return { projetos: listarProjetos(raiz).map(p => { const l = lerProjeto(raiz, p.slug); return { ...p, arquivos: l.arquivos.length, imagem: l.imagem }; }), pessoas: Object.keys(pessoas).filter(p => !pessoas[p]?.dono) };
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

export function acaoProjeto(raiz, acao, d) {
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
