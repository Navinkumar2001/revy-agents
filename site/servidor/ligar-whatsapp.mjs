// Liga e desliga o WhatsApp de um agente pela tela (Configurar), sem mexer em arquivo à mão.
//
// Ligar, na ordem, com desfazer em cada falha: número válido e sem dono repetido -> plugin oficial na versão exata do OpenClaw
// instalado (nunca "latest") -> número do dono em config/pessoas.json e a chave do agente (a Revy: modulos.whatsapp em
// config/cliente.json; outro agente: `whatsapp: true` na ficha, em config/agentes.json) -> config regenerada e validada ->
// gateway reiniciado -> espera o gateway responder com a conta do agente (channels.status) -> pronto.
// Agente de esteira ou de prospecção não tem WhatsApp (404): pelo WhatsApp ele não trabalha.
// Roda em segundo plano e sobrevive ao navegador fechar; um por vez (um segundo "ligar" devolve o andamento do que está rodando).
// As frases de erro são fixas: a saída do npm e do gateway nunca chega ao navegador, ao log nem ao registro de erros.
import { execFile } from 'node:child_process';
import { rmSync } from 'node:fs';
import { donoDoTelegram } from '../../ops/canal/telegram.mjs';
import { formasDoNumero } from '../../ops/canal/whatsapp.mjs';
import { arquivoAgentes, arquivoPessoas, relativo } from '../../ops/comum/caminhos.mjs';
import { CONTA_PADRAO, contaDoZap, zapNaFicha } from '../../ops/canal/whatsapp.mjs';
import { REVY, definirNumeroDoAgente, idValido, lerAgentes, tipoDoAgente } from '../../ops/agente/agentes.mjs';
import { moduloLigado } from '../../ops/comum/cliente.mjs';
import { ambienteComRaizes, scriptDoMotor } from '../../ops/comum/raizes.mjs';
import { erro, gravarAtomico } from '../../ops/comum/util.mjs';
import { gravarPessoas, lerPessoas } from '../../ops/pessoas/pessoa.mjs';
import { lerTexto, naFila } from './agentes.mjs';
import { TEXTOS } from './canal-whatsapp.mjs';

const NUMERO_RUIM = 'Número inválido. Digite com DDD, por exemplo (51) 99999-0000.';
export const ARQUIVO_CLIENTE = 'config/cliente.json';
const VERSAO = /^\d{4}\.\d+\.\d+(?:-[0-9A-Za-z.]+)?$/;
const NAO_ACHOU_NO_NPM = /E404|404 Not Found|No matching version|ETARGET|notarget|not found in (?:the )?registry/i;

export const TEXTOS_ETAPA = {
  instalando: 'Instalando o WhatsApp no agente…',
  gravando: 'Guardando o número e conferindo com o agente…',
  reiniciando: 'Reiniciando o agente para ligar o WhatsApp…',
};
export const ERROS = {
  versao: 'Não achei o WhatsApp para a versão do agente instalada. Avise quem instalou o Revy Agents.',
  desconhecida: 'Não consegui descobrir a versão do agente. Avise quem instalou o Revy Agents.',
  instalar: 'Não consegui instalar o WhatsApp agora. Tente de novo em alguns minutos.',
  gravar: 'Não consegui guardar o número. Nada foi alterado.',
  gateway: 'O agente não aceitou a configuração do WhatsApp. Nada foi alterado.',
  reiniciar: 'O agente não reiniciou. Nada foi alterado.',
  prazo: 'O agente demorou demais para voltar. Nada foi alterado.',
};

// O que a pessoa digita vira E.164. Sem DDI vale +55. Recusa com a frase fixa (400).
export function normalizarNumero(entrada) {
  if (typeof entrada !== 'string' || entrada.length > 40 || !/^[\d\s().+-]+$/.test(entrada.trim()) || !entrada.trim()) throw erro(400, NUMERO_RUIM);
  const texto = entrada.trim();
  let digitos = texto.replace(/\D/g, '');
  const comMais = texto.startsWith('+');
  if (!comMais) {
    if (digitos.startsWith('00')) digitos = digitos.slice(2);
    else if (digitos.length === 10 || digitos.length === 11) digitos = '55' + digitos;
    else if (!(digitos.startsWith('55') && (digitos.length === 12 || digitos.length === 13))) throw erro(400, NUMERO_RUIM);
  }
  if (!/^[1-9]\d{7,14}$/.test(digitos)) throw erro(400, NUMERO_RUIM);
  if (digitos.startsWith('55')) {
    const resto = digitos.slice(2);
    if (!/^[1-9]\d/.test(resto) || ![10, 11].includes(resto.length) || (resto.length === 11 && resto[2] !== '9')) throw erro(400, NUMERO_RUIM);
  }
  return '+' + digitos;
}

