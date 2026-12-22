// Anexos do chat do painel: salvos chatos em privado/<dono>/arquivos/ com prefixo `recebido-`, servidos pela rota de arquivos.
import { copyFileSync, mkdirSync, openSync, renameSync, rmSync, writeSync, closeSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { REVY, agenteDaEntrada, idDaEntrada, idValido } from '../../ops/agente/agentes.mjs';
import { pastaDoAgente } from '../../ops/pessoas/pessoa.mjs';
import { localizarArquivo } from './arquivos.mjs';
import { erro } from './skills.mjs';

export const MAX_ANEXOS = 10, MAX_ANEXO = 20 * 1024 * 1024;
// Teto de disco por pessoa por dia: uma mensagem cheia (10 de 20 MB). A data é a do nome salvo.
export const MAX_DIA = MAX_ANEXOS * MAX_ANEXO;
export const PREFIXO = 'recebido-';
// Único formato que o servidor gera: só isso entra na nota ao agente.
export const NOME_GERADO = /^recebido-\d{4}-\d\d-\d\d-[\w-]{1,60}\.(png|jpg|jpeg|webp|gif|pdf|docx|xlsx|pptx|csv)$/;
const ZIP = b => b[0] === 0x50 && b[1] === 0x4b;
const MAGIC = {
  png: b => b.subarray(0, 4).toString('hex') === '89504e47',
  jpg: b => b[0] === 0xff && b[1] === 0xd8,
  webp: b => b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP',
  gif: b => ['GIF87a', 'GIF89a'].includes(b.subarray(0, 6).toString()),
  pdf: b => b.subarray(0, 4).toString() === '%PDF',
  docx: ZIP, xlsx: ZIP, pptx: ZIP,
  csv: b => !b.subarray(0, 8192).includes(0),
};
const IMAGEM = new Set(['png', 'jpg', 'webp', 'gif']);
export const EXTENSOES = [...Object.keys(MAGIC), 'jpeg'];

export function nomeSeguro(nome) {
  const limpo = String(nome ?? '').split(/[\\/]/).pop().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w.-]+/g, '-').trim();
  const ponto = limpo.lastIndexOf('.');
  if (ponto < 1) return null;
  const base = limpo.slice(0, ponto).replace(/^[^\w]+/, '').replace(/\.+/g, '-').slice(0, 60), ext = limpo.slice(ponto + 1).toLowerCase();
  return base && EXTENSOES.includes(ext) ? { base, ext } : null;
}

export const ehImagem = nome => IMAGEM.has(String(nome).split('.').pop().toLowerCase().replace('jpeg', 'jpg'));

// Grava sem sobrescrever (flag wx): se o nome já existe, acrescenta -2, -3…
export function salvarAnexo(raiz, pessoa, { nome, base64 }, hoje = new Date()) {
  const n = nomeSeguro(nome);
  if (!n) throw erro(400, `Tipo não aceito. Use ${EXTENSOES.join(', ')}.`);
  if (typeof base64 !== 'string' || base64.length > Math.ceil(MAX_ANEXO * 4 / 3) + 8 || !/^[A-Za-z0-9+/]*={0,2}$/.test(base64)) throw erro(base64?.length > MAX_ANEXO ? 413 : 400, 'Arquivo inválido ou maior que 20 MB.');
  const bytes = Buffer.from(base64, 'base64');
  if (!bytes.length) throw erro(400, 'Arquivo vazio.');
  if (bytes.length > MAX_ANEXO) throw erro(413, 'Arquivo maior que 20 MB.');
  if (!MAGIC[n.ext === 'jpeg' ? 'jpg' : n.ext](bytes)) throw erro(400, 'O conteúdo não confere com o tipo do arquivo.');
  const pasta = join(raiz, 'privado', pessoa, 'arquivos');
  mkdirSync(pasta, { recursive: true });
  const data = hoje.toISOString().slice(0, 10);
  if (enviadoNoDia(pasta, data) + bytes.length > MAX_DIA) throw erro(413, `Você já enviou ${MAX_DIA / 1048576} MB de anexos hoje. A cota volta amanhã.`);
  for (let i = 1; i < 100; i++) {
    const salvo = `${PREFIXO}${data}-${n.base}${i > 1 ? `-${i}` : ''}.${n.ext}`;
    let fd;
    try { fd = openSync(join(pasta, salvo), 'wx'); } catch (e) { if (e.code === 'EEXIST') continue; throw e; }
    try { writeSync(fd, bytes); } finally { closeSync(fd); }
    return { nome: salvo, bytes: bytes.length, formato: n.ext };
  }
  throw erro(409, 'Nome em uso. Renomeie o arquivo.');
}

// Bytes dos anexos recebidos na data (AAAA-MM-DD), pelo prefixo do nome.
function enviadoNoDia(pasta, data) {
  let total = 0;
  for (const nome of readdirSync(pasta)) if (nome.startsWith(`${PREFIXO}${data}-`)) try { total += statSync(join(pasta, nome)).size; } catch { /* sumiu no meio */ }
  return total;
}

// O agente criado (pessoa--agente) só lê a própria pasta (workspaceOnly, ops/agente/config.mjs), e o anexo fica na da pessoa:
// a foto da mensagem é copiada para arquivos/ dele, no caminho que a nota diz. Só imagem: o resto ele abre por
// brain__ler_documento, que lê a pasta da pessoa. A Revy, chamada ou não, já trabalha na pasta da pessoa. `tudo`: o Claude Code,
// que abre também o PDF com Read e só nas pastas de trabalho dele.
export function levarFotosAoAgente(raiz, pessoa, entrada, nomes, { tudo = false } = {}) {
  const fotos = tudo ? nomes : nomes.filter(ehImagem);
  if (typeof entrada !== 'string' || !fotos.length) return;
  const agente = agenteDaEntrada(entrada);
  // `pessoa` é a do turno: a entrada de outra, ou torta, não cria pasta nenhuma.
  if (!idValido(agente) || (agente !== REVY && entrada !== idDaEntrada(pessoa, agente))) throw erro(400, 'Agente inválido.');
  if (agente === REVY) return;
  const achados = fotos.map((nome) => localizarArquivo(raiz, pessoa, nome));
  if (achados.some((a) => !a)) throw erro(400, 'Anexos inválidos.');
  const pasta = join(pastaDoAgente(raiz, pessoa, agente), 'arquivos');
  mkdirSync(pasta, { recursive: true });
  for (const { caminho, nome } of achados) {
    // Copia ao lado e troca: cópia cortada nunca passa por boa, e a de antes (mensagem repetida) dá lugar à atual.
    const parcial = join(pasta, `.${nome}.parcial`);
    try { copyFileSync(caminho, parcial); renameSync(parcial, join(pasta, nome)); } catch (e) { rmSync(parcial, { force: true }); throw e; }
  }
}

// Aviso ao agente: caminhos relativos ao workspace dele (privado/<dono>/ na Revy, privado/<dono>/agentes/<agente>/ no agente criado).
export function notaDeAnexos(nomes) {
  const linhas = nomes.map(n => `- arquivos/${n}${ehImagem(n) ? ' (imagem)' : ''}`).join('\n');
  return `[Painel: o dono anexou ${nomes.length === 1 ? 'um arquivo' : `${nomes.length} arquivos`}, já salvos na sua pasta. Imagem: abra com a ferramenta de leitura. PDF, Word, planilha, slides, csv ou texto: abra com brain__ler_documento, passando o caminho como está:\n${linhas}]`;
}
