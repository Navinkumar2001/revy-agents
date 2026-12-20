// Liga e desliga o canal WhatsApp da Revy pela tela (Configurar), sem mexer em arquivo à mão.
//
// Ligar, na ordem, com desfazer em cada falha: número válido e sem dono repetido -> plugin oficial na versão exata do OpenClaw
// instalado (nunca "latest") -> número do dono em config/pessoas.json e modulos.whatsapp em config/cliente.json ->
// config regenerada e validada -> gateway reiniciado -> espera o gateway responder (channels.status) -> pronto.
// Roda em segundo plano e sobrevive ao navegador fechar; um por vez (um segundo "ligar" devolve o andamento do que está rodando).
// As frases de erro são fixas: a saída do npm e do gateway nunca chega ao navegador, ao log nem ao registro de erros.
import { execFile } from 'node:child_process';
import { readFileSync, rmSync } from 'node:fs';
import { donoDoTelegram } from '../../ops/canal/telegram.mjs';
import { formasDoNumero } from '../../ops/canal/whatsapp.mjs';
import { arquivoPessoas, relativo } from '../../ops/comum/caminhos.mjs';
import { moduloLigado } from '../../ops/comum/cliente.mjs';
import { ambienteComRaizes, scriptDoMotor } from '../../ops/comum/raizes.mjs';
import { erro, gravarAtomico } from '../../ops/comum/util.mjs';
import { gravarPessoas, lerPessoas } from '../../ops/pessoas/pessoa.mjs';
import { naFila } from './agentes.mjs';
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
  versao: 'Não achei o WhatsApp para a versão do agente instalada. Avise quem instalou a Revy.',
  desconhecida: 'Não consegui descobrir a versão do agente. Avise quem instalou a Revy.',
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

