// Conexão do WhatsApp do agente pelo painel: lê o estado, gera o QR, espera a leitura e desconecta.
// Cada agente tem a sua conta no gateway (`conta`): a Revy, a padrão ("default"); os outros, agente-<id>.
//
// O QR dá posse da conta do WhatsApp do agente. Por isso ele e a chave do fluxo ficam só na memória
// deste processo, presos à sessão do painel que pediu: nada disso vai para log, registro de erros,
// disco ou cache. O navegador recebe o nome do estado, um texto fixo e a imagem do QR. Nada que o
// agente escreve em texto livre é repassado.
//
// Um número, um agente: depois de conectar, o painel lê o número do chip e confere com os das outras contas. Repetido,
// a conta nova é desconectada na hora. O número de cada chip fica em estado/numeros-dos-chips.json (fora do git).
import { execFile, spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { registrarErro } from '../../ops/comum/erros.mjs';
import { ambienteComRaizes, scriptDoMotor } from '../../ops/comum/raizes.mjs';
import { erro } from './skills.mjs';
import { ehObjeto as objeto, gravarAtomico } from '../../ops/comum/util.mjs';
import { CONTA_PADRAO, contasDeAgente, formasDoNumero, whatsappAtivo } from '../../ops/canal/whatsapp.mjs';
import { REVY, lerAgentes } from '../../ops/agente/agentes.mjs';
import { lerPessoas } from '../../ops/pessoas/pessoa.mjs';

// Quem lê é o dono do escritório: sem termo técnico. O pedido de ajuda é sempre "Avise quem instalou o Revy Agents."
export const TEXTOS = {
  conectado: { titulo: 'WhatsApp conectado', texto: 'O agente está recebendo e enviando mensagens.' },
  desconectado: { titulo: 'WhatsApp desconectado', texto: 'O agente não recebe nem envia mensagens até você conectar.' },
  reconectando: { titulo: 'WhatsApp sem conexão agora', texto: 'O agente já foi conectado, mas está sem conexão neste momento. Espere um minuto e verifique de novo. Se continuar, avise quem instalou o Revy Agents.' },
  qr: { titulo: 'Leia o código com o celular do agente', texto: 'O código muda sozinho de tempos em tempos. Esta página acompanha.' },
  expirou: { titulo: 'O código expirou', texto: 'Ninguém leu o código a tempo. Gere outro e leia em seguida.' },
  conectou: { titulo: 'Conectou', texto: 'O WhatsApp do agente está ligado. Pode fechar esta página.' },
  'fora-do-ar': { titulo: 'Agente fora do ar', texto: 'Enquanto ele não voltar, as mensagens ficam sem resposta. Avise quem instalou o Revy Agents.' },
  indisponivel: { titulo: 'WhatsApp ainda não instalado', texto: 'O WhatsApp ainda não foi instalado no agente. Avise quem instalou o Revy Agents.' },
  desligado: { titulo: 'WhatsApp desligado', texto: 'O agente não usa o WhatsApp. Informe o número de quem vai conversar com ele para ligar.' },
  erro: { titulo: 'Não deu certo', texto: 'Não foi possível concluir. Tente de novo em um minuto. Se continuar, avise quem instalou o Revy Agents.' },
  repetido: { titulo: 'Esse chip já atende outro agente', texto: 'O chip que você leu já atende outro agente, e um chip só atende um agente. Desconectei daqui. Leia o código com outro chip.' },
};
const tela = (estado, extra) => ({ estado, ...TEXTOS[estado], ...extra });

const PREFIXO = 'data:image/png;base64,';
const ASSINATURA_PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const LIMITE_QR = 400_000;
// O QR volta ao agente como argumento de linha de comando na espera; acima disso a linha não cabe no Windows.
const LIMITE_ARGUMENTO = 24_000;
const INICIOS = 5, JANELA_MS = 10 * 60000;
// O agente descarta o fluxo de login depois de 3 minutos; o painel para um pouco antes.
const VALIDADE_MS = 175_000;
const ESPERA_MS = 25_000;
const malformado = () => Object.assign(new Error('resposta inesperada'), { tipo: 'malformado' });

// O agente entrega o QR como data URL de PNG. Qualquer outra coisa (outro tipo, URL, base64 que não é PNG) vira null.
export function pngDoQr(valor) {
  if (typeof valor !== 'string' || valor.length > LIMITE_QR || !valor.startsWith(PREFIXO)) return null;
  const base = valor.slice(PREFIXO.length);
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(base)) return null;
  const bytes = Buffer.from(base, 'base64');
  return bytes.subarray(0, 8).equals(ASSINATURA_PNG) ? bytes : null;
}

