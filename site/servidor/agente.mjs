import { lerPassos } from '../../ops/agente/passos.mjs';
import { registrarTempo, tempoDoTurno } from '../../ops/operacao/tempos.mjs';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { lerPessoas, textoDaResposta } from '../../ops/pessoas/pessoa.mjs';
import { conecteUmModelo, MODELOS, janelaAteCompactar, provedoresConectados } from '../../ops/agente/modelo.mjs';
import { registrarErro } from '../../ops/comum/erros.mjs';
import { mascarar, segredosPadrao } from '../../ops/comum/mascara.mjs';
import { acharBash } from '../../ops/operacao/servico.mjs';
import { validarHorario } from '../../ops/aprovacao/crons.mjs';
import { erro, validarTexto, listarSkill } from './skills.mjs';
import { lerProjeto } from '../../ops/empresa/projetos.mjs';
import { notaDaTela } from './tela.mjs';
import { MAX_ANEXOS, NOME_GERADO, notaDeAnexos } from './anexos.mjs';
import { localizarArquivo } from './arquivos.mjs';
import { criarFalhas } from './falhas.mjs';
import { MAX_NOME_ROTINA, MAX_NOME_SKILL, SLUG_SKILL } from '../publico/criar.mjs';
import { semFormatoDoPainel } from '../publico/formato-do-painel.mjs';
import { ambienteComRaizes, scriptDoMotor } from "../../ops/comum/raizes.mjs";

const LIMITE_TEXTO = 4000;
// Nota do projeto: as fontes listadas cabem no trecho, com teto de itens e de tamanho.
const MAX_FONTES_NOTA = 5;
const LIMITE_TRECHO_FONTES = 500;
// O agente também atende pelo Telegram: só o painel avisa que markdown rende.
const NOTA_PARADO = '[Painel: o turno anterior foi parado pelo dono no meio.]';
const NOTA_PAINEL = '[Painel: pode usar markdown — títulos curtos, listas e tabelas para números. Comece pelo resumo em uma linha.]';
// O botão de navegador da conversa (spec do banco, seção 5). No PC do escritório a pessoa não vê a tela:
// o print depois de cada ação com efeito é o que o painel mostra ao vivo (arquivos/prints/).
export const NOTA_NAVEGADOR = {
  escritorio: '[Navegador: se usar o navegador, quem pediu acompanha só pelo painel. Depois de cada clique, envio ou digitação que muda a página, tire um print com browser_take_screenshot, sem nome de arquivo.]',
  meu: '[Navegador: quem pediu está diante do Chrome e vê a tela; print só se pedir.]',
};
// "Melhorar com IA" nas instruções do projeto: o mesmo teto do campo (ops/empresa/projetos.mjs).
export const MAX_TEXTO_MELHORAR = 20000;
// O pedido manda o texto entre marcas para o modelo não confundir as instruções da pessoa com as nossas.
export function pedidoDeMelhoria(texto) {
  return [
    '[Painel: tarefa avulsa, fora de qualquer conversa. Não use ferramentas, não leia nem grave arquivos e não proponha nada.]',
    'Reescreva as instruções de projeto que estão entre <instrucoes> e </instrucoes> para ficarem mais claras e organizadas para o agente que as lê antes de cada conversa do projeto.',
    'Regras: mantenha todos os fatos, nomes, números, datas, contatos e pedidos do original. Não invente nada que não esteja no texto, nem acrescente seção vazia ou exemplo. Português do Brasil, frases curtas; pode usar títulos e listas em markdown.',
    'Responda só com o texto reescrito, sem comentário antes ou depois e sem cercas de código.',
    '',
    `<instrucoes>\n${texto}\n</instrucoes>`,
  ].join('\n');
}
// "Resumir e continuar em conversa nova" (spec do agente da empresa, seção 1): o resumo é pedido na
// mesma sessão, que já está em cache, e volta no primeiro envio da conversa nova como nota.
export const MAX_RESUMO = 8000;
const PEDIDO_DE_RESUMO = [
  '[Painel: o dono vai continuar esta conversa numa conversa nova, que começa só com o seu resumo. Não use ferramentas, não leia nem grave arquivos e não proponha nada.]',
  'Escreva o resumo desta conversa para você mesmo retomar o trabalho: o objetivo, o que já foi decidido ou feito, fatos e números que importam (com a fonte), arquivos e caminhos citados e o que ainda falta.',
  'Até 400 palavras, português do Brasil, listas curtas em markdown. Responda só com o resumo.',
].join('\n');
// Alguns modelos embrulham a resposta em ``` mesmo quando pedimos que não: tira só a cerca de fora.
const semCerca = t => t.trim().replace(/^```[a-z]*\n([\s\S]*?)\n```$/i, '$1').replace(/^<instrucoes>\n?([\s\S]*?)\n?<\/instrucoes>$/, '$1').trim();

