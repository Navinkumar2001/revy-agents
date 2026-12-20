// Liga a conta do dono no Telegram ao bot da Revy (ou ao bot de qualquer outro agente) sem ele digitar id nenhum. A tela mostra um link/QR do bot com um código
// (https://t.me/<bot>?start=<código>); o dono abre, toca em Iniciar, e o servidor lê a mensagem "/start <código>" pelo
// getUpdates do bot e grava o id de quem mandou em config/pessoas.json (telegram.id, preservando grupo e tópicos).
//
// O código é aleatório (32 bytes), preso à sessão do painel, de uso único, vale 5 minutos e há um pareamento vivo por servidor.
// Só vale "/start <código>" exato em conversa privada; qualquer outra mensagem é ignorada e não é guardada. O código e o token
// ficam só na memória e no .env: nada vai para log, erro nem resposta além do link que a tela pediu.
//
// getUpdates e o gateway não podem ler o mesmo bot ao mesmo tempo (o Telegram devolve 409). Sem telegram.id do dono o gateway não
// sobe o canal da Revy nem a conta do bot de agente nenhum (ops/agente/config.mjs), então o bot está livre; com a conta já ligada
// o pareamento é recusado. O bot de um agente sai de TELEGRAM_BOT_TOKEN_<ID> (variavelDoBot), o da Revy de TELEGRAM_BOT_TOKEN.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { donoDoTelegram, lerAtualizacoes, lerBot } from '../../ops/canal/telegram.mjs';
import { arquivoPessoas, relativo } from '../../ops/comum/caminhos.mjs';
import { lerCliente } from '../../ops/comum/cliente.mjs';
import { lerVariaveis } from '../../ops/comum/env-arquivo.mjs';
import { erro, gravarAtomico } from '../../ops/comum/util.mjs';
import { gravarPessoas, lerPessoas } from '../../ops/pessoas/pessoa.mjs';
import { naFila } from './agentes.mjs';
import { REVY, botDoAgente, idValido, lerAgentes, variavelDoBot } from '../../ops/agente/agentes.mjs';

export const VALIDADE_MS = 5 * 60_000;
const ESPERA_MS = 25_000;
const SEM_TELEGRAM = 'Não consegui falar com o Telegram agora. Tente de novo em instantes.';
const OCUPADO = 'Outra sessão do painel está ligando a conta agora. Espere um pouco ou use a mesma sessão.';
const NAO_SUBIU = 'Conta ligada, mas o gateway não subiu de novo. Confira o painel de serviços.';

// Um pareamento vivo por raiz: { agente, sessao, codigo, esperado (hash de "/start <código>"), bot, venceEm, offset, andando }.
const vivos = new Map();
const hash = (texto) => createHash('sha256').update(texto).digest();
const igual = (a, b) => timingSafeEqual(a, b);
const vivo = (raiz, agora) => { const p = vivos.get(raiz); if (p && agora >= p.venceEm) { vivos.delete(raiz); return undefined; } return p; };

// Sem `agente`, cancela o que houver; com ele, só o pareamento que corre pelo bot desse agente.
export const cancelarPareamento = (raiz, agente) => { if (agente === undefined || vivos.get(raiz)?.agente === agente) vivos.delete(raiz); };

// O token do bot por onde o pareamento corre: o da Revy, ou o do agente (que precisa existir e ter o bot no registro).
function tokenDoBot(raiz, agente) {
  if (agente === REVY) return lerVariaveis(raiz).TELEGRAM_BOT_TOKEN?.trim() || '';
  return lerVariaveis(raiz)[variavelDoBot(agente)]?.trim() || '';
}

function precondicoes(raiz, agente) {
  if (lerCliente(raiz).ocultar.includes('telegram')) throw erro(409, 'O Telegram está desligado neste servidor.');
  if (agente !== REVY) {
    if (!idValido(agente)) throw erro(400, 'Agente inválido.');
    const registro = lerAgentes(raiz);
    if (!Object.hasOwn(registro, agente)) throw erro(404, 'Esse agente não existe mais.');
    if (!botDoAgente(registro[agente]) || !tokenDoBot(raiz, agente)) throw erro(400, `Conecte o bot de ${registro[agente].nome} antes de ligar a sua conta.`);
  }
  const token = tokenDoBot(raiz, agente);
  if (!token) throw erro(400, 'Conecte o bot da Revy antes de ligar a sua conta.');
  const dono = donoDoTelegram(lerPessoas(raiz));
  if (!dono) throw erro(409, 'Não há dono cadastrado neste servidor.');
  if (Number.isSafeInteger(dono[1].telegram?.id) && dono[1].telegram.id > 0) throw erro(409, 'A conta do dono já está ligada ao Telegram. Para trocar de conta, mude o telegram do dono em config/pessoas.json.');
  return { token, dono: dono[0] };
}

export async function iniciarPareamento({ raiz, sessao, buscar, agora = () => Date.now(), agente = REVY }) {
  const { token } = precondicoes(raiz, agente);
  const atual = vivo(raiz, agora());
  if (atual && atual.sessao !== sessao) throw erro(409, OCUPADO);
  const lido = await lerBot(token, { buscar });
  if (!lido.ok) throw lido.motivo === 'rede' ? erro(502, SEM_TELEGRAM) : erro(400, 'O token do bot não funciona mais. Conecte o bot de novo.');
  if (!lido.usuario) throw erro(400, 'O token do bot não funciona mais. Conecte o bot de novo.');
  // Cabeça-a-cabeça entre duas sessões que passaram pelo getMe ao mesmo tempo: quem entrar depois do outro perde.
  const outra = vivo(raiz, agora());
  if (outra && outra.sessao !== sessao) throw erro(409, OCUPADO);
  const codigo = randomBytes(32).toString('base64url');
  vivos.set(raiz, { agente, sessao, codigo, esperado: hash(`/start ${codigo}`), bot: lido.usuario, venceEm: agora() + VALIDADE_MS, offset: undefined, andando: null });
  return { link: `https://t.me/${lido.usuario}?start=${codigo}`, validadeMs: VALIDADE_MS };
}