// Saída de `openclaw gateway call <método> --json`: no sucesso, o resultado puro; na falha,
// { ok: false, error: { type } } com gateway_transport_error (não alcançou) ou gateway_request_error (recusou).
export function lerSaida(codigo, saida) {
  let valor;
  try { valor = JSON.parse(saida.slice(saida.indexOf('{'))); } catch { valor = undefined; }
  if (objeto(valor) && valor.ok === false && objeto(valor.error)) {
    if (valor.error.type === 'gateway_request_error') throw Object.assign(new Error(String(valor.error.message ?? '')), { tipo: 'pedido' });
    throw Object.assign(new Error('agente fora do ar'), { tipo: 'fora' });
  }
  if (codigo !== 0) throw Object.assign(new Error('agente fora do ar'), { tipo: 'fora' });
  if (!objeto(valor)) throw malformado();
  return valor;
}

// Mesmo caminho do site/servidor/retomar.mjs: processo filho assíncrono por ops/agente/gateway.sh, que carrega o .env e o perfil.
// O token do gateway fica no .env e no processo filho; a saída de erro é descartada, não lida.
export function chamarGateway(raiz) {
  return (metodo, params, { sinal, timeoutMs = 15_000 } = {}) => new Promise((ok, falha) => {
    const args = [scriptDoMotor('ops/agente/gateway.sh', { barra: true }), 'gateway', 'call', metodo, '--params', JSON.stringify(params), '--timeout', String(timeoutMs), '--json'];
    const filho = spawn('bash', args, { cwd: raiz, env: ambienteComRaizes(raiz), timeout: timeoutMs + 30_000, signal: sinal, stdio: ['ignore', 'pipe', 'ignore'] });
    const partes = []; let tamanho = 0;
    filho.stdout.on('data', (parte) => {
      tamanho += parte.length;
      if (tamanho > 4 * 1024 * 1024) { filho.kill(); return falha(malformado()); }
      partes.push(parte);
    });
    filho.on('error', (e) => falha(Object.assign(e, { tipo: 'fora' })));
    filho.on('close', (codigo) => { try { ok(lerSaida(codigo, Buffer.concat(partes).toString('utf8'))); } catch (e) { falha(e); } });
  });
}

const E164 = /^\+?\d{8,15}$/;
const comMais = (n) => (n.startsWith('+') ? n : '+' + n);
const comFinal = (numero) => (numero ? tela('conectado', { texto: `O agente está usando o número com final ${numero.slice(-4)}.` }) : tela('conectado'));

// O resumo do canal (com o número do chip) é o da conta padrão do gateway: vale para a Revy quando ela é a padrão.
function lerStatus(r) {
  if (!objeto(r) || !objeto(r.channels)) throw malformado();
  const resumo = r.channels.whatsapp;
  const contas = objeto(r.channelAccounts) && Array.isArray(r.channelAccounts.whatsapp) ? r.channelAccounts.whatsapp.filter(objeto) : [];
  const padrao = objeto(r.channelDefaultAccountId) ? r.channelDefaultAccountId.whatsapp : undefined;
  return { resumo, contas, padrao, doResumo: padrao === undefined || padrao === CONTA_PADRAO };
}
export function numeroDoResumo(r) {
  const { resumo, doResumo } = lerStatus(r);
  return doResumo && objeto(resumo) && objeto(resumo.self) && typeof resumo.self.e164 === 'string' && E164.test(resumo.self.e164) ? comMais(resumo.self.e164) : null;
}

