// Meu perfil: nome de exibição e foto de cada pessoa, em config/perfis/<pessoa>.json e config/perfis/<pessoa>.<ext>.
// Sem arquivo, o nome sai do slug ("joao-pedro" -> "Joao Pedro") e o avatar mostra a inicial.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { MAGIC } from '../../ops/empresa/projetos.mjs';
import { erro } from './skills.mjs';
import { lerJson } from '../../ops/comum/util.mjs';
import { relativo, pastaPerfis } from "../../ops/comum/caminhos.mjs";

export const PASTA_PERFIS = relativo.perfis;
export const MAX_FOTO = 2 * 1024 * 1024;
export const LIMITE_FOTO = Math.ceil(MAX_FOTO * 4 / 3) + 1024;
const TIPOS = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' };
const SLUG = /^[a-z][a-z0-9-]*$/;
const CONTROLE = /[\u0000-\u001f\u007f]/;

const pasta = raiz => pastaPerfis(raiz);
const conferir = id => { if (typeof id !== 'string' || !SLUG.test(id)) throw erro(404, 'Pessoa não encontrada.'); return id; };
export const nomePadrao = id => id.split('-').map(p => p[0].toUpperCase() + p.slice(1)).join(' ');

function lerPerfilJson(raiz, id) {
  const d = lerJson(join(pasta(raiz), id + '.json'), {});
  return d && typeof d === 'object' ? d : {};
}

export function fotoDe(raiz, id) {
  conferir(id);
  for (const ext of Object.keys(TIPOS)) {
    const caminho = join(pasta(raiz), `${id}.${ext}`);
    if (existsSync(caminho)) return { caminho, tipo: TIPOS[ext] };
  }
  return null;
}

export function nomeDe(raiz, id) {
  const nome = lerPerfilJson(raiz, conferir(id)).nome;
  return typeof nome === 'string' && nome.trim() ? nome.trim() : nomePadrao(id);
}

export const lerPerfil = (raiz, id) => ({ id: conferir(id), nome: nomeDe(raiz, id), foto: Boolean(fotoDe(raiz, id)) });

export function salvarNome(raiz, id, nome) {
  conferir(id);
  const limpo = String(nome ?? '').trim();
  if (!limpo || limpo.length > 60 || CONTROLE.test(limpo)) throw erro(400, 'Escreva um nome de até 60 letras.');
  mkdirSync(pasta(raiz), { recursive: true });
  writeFileSync(join(pasta(raiz), id + '.json'), JSON.stringify({ ...lerPerfilJson(raiz, id), nome: limpo }, null, 2) + '\n');
  return lerPerfil(raiz, id);
}

export function definirFoto(raiz, id, buf) {
  conferir(id);
  if (!buf?.length) throw erro(400, 'Escolha uma imagem.');
  if (buf.length > MAX_FOTO) throw erro(413, 'A foto passa de 2 MB.');
  const ext = Object.keys(TIPOS).find(e => MAGIC[e](buf));
  if (!ext) throw erro(400, 'Use uma foto png, jpg ou webp.');
  removerFoto(raiz, id, true);
  mkdirSync(pasta(raiz), { recursive: true });
  writeFileSync(join(pasta(raiz), `${id}.${ext}`), buf);
  return lerPerfil(raiz, id);
}

export function removerFoto(raiz, id, calado = false) {
  const atual = fotoDe(raiz, id);
  if (!atual) { if (calado) return lerPerfil(raiz, id); throw erro(404, 'Não há foto para remover.'); }
  rmSync(atual.caminho);
  return lerPerfil(raiz, id);
}
