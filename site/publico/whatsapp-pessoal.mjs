// Cartão "WhatsApp" da tela Conexões: o WhatsApp da própria pessoa (não o canal WhatsApp da Revy). Conectar → aviso →
// QR → "Conectado, final 1234" → quais agentes podem usar (nenhum marcado) → pronto. Só o dono vê; o servidor devolve
// `disponivel: false` para quem não pode e o cartão não aparece. Com a Composio ligada o cartão mora num diálogo aberto
// pelo app "WhatsApp" do catálogo (`entrar`); sem ela, fica solto abaixo do primeiro passo.
import { locale, tx } from './idioma.mjs';
import { avatarHtml, ajustarAvatares } from '/personagens.mjs';

const ROTA = '/api/whatsapp-pessoal';
const ESPERA_QR_MS = 2000;

const el = (tag, texto, classe) => { const e = document.createElement(tag); if (texto !== undefined) e.textContent = texto; if (classe) e.className = classe; return e; };
const botao = (texto, classe, aoClicar) => { const b = el('button', texto, `acao ${classe ?? ''}`.trim()); b.type = 'button'; b.addEventListener('click', aoClicar); return b; };
const SVG = 'http://www.w3.org/2000/svg';
function balao() {
  const s = document.createElementNS(SVG, 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(SVG, 'path');
  p.setAttribute('d', 'M4.5 19.5l1.2-3.6A7.6 7.6 0 1 1 8.6 18.6z');
  p.setAttribute('fill', 'none'); p.setAttribute('stroke', 'currentColor'); p.setAttribute('stroke-width', '1.7'); p.setAttribute('stroke-linejoin', 'round');
  s.append(p); return s;
}

// O que cada situação diz na linha de estado; `cor` é só para estado, sempre com o texto junto.
const SITUACAO = {
  ligada: { cor: 'ok', texto: (f) => tx`Conectado, final ${f}` },
  conectando: { cor: '', texto: () => tx('Conectando…') },
  esperando: { cor: 'warn', texto: () => tx('Sem conexão agora. Tentando de novo sozinho.') },
  deslogada: { cor: 'warn', texto: () => tx('Desconectado no celular. Conecte de novo para os agentes voltarem a ler.') },
  recusada: { cor: 'error', texto: () => tx('O WhatsApp recusou este número. Confira no celular antes de tentar de novo.') },
  substituida: { cor: 'warn', texto: () => tx('Esta conexão abriu em outro lugar. Conecte de novo para voltar.') },
  'qr-venceu': { cor: '', texto: () => tx('O código venceu antes da leitura.') },
};

export function criarWhatsappPessoal({ api, aoMudar = () => {} }) {
  const raiz = el('section', undefined, 'wpp-secao'); raiz.setAttribute('aria-labelledby', 't-wpp'); raiz.hidden = true;
  const titulo = el('h2', 'WhatsApp'); titulo.id = 't-wpp';
  const bloco = el('div', undefined, 'bloco vidro wpp');
  const vivo = el('p', '', 'wpp-vivo'); vivo.setAttribute('role', 'status');
  raiz.append(titulo, bloco);
  let estado = null, tela = 'inicio', espera = null, erro = '', escolhidos = null, desenhada = null;

  async function ler() {
    try {
      const r = await fetch(ROTA, { cache: 'no-store' });
      if (!r.ok) return null;
      return await r.json();
    } catch { return null; }
  }

  function pararEspera() { clearTimeout(espera); espera = null; }
  // Enquanto o QR está na tela, relê a cada 2 s: o código troca e, lido, vira "Conectado".
  function esperarLeitura() {
    pararEspera();
    espera = setTimeout(async () => {
      const novo = await ler();
      if (novo) estado = novo;
      if (estado?.situacao === 'ligada') { tela = 'agentes'; escolhidos = new Set(); anunciar(tx`WhatsApp conectado, final ${estado.final}.`); aoMudar(); }
      else if (estado?.situacao === 'qr' || estado?.situacao === 'conectando') esperarLeitura();
      else tela = 'inicio';
      desenhar();
    }, ESPERA_QR_MS);
  }

  const anunciar = (t) => { vivo.textContent = t; };
  const comErro = async (fn) => {
    erro = '';
    try { await fn(); } catch (e) { erro = e.message || tx('Não deu certo agora. Tente de novo.'); }
    desenhar();
  };

  function cabeca(sub) {
    const topo = el('div', undefined, 'wpp-topo');
    const chip = el('span', undefined, 'brand-chip wpp-chip'); chip.append(balao());
    const txt = el('div', undefined, 'wpp-txt');
    txt.append(el('strong', tx('Seu WhatsApp')), el('small', sub));
    topo.append(chip, txt);
    return topo;
  }

  function linhaEstado() {
    const s = SITUACAO[estado.situacao];
    if (!s) return null;
    const p = el('p', undefined, 'wpp-estado');
    const ponto = el('span', undefined, `ponto${s.cor ? ` wpp-${s.cor}` : ''}`); ponto.setAttribute('aria-hidden', 'true');
    p.append(ponto, el('span', s.texto(estado.final ?? '')));
    return p;
  }

  const usam = () => (estado.agentes ?? []).filter((a) => a.marcado);

  function inicio() {
    const ligada = estado.situacao === 'ligada';
    const partes = [cabeca(ligada ? tx('Os agentes marcados leem e respondem as suas conversas.') : tx('Conecte o seu número para os agentes que você escolher lerem e responderem as suas conversas.'))];
    const linha = linhaEstado(); if (linha) partes.push(linha);
    const acoes = el('div', undefined, 'wpp-acoes');
    if (ligada) {
      const lista = usam();
      partes.push(el('p', lista.length ? tx`Usado por ${lista.map((a) => a.nome).join(', ')}.` : tx('Nenhum agente usa ainda.'), 'wpp-nota'));
      acoes.append(botao(tx('Escolher agentes'), 'pri', () => { tela = 'agentes'; escolhidos = new Set(usam().map((a) => a.id)); desenhar(); }),
        botao(tx('Desconectar'), 'fantasma', () => { tela = 'desconectar'; desenhar(); }));
    } else {
      acoes.append(botao(estado.situacao === 'desconectada' ? tx('Conectar') : tx('Conectar de novo'), 'pri', () => { tela = 'aviso'; desenhar(); }));
      if (estado.mensagens > 0) acoes.append(botao(tx('Apagar mensagens guardadas'), 'fantasma', () => { tela = 'apagar'; desenhar(); }));
    }
    partes.push(acoes);
    return partes;
  }

  function aviso() {
    const lista = el('ul', undefined, 'wpp-aviso');
    for (const t of [
      tx('Usa a conexão de aparelho do WhatsApp, que não é oficial. O WhatsApp pode desconectar ou bloquear o número.'),
      tx('É para ler e responder, uma mensagem por vez. Nunca envio em massa.'),
      tx('Cada mensagem que um agente mandar espera o seu sim, com o destinatário e o texto inteiro.'),
      tx('As mensagens ficam guardadas no seu servidor por 90 dias.'),
    ]) lista.append(el('li', t));
    const acoes = el('div', undefined, 'wpp-acoes');
    const seguir = botao(tx('Entendi, mostrar o código'), 'pri', () => comErro(async () => {
      seguir.disabled = true; seguir.textContent = tx('Preparando o código…');
      const r = await api(`${ROTA}/conectar`);
      estado = { ...estado, situacao: r.situacao, qr: r.qr, final: r.final };
      if (r.situacao === 'ligada') { tela = 'agentes'; escolhidos = new Set(); aoMudar(); } else { tela = 'qr'; esperarLeitura(); }
    }));
    acoes.append(seguir, botao(tx('Cancelar'), 'fantasma', () => { tela = 'inicio'; desenhar(); }));
    return [cabeca(tx('Antes de conectar')), lista, acoes];
  }

  function qr() {
    const partes = [cabeca(tx('Leia o código com o celular'))];
    const caixa = el('div', undefined, 'wpp-qr');
    if (estado.qr) { caixa.innerHTML = estado.qr; caixa.querySelector('svg')?.setAttribute('role', 'img'); caixa.querySelector('svg')?.setAttribute('aria-label', tx('Código para conectar o WhatsApp')); }
    else caixa.append(el('span', tx('Gerando o código…'), 'wpp-qr-espera'));
    const passos = el('ol', undefined, 'wpp-passos');
    for (const t of [tx('No celular, abra o WhatsApp.'), tx('Toque em Configurações e depois em Aparelhos conectados.'), tx('Toque em Conectar um aparelho e aponte para o código.')]) passos.append(el('li', t));
    const acoes = el('div', undefined, 'wpp-acoes');
    acoes.append(botao(tx('Cancelar'), 'fantasma', () => comErro(async () => { pararEspera(); await api(`${ROTA}/desconectar`); estado = await ler() ?? estado; tela = 'inicio'; })));
    partes.push(el('div', undefined, 'wpp-qr-lado'));
    partes.at(-1).append(caixa, passos);
    partes.push(el('p', tx('O código muda sozinho de tempos em tempos.'), 'wpp-nota'), acoes);
    return partes;
  }

  function agentes() {
    const form = el('form', undefined, 'wpp-agentes');
    const grupo = el('fieldset');
    grupo.append(el('legend', tx('Quais agentes podem usar?')));
    grupo.append(el('p', tx('Eles leem as suas conversas e podem propor respostas. Nenhum vem marcado.'), 'wpp-nota'));
    for (const a of estado.agentes ?? []) {
      const rotulo = el('label', undefined, 'wpp-agente');
      const caixa = el('input'); caixa.type = 'checkbox'; caixa.value = a.id; caixa.checked = escolhidos?.has(a.id) ?? false;
      caixa.addEventListener('change', () => { if (caixa.checked) escolhidos.add(a.id); else escolhidos.delete(a.id); });
      const rosto = el('span', undefined, 'wpp-rosto'); rosto.innerHTML = avatarHtml(a, 30, 'redondo'); ajustarAvatares(rosto);
      rotulo.append(caixa, rosto, el('span', a.nome));
      grupo.append(rotulo);
    }
    const acoes = el('div', undefined, 'wpp-acoes');
    const salvar = el('button', tx('Salvar'), 'acao pri'); salvar.type = 'submit';
    acoes.append(salvar, botao(tx('Agora não'), 'fantasma', () => { tela = 'inicio'; desenhar(); }));
    form.append(grupo, acoes);
    form.addEventListener('submit', (ev) => {
      ev.preventDefault();
      comErro(async () => {
        salvar.disabled = true; salvar.textContent = tx('Salvando…');
        const r = await api(`${ROTA}/agentes`, { agentes: [...escolhidos] });
        estado = { ...estado, agentes: r.agentes };
        tela = 'inicio';
        anunciar(usam().length ? tx`Pronto. ${usam().map((a) => a.nome).join(', ')} pode usar o seu WhatsApp.` : tx('Pronto. Nenhum agente usa o seu WhatsApp.'));
        aoMudar();
      });
    });
    const linha = linhaEstado();
    return [cabeca(tx('Escolha quem pode usar')), ...(linha ? [linha] : []), form];
  }

  function desconectar() {
    const acoes = el('div', undefined, 'wpp-acoes');
    const sim = botao(tx('Desconectar'), 'perigo cheio', () => comErro(async () => {
      sim.disabled = true; sim.textContent = tx('Desconectando…');
      const r = await api(`${ROTA}/desconectar`);
      estado = await ler() ?? { ...estado, situacao: 'desconectada', agentes: [] };
      tela = estado.mensagens > 0 ? 'apagar' : 'inicio';
      anunciar(r.celular === false ? tx('Desconectado aqui. Confira no celular, em Aparelhos conectados, e tire este aparelho de lá.') : tx('WhatsApp desconectado.'));
      aoMudar();
    }));
    acoes.append(sim, botao(tx('Cancelar'), 'fantasma', () => { tela = 'inicio'; desenhar(); }));
    return [cabeca(tx('Desconectar o WhatsApp?')), el('p', tx('Os agentes param de ler na hora, e este servidor sai da lista de aparelhos do seu celular. As mensagens guardadas ficam até você apagar.'), 'wpp-nota'), acoes];
  }

  function apagar() {
    const n = estado.mensagens ?? 0;
    const acoes = el('div', undefined, 'wpp-acoes');
    const sim = botao(tx('Apagar mensagens'), 'perigo cheio', () => comErro(async () => {
      sim.disabled = true; sim.textContent = tx('Apagando…');
      await api(`${ROTA}/apagar-mensagens`);
      estado = await ler() ?? { ...estado, mensagens: 0 };
      tela = 'inicio';
      anunciar(tx('Mensagens guardadas apagadas.'));
    }));
    acoes.append(sim, botao(tx('Manter'), 'fantasma', () => { tela = 'inicio'; desenhar(); }));
    const quantas = n === 1 ? tx('Há 1 mensagem guardada') : tx`Há ${n.toLocaleString(locale)} mensagens guardadas`;
    return [cabeca(tx('Apagar as mensagens guardadas?')), el('p', tx`${quantas} neste servidor. Apagar não mexe no seu celular e não dá para desfazer.`, 'wpp-nota'), acoes];
  }

  const TELAS = { inicio, aviso, qr, agentes, desconectar, apagar };
  function desenhar() {
    if (!estado?.disponivel) { raiz.hidden = true; return; }
    raiz.hidden = false;
    const partes = TELAS[tela]();
    const msg = el('p', erro, 'wpp-erro'); msg.setAttribute('role', 'alert'); if (!erro) msg.hidden = true;
    bloco.replaceChildren(...partes, msg, vivo);
    bloco.dataset.tela = tela;
    // O foco segue a troca de etapa que a pessoa pediu; a primeira leitura da página não rouba o foco.
    if (desenhada !== null && desenhada !== tela) bloco.querySelector('.acao.pri, .acao.perigo, input')?.focus({ preventScroll: true });
    desenhada = tela;
  }

  async function atualizar() {
    if (tela === 'qr' || tela === 'aviso' || tela === 'agentes' || tela === 'desconectar' || tela === 'apagar') return;
    estado = await ler();
    if (estado?.situacao === 'qr') { tela = 'qr'; esperarLeitura(); }
    desenhar();
  }

  // O catálogo abre o diálogo por aqui: sem conexão nem mensagens guardadas, vai direto ao aviso, sem um segundo "Conectar".
  function entrar() {
    if (tela === 'inicio' && estado?.situacao === 'desconectada' && !(estado.mensagens > 0)) tela = 'aviso';
    desenhar();
  }
  const situacao = () => (estado?.disponivel ? estado.situacao : null);

  return { elemento: raiz, atualizar, entrar, situacao };
}