// `guardado`: o número que o painel leu quando a conta conectou (a conta de agente não traz o número no estado).
function projetar(r, conta = CONTA_PADRAO, guardado = null) {
  const { resumo, contas, padrao, doResumo } = lerStatus(r);
  // Sem o plugin do WhatsApp o gateway responde normalmente, só não lista o canal.
  if (resumo === undefined && !contas.length) return tela('indisponivel');
  if (!objeto(resumo)) throw malformado();
  if (conta === CONTA_PADRAO && doResumo) {
    const daConta = contas.find(c => c.accountId === padrao) ?? contas[0] ?? {};
    const campo = nome => typeof resumo[nome] === 'boolean' ? resumo[nome] : daConta[nome] === true;
    if (campo('connected')) return comFinal(numeroDoResumo(r));
    return tela(campo('linked') ? 'reconectando' : 'desconectado');
  }
  // Conta de agente: a linha dela. Fora da lista (config ainda sem ela) não está pronta.
  const daConta = contas.find(c => c.accountId === conta);
  if (!daConta) return tela('indisponivel');
  if (daConta.connected === true) return comFinal(guardado);
  if (daConta.linked === false || daConta.healthState === 'logged-out') return tela('desconectado');
  return tela(guardado ? 'reconectando' : 'desconectado');
}

// ---- Número de cada chip ----
const arquivoDosChips = (raiz) => join(raiz, 'estado', 'numeros-dos-chips.json');
function lerChips(raiz) {
  try { const d = JSON.parse(readFileSync(arquivoDosChips(raiz), 'utf8')); return objeto(d) ? Object.fromEntries(Object.entries(d).filter(([, n]) => typeof n === 'string' && E164.test(n))) : {}; } catch { return {}; }
}
function anotarChip(raiz, conta, numero) {
  const atual = lerChips(raiz);
  if ((atual[conta] ?? null) === numero) return;
  const { [conta]: _antigo, ...resto } = atual;
  try { gravarAtomico(arquivoDosChips(raiz), JSON.stringify(numero ? { ...resto, [conta]: numero } : resto, null, 2) + '\n'); } catch { /* sem anotação: o estado só não mostra o final */ }
}
const mesmoNumero = (a, b) => formasDoNumero(a).some((f) => formasDoNumero(b).includes(f));

// As contas no gateway agora, com o nome do agente de cada uma (a mesma regra da config do gateway).
function contasNoGateway(raiz) {
  let registro = {}, pessoas = {};
  try { registro = lerAgentes(raiz); pessoas = lerPessoas(raiz); } catch { return []; }
  const nome = (id) => (typeof registro[id]?.nome === 'string' && registro[id].nome) || id;
  return [...(whatsappAtivo(raiz) ? [{ conta: CONTA_PADRAO, nome: nome(REVY) }] : []), ...contasDeAgente(pessoas, registro).map((c) => ({ conta: c.conta, nome: nome(c.agente) }))];
}

// `openclaw directory self` da conta: o número do chip ligado, lido pelo próprio OpenClaw. BRAIN_CONFIG_GERAR=0: não regera a config.
function comandoDoGateway(raiz) {
  return (args, { timeoutMs }) => new Promise((ok) => {
    const gateway = scriptDoMotor('ops/agente/gateway.sh', { barra: true });
    execFile('bash', [gateway, ...args], { cwd: raiz, env: { ...ambienteComRaizes(raiz), BRAIN_CONFIG_GERAR: '0' }, timeout: timeoutMs, maxBuffer: 1024 * 1024, windowsHide: true }, (e, stdout) => {
      ok({ codigo: e ? 1 : 0, stdout: String(stdout ?? '') });
    });
  });
}
export function numeroDoDiretorio(codigo, saida) {
  if (codigo !== 0) return null;
  let v; try { v = JSON.parse(saida.slice(saida.indexOf('{'))); } catch { return null; }
  const n = objeto(v) ? (objeto(v.raw) && typeof v.raw.e164 === 'string' ? v.raw.e164 : v.id) : null;
  return typeof n === 'string' && E164.test(n) ? comMais(n) : null;
}