// Mensagens do CLI do gateway quando ele está parado ou ainda subindo.
const SUBINDO = /Gateway not reachable|Gateway is still starting|ECONNREFUSED|ETIMEDOUT/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Controle e aspas ficam fora do nome: ele vai entre aspas no recado ao agente.
const NOME_ROTINA_RUIM = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069"`]/;

// O recado que abre uma conversa de criação: o que o dono já escolheu na tela e por qual tool propor.
// `projeto` (slug) já vem da mesma conversa: a rotina nova nasce amarrada a ele.
function recadoDeCriacao(raiz, criar, projeto) {
  if (!criar || typeof criar !== 'object' || Array.isArray(criar)) throw erro(400, 'Criação inválida.');
  if (criar.tipo === 'skill') {
    const nome = criar.nome;
    if (typeof nome !== 'string' || !SLUG_SKILL.test(nome) || nome.length > MAX_NOME_SKILL) throw erro(400, 'Nome de skill inválido: use letras minúsculas, números e hífen.');
    if (existsSync(join(raiz, 'Skills', nome))) throw erro(400, `Já existe a skill ${nome}.`);
    return `[Painel: o dono quer criar a skill \`${nome}\`. Converse até entender quando ela deve ser usada e o passo a passo. Quando estiver claro, proponha por propor_skill com esse nome.]`;
  }
  if (criar.tipo === 'rotina') {
    const nome = typeof criar.nome === 'string' ? criar.nome.trim() : '';
    if (!nome || nome.length > MAX_NOME_ROTINA || NOME_ROTINA_RUIM.test(nome)) throw erro(400, 'Nome de rotina inválido.');
    try { validarTexto(nome); } catch (e) { throw erro(400, e.message); }
    let horario;
    try { horario = validarHorario(criar.horario); } catch { throw erro(400, 'Horário inválido.'); }
    const doProjeto = typeof projeto === 'string' && projeto ? `, passando projeto: "${projeto}"` : '';
    return `[Painel: o dono quer criar a rotina "${nome}", no horário cron \`${horario}\` (fuso de São Paulo). Converse até entender o que ela deve fazer e quem recebe o resultado. Quando estiver claro, proponha por propor_cron com esse nome e esse horário${doProjeto}.]`;
  }
  throw erro(400, 'Criação inválida.');
}

