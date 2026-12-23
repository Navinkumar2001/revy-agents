// Bot do Telegram de um agente pelo painel (tela Configurar): conectar, desconectar e o estado. Só o dono chega aqui.
// O token vai só para o .env do workspace (TELEGRAM_BOT_TOKEN_<ID>); o registro guarda o @ e o id do bot. Nenhuma
// resposta, erro ou log leva o token. Conectar e desconectar rodam na fila das telas de agentes; se o gateway recusa a
// config nova, .env e registro voltam ao que eram.
import { chmodSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { REVY, botDoAgente, definirBot, idValido, lerAgentes, variavelDoBot } from '../../ops/agente/agentes.mjs';
import { lerBot, sugestaoDeBot } from '../../ops/canal/telegram.mjs';
import { definirVariavel, lerVariaveis } from '../../ops/comum/env-arquivo.mjs';
import { arquivoAgentes, relativo } from '../../ops/comum/caminhos.mjs';
import { erro } from '../../ops/comum/util.mjs';
import { lerCliente, moduloLigado } from '../../ops/comum/cliente.mjs';
import { donoDoTelegram } from '../../ops/canal/telegram.mjs';
import { lerPessoas } from '../../ops/pessoas/pessoa.mjs';
import { devolver, lerTexto, naFila } from './agentes.mjs';
import { cancelarPareamento } from './pareamento-telegram.mjs';

const CACHE_MS = 5 * 60_000;
const TOKEN_RUIM = 'Esse token não funcionou. Copie de novo a mensagem do BotFather.';
const SEM_TELEGRAM = 'Não consegui falar com o Telegram agora. Tente de novo em instantes.';
const OCULTO = 'O Telegram está desligado neste servidor.';
const VARIAVEL_REVY = 'TELEGRAM_BOT_TOKEN';
const MODULO_DESLIGADO = 'Os bots de agente no Telegram não estão ligados neste servidor.';
const NAO_SUBIU = (feito) => `${feito}, mas o gateway não subiu de novo. Confira o painel de serviços.`;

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

// O painel guarda o ambiente da largada e os filhos herdam: depois de mexer no .env, o ambiente deste processo passa a
// valer o que o arquivo diz (a variável some quando a linha some). Quem lê do ambiente (Saúde, getMe, avisos) vê o novo.
function sincronizarAmbiente(raiz, ambiente, nomes) {
  if (!ambiente || typeof ambiente !== 'object') return;
  let variaveis = {};
  try { variaveis = lerVariaveis(raiz); } catch { return; }
  for (const nome of nomes) { if (Object.hasOwn(variaveis, nome)) ambiente[nome] = variaveis[nome]; else delete ambiente[nome]; }
}

const semOcultar = (raiz) => { if (lerCliente(raiz).ocultar.includes('telegram')) throw erro(409, OCULTO); };
const tokenDaRevy = (raiz) => lerVariaveis(raiz)[VARIAVEL_REVY]?.trim() || '';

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

// O bot da Revy: um só por instalação, no .env como TELEGRAM_BOT_TOKEN. Não precisa do módulo dos bots de agente.
// `aoMudar` roda quando o .env muda (e quando volta): o servidor zera o cache do getMe e cancela o pareamento em curso.
async function conectarRevy({ raiz, token, regenerar, reiniciar, buscar, env, aoMudar = () => {} }) {
  semOcultar(raiz);
  const registro = lerAgentes(raiz);
  const limpo = typeof token === 'string' ? token.trim() : token;
  const lido = await lerBot(limpo, { buscar });
  if (!lido.ok) throw lido.motivo === 'rede' ? erro(502, SEM_TELEGRAM) : erro(400, TOKEN_RUIM);
  if (!lido.usuario) throw erro(400, TOKEN_RUIM);
  const outro = Object.entries(registro).find(([outroId, a]) => outroId !== REVY && botDoAgente(a)?.id === lido.id);
  if (outro) throw erro(409, `Esse bot já está ligado a ${outro[1].nome}.`);
  const arquivoEnv = join(raiz, '.env'), envAntes = lerTexto(arquivoEnv), antigo = lerVariaveis(raiz)[VARIAVEL_REVY];
  let envDepois = null;
  const desfazer = () => {
    if (envDepois !== null) { try { devolverEnv(raiz, VARIAVEL_REVY, { antes: envAntes, depois: envDepois, antigo }); } catch { /* o ambiente abaixo segue o arquivo */ } }
    sincronizarAmbiente(raiz, env, [VARIAVEL_REVY]);
  };
  try { definirVariavel(raiz, VARIAVEL_REVY, limpo); envDepois = lerTexto(arquivoEnv); }
  catch (e) { desfazer(); throw e.status ? e : erro(500, 'Não foi possível gravar o bot; nada foi salvo.'); }
  sincronizarAmbiente(raiz, env, [VARIAVEL_REVY]);
  guardados.delete(chave(raiz, REVY)); aoMudar();
  try { await regenerar(); }
  catch {
    desfazer(); guardados.delete(chave(raiz, REVY)); aoMudar();
    await regenerar().catch(() => {});
    throw erro(500, 'O gateway recusou; nada foi salvo.');
  }
  const aviso = await reiniciarComAviso(reiniciar, 'Conectado');
  return { telegram: { usuario: lido.usuario }, falta: faltaDaConta(raiz), mexidos: [], ...(aviso && { aviso }) };
}

// "pessoa": há bot, mas o dono ainda não ligou a conta dele (sem telegram.id, a Revy não responde a ninguém).
function contaDoDono(raiz) {
  let perfil;
  try { perfil = donoDoTelegram(lerPessoas(raiz))?.[1]; } catch { perfil = undefined; }
  return { tem: Number.isSafeInteger(perfil?.telegram?.id) && perfil.telegram.id > 0, grupo: perfil?.telegram?.grupo != null };
}
const faltaDaConta = (raiz) => contaDoDono(raiz).tem ? null : 'pessoa';

// Tira a variável, regenera (a config nova não cita mais o token; volta a linha se o gateway recusar) e reinicia.
// A conta do dono, o grupo e os tópicos ficam em config/pessoas.json.
async function desconectarRevy({ raiz, regenerar, reiniciar, env, aoMudar = () => {} }) {
  if (!Object.hasOwn(lerVariaveis(raiz), VARIAVEL_REVY)) return { telegram: null, mexidos: [] };
  const arquivoEnv = join(raiz, '.env'), envAntes = lerTexto(arquivoEnv), antigo = lerVariaveis(raiz)[VARIAVEL_REVY];
  definirVariavel(raiz, VARIAVEL_REVY, null);
  const envDepois = lerTexto(arquivoEnv);
  sincronizarAmbiente(raiz, env, [VARIAVEL_REVY]);
  guardados.delete(chave(raiz, REVY)); aoMudar();
  try { await regenerar(); }
  catch {
    try { devolverEnv(raiz, VARIAVEL_REVY, { antes: envAntes, depois: envDepois, antigo }); } catch { /* o ambiente abaixo segue o arquivo */ }
    sincronizarAmbiente(raiz, env, [VARIAVEL_REVY]); aoMudar();
    await regenerar().catch(() => {});
    throw erro(500, 'O gateway recusou; o bot continua conectado.');
  }
  const aviso = await reiniciarComAviso(reiniciar, 'Desconectado');
  return { telegram: null, mexidos: [], ...(aviso && { aviso }) };
}

export function conectarTelegram({ raiz, id, token, regenerar, reiniciar, buscar, env = process.env, aoMudar }) {
  if (id === REVY) return naFila(raiz, () => conectarRevy({ raiz, token, regenerar, reiniciar, buscar, env, aoMudar }));
  return naFila(raiz, async () => {
    semOcultar(raiz);
    if (!moduloLigado('telegramAgentes', raiz)) throw erro(409, MODULO_DESLIGADO);
    const { registro } = agenteDoBot(raiz, id);
    const limpo = typeof token === 'string' ? token.trim() : token;
    const lido = await lerBot(limpo, { buscar });
    if (!lido.ok) throw lido.motivo === 'rede' ? erro(502, SEM_TELEGRAM) : erro(400, TOKEN_RUIM);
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
      sincronizarAmbiente(raiz, env, [variavel]);
      definirBot(raiz, id, { usuario: lido.usuario, id: lido.id });
    } catch (e) { desfazer(); throw e.status ? e : erro(500, 'Não foi possível gravar o bot; nada foi salvo.'); }
    guardados.delete(chave(raiz, id));
    try { await regenerar(); }
    catch {
      desfazer(); sincronizarAmbiente(raiz, env, [variavel]);
      // O gateway.sh já trocou a config pela recusada antes de validar: gera de novo, agora com o .env e o registro de antes.
      await regenerar().catch(() => {});
      throw erro(500, 'O gateway recusou; nada foi salvo.');
    }
    // O pareamento que corria pelo bot de antes valia para ele: o código morre com a troca.
    cancelarPareamento(raiz, id);
    // Conta nova ou token novo só valem com o gateway reiniciado (o reload a quente só pega bindings).
    const aviso = await reiniciarComAviso(reiniciar, 'Conectado');
    const falta = faltaDaConta(raiz);
    return { telegram: { usuario: lido.usuario }, ...(falta && { falta }), mexidos: [relativo.agentes], ...(aviso && { aviso }) };
  });
}