// O dono (quem tem dono: true) e o número dele hoje; undefined sem número.
function donoENumero(raiz) {
  const pessoas = lerPessoas(raiz), dono = donoDoTelegram(pessoas);
  return { pessoas, slug: dono?.[0], numero: typeof dono?.[1]?.numero === 'string' ? dono[1].numero : undefined };
}
export const numeroDoDono = (raiz) => { try { return donoENumero(raiz).numero ?? null; } catch { return null; } };

// ---- Arquivos: grava e desfaz ----

const caminhoCliente = (raiz) => `${raiz}/${ARQUIVO_CLIENTE}`;

// modulos.<nome> = valor em config/cliente.json, sem mexer no resto. Devolve o valor de antes (undefined se não havia).
function definirModulo(raiz, nome, valor) {
  const texto = lerTexto(caminhoCliente(raiz));
  let atual = {};
  if (texto !== null) { try { atual = JSON.parse(texto); } catch { atual = null; } }
  if (!atual || typeof atual !== 'object' || Array.isArray(atual) || (atual.modulos !== undefined && (!atual.modulos || typeof atual.modulos !== 'object' || Array.isArray(atual.modulos)))) throw erro(500, 'O config/cliente.json não está legível. Corrija o arquivo antes de continuar.');
  const antes = atual.modulos?.[nome];
  gravarAtomico(caminhoCliente(raiz), JSON.stringify({ ...atual, modulos: { ...(atual.modulos ?? {}), [nome]: valor } }, null, 2) + '\n');
  return antes;
}

// Devolve o arquivo ao que era: o texto exato quando ninguém mexeu depois, senão só o campo nosso.
function devolver(arquivo, antes, depois, campo) {
  try { if (lerTexto(arquivo) === depois) return antes === null ? rmSync(arquivo, { force: true }) : gravarAtomico(arquivo, antes); } catch { /* cai no campo */ }
  campo();
}

// ---- Gateway ----

const GATEWAY = () => scriptDoMotor('ops/agente/gateway.sh', { barra: true });

function comandoDoGateway(raiz) {
  return (args, { timeoutMs }) => new Promise((ok) => {
    execFile('bash', [GATEWAY(), ...args], { cwd: raiz, env: ambienteComRaizes(raiz), timeout: timeoutMs, maxBuffer: 8 * 1024 * 1024, windowsHide: true }, (e, stdout, stderr) => {
      ok({ codigo: e ? (typeof e.code === 'number' ? e.code : 1) : 0, stdout: String(stdout ?? ''), stderr: String(stderr ?? '') });
    });
  });
}

const pronto = (estado) => !['fora-do-ar', 'erro', 'indisponivel'].includes(estado);

// O agente que pode ter WhatsApp: id válido, existente e comum (a Revy é comum). Os outros dão 404, e a tela esconde o painel.
export function agenteDoZap(raiz, id) {
  const agente = id ?? REVY;
  // A Revy não depende do registro de agentes: com config/agentes.json quebrado o canal dela segue como sempre.
  if (agente === REVY) return { agente, conta: CONTA_PADRAO };
  if (!idValido(agente)) throw erro(404, 'Esse agente não existe mais.');
  let ficha;
  try { ficha = lerAgentes(raiz)[agente]; } catch { throw erro(500, 'Não consegui ler os agentes.'); }
  if (!ficha) throw erro(404, 'Esse agente não existe mais.');
  if (tipoDoAgente(ficha) !== 'comum') throw erro(404, 'Esse agente não conversa pelo WhatsApp.');
  return { agente, conta: contaDoZap(agente) };
}
// A chave do WhatsApp do agente está ligada? A Revy: o módulo; outro: a ficha.
const chaveLigada = (raiz, agente) => (agente === REVY ? moduloLigado('whatsapp', raiz) : zapNaFicha(lerAgentes(raiz)[agente]));