// Pergunta ao gateway de forma assíncrona (spawnSync travaria o painel). Custa dinheiro: os testes injetam um falso.
// `escolha` ({ modelo, esforco }) vira --model e --thinking, que valem só para esta chamada (medido em 19 out:
// o Haiku e o DeepSeek aceitaram --thinking max). Devolve o texto, o custo (agentMeta.costUsd) e o modelo que respondeu.
// O bash é o do Git: o do PATH, no Windows, costuma ser o WSL, e lá o ops/agente/gateway.sh não roda.
// O CLI leva ~40 s para subir (timer.mjs): o teto do turno (timeoutSeconds, 600 s) mais folga, para quem corta ser o gateway.
const TEMPO_DO_CLI = 660_000;
// O gateway.sh é do motor; roda com cwd no workspace e as duas raízes no ambiente.
const GATEWAY = () => scriptDoMotor('ops/agente/gateway.sh', { barra: true });
function perguntarAoGateway(raiz, bash = acharBash() ?? 'bash') {
  return (pessoa, texto, conversa, sinal, escolha, entrada) => new Promise((ok, falha) => {
    const modelo = escolha?.modelo ? ['--model', escolha.modelo, ...(escolha.esforco ? ['--thinking', escolha.esforco] : [])] : [];
    const filho = spawn(bash, [GATEWAY(), 'agent', '--agent', entrada ?? pessoa, '--session-id', conversa, '--message', texto, ...modelo, '--json'], { cwd: raiz, env: ambienteComRaizes(raiz), timeout: TEMPO_DO_CLI, signal: sinal, stdio: ['ignore', 'pipe', 'pipe'] });
    const partes = []; let tamanho = 0, erros = '';
    // Só o fim do stderr: é onde o openclaw diz por que falhou.
    filho.stderr.on('data', (parte) => { erros = (erros + parte).slice(-2000); });
    filho.stdout.on('data', (parte) => {
      tamanho += parte.length;
      if (tamanho > 16 * 1024 * 1024) { filho.kill(); return falha(new Error('saída grande demais')); }
      partes.push(parte);
    });
    filho.on('error', falha);
    filho.on('close', (codigo) => {
      if (codigo !== 0) return falha(new Error(motivoDaFalha(Buffer.concat(partes).toString('utf8'), erros) || `o gateway saiu com código ${codigo}`));
      try {
        const saida = Buffer.concat(partes).toString('utf8'), json = JSON.parse(saida.slice(saida.indexOf('{')));
        const meta = json?.result?.meta?.agentMeta ?? {};
        // Sem orçamento no gateway, a janela declarada do modelo escolhido é o denominador da barra.
        const janelaPadrao = MODELOS.find((m) => m.ref === escolha?.modelo)?.contexto ?? null;
        ok({ texto: textoDaResposta(json), custo: Number.isFinite(meta.costUsd) ? meta.costUsd : null, modelo: meta.provider && meta.model ? `${meta.provider}/${meta.model}` : null, uso: usoDoTurno(json, janelaPadrao) });
      } catch (e) { falha(e); }
    });
  });
}

// Números do turno para a barra de contexto (spec do agente da empresa, seção 1). `promptTokens` é o
// contexto da última chamada ao modelo; a janela é o orçamento que o OpenClaw usou, ou `contextTokens`
// na falta dele; `cache` é a fração desse contexto lida do cache. O que não veio fica null.
export function usoDoTurno(json, janelaPadrao = null) {
  const meta = json?.result?.meta?.agentMeta ?? {};
  const n = (v) => (Number.isFinite(v) && v >= 0 ? v : null);
  const contexto = n(meta.promptTokens), lido = n(meta.lastCallUsage?.cacheRead);
  const janela = janelaAteCompactar(n(meta.contextBudgetStatus?.contextTokenBudget) ?? n(meta.contextTokens) ?? n(janelaPadrao));
  return { contexto, janela, cache: contexto && lido !== null ? Math.min(1, lido / contexto) : null };
}

// A primeira linha do erro que o openclaw devolve (no JSON de --json, ou no stderr).
function motivoDaFalha(saida, erros) {
  try { const m = JSON.parse(saida.slice(saida.indexOf('{')))?.error?.message; if (m) return String(m).split('\n')[0]; } catch {}
  return erros.trim().split('\n').pop() ?? '';
}

// Trecho com as fontes próprias do projeto (notion/drive/web) para a nota da conversa.
// Corta por tamanho: entram as primeiras fontes que couberem no teto, no máximo MAX_FONTES_NOTA.
function trechoFontes(fontes) {
  const abre = ' Fontes do projeto: ', fecha = '. Consulte quando o pedido tocar nelas.';
  const itens = [];
  for (const f of fontes.slice(0, MAX_FONTES_NOTA)) {
    const item = `${f.tipo}: ${f.url}`;
    if ((abre + [...itens, item].join(', ') + fecha).length > LIMITE_TRECHO_FONTES) break;
    itens.push(item);
  }
  return itens.length ? `${abre}${itens.join(', ')}${fecha}` : '';
}