// Tira o bloco, regenera (volta o bloco se o gateway recusar), tira a variável do .env e reinicia o gateway.
// Funciona com o módulo desligado: é o caminho para limpar um bot que ficou.
export function desconectarTelegram({ raiz, id, regenerar, reiniciar, env = process.env, aoMudar }) {
  if (id === REVY) return naFila(raiz, () => desconectarRevy({ raiz, regenerar, reiniciar, env, aoMudar }));
  return naFila(raiz, async () => {
    const { agente } = agenteDoBot(raiz, id), variavel = variavelDoBot(id);
    // Nada ligado (clique repetido): sem config nova nem gateway reiniciado.
    if (!botDoAgente(agente) && !Object.hasOwn(lerVariaveis(raiz), variavel)) return { telegram: null, mexidos: [relativo.agentes] };
    const arquivoReg = arquivoAgentes(raiz), regAntes = lerTexto(arquivoReg);
    try { definirBot(raiz, id, null); }
    catch (e) { devolver(arquivoReg, regAntes); throw e; }
    guardados.delete(chave(raiz, id)); cancelarPareamento(raiz, id);
    try { await regenerar(); }
    catch {
      devolver(arquivoReg, regAntes);
      await regenerar().catch(() => {});
      throw erro(500, 'O gateway recusou; o bot continua conectado.');
    }
    if (Object.hasOwn(lerVariaveis(raiz), variavel)) { definirVariavel(raiz, variavel, null); sincronizarAmbiente(raiz, env, [variavel]); }
    const aviso = await reiniciarComAviso(reiniciar, 'Desconectado');
    return { telegram: null, mexidos: [relativo.agentes], ...(aviso && { aviso }) };
  });
}

