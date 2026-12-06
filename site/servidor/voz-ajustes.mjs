// A chave `voz` do config/cliente.json: o nome da voz, o modo de conversa e os ajustes por chamada (peça 9, Task 7b).
// Lê o arquivo cru (o lerCliente só conhece os campos da máquina) e nunca lança: sem a chave, `null` e tudo vale como hoje.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { erro } from '../../ops/comum/util.mjs';
import { normalizarVoz } from './voz.mjs';

export const ARQUIVO_CLIENTE = 'config/cliente.json';
const caminho = (raiz) => join(raiz, 'config', 'cliente.json');

function lerCru(raiz) {
  try { const d = JSON.parse(readFileSync(caminho(raiz), 'utf8')); return d && typeof d === 'object' && !Array.isArray(d) ? d : null; }
  catch { return null; }
}

export function lerVozDoCliente(raiz) {
  const d = lerCru(raiz);
  return d && Object.hasOwn(d, 'voz') && d.voz !== false ? normalizarVoz(d.voz) : null;
}

// Grava só a chave `voz`, mantendo o resto do arquivo. Arquivo que existe e não é um objeto JSON não é sobrescrito.
export function gravarVozNoCliente(raiz, cfg) {
  let atual = {};
  try { atual = JSON.parse(readFileSync(caminho(raiz), 'utf8')); }
  catch (e) { if (e.code !== 'ENOENT') throw erro(500, 'O config/cliente.json não está legível. Corrija o arquivo antes de salvar.'); }
  if (!atual || typeof atual !== 'object' || Array.isArray(atual)) throw erro(500, 'O config/cliente.json não está legível. Corrija o arquivo antes de salvar.');
  mkdirSync(join(raiz, 'config'), { recursive: true });
  writeFileSync(caminho(raiz), JSON.stringify({ ...atual, voz: cfg }, null, 2) + '\n');
  return ARQUIVO_CLIENTE;
}