// O link para o QR, só para a sessão que pediu e enquanto o código vale.
export function linkDoPareamento({ raiz, sessao, agora = () => Date.now() }) {
  const p = vivo(raiz, agora());
  return p && p.sessao === sessao ? `https://t.me/${p.bot}?start=${p.codigo}` : null;
}

// Só "/start <código>" exato, em conversa privada, de uma pessoa (não bot). Devolve o id de quem mandou, ou null.
function remetente(atualizacao, esperado) {
  const m = atualizacao?.message;
  if (!m || m.chat?.type !== 'private' || typeof m.text !== 'string' || m.text.length > 128) return null;
  if (!Number.isSafeInteger(m.from?.id) || m.from.id <= 0 || m.from.is_bot === true || m.chat.id !== m.from.id) return null;
  return igual(hash(m.text), esperado) ? m.from.id : null;
}

// Uma espera de ~25 s. O navegador chama de novo enquanto a resposta for "esperando". Duas chamadas ao mesmo tempo dividem a mesma.
export function esperarPareamento(args) {
  const { raiz, sessao, agora = () => Date.now(), agente = REVY } = args;
  const p = vivo(raiz, agora());
  if (!p || p.sessao !== sessao || p.agente !== agente) return Promise.resolve({ estado: 'expirou' });
  if (!p.andando) p.andando = esperar(args, p).finally(() => { p.andando = null; });
  return p.andando;
}

async function esperar({ raiz, sessao, buscar, agora = () => Date.now(), sinal, esperaMs = ESPERA_MS, regenerar, reiniciar, env, aoMudar }, p) {
  const token = tokenDoBot(raiz, p.agente);
  if (!token) { vivos.delete(raiz); return { estado: 'expirou' }; }
  const fim = Date.now() + esperaMs;
  let achou = null;
  do {
    const inicio = Date.now();
    const r = await lerAtualizacoes(token, { offset: p.offset, esperaS: Math.min(20, Math.max(0, Math.ceil((fim - Date.now()) / 1000))), buscar, sinal });
    if (!r.ok) {
      if (sinal?.aborted) throw erro(499, 'Pedido cancelado.');
      if (r.motivo === 'conflito') throw erro(409, 'Outro serviço está lendo este bot agora. Tente de novo em instantes.');
      throw r.motivo === 'recusado' ? erro(400, 'O token do bot não funciona mais. Conecte o bot de novo.') : erro(502, SEM_TELEGRAM);
    }
    if (vivos.get(raiz) !== p) return { estado: 'expirou' };
    for (const a of r.atualizacoes) {
      if (!Number.isSafeInteger(a?.update_id)) continue;
      p.offset = Math.max(p.offset ?? 0, a.update_id + 1);
      const id = achou === null ? remetente(a, p.esperado) : null;
      if (id !== null) achou = id;
    }
    if (agora() >= p.venceEm) { vivos.delete(raiz); return { estado: 'expirou' }; }
    // O Telegram segura a chamada até haver mensagem; se voltou na hora e vazia, não vira laço quente.
    if (achou === null && !r.atualizacoes.length && Date.now() - inicio < 300) await new Promise((ok) => setTimeout(ok, Math.max(0, Math.min(300, fim - Date.now()))));
  } while (achou === null && Date.now() < fim);
  if (achou === null) return { estado: 'esperando' };

  // Uso único: o código morre antes de qualquer gravação. Confirma o offset para a mensagem não voltar ao gateway.
  vivos.delete(raiz);
  await lerAtualizacoes(token, { offset: p.offset, esperaS: 0, buscar }).catch(() => {});
  return gravarConta({ raiz, id: achou, regenerar, reiniciar, env, aoMudar });
}

// Grava telegram.id do dono (preservando o resto do telegram dele), regenera e reinicia. Gateway recusou: o arquivo volta.
function gravarConta({ raiz, id, regenerar, reiniciar, aoMudar = () => {} }) {
  return naFila(raiz, async () => {
    const arquivo = arquivoPessoas(raiz), antes = readFileSync(arquivo, 'utf8');
    const pessoas = lerPessoas(raiz), dono = donoDoTelegram(pessoas);
    if (!dono) throw erro(409, 'Não há dono cadastrado neste servidor.');
    const outra = Object.keys(pessoas).find((p) => p !== dono[0] && pessoas[p]?.telegram?.id === id);
    if (outra) throw erro(409, 'Essa conta do Telegram já está ligada a outra pessoa do cadastro.');
    if (dono[1].telegram?.id === id) return { estado: 'pronto', mexidos: [] };
    pessoas[dono[0]] = { ...dono[1], telegram: { ...(dono[1].telegram ?? {}), id } };
    try { gravarPessoas(raiz, pessoas); } catch { throw erro(500, 'Não foi possível gravar a conta; nada foi salvo.'); }
    aoMudar();
    try { await regenerar(); }
    catch {
      gravarAtomico(arquivo, antes);
      await regenerar().catch(() => {});
      throw erro(500, 'O gateway recusou; nada foi salvo.');
    }
    let aviso;
    try { const r = await reiniciar(); if (Array.isArray(r) && r.some((x) => x?.subiu === false)) aviso = NAO_SUBIU; } catch { aviso = NAO_SUBIU; }
    return { estado: 'pronto', mexidos: [relativo.pessoas], ...(aviso && { aviso }) };
  });
}