// O @ e o link do bot do agente pelo registro, sem rede; null sem bot. Valida o agente como as outras rotas.
export function botDaTela(raiz, id) {
  if (id === REVY) throw erro(400, 'Use botDaRevy para a Revy.');
  const bot = botDoAgente(agenteDoBot(raiz, id).agente);
  return bot ? { usuario: bot.usuario, link: `https://t.me/${bot.usuario}` } : null;
}

// O que o bloco Telegram do Configurar mostra: o bot, se ele responde ao getMe com o token do .env e, sem bot, a
// sugestão de nome e @ para o BotFather. `conectado` é null quando não deu para conferir (rede, 429, 5xx): não vira
// "recusado" e não fica guardado, para o próximo pedido perguntar de novo. Com o módulo desligado, ou o Telegram em `ocultar`, dá 409 e a tela some,
// a não ser que um bot tenha ficado: aí o estado volta, para o dono poder desconectar.
export async function estadoTelegram({ raiz, id, buscar, agora = Date.now() }) {
  if (id === REVY) return estadoDaRevy({ raiz, buscar, agora });
  const { agente } = agenteDoBot(raiz, id);
  const salvo = botDoAgente(agente);
  if (!salvo) semOcultar(raiz);
  if (!salvo && !moduloLigado('telegramAgentes', raiz)) throw erro(409, MODULO_DESLIGADO);
  const bot = salvo ? { usuario: salvo.usuario, link: `https://t.me/${salvo.usuario}` } : null;
  let conectado = false;
  if (salvo) {
    const k = chave(raiz, id), guardado = guardados.get(k);
    if (guardado && guardado.bot === salvo.id && agora < guardado.ate) conectado = guardado.conectado;
    else {
      const token = lerVariaveis(raiz)[variavelDoBot(id)]?.trim();
      const lido = token ? await lerBot(token, { buscar }) : { ok: false };
      if (lido.motivo === 'rede') conectado = null;
      else {
        conectado = lido.ok === true && lido.id === salvo.id;
        guardados.set(k, { ate: agora + CACHE_MS, bot: salvo.id, conectado });
      }
    }
  }
  // O mesmo formato da Revy: sem a conta do dono ligada, o gateway não sobe a conta do bot do agente (ops/agente/config.mjs),
  // então o bot existe mas não responde; a tela pede o pareamento, que pode ser feito pelo próprio bot do agente.
  const conta = contaDoDono(raiz);
  return { configurado: Boolean(salvo), bot, conectado, falta: salvo && !conta.tem ? 'pessoa' : null, grupo: conta.grupo, sugestao: bot ? null : sugestaoDeBot({ id, nome: agente.nome }) };
}

