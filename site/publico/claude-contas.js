// A seção "Contas do Claude" de Ajustes, Modelos (só o dono, só com o módulo contasClaude ligado): cada conta com o login,
// o uso de 5 h e 7 dias, e os botões Entrar de novo, Renomear e Remover. Adicionar abre o login da conta nova:
// o painel mostra o link e o dono entra na conta certa no navegador. No PC dele o login termina sozinho e a linha
// segue; na VPS ele cola o código que o Claude mostrar.
import { tx } from './idioma.mjs';
import { nomeDoLogin, textoDoLimite } from './claude-code.mjs';
import { esperarLoginDoClaude } from './claude-login-espera.mjs';
import { usado } from './limites-formato.mjs';

const el = (tag, classe, texto) => { const e = document.createElement(tag); if (classe) e.className = classe; if (texto != null) e.textContent = texto; return e; };
const botao = (texto, classe) => { const b = el('button', classe, texto); b.type = 'button'; return b; };
const ESTADOS = { logado: tx('logada'), expirou: tx('login expirou'), ausente: tx('não instalado') };

// O que a linha da conta mostra, sem DOM (o teste confere o texto).
export function resumoDaConta(conta, { padrao, agora = Date.now() } = {}) {
  const chave = Object.hasOwn(ESTADOS, conta?.estado) ? conta.estado : 'expirou';
  const l = conta?.limites ?? {};
  return {
    estado: chave === 'expirou' && conta?.nunca ? tx('ainda não entrou') : ESTADOS[chave], logada: chave === 'logado', padrao: conta?.nome === padrao,
    // Na ficha da conta o limite vem por extenso ("Limite de 5 horas: 34%"); o seletor da conversa usa o curto, "5 horas: 34%" (claude-code.mjs).
    uso: [textoDoLimite({ janela: l.janelas?.cincoHoras, lidoEm: l.lidoEm }, { rotulo: tx('Limite de 5 horas:'), agora }),
      textoDoLimite({ janela: l.janelas?.seteDias, lidoEm: l.lidoEm }, { rotulo: tx('Limite da semana:'), agora })],
  };
}

