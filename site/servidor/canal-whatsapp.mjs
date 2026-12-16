// Conexão do WhatsApp do agente pelo painel: lê o estado, gera o QR, espera a leitura e desconecta.
//
// O QR dá posse da conta do WhatsApp do agente. Por isso ele e a chave do fluxo ficam só na memória
// deste processo, presos à sessão do painel que pediu: nada disso vai para log, registro de erros,
// disco ou cache. O navegador recebe o nome do estado, um texto fixo e a imagem do QR. Nada que o
// agente escreve em texto livre é repassado.
import { spawn } from 'node:child_process';
import { registrarErro } from '../../ops/comum/erros.mjs';
import { ambienteComRaizes, scriptDoMotor } from '../../ops/comum/raizes.mjs';
import { erro } from './skills.mjs';

// Quem lê é o dono do escritório: sem termo técnico. O pedido de ajuda é sempre "Avise quem instalou a Revy."
export const TEXTOS = {
  conectado: { titulo: 'WhatsApp conectado', texto: 'O agente está recebendo e enviando mensagens.' },
  desconectado: { titulo: 'WhatsApp desconectado', texto: 'O agente não recebe nem envia mensagens até você conectar.' },
  reconectando: { titulo: 'WhatsApp sem conexão agora', texto: 'O agente já foi conectado, mas está sem conexão neste momento. Espere um minuto e verifique de novo. Se continuar, avise quem instalou a Revy.' },
  qr: { titulo: 'Leia o código com o celular do agente', texto: 'O código muda sozinho de tempos em tempos. Esta página acompanha.' },
  expirou: { titulo: 'O código expirou', texto: 'Ninguém leu o código a tempo. Gere outro e leia em seguida.' },
  conectou: { titulo: 'Conectou', texto: 'O WhatsApp do agente está ligado. Pode fechar esta página.' },
  'fora-do-ar': { titulo: 'Agente fora do ar', texto: 'Enquanto ele não voltar, as mensagens ficam sem resposta. Avise quem instalou a Revy.' },
  indisponivel: { titulo: 'WhatsApp ainda não instalado', texto: 'O WhatsApp ainda não foi instalado no agente. Avise quem instalou a Revy.' },
  desligado: { titulo: 'WhatsApp desligado', texto: 'O agente não usa o WhatsApp. Informe o número de quem vai conversar com ele para ligar.' },
  erro: { titulo: 'Não deu certo', texto: 'Não foi possível concluir. Tente de novo em um minuto. Se continuar, avise quem instalou a Revy.' },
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
const objeto = v => v !== null && typeof v === 'object' && !Array.isArray(v);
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
function chamarGateway(raiz) {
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

function projetar(r) {
  if (!objeto(r) || !objeto(r.channels)) throw malformado();
  const resumo = r.channels.whatsapp;
  const contas = objeto(r.channelAccounts) && Array.isArray(r.channelAccounts.whatsapp) ? r.channelAccounts.whatsapp.filter(objeto) : [];
  // Sem o plugin do WhatsApp o gateway responde normalmente, só não lista o canal.
  if (resumo === undefined && !contas.length) return tela('indisponivel');
  if (!objeto(resumo)) throw malformado();
  const padrao = objeto(r.channelDefaultAccountId) ? r.channelDefaultAccountId.whatsapp : undefined;
  const conta = contas.find(c => c.accountId === padrao) ?? contas[0] ?? {};
  const campo = nome => typeof resumo[nome] === 'boolean' ? resumo[nome] : conta[nome] === true;
  if (campo('connected')) {
    const numero = objeto(resumo.self) && typeof resumo.self.e164 === 'string' && /^\+?\d{8,15}$/.test(resumo.self.e164) ? resumo.self.e164 : null;
    return numero ? tela('conectado', { texto: `O agente está usando o número com final ${numero.slice(-4)}.` }) : tela('conectado');
  }
  return tela(campo('linked') ? 'reconectando' : 'desconectado');
}

export function criarCanalWhatsapp({ raiz, chamar = chamarGateway(raiz), agora = () => Date.now() }) {
  let fluxo = null;
  let inicios = [];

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
  async function estado({ sinal } = {}) {
    try { return projetar(await chamar('channels.status', {}, { sinal, timeoutMs: 15_000 })); } catch (e) { return falha(e); }
  }

  async function iniciar({ sessao, pessoa = null } = {}) {
    inicios = inicios.filter(quando => quando > agora() - JANELA_MS);
    // O WhatsApp pune reconexão em excesso: o painel não pode virar martelo.
    if (inicios.length >= INICIOS) throw erro(429, 'Muitas tentativas seguidas. Espere dez minutos antes de gerar outro código.');
    inicios.push(agora());
    encerrar();
    const meu = fluxo = { sessao, cancelar: new AbortController(), inicio: agora(), versao: 0, qr: null, png: null, chave: undefined, esperando: false };
    let r;
    try { r = await chamar('web.login.start', { channel: 'whatsapp', timeoutMs: 30_000 }, { sinal: meu.cancelar.signal, timeoutMs: 45_000 }); }
    catch (e) { if (fluxo !== meu) return tela('expirou'); encerrar(meu); return falha(e, pessoa); }
    if (fluxo !== meu) return tela('expirou');
    if (!objeto(r)) { encerrar(meu); return falha(malformado(), pessoa); }
    if (r.connected === true) { encerrar(meu); return tela('conectou'); }
    if (r.qrDataUrl === undefined) {
      // Sem QR e sem conexão nova: o agente já estava vinculado, ou recusou. O estado diz qual dos dois.
      encerrar(meu);
      const atual = await estado();
      return ['conectado', 'reconectando', 'fora-do-ar', 'indisponivel'].includes(atual.estado) ? atual : falha(malformado(), pessoa);
    }
    const png = pngDoQr(r.qrDataUrl);
    if (!png) { encerrar(meu); return falha(malformado(), pessoa); }
    Object.assign(meu, { qr: r.qrDataUrl, png, versao: 1, chave: typeof r.sessionKey === 'string' ? r.sessionKey : undefined });
    return tela('qr', { versao: meu.versao });
  }

  // Espera longa: o navegador chama de novo enquanto a resposta for 'qr'. `sinal` aborta quando ele desiste.
  async function esperar({ sessao, pessoa = null, sinal } = {}) {
    const meu = fluxo;
    if (!meu || meu.sessao !== sessao || !meu.png) return tela('expirou');
    if (agora() - meu.inicio >= VALIDADE_MS) { encerrar(meu); return tela('expirou'); }
    if (meu.esperando) return tela('qr', { versao: meu.versao });
    meu.esperando = true;
    const comecou = agora();
    let r;
    try {
      r = await chamar('web.login.wait', {
        channel: 'whatsapp', timeoutMs: ESPERA_MS,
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
    if (r.connected) { encerrar(meu); return tela('conectou'); }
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

  async function desconectar({ pessoa = null } = {}) {
    encerrar();
    let r;
    try { r = await chamar('channels.logout', { channel: 'whatsapp' }, { timeoutMs: 30_000 }); } catch (e) { return falha(e, pessoa); }
    if (!objeto(r)) return falha(malformado(), pessoa);
    return r.cleared === true ? tela('desconectado') : estado();
  }

  return {
    estado, iniciar, esperar, desconectar,
    // A imagem do QR só para a sessão do painel que pediu.
    qr: (sessao) => fluxo && fluxo.sessao === sessao && fluxo.png && agora() - fluxo.inicio < VALIDADE_MS ? fluxo.png : null,
    encerrarSessao: (sessao) => { if (fluxo?.sessao === sessao) encerrar(); },
  };
}