const lerTexto = (arquivo) => { try { return readFileSync(arquivo, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return null; throw e; } };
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

export function criarLigacaoWhatsapp({ raiz, canal, regenerar, reiniciar, comando = comandoDoGateway(raiz), agora = () => Date.now(), prazos = {}, pausa = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  const { instalar: prazoInstalar = 300_000, gateway: prazoGateway = 180_000, consulta = 2_000, guardar = 5 * 60_000 } = prazos;
  let tarefa = null;   // { etapa } enquanto roda
  let ultimo = null;   // { estado: 'pronto'|'falhou', erro?, quando }

  const andamento = () => {
    if (tarefa) return { estado: 'ligando', etapa: tarefa.etapa, texto: TEXTOS_ETAPA[tarefa.etapa] };
    if (ultimo && agora() - ultimo.quando < guardar) return ultimo.estado === 'pronto' ? { estado: 'pronto' } : { estado: 'falhou', erro: ultimo.erro };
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
  async function esperarGateway() {
    const limite = agora() + prazoGateway;
    for (;;) {
      let e; try { e = (await canal.estado()).estado; } catch { e = 'fora-do-ar'; }
      if (pronto(e)) return;
      if (agora() >= limite) throw falhar('prazo');
      await pausa(consulta);
    }
  }

  // Grava o número do dono e liga o módulo. Devolve como desfazer: o texto exato de antes quando ninguém mexeu nos arquivos
  // depois, senão só os dois campos nossos. Falha no meio da gravação desfaz sozinha.
  function gravarEstado(numero, slug) {
    const arqP = arquivoPessoas(raiz), arqC = caminhoCliente(raiz);
    const antes = { p: lerTexto(arqP), c: lerTexto(arqC) };
    let depois = null, numeroAntes, moduloAntes;
    const volta = () => {
      const agoraTexto = depois ?? { p: lerTexto(arqP), c: lerTexto(arqC) };
      devolver(arqP, antes.p, agoraTexto.p, () => {
        const p = lerPessoas(raiz);
        if (p[slug]) { const { numero: _n, ...resto } = p[slug]; p[slug] = numeroAntes === undefined ? resto : { ...resto, numero: numeroAntes }; gravarPessoas(raiz, p); }
      });
      devolver(arqC, antes.c, agoraTexto.c, () => {
        const c = JSON.parse(lerTexto(arqC) ?? '{}'), { whatsapp: _w, ...modulos } = c.modulos ?? {};
        gravarAtomico(arqC, JSON.stringify({ ...c, modulos: moduloAntes === undefined ? modulos : { ...modulos, whatsapp: moduloAntes } }, null, 2) + '\n');
      });
    };
    try {
      const pessoas = lerPessoas(raiz); numeroAntes = pessoas[slug].numero;
      pessoas[slug] = { ...pessoas[slug], numero };
      gravarPessoas(raiz, pessoas);
      moduloAntes = definirModulo(raiz, 'whatsapp', true);
    } catch (e) { try { volta(); } catch { /* o que não voltou fica para o dono ver no git */ } throw e?.status ? e : falhar('gravar'); }
    depois = { p: lerTexto(arqP), c: lerTexto(arqC) };
    return volta;
  }
  const refazerGateway = async () => { await regenerar().catch(() => {}); await Promise.resolve().then(reiniciar).catch(() => {}); };

  async function rodar({ numero, slug, gravar }) {
    tarefa.etapa = 'instalando';
    await garantirPlugin();
    tarefa.etapa = 'gravando';
    const volta = await naFila(raiz, async () => {
      const volta = gravarEstado(numero, slug);
      try { await regenerar(); } catch { volta(); await regenerar().catch(() => {}); throw falhar('gateway'); }
      tarefa.etapa = 'reiniciando';
      try { await reiniciarOuFalhar(); } catch (e) { volta(); await refazerGateway(); throw e; }
      return volta;
    });
    try { await esperarGateway(); }
    catch (e) { await naFila(raiz, async () => { volta(); await refazerGateway(); }); throw e; }
    try { await gravar?.([relativo.pessoas, ARQUIVO_CLIENTE]); } catch { /* o commit é do git-sync: o canal já está ligado */ }
  }

  return {
    andamento,
    // Valida na hora (400/409) e começa em segundo plano. Com uma ligação em curso devolve o andamento dela, sem ler o número.
    ligar({ numero, gravar }) {
      if (tarefa) return andamento();
      const novo = normalizarNumero(numero);
      let slug, pessoas;
      try { ({ slug, pessoas } = donoENumero(raiz)); } catch { throw erro(500, ERROS.gravar); }
      if (!slug) throw erro(409, 'Não há dono cadastrado neste servidor.');
      const formas = formasDoNumero(novo);
      const outra = Object.keys(pessoas).find((p) => p !== slug && formasDoNumero(String(pessoas[p]?.numero ?? '')).some((f) => formas.includes(f)));
      if (outra) throw erro(409, 'Esse número já é de outra pessoa do cadastro.');
      tarefa = { etapa: 'instalando' };
      ultimo = null;
      rodar({ numero: novo, slug, gravar })
        .then(() => { ultimo = { estado: 'pronto', quando: agora() }; })
        .catch((e) => { ultimo = { estado: 'falhou', erro: e?.fixo ?? e?.message ?? ERROS.gravar, quando: agora() }; if (!e?.fixo && !e?.status) ultimo.erro = ERROS.gravar; })
        .finally(() => { tarefa = null; });
      return andamento();
    },

    // Logout do chip e canal desligado. Logout que não aconteceu (agente fora do ar, erro, ainda conectado): devolve o estado e não desliga.
    async desligar({ pessoa, gravar }) {
      if (!moduloLigado('whatsapp', raiz)) return { ...TEXTOS_DESLIGADO() };
      const saiu = await canal.desconectar({ pessoa });
      if (!['desconectado', 'indisponivel'].includes(saiu.estado)) return saiu;
      return naFila(raiz, async () => {
        const arq = caminhoCliente(raiz), antes = lerTexto(arq);
        const moduloAntes = definirModulo(raiz, 'whatsapp', false), depois = lerTexto(arq);
        const volta = () => devolver(arq, antes, depois, () => { definirModulo(raiz, 'whatsapp', moduloAntes ?? false); });
        try { await regenerar(); } catch { volta(); await regenerar().catch(() => {}); throw erro(500, 'O agente não aceitou desligar o WhatsApp. Nada foi alterado.'); }
        let aviso;
        try { const r = await reiniciar(); if (Array.isArray(r) && r.some((x) => x?.subiu === false)) aviso = 'Desligado, mas o agente não reiniciou. Confira o painel de serviços.'; } catch { aviso = 'Desligado, mas o agente não reiniciou. Confira o painel de serviços.'; }
        let commit; try { commit = await gravar?.([ARQUIVO_CLIENTE]); } catch { commit = 'falhou'; }
        return { ...TEXTOS_DESLIGADO(), ...(aviso && { aviso }), ...(commit !== undefined && { commit }) };
      });
    },
  };
}

const TEXTOS_DESLIGADO = () => ({ estado: 'desligado', ...TEXTOS.desligado });