// `dados`: { padrao, contas: [{ nome, estado, limites }] }; `pedir(rota, corpo)`; `antes`: nó antes do qual a seção entra;
// `avisar(texto)`: o aviso (toast) de quando deu certo. A linha `cc-msg` fica para o erro.
export function montarContas({ dados, pedir, antes, avisar = () => {} }) {
  let { padrao, contas } = dados;
  const secao = el('section', 'grupo'); secao.id = 'contas-claude'; secao.setAttribute('aria-labelledby', 'contas-claude-titulo');
  const h = el('h2', null, tx('Contas do Claude')); h.id = 'contas-claude-titulo';
  const lista = el('ul', 'cc-contas');
  const adicionar = botao(tx('+ Adicionar conta')); adicionar.id = 'cc-adicionar';
  const nova = el('form', 'cc-nova'); nova.hidden = true;
  const msg = el('p', 'msg'); msg.id = 'cc-msg'; msg.setAttribute('role', 'status');
  secao.append(h, el('p', 'estado', tx('Cada conta é um login do Claude. A conversa, a skill e o projeto escolhem qual usar.')), lista, adicionar, nova, msg);
  const dizer = (texto, erro) => { msg.textContent = texto; msg.classList.toggle('erro', !!erro); };
  const acao = async (fn) => { dizer(''); try { await fn(); } catch (e) { dizer(e.message, true); } };

  // Depois do link: entrar no navegador. Se o login terminar sozinho (no PC do dono), a linha segue sem código; se o
  // Claude mostrar um código (na VPS), ele cola aqui. Fica dentro da linha da conta.
  let vezDoLogin = 0;
  function painelDoLogin(li, nome, url) {
    li.querySelector('.cc-login')?.remove();
    const vez = ++vezDoLogin;
    const caixa = el('form', 'cc-login');
    const link = el('a', null, tx('Abra o login do Claude')); link.href = url; link.target = '_blank'; link.rel = 'noopener noreferrer';
    const passo1 = el('p', 'estado'); passo1.append('1. ', link, tx` e entre na conta que vai ser a "${nome}". Se entrar direto, é só esperar: esta linha segue sozinha.`);
    const rotulo = el('label', null, tx('2. Se o navegador mostrar um código, cole aqui')); rotulo.htmlFor = `cc-codigo-${nome}`;
    const campo = el('input'); campo.id = `cc-codigo-${nome}`; campo.autocomplete = 'off'; campo.spellcheck = false; campo.required = true;
    const ok = el('button', 'primary-button', tx('Confirmar')); ok.type = 'submit';
    caixa.append(passo1, rotulo, campo, ok);
    const logou = (estado) => {
      vezDoLogin++;
      contas = contas.map((c) => (c.nome === nome ? { ...c, estado } : c));
      pintar(); avisar(tx`Conta ${nome} logada.`);
    };
    caixa.addEventListener('submit', (e) => { e.preventDefault(); ok.disabled = true; acao(async () => {
      const r = await pedir('/api/claude-contas/codigo', { nome, codigo: campo.value });
      logou(r.estado?.estado);
    }).finally(() => { ok.disabled = false; }); });
    li.append(caixa);
    link.focus();
    // A caixa saiu da tela (outra conta, Renomear, repintura) ou outro login começou: a espera para.
    esperarLoginDoClaude({ pedir, nome, vivo: () => vez === vezDoLogin && caixa.isConnected }).then((estado) => {
      if (!estado || vez !== vezDoLogin || !caixa.isConnected) return;
      if (estado.estado === 'logado') logou('logado');
      else { vezDoLogin++; dizer(tx('O login do Claude não terminou. Clique em Entrar de novo.'), true); }
    });
  }

  const entrar = (li, nome) => acao(async () => {
    let r;
    try { r = await pedir('/api/claude-contas/adicionar', { nome }); }
    catch (e) {
      // A conta nova entra no registro antes do link: se o link falhou, ela aparece mesmo assim, sem login.
      if (!contas.some((c) => c.nome === nome) && /não mostrou o link|demorou para mostrar/.test(e.message)) { contas = [...contas, { nome, estado: 'expirou', nunca: true, limites: null }]; pintar(); }
      throw e;
    }
    if (!contas.some((c) => c.nome === nome)) { contas = [...contas, { nome, estado: 'expirou', nunca: true, limites: null }]; pintar(); li = lista.querySelector(`[data-conta="${nome}"]`); }
    painelDoLogin(li, nome, r.url);
  });

  function renomear(li, nome) {
    li.querySelector('.cc-login')?.remove();
    const caixa = el('form', 'cc-login');
    const rotulo = el('label', null, tx('Novo nome')); rotulo.htmlFor = `cc-nome-${nome}`;
    const campo = el('input'); campo.id = `cc-nome-${nome}`; campo.value = nome; campo.maxLength = 31; campo.autocomplete = 'off';
    const ok = el('button', 'primary-button', tx('Renomear')); ok.type = 'submit';
    caixa.append(rotulo, campo, ok, el('p', 'dica', tx('Minúsculas, números e hífen.')));
    caixa.addEventListener('submit', (e) => { e.preventDefault(); acao(async () => {
      const para = campo.value.trim();
      const r = await pedir('/api/claude-contas/renomear', { de: nome, para });
      if (padrao === nome) padrao = para;
      contas = r.contas; pintar(); avisar(tx`Conta ${nome} agora é ${para}.`);
    }); });
    li.append(caixa); campo.select();
  }

  // Remover pede o segundo clique: o botão vira "Remover mesmo?" por alguns segundos.
  function remover(b, nome) {
    if (b.dataset.confirmar !== 'sim') {
      b.dataset.confirmar = 'sim'; b.textContent = tx('Remover mesmo?');
      setTimeout(() => { if (b.isConnected) { b.dataset.confirmar = ''; b.textContent = tx('Remover'); } }, 4000);
      return;
    }
    acao(async () => {
      const r = await pedir('/api/claude-contas/remover', { nome });
      if (padrao === nome) padrao = 'pessoal';
      contas = r.contas; pintar(); avisar(tx`Conta ${nome} removida. O histórico das conversas fica.`);
    });
  }

  const atualizar = (b, nome) => { b.disabled = true; acao(async () => {
    const r = await pedir('/api/claude-contas/limites', { conta: nome });
    contas = contas.map((c) => (c.nome === nome ? { ...c, limites: r.janelas ? { janelas: r.janelas, lidoEm: Date.now() } : c.limites } : c));
    pintar();
  }).finally(() => { b.disabled = false; }); };

  function pintar() {
    lista.replaceChildren(...contas.map((c) => {
      const r = resumoDaConta(c, { padrao });
      const li = el('li', 'cc-conta'); li.dataset.conta = c.nome;
      const topo = el('div', 'cc-topo');
      const nome = el('b', 'cc-nome', nomeDoLogin(c.nome));
      const estado = el('span', `cc-estado${r.logada ? ' ok' : ''}`, `● ${r.estado}`);
      topo.append(nome, estado);
      if (r.padrao) topo.append(el('span', 'cc-padrao', tx('padrão')));
      const botoes = el('div', 'cc-botoes');
      if (!r.logada) { const b = botao(c.nome === 'pessoal' || c.nunca ? tx('Entrar') : tx('Entrar de novo')); b.addEventListener('click', () => entrar(li, c.nome)); botoes.append(b); }
      if (c.nome !== 'pessoal') {
        const ren = botao(tx('Renomear')); ren.addEventListener('click', () => renomear(li, c.nome));
        const rem = botao(tx('Remover'), 'cc-remover'); rem.addEventListener('click', () => remover(rem, c.nome));
        botoes.append(ren, rem);
      }
      topo.append(botoes);
      const uso = el('div', 'cc-uso');
      // Cada janela com o texto de sempre e a barra: verde, âmbar a partir de 80% e vermelha no limite.
      r.uso.forEach((t, i) => {
        const medidor = el('div', 'cc-medidor'), barra = el('i', 'cc-barra'), b = el('b');
        const gasto = usado(c.limites?.janelas?.[i ? 'seteDias' : 'cincoHoras']?.uso);
        medidor.append(el('span', null, t));
        if (gasto !== null) { barra.classList.toggle('quase', gasto >= 80 && gasto < 100); barra.classList.toggle('cheio', gasto >= 100); b.style.setProperty('--p', `${gasto}%`); barra.append(b); medidor.append(barra); }
        uso.append(medidor);
      });
      if (r.logada) { const b = botao(tx('Atualizar'), 'cc-atualizar'); b.title = tx('Lê o uso agora (uma chamada mínima ao Claude)'); b.addEventListener('click', () => atualizar(b, c.nome)); uso.append(b); }
      li.append(topo, uso);
      return li;
    }));
  }

  // Conta nova: o nome e, ao confirmar, o login dela.
  const rotulo = el('label', null, tx('Nome da conta')); rotulo.htmlFor = 'cc-nova-nome';
  const campo = el('input'); campo.id = 'cc-nova-nome'; campo.maxLength = 31; campo.autocomplete = 'off'; campo.placeholder = 'trabalho';
  const criar = el('button', 'primary-button', tx('Criar e entrar')); criar.type = 'submit';
  nova.append(rotulo, campo, criar, el('p', 'dica', tx('Minúsculas, números e hífen. Depois você entra nela pelo navegador.')));
  adicionar.addEventListener('click', () => { nova.hidden = !nova.hidden; if (!nova.hidden) campo.focus(); });
  // Um pedido por vez: dois cliques abririam dois logins da mesma conta.
  nova.addEventListener('submit', (e) => { e.preventDefault(); if (criar.disabled) return; const nome = campo.value.trim(); criar.disabled = true; acao(async () => {
    await entrar(null, nome);
    if (contas.some((c) => c.nome === nome)) { nova.hidden = true; campo.value = ''; }
  }).finally(() => { criar.disabled = false; }); });

  pintar();
  antes.before(secao);
  return secao;
}