// O bot da Revy pelo token do .env: o @ e o link vêm do getMe (a Revy não tem bot no registro). Sem conferir (rede), bot null.
async function lerBotDaRevy({ raiz, buscar, agora }) {
  const token = tokenDaRevy(raiz);
  if (!token) return { configurado: false, bot: null, conectado: false };
  const k = chave(raiz, REVY), guardado = guardados.get(k), dono = token.split(':')[0];
  if (guardado && guardado.bot === dono && agora < guardado.ate) return { configurado: true, bot: guardado.usuario ? { usuario: guardado.usuario, link: `https://t.me/${guardado.usuario}` } : null, conectado: guardado.conectado };
  const lido = await lerBot(token, { buscar });
  if (lido.motivo === 'rede') return { configurado: true, bot: null, conectado: null };
  const conectado = lido.ok === true, usuario = conectado ? lido.usuario : null;
  guardados.set(k, { ate: agora + CACHE_MS, bot: dono, conectado, usuario });
  return { configurado: true, bot: usuario ? { usuario, link: `https://t.me/${usuario}` } : null, conectado };
}

async function estadoDaRevy({ raiz, buscar, agora }) {
  semOcultar(raiz);
  const { configurado, bot, conectado } = await lerBotDaRevy({ raiz, buscar, agora });
  const conta = contaDoDono(raiz);
  const nome = lerAgentes(raiz)[REVY]?.nome ?? 'Revy';
  return { revy: true, configurado, bot, conectado, falta: configurado && !conta.tem ? 'pessoa' : null, grupo: conta.grupo, sugestao: configurado ? null : sugestaoDeBot({ id: REVY, nome }) };
}

// O link do bot da Revy para o QR da tela. null sem token ou sem como conferir.
export async function botDaRevy({ raiz, buscar, agora = Date.now() }) {
  semOcultar(raiz);
  return (await lerBotDaRevy({ raiz, buscar, agora })).bot;
}
