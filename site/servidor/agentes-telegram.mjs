// Bot do Telegram de um agente pelo painel (tela Configurar): conectar, desconectar e o estado. Só o dono chega aqui.
// O token vai só para o .env do workspace (TELEGRAM_BOT_TOKEN_<ID>); o registro guarda o @ e o id do bot. Nenhuma
// resposta, erro ou log leva o token. Conectar e desconectar rodam na fila das telas de agentes; se o gateway recusa a
// config nova, .env e registro voltam ao que eram.
import { chmodSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { REVY, botDoAgente, definirBot, idValido, lerAgentes, variavelDoBot } from '../../ops/agente/agentes.mjs';
import { lerBot, sugestaoDeBot } from '../../ops/canal/telegram.mjs';
import { definirVariavel, lerVariaveis } from '../../ops/comum/env-arquivo.mjs';
import { arquivoAgentes, relativo } from '../../ops/comum/caminhos.mjs';
import { erro, gravarAtomico } from '../../ops/comum/util.mjs';
import { moduloLigado } from '../../ops/comum/cliente.mjs';
import { agentesDaPessoa, lerPessoas } from '../../ops/pessoas/pessoa.mjs';
import { naFila } from './agentes.mjs';
import { nomeDe } from './perfil.mjs';

const CACHE_MS = 5 * 60_000;
const TOKEN_RUIM = 'Esse token não funcionou. Copie de novo a mensagem do BotFather.';
const MODULO_DESLIGADO = 'Os bots de agente no Telegram não estão ligados neste servidor.';
const NAO_SUBIU =(feito) => `${feito}, mas o gateway não subiu de novo. Confira o painel de serviços.`;

const lerTexto = (arquivo) => { try { return readFileSync(arquivo, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return null; throw e; } };
const devolver = (arquivo, texto) => texto === null ? rmSync(arquivo, { force: true }) : gravarAtomico(arquivo, texto);

// O .env de antes, byte a byte, quando ninguém mexeu nele depois desta tela; senão só a linha da variável volta.
function devolverEnv(raiz, variavel, { antes, depois, antigo }) {
  const arquivo = join(raiz, '.env');
  try {
    if (lerTexto(arquivo) === depois) {
      if (antes === null) return rmSync(arquivo, { force: true });
      const temporario = arquivo + '.tmp';
      writeFileSync(temporario, antes, { mode: 0o600 });
      if (process.platform !== 'win32') chmodSync(temporario, 0o600);
      return renameSync(temporario, arquivo);
    }
  } catch { /* cai na troca da linha */ }
  definirVariavel(raiz, variavel, antigo ?? null);
}

// O agente que o painel pode ligar a um bot: id válido, não a Revy, existente.
function agenteDoBot(raiz, id) {
  if (!idValido(id)) throw erro(400, 'Agente inválido.');
  if (id === REVY) throw erro(400, 'A Revy usa o bot principal; não tem bot de agente.');
  const registro = lerAgentes(raiz);
  if (!Object.hasOwn(registro, id)) throw erro(404, 'Esse agente não existe mais.');
  return { registro, agente: registro[id] };
}

// getMe guardado por 5 min por agente (como site/servidor/telegram.mjs). A chave leva o id do bot: outro bot não herda.
const guardados = new Map();
const chave = (raiz, id) => `${raiz}\u0000${id}`;

async function reiniciarComAviso(reiniciar, feito) {
  try {
    const r = await reiniciar();
    if (Array.isArray(r) && r.some((x) => x?.subiu === false)) return NAO_SUBIU(feito);
  } catch { return NAO_SUBIU(feito); }
  return undefined;
}

export function conectarTelegram({ raiz, id, token, regenerar, reiniciar, buscar, env = process.env }) {
  return naFila(raiz, async () => {
    if (!moduloLigado('telegramAgentes', raiz)) throw erro(409, MODULO_DESLIGADO);
    const { registro } = agenteDoBot(raiz, id);
    const limpo = typeof token === 'string' ? token.trim() : token;
    const lido = await lerBot(limpo, { buscar });
    if (!lido.ok) throw lido.motivo === 'rede' ? erro(502, 'O Telegram não respondeu. Tente de novo em instantes.') : erro(400, TOKEN_RUIM);
    if (!lido.usuario) throw erro(400, TOKEN_RUIM);
    // O mesmo bot em dois agentes (ou no da Revy) faria duas contas do gateway lerem as mesmas mensagens.
    const outro = Object.entries(registro).find(([outroId, a]) => outroId !== id && botDoAgente(a)?.id === lido.id);
    if (outro) throw erro(409, `Esse bot já está ligado a ${outro[1].nome}.`);
    // O getMe já conferiu que o id do bot é o número antes do ":" do token; o da Revy sai do token dela do mesmo jeito.
    const tokenRevy = lerVariaveis(raiz).TELEGRAM_BOT_TOKEN?.trim() || env?.TELEGRAM_BOT_TOKEN?.trim() || '';
    if (tokenRevy && tokenRevy.split(':')[0] === String(lido.id)) throw erro(409, `Esse bot já está ligado a ${registro[REVY].nome}.`);

    const variavel = variavelDoBot(id), arquivoEnv = join(raiz, '.env'), arquivoReg = arquivoAgentes(raiz);
    const envAntes = lerTexto(arquivoEnv), regAntes = lerTexto(arquivoReg), antigo = lerVariaveis(raiz)[variavel];
    let envDepois = null;
    const desfazer = () => {
      if (envDepois !== null) { try { devolverEnv(raiz, variavel, { antes: envAntes, depois: envDepois, antigo }); } catch { /* o registro abaixo também volta */ } }
      devolver(arquivoReg, regAntes);
    };
    try {
      definirVariavel(raiz, variavel, limpo);
      envDepois = lerTexto(arquivoEnv);
      definirBot(raiz, id, { usuario: lido.usuario, id: lido.id });
    } catch (e) { desfazer(); throw e.status ? e : erro(500, 'Não foi possível gravar o bot; nada foi salvo.'); }
    guardados.delete(chave(raiz, id));
    try { await regenerar(); }
    catch {
      desfazer();
      // O gateway.sh já trocou a config pela recusada antes de validar: gera de novo, agora com o .env e o registro de antes.
      await regenerar().catch(() => {});
      throw erro(500, 'O gateway recusou; nada foi salvo.');
    }
    // Conta nova ou token novo só valem com o gateway reiniciado (o reload a quente só pega bindings).
    const aviso = await reiniciarComAviso(reiniciar, 'Conectado');
    return { telegram: { usuario: lido.usuario }, mexidos: [relativo.agentes], ...(aviso && { aviso }) };
  });
}

// Tira o bloco, regenera (volta o bloco se o gateway recusar), tira a variável do .env e reinicia o gateway.
// Funciona com o módulo desligado: é o caminho para limpar um bot que ficou.
export function desconectarTelegram({ raiz, id, regenerar, reiniciar }) {
  return naFila(raiz, async () => {
    const { agente } = agenteDoBot(raiz, id), variavel = variavelDoBot(id);
    // Nada ligado (clique repetido): sem config nova nem gateway reiniciado.
    if (!botDoAgente(agente) && !Object.hasOwn(lerVariaveis(raiz), variavel)) return { telegram: null, mexidos: [relativo.agentes] };
    const arquivoReg = arquivoAgentes(raiz), regAntes = lerTexto(arquivoReg);
    try { definirBot(raiz, id, null); }
    catch (e) { devolver(arquivoReg, regAntes); throw e; }
    guardados.delete(chave(raiz, id));
    try { await regenerar(); }
    catch {
      devolver(arquivoReg, regAntes);
      await regenerar().catch(() => {});
      throw erro(500, 'O gateway recusou; o bot continua conectado.');
    }
    if (Object.hasOwn(lerVariaveis(raiz), variavel)) definirVariavel(raiz, variavel, null);
    const aviso = await reiniciarComAviso(reiniciar, 'Desconectado');
    return { telegram: null, mexidos: [relativo.agentes], ...(aviso && { aviso }) };
  });
}

// O @ e o link do bot do agente pelo registro, sem rede; null sem bot. Valida o agente como as outras rotas.
export function botDaTela(raiz, id) {
  const bot = botDoAgente(agenteDoBot(raiz, id).agente);
  return bot ? { usuario: bot.usuario, link: `https://t.me/${bot.usuario}` } : null;
}

// O que o bloco Telegram do Configurar mostra: o bot, se ele responde ao getMe com o token do .env, quem usa o agente
// (e se já tem Telegram ligado) e, sem bot, a sugestão de nome e @ para o BotFather. Com o módulo desligado dá 409 e a
// tela some, a não ser que um bot tenha ficado: aí o estado volta, para o dono poder desconectar.
export async function estadoTelegram({ raiz, id, buscar, agora = Date.now() }) {
  const { registro, agente } = agenteDoBot(raiz, id);
  const salvo = botDoAgente(agente);
  if (!salvo && !moduloLigado('telegramAgentes', raiz)) throw erro(409, MODULO_DESLIGADO);
  const bot = salvo ? { usuario: salvo.usuario, link: `https://t.me/${salvo.usuario}` } : null;
  let conectado = false;
  if (salvo) {
    const k = chave(raiz, id), guardado = guardados.get(k);
    if (guardado && guardado.bot === salvo.id && agora < guardado.ate) conectado = guardado.conectado;
    else {
      const token = lerVariaveis(raiz)[variavelDoBot(id)]?.trim();
      const lido = token ? await lerBot(token, { buscar }) : { ok: false };
      conectado = lido.ok === true && lido.id === salvo.id;
      guardados.set(k, { ate: agora + CACHE_MS, bot: salvo.id, conectado });
    }
  }
  const pessoas = lerPessoas(raiz);
  const quem = Object.keys(pessoas).sort().filter((p) => agentesDaPessoa(pessoas[p], registro).includes(id))
    .map((p) => ({ pessoa: p, nome: nomeDe(raiz, p), temTelegram: Number.isSafeInteger(pessoas[p].telegram?.id) && pessoas[p].telegram.id > 0 }));
  return { bot, conectado, quem, sugestao: bot ? null : sugestaoDeBot({ id, nome: agente.nome }) };
}