export function criarAgente({ raiz, perguntar, env = process.env, segredos = segredosPadrao, gravarTempo = registrarTempo, estadoPassos = null }) {
  // consumo.mjs puxa o banco (pg): só se carrega na primeira medida, para o painel subir sem isso.
  let estadoPadrao;
  const estadoDosPassos = async () => estadoPassos ? estadoPassos() : (estadoPadrao ??= (await import('../../ops/operacao/consumo.mjs')).estadoDoOpenClaw());
  const conferirEnv = !perguntar;
  perguntar ||= perguntarAoGateway(raiz);
  // Uma resposta por vez em cada conversa (é uma sessão do gateway): a pessoa pode ter várias andando juntas,
  // e uma pessoa não espera a outra. A chave guarda o turno em andamento: a pergunta, para o painel redesenhar quem
  // voltou à página no meio, e o AbortController, que só o botão de parar aciona (fechar a aba não para o agente).
  const ocupados = new Map();
  // Conversas cujo último turno foi parado pelo botão: a próxima mensagem avisa o modelo e limpa o flag.
  const paradas = new Set();
  const falhas = criarFalhas();
  const chave =(dono, conversa) => `${dono}:${conversa.toLowerCase()}`;
  const OCUPADA = 'Esta conversa ainda está respondendo. Aguarde ou abra outra.';

  // `pessoa` é quem entrou no painel (sessão). Sem ela vale o jeito antigo: o único dono, ou PAINEL_DONO.
  function estado(pessoa) {
    let donos;
    try { donos = Object.entries(lerPessoas(raiz)).filter(([, p]) => p?.dono === true).map(([id]) => id); } catch { donos = []; }
    let dono = null, motivo = null;
    if (pessoa !== undefined && pessoa !== null) {
      if (donos.includes(pessoa)) dono = pessoa; else motivo = `O perfil ${pessoa} não é dono em config/pessoas.json.`;
    } else if (donos.length === 1) dono = donos[0];
    else if (donos.length === 0) motivo = 'Nenhum perfil está marcado como dono em config/pessoas.json.';
    else if (donos.includes(env.PAINEL_DONO)) dono = env.PAINEL_DONO;
    else motivo = 'Há mais de um dono em config/pessoas.json e falta PAINEL_DONO.';
    if (dono && conferirEnv && !existsSync(join(raiz, '.env'))) { dono = null; motivo = 'Falta o arquivo .env na raiz.'; }
    const aviso = conferirEnv && !provedoresConectados(env).length ? conecteUmModelo(env) : null;
    return { disponivel: dono !== null, dono, motivo, aviso };
  }
  // `aviso` aqui é o do gateway: todo turno que passa por este módulo roda nele (o Claude Code tem rota própria).
  // Sem dono ou sem modelo conectado o pedido para aqui; `andamento` e `cancelar` não barram por falta de modelo: sem modelo não há turno a parar nem lista a mostrar.
  function exigir(atual) {
    if (!atual.disponivel) throw erro(503, atual.motivo);
    if (atual.aviso) throw erro(503, atual.aviso);
  }

  // `sinal` vem do servidor: aborta quando o navegador desiste do pedido.
  // `escolha` ({ modelo, esforco }) já vem conferida pelo servidor (teto do Claude, chave do provedor).
  async function enviar({ texto, conversa, skill, chamada, criar, anexos, projeto, navegador, escolha, sinal, pessoa, resumo, tela, entrada, agente = null } = {}) {
    const atual = estado(pessoa);
    exigir(atual);
    let nomes = [];
    if (anexos !== undefined && anexos !== null) {
      if (!Array.isArray(anexos) || anexos.length > MAX_ANEXOS || anexos.some(n => typeof n !== 'string' || !NOME_GERADO.test(n) || !localizarArquivo(raiz, atual.dono, n))) throw erro(400, 'Anexos inválidos.');
      nomes = [...new Set(anexos)];
    }
    if (typeof texto !== 'string' || (!texto.trim() && !nomes.length) || semFormatoDoPainel(texto).length > LIMITE_TEXTO) throw erro(400, 'Texto inválido.'); // o limite é do que o dono escreveu, não da instrução do painel
    if (texto.trim()) try { validarTexto(texto); } catch (e) { throw erro(400, e.message); }
    if (typeof conversa !== 'string' || !UUID.test(conversa)) throw erro(400, 'Conversa inválida.');
    if (navegador !== undefined && navegador !== null && !Object.hasOwn(NOTA_NAVEGADOR, navegador)) throw erro(400, 'Navegador inválido.');
    if (resumo !== undefined && resumo !== null) {
      if (typeof resumo !== 'string' || !resumo.trim() || resumo.length > MAX_RESUMO) throw erro(400, 'Resumo inválido.');
      try { validarTexto(resumo, 4 * MAX_RESUMO); } catch (e) { throw erro(400, e.message); }
    }
    let pedido = texto;
    if (skill !== undefined && skill !== null) {
      try { listarSkill(raiz, skill); } catch { throw erro(400, 'Skill inválida.'); }
      pedido = chamada === true
        ? `[Painel: o dono chamou a skill \`${skill}\`. Siga Skills/${skill}/SKILL.md.]\n\n${texto}`
        : `[Painel: o dono está com a skill \`${skill}\` aberta, arquivo Skills/${skill}/SKILL.md.]\n\n${texto}`;
    }
    if (tela !== undefined && tela !== null) {
      const nota = notaDaTela(raiz, tela);
      if (nota) pedido = `${nota}\n\n${pedido}`;
      else if (tela.de !== 'projeto') throw erro(400, 'Tela inválida.');
    }
    if (criar !== undefined && criar !== null) pedido = `${recadoDeCriacao(raiz, criar, projeto)}\n\n${texto}`;
    if (resumo) pedido = `[Painel: esta conversa continua outra. Resumo: ${resumo.trim()}]\n\n${pedido}`;
    if (projeto !== undefined && projeto !== null) {
      const p = lerProjeto(raiz, projeto);
      if (!p) throw erro(400, 'Projeto inválido.');
      const skills = p.skills.length ? ` Skills do projeto: ${p.skills.map(s => `\`${s}\``).join(', ')}. Quando o pedido tocar nelas, abra Skills/<nome>/SKILL.md na pasta da Revy.` : '';
      const fontes = trechoFontes(p.fontes);
      pedido = `[Painel: esta conversa é do projeto "${p.nome}" (Projects/${p.slug}/). Antes de responder, leia Projects/${p.slug}/INSTRUCOES.md e use os arquivos em Projects/${p.slug}/arquivos/ quando o pedido tocar neles.${skills}${fontes} Fatos novos do projeto vão por brain__propor para Projects/${p.slug}/MEMORY.md.]\n\n${pedido}`;
    }
    if (nomes.length) pedido = `${pedido.trim() ? pedido : '(sem texto)'}\n\n${notaDeAnexos(nomes)}`;
    if (paradas.delete(chave(atual.dono, conversa))) pedido = `${NOTA_PARADO}\n\n${pedido}`;
    pedido = `${NOTA_PAINEL}\n${navegador ? `${NOTA_NAVEGADOR[navegador]}\n` : ''}${pedido}`;
    const trava = chave(atual.dono, conversa);
    if (ocupados.has(trava)) throw erro(503, OCUPADA);
    const parar = new AbortController();
    if (sinal) sinal.addEventListener('abort', () => parar.abort(), { once: true });
    // Modelo, esforço e projeto vão junto para o andamento: a página recarregada no meio do turno reabre como estava.
    ocupados.set(trava, { dono: atual.dono, conversa: conversa.toLowerCase(), texto: semFormatoDoPainel(texto), skill: typeof skill === 'string' ? skill : null, anexos: nomes, desde: Date.now(), parar, pedidoParar: false, agente: typeof agente === 'string' && agente !== 'revy' ? agente : null,
      modelo: typeof escolha?.modelo === 'string' ? escolha.modelo : null, esforco: typeof escolha?.esforco === 'string' ? escolha.esforco : null, projeto: typeof projeto === 'string' ? projeto : null });
    falhas.limpar(atual.dono, conversa);
    sinal = parar.signal;
    try {
      const saiu = Date.now();
      let posPassos = null;
      try { posPassos = lerPassos(await estadoDosPassos(), conversa, -1).pos; } catch { /* sem medida de tempo */ }
      const bruta = await perguntar(atual.dono, pedido, conversa, sinal, escolha, entrada);
      // Só números: nenhuma falha daqui muda a resposta (ops/operacao/tempos.mjs).
      try { if (posPassos !== null) gravarTempo(raiz, tempoDoTurno({ saiu, voltou: Date.now(), eventos: lerPassos(await estadoDosPassos(), conversa, posPassos).eventos })); } catch { /* idem */ }
      // O falso dos testes devolve só o texto.
      const resposta = typeof bruta === 'string' ? { texto: bruta, custo: null, modelo: null } : bruta;
      if (typeof resposta?.texto !== 'string' || !resposta.texto.trim()) throw new Error('resposta vazia');
      return { mensagem: mascarar(resposta.texto, segredos()), custo: resposta.custo, modelo: resposta.modelo ?? escolha?.modelo ?? null, uso: resposta.uso ?? null };
    } catch (e) {
      if (sinal?.aborted) {
        // Só o botão (cancelar) vira resposta parada; a conexão que caiu segue como 499.
        if (ocupados.get(trava)?.pedidoParar) {
          paradas.add(trava);
          return { mensagem: '_Parado a pedido._', parado: true, custo: null, modelo: escolha?.modelo ?? null };
        }
        throw erro(499, 'Pedido cancelado.');
      }
      console.error(`Painel: o agente falhou: ${e?.message ?? e}`);
      registrarErro(raiz, { pessoa: atual.dono, origem: 'agente', tipo: 'painel', frase: 'gateway não respondeu ao painel' });
      // Depois de um reinício o gateway leva uns 3 min para aceitar conversa: não é defeito, é espera.
      const falha = SUBINDO.test(e?.message ?? '') ? erro(503, 'O agente está iniciando. Tente de novo em um minuto.') : erro(502, 'O agente não conseguiu responder. Tente novamente.');
      falhas.anotar(atual.dono, conversa, falha.message);
      throw falha;
    } finally { ocupados.delete(trava); }
  }

  // Resumo da conversa, pedido na sessão dela (o cache barateia a releitura). Divide a trava com o
  // envio da mesma conversa: é a mesma sessão. O texto volta para o painel abrir a conversa nova; nada é gravado aqui.
  async function resumir({ conversa, escolha, sinal, pessoa, entrada } = {}) {
    const atual = estado(pessoa);
    exigir(atual);
    if (typeof conversa !== 'string' || !UUID.test(conversa)) throw erro(400, 'Conversa inválida.');
    const trava = chave(atual.dono, conversa);
    if (ocupados.has(trava)) throw erro(503, OCUPADA);
    ocupados.set(trava, { dono: atual.dono, conversa: conversa.toLowerCase(), resumo: true, desde: Date.now(), parar: null });
    let resposta;
    try {
      const bruta = await perguntar(atual.dono, PEDIDO_DE_RESUMO, conversa, sinal, escolha, entrada);
      resposta = typeof bruta === 'string' ? { texto: bruta, custo: null, modelo: null } : bruta;
      if (typeof resposta?.texto !== 'string' || !resposta.texto.trim()) throw new Error('resposta vazia');
    } catch (e) {
      if (sinal?.aborted) throw erro(499, 'Pedido cancelado.');
      console.error(`Painel: o resumo da conversa falhou: ${e?.message ?? e}`);
      registrarErro(raiz, { pessoa: atual.dono, origem: 'agente', tipo: 'painel', frase: 'gateway não respondeu ao resumo da conversa' });
      throw erro(502, 'O agente não conseguiu resumir. Tente de novo.');
    } finally { ocupados.delete(trava); }
    const resumo = semCerca(resposta.texto).slice(0, MAX_RESUMO);
    // O resumo volta ao agente no primeiro envio, pela mesma validação do texto: recusa aqui, não lá.
    try { validarTexto(resumo, 4 * MAX_RESUMO); } catch { throw erro(502, 'O resumo veio com algo que parece senha ou chave. Resuma à mão ou continue nesta conversa.'); }
    return { resumo, custo: resposta.custo ?? null, modelo: resposta.modelo ?? escolha?.modelo ?? null, uso: resposta.uso ?? null };
  }

  // Sessão nova a cada pedido e descartada: não entra em conversa do painel nem no histórico.
  // Trava própria, separada da conversa: dá para melhorar o texto enquanto o agente responde no chat.
  const melhorando = new Set();
  async function melhorar({ texto, escolha, sinal, pessoa } = {}) {
    const atual = estado(pessoa);
    exigir(atual);
    if (typeof texto !== 'string' || !texto.trim()) throw erro(400, 'Escreva as instruções antes de pedir a melhoria.');
    if (texto.length > MAX_TEXTO_MELHORAR) throw erro(400, `Instruções acima de ${MAX_TEXTO_MELHORAR} caracteres.`);
    try { validarTexto(texto, 4 * MAX_TEXTO_MELHORAR); } catch (e) { throw erro(e.status ?? 400, e.message); }
    if (melhorando.has(atual.dono)) throw erro(503, 'Já há uma melhoria em andamento. Aguarde.');
    melhorando.add(atual.dono);
    try {
      const bruta = await perguntar(atual.dono, pedidoDeMelhoria(texto), randomUUID(), sinal, escolha);
      const resposta = typeof bruta === 'string' ? { texto: bruta, custo: null, modelo: null } : bruta;
      const limpo = typeof resposta?.texto === 'string' ? semCerca(resposta.texto) : '';
      if (!limpo) throw new Error('resposta vazia');
      return { texto: limpo.slice(0, MAX_TEXTO_MELHORAR), custo: resposta.custo, modelo: resposta.modelo ?? escolha?.modelo ?? null };
    } catch (e) {
      if (sinal?.aborted) throw erro(499, 'Pedido cancelado.');
      console.error(`Painel: a melhoria das instruções falhou: ${e?.message ?? e}`);
      registrarErro(raiz, { pessoa: atual.dono, origem: 'agente', tipo: 'painel', frase: 'gateway não respondeu à melhoria das instruções' });
      throw erro(502, 'O modelo não conseguiu melhorar o texto. Tente de novo.');
    } finally { melhorando.delete(atual.dono); }
  }

  // Turnos em andamento desta pessoa, para o painel mostrar a pergunta e a bolha de quem voltou à página.
  function andamento(pessoa) {
    const atual = estado(pessoa);
    if (!atual.disponivel) return [];
    return [...ocupados.values()].filter(t => t.dono === atual.dono && !t.resumo)
      .map(({ conversa, texto, skill, anexos, desde, modelo, esforco, projeto, agente }) => ({ conversa, texto, ...(agente && { agente }), ...(skill && { skill }), ...(anexos.length && { anexos }), desde, ...(modelo && { modelo }), ...(esforco && { esforco }), ...(projeto && { projeto }) }));
  }

  // O botão de parar. Sem turno em andamento não há o que fazer: devolve false.
  function cancelar({ conversa, pessoa } = {}) {
    const atual = estado(pessoa);
    if (!atual.disponivel) throw erro(503, atual.motivo);
    if (typeof conversa !== 'string' || !UUID.test(conversa)) throw erro(400, 'Conversa inválida.');
    const turno = ocupados.get(chave(atual.dono, conversa));
    if (!turno?.parar) return false;
    turno.pedidoParar = true;
    turno.parar.abort();
    return true;
  }

  // Falhas recentes desta pessoa, para a página que perdeu o pedido mostrar o motivo (site/servidor/falhas.mjs).
  const falhasDe = (pessoa) => { const atual = estado(pessoa); return atual.disponivel ? falhas.de(atual.dono) : []; };
  // `confereModelo`: o painel calcula o aviso do topo (avisoDeModelo) só quando este agente confere as chaves do .env.
  return { estado, enviar, resumir, melhorar, andamento, falhas: falhasDe, cancelar, confereModelo: conferirEnv };
}