export function criarLigacaoWhatsapp({ raiz, canal, regenerar, reiniciar, comando = comandoDoGateway(raiz), agora = () => Date.now(), prazos = {}, pausa = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  const { instalar: prazoInstalar = 300_000, gateway: prazoGateway = 180_000, consulta = 2_000, guardar = 5 * 60_000 } = prazos;
  // Um por vez no servidor inteiro (cada ligação reinicia o gateway); o andamento é de um agente.
  let tarefa = null;   // { etapa, agente } enquanto roda
  let ultimo = null;   // { estado: 'pronto'|'falhou', erro?, quando, agente }

  const andamento = (agente = REVY) => {
    if (tarefa?.agente === agente) return { estado: 'ligando', etapa: tarefa.etapa, texto: TEXTOS_ETAPA[tarefa.etapa] };
    if (ultimo?.agente === agente && agora() - ultimo.quando < guardar) return ultimo.estado === 'pronto' ? { estado: 'pronto' } : { estado: 'falhou', erro: ultimo.erro };
    return { estado: 'nada' };
  };
  const falhar = (chave) => Object.assign(new Error(ERROS[chave]), { fixo: ERROS[chave] });

  async function versaoDoGateway() {
    const r = await comando(['--version'], { timeoutMs: 60_000 });
    const v = /(\d{4}\.\d+\.\d+(?:-[0-9A-Za-z.]+)?)/.exec(r.stdout)?.[1];
    if (r.codigo !== 0 || !v || !VERSAO.test(v)) throw falhar('desconhecida');
    return v;
  }
  async function pluginPronto(versao) {
    const r = await comando(['plugins', 'list', '--json'], { timeoutMs: 120_000 });
    try {
      const lista = JSON.parse(r.stdout.slice(r.stdout.indexOf('{'))).plugins;
      return Array.isArray(lista) && lista.some((p) => p?.id === 'whatsapp' && p.version === versao && p.status !== 'error');
    } catch { return false; }
  }
  async function garantirPlugin() {
    const versao = await versaoDoGateway();
    if (await pluginPronto(versao)) return;
    const r = await comando(['plugins', 'install', `@openclaw/whatsapp@${versao}`], { timeoutMs: prazoInstalar });
    if (r.codigo === 0) return;
    // Pode ter dado certo por outro caminho (já instalado): confere antes de falhar.
    if (await pluginPronto(versao)) return;
    throw falhar(NAO_ACHOU_NO_NPM.test(`${r.stdout}\n${r.stderr}`) ? 'versao' : 'instalar');
  }

  // Reinicia e confere o retorno; subiu:false é falha. Exceção do reiniciar também.
  async function reiniciarOuFalhar() {
    let r;
    try { r = await reiniciar(); } catch { throw falhar('reiniciar'); }
    if (Array.isArray(r) && r.some((x) => x?.subiu === false)) throw falhar('reiniciar');
  }
  async function esperarGateway(conta) {
    const limite = agora() + prazoGateway;
    for (;;) {
      let e; try { e = (await canal.estado(conta === CONTA_PADRAO ? undefined : { conta })).estado; } catch { e = 'fora-do-ar'; }
      if (pronto(e)) return;
      if (agora() >= limite) throw falhar('prazo');
      await pausa(consulta);
    }
  }

  // Grava o número do dono e liga a chave do agente (a Revy: o módulo; outro: a ficha). Devolve como desfazer: o texto exato
  // de antes quando ninguém mexeu nos arquivos depois, senão só os dois campos nossos. Falha no meio da gravação desfaz sozinha.
  function gravarEstado(numero, slug, agente) {
    const daRevy = agente === REVY;
    const arqP = arquivoPessoas(raiz), arqC = daRevy ? caminhoCliente(raiz) : arquivoAgentes(raiz);
    const antes = { p: lerTexto(arqP), c: lerTexto(arqC) };
    let depois = null, numeroAntes, moduloAntes, fichaAntes;
    const volta = () => {
      const agoraTexto = depois ?? { p: lerTexto(arqP), c: lerTexto(arqC) };
      devolver(arqP, antes.p, agoraTexto.p, () => {
        const p = lerPessoas(raiz);
        if (p[slug]) { const { numero: _n, ...resto } = p[slug]; p[slug] = numeroAntes === undefined ? resto : { ...resto, numero: numeroAntes }; gravarPessoas(raiz, p); }
      });
      devolver(arqC, antes.c, agoraTexto.c, () => {
        if (!daRevy) { if (lerAgentes(raiz)[agente]) definirNumeroDoAgente(raiz, agente, fichaAntes === true); return; }
        const c = JSON.parse(lerTexto(arqC) ?? '{}'), { whatsapp: _w, ...modulos } = c.modulos ?? {};
        gravarAtomico(arqC, JSON.stringify({ ...c, modulos: moduloAntes === undefined ? modulos : { ...modulos, whatsapp: moduloAntes } }, null, 2) + '\n');
      });
    };
    try {
      const pessoas = lerPessoas(raiz); numeroAntes = pessoas[slug].numero;
      pessoas[slug] = { ...pessoas[slug], numero };
      gravarPessoas(raiz, pessoas);
      if (daRevy) moduloAntes = definirModulo(raiz, 'whatsapp', true);
      else { fichaAntes = lerAgentes(raiz)[agente]?.whatsapp; definirNumeroDoAgente(raiz, agente, true); }
    } catch (e) { try { volta(); } catch { /* o que não voltou fica para o dono ver no git */ } throw e?.status && e.status !== 404 ? e : falhar('gravar'); }
    depois = { p: lerTexto(arqP), c: lerTexto(arqC) };
    return volta;
  }
  const refazerGateway = async () => { await regenerar().catch(() => {}); await Promise.resolve().then(reiniciar).catch(() => {}); };

  async function rodar({ numero, slug, gravar, agente, conta }) {
    tarefa.etapa = 'instalando';
    await garantirPlugin();
    tarefa.etapa = 'gravando';
    const volta = await naFila(raiz, async () => {
      const volta = gravarEstado(numero, slug, agente);
      try { await regenerar(); } catch { volta(); await regenerar().catch(() => {}); throw falhar('gateway'); }
      tarefa.etapa = 'reiniciando';
      try { await reiniciarOuFalhar(); } catch (e) { volta(); await refazerGateway(); throw e; }
      return volta;
    });
    try { await esperarGateway(conta); }
    catch (e) { await naFila(raiz, async () => { volta(); await refazerGateway(); }); throw e; }
    try { await gravar?.([relativo.pessoas, agente === REVY ? ARQUIVO_CLIENTE : relativo.agentes]); } catch { /* o commit é do git-sync: o canal já está ligado */ }
  }

  return {
    andamento,
    // Valida na hora (400/409) e começa em segundo plano. Com uma ligação em curso devolve o andamento dela, sem ler o número.
    ligar({ numero, gravar, agente: pedido } = {}) {
      const { agente, conta } = agenteDoZap(raiz, pedido);
      if (tarefa) {
        if (tarefa.agente === agente) return andamento(agente);
        throw erro(409, 'Outro WhatsApp está sendo ligado agora. Espere uns minutos e tente de novo.');
      }
      const novo = normalizarNumero(numero);
      let slug, pessoas;
      try { ({ slug, pessoas } = donoENumero(raiz)); } catch { throw erro(500, ERROS.gravar); }
      if (!slug) throw erro(409, 'Não há dono cadastrado neste servidor.');
      const formas = formasDoNumero(novo);
      const outra = Object.keys(pessoas).find((p) => p !== slug && formasDoNumero(String(pessoas[p]?.numero ?? '')).some((f) => formas.includes(f)));
      if (outra) throw erro(409, 'Esse número já é de outra pessoa do cadastro.');
      tarefa = { etapa: 'instalando', agente };
      ultimo = null;
      rodar({ numero: novo, slug, gravar, agente, conta })
        .then(() => { ultimo = { estado: 'pronto', quando: agora(), agente }; })
        .catch((e) => { ultimo = { estado: 'falhou', erro: e?.fixo ?? e?.message ?? ERROS.gravar, quando: agora(), agente }; if (!e?.fixo && !e?.status) ultimo.erro = ERROS.gravar; })
        .finally(() => { tarefa = null; });
      return andamento(agente);
    },

    // Logout do chip e canal desligado. Logout que não aconteceu (agente fora do ar, erro, ainda conectado): devolve o estado e não desliga.
    async desligar({ pessoa, gravar, agente: pedido } = {}) {
      const { agente, conta } = agenteDoZap(raiz, pedido);
      const daRevy = agente === REVY;
      if (!chaveLigada(raiz, agente)) return { ...TEXTOS_DESLIGADO() };
      const saiu = await canal.desconectar(daRevy ? { pessoa } : { pessoa, conta });
      if (!['desconectado', 'indisponivel'].includes(saiu.estado)) return saiu;
      return naFila(raiz, async () => {
        const arq = daRevy ? caminhoCliente(raiz) : arquivoAgentes(raiz), antes = lerTexto(arq);
        const moduloAntes = daRevy ? definirModulo(raiz, 'whatsapp', false) : (definirNumeroDoAgente(raiz, agente, false), true), depois = lerTexto(arq);
        const volta = () => devolver(arq, antes, depois, () => { if (daRevy) definirModulo(raiz, 'whatsapp', moduloAntes ?? false); else if (lerAgentes(raiz)[agente]) definirNumeroDoAgente(raiz, agente, true); });
        try { await regenerar(); } catch { volta(); await regenerar().catch(() => {}); throw erro(500, 'O agente não aceitou desligar o WhatsApp. Nada foi alterado.'); }
        let aviso;
        try { const r = await reiniciar(); if (Array.isArray(r) && r.some((x) => x?.subiu === false)) aviso = 'Desligado, mas o agente não reiniciou. Confira o painel de serviços.'; } catch { aviso = 'Desligado, mas o agente não reiniciou. Confira o painel de serviços.'; }
        let commit; try { commit = await gravar?.([daRevy ? ARQUIVO_CLIENTE : relativo.agentes]); } catch { commit = 'falhou'; }
        return { ...TEXTOS_DESLIGADO(), ...(aviso && { aviso }), ...(commit !== undefined && { commit }) };
      });
    },
  };
}

const TEXTOS_DESLIGADO = () => ({ estado: 'desligado', ...TEXTOS.desligado });