export function criarCanalWhatsapp({ raiz, chamar = chamarGateway(raiz), agora = () => Date.now(), comando = comandoDoGateway(raiz) }) {
  let fluxo = null;
  const inicios = new Map();
  // A Revy chama como sempre, sem conta (a padrão). A conta de agente vai explícita em todo pedido ao gateway.
  const daConta = (conta) => (conta === CONTA_PADRAO ? {} : { accountId: conta });

  const encerrar = (meu = fluxo) => { if (meu && fluxo === meu) { fluxo = null; meu.cancelar.abort(); } };
  function falha(e, pessoa) {
    const estado = e?.tipo === 'fora' ? 'fora-do-ar' : e?.tipo === 'pedido' && /provider is not available/.test(e.message) ? 'indisponivel' : 'erro';
    // Só categoria e frase fixas: a mensagem do agente pode trazer número, caminho ou o próprio QR.
    if (pessoa !== undefined) {
      const frase = estado === 'fora-do-ar' ? 'agente fora do ar no painel do WhatsApp' : estado === 'indisponivel' ? 'WhatsApp não instalado no agente' : 'resposta inesperada no painel do WhatsApp';
      registrarErro(raiz, { pessoa, origem: 'agente', tipo: 'canal-whatsapp', frase, agora: agora() });
    }
    return tela(estado);
  }

  // Leitura: não registra erro (a página consulta ao abrir, e o agente fora do ar já tem aviso próprio).
  async function estado({ sinal, conta = CONTA_PADRAO } = {}) {
    try { return projetar(await chamar('channels.status', {}, { sinal, timeoutMs: 15_000 }), conta, lerChips(raiz)[conta] ?? null); } catch (e) { return falha(e); }
  }

  // O número do chip de uma conta: o da Revy vem no resumo do estado; o de agente, do `directory self`. null se não deu.
  async function numeroDaConta(conta) {
    if (conta === CONTA_PADRAO) { try { const n = numeroDoResumo(await chamar('channels.status', {}, { timeoutMs: 15_000 })); if (n) return n; } catch { /* tenta o diretório */ } }
    try { const r = await comando(['directory', 'self', '--channel', 'whatsapp', '--account', conta, '--json'], { timeoutMs: 90_000 }); return numeroDoDiretorio(r.codigo, r.stdout); } catch { return null; }
  }

  // Conectou: o número não pode estar em outra conta. Repetido, esta sai (logout) e a tela diz com quem está.
  // Sem conseguir ler o número desta conta, ela fica ligada (o registro de erros guarda a frase fixa).
  async function depoisDeConectar(conta, pessoa) {
    const outras = contasNoGateway(raiz).filter((c) => c.conta !== conta);
    // Só a Revy no gateway: nada a conferir, como sempre foi.
    if (!outras.length && conta === CONTA_PADRAO) return tela('conectou');
    const meu = await numeroDaConta(conta);
    if (!meu) { if (pessoa !== undefined) registrarErro(raiz, { pessoa, origem: 'agente', tipo: 'canal-whatsapp', frase: 'não consegui ler o número do chip conectado', agora: agora() }); return tela('conectou'); }
    const guardados = lerChips(raiz);
    for (const outra of outras) {
      const numero = guardados[outra.conta] ?? await numeroDaConta(outra.conta);
      if (numero && !guardados[outra.conta]) anotarChip(raiz, outra.conta, numero);
      if (!numero || !mesmoNumero(numero, meu)) continue;
      try { await chamar('channels.logout', { channel: 'whatsapp', ...daConta(conta) }, { timeoutMs: 30_000 }); } catch { /* o estado mostra o que ficou */ }
      anotarChip(raiz, conta, null);
      return tela('repetido', { texto: `O chip que você leu já atende ${outra.nome}, e um chip só atende um agente. Desconectei daqui. Leia o código com outro chip, ou desconecte ${outra.nome} antes.` });
    }
    anotarChip(raiz, conta, meu);
    return tela('conectou');
  }

  async function iniciar({ sessao, pessoa = null, conta = CONTA_PADRAO } = {}) {
    const recentes = (inicios.get(conta) ?? []).filter(quando => quando > agora() - JANELA_MS);
    // O WhatsApp pune reconexão em excesso: o painel não pode virar martelo.
    if (recentes.length >= INICIOS) throw erro(429, 'Muitas tentativas seguidas. Espere dez minutos antes de gerar outro código.');
    inicios.set(conta, [...recentes, agora()]);
    encerrar();
    const meu = fluxo = { sessao, conta, cancelar: new AbortController(), inicio: agora(), versao: 0, qr: null, png: null, chave: undefined, esperando: false };
    let r;
    try { r = await chamar('web.login.start', { channel: 'whatsapp', ...daConta(conta), timeoutMs: 30_000 }, { sinal: meu.cancelar.signal, timeoutMs: 45_000 }); }
    catch (e) { if (fluxo !== meu) return tela('expirou'); encerrar(meu); return falha(e, pessoa); }
    if (fluxo !== meu) return tela('expirou');
    if (!objeto(r)) { encerrar(meu); return falha(malformado(), pessoa); }
    if (r.connected === true) { encerrar(meu); return depoisDeConectar(conta, pessoa); }
    if (r.qrDataUrl === undefined) {
      // Sem QR e sem conexão nova: o agente já estava vinculado, ou recusou. O estado diz qual dos dois.
      encerrar(meu);
      const atual = await estado({ conta });
      return ['conectado', 'reconectando', 'fora-do-ar', 'indisponivel'].includes(atual.estado) ? atual : falha(malformado(), pessoa);
    }
    const png = pngDoQr(r.qrDataUrl);
    if (!png) { encerrar(meu); return falha(malformado(), pessoa); }
    Object.assign(meu, { qr: r.qrDataUrl, png, versao: 1, chave: typeof r.sessionKey === 'string' ? r.sessionKey : undefined });
    return tela('qr', { versao: meu.versao });
  }

  // Espera longa: o navegador chama de novo enquanto a resposta for 'qr'. `sinal` aborta quando ele desiste.
  async function esperar({ sessao, pessoa = null, sinal, conta = CONTA_PADRAO } = {}) {
    const meu = fluxo;
    if (!meu || meu.sessao !== sessao || meu.conta !== conta || !meu.png) return tela('expirou');
    if (agora() - meu.inicio >= VALIDADE_MS) { encerrar(meu); return tela('expirou'); }
    if (meu.esperando) return tela('qr', { versao: meu.versao });
    meu.esperando = true;
    const comecou = agora();
    let r;
    try {
      r = await chamar('web.login.wait', {
        channel: 'whatsapp', ...daConta(conta), timeoutMs: ESPERA_MS,
        ...(meu.qr.length <= LIMITE_ARGUMENTO ? { currentQrDataUrl: meu.qr } : {}),
        ...(meu.chave ? { sessionKey: meu.chave } : {}),
      }, { sinal: sinal ? AbortSignal.any([sinal, meu.cancelar.signal]) : meu.cancelar.signal, timeoutMs: ESPERA_MS + 15_000 });
    } catch (e) {
      meu.esperando = false;
      if (fluxo !== meu) return tela('expirou');
      // O navegador desistiu: o fluxo continua valendo para a próxima chamada da mesma sessão.
      if (sinal?.aborted) throw erro(499, 'Pedido cancelado.');
      encerrar(meu); return falha(e, pessoa);
    }
    meu.esperando = false;
    if (fluxo !== meu) return tela('expirou');
    if (!objeto(r) || typeof r.connected !== 'boolean') { encerrar(meu); return falha(malformado(), pessoa); }
    if (r.connected) { encerrar(meu); return depoisDeConectar(conta, pessoa); }
    if (r.qrDataUrl !== undefined) {
      const png = pngDoQr(r.qrDataUrl);
      if (!png) { encerrar(meu); return falha(malformado(), pessoa); }
      Object.assign(meu, { qr: r.qrDataUrl, png, versao: meu.versao + 1 });
      return tela('qr', { versao: meu.versao });
    }
    // Sem conexão e sem QR novo: ou o tempo desta espera acabou (segue esperando), ou o fluxo terminou no agente.
    const aindaEsperando = (typeof r.message === 'string' && r.message.startsWith('Still waiting')) || agora() - comecou >= ESPERA_MS * 0.8;
    if (aindaEsperando) return tela('qr', { versao: meu.versao });
    encerrar(meu); return tela('expirou');
  }

  async function desconectar({ pessoa = null, conta = CONTA_PADRAO } = {}) {
    encerrar();
    let r;
    try { r = await chamar('channels.logout', { channel: 'whatsapp', ...daConta(conta) }, { timeoutMs: 30_000 }); } catch (e) { return falha(e, pessoa); }
    if (!objeto(r)) return falha(malformado(), pessoa);
    if (r.cleared !== true) return estado({ conta });
    anotarChip(raiz, conta, null);
    return tela('desconectado');
  }

  return {
    estado, iniciar, esperar, desconectar,
    // A imagem do QR só para a sessão do painel que pediu, e da conta que ela pediu.
    qr: (sessao, conta = CONTA_PADRAO) => fluxo && fluxo.sessao === sessao && fluxo.conta === conta && fluxo.png && agora() - fluxo.inicio < VALIDADE_MS ? fluxo.png : null,
    encerrarSessao: (sessao) => { if (fluxo?.sessao === sessao) encerrar(); },
  };
}
