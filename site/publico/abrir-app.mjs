// O "Abrir o app" no cartão "entrou na main" (chat-tarefas.mjs): o botão, o andamento, o app aberto e o que deu errado. O estado vem do
// servidor (`apps` em /api/esteira/conversa; /api/esteira/app enquanto abre) e sobrevive a recarregar a página. O app abre em outra aba, por
// um endereço de uso único que o servidor dá na hora (porta-dos-apps.mjs). Texto do app e da receita entra por textContent.
import { tx } from './idioma.mjs';

const PASSOS = [tx('Pegando o que o Dev fez'), tx('Instalando o que o app precisa'), tx('Ligando o app'), tx('Conferindo se ele abriu')];
const MOTIVOS = {
  memoria: tx('Falta memória livre neste computador. Feche alguns programas e tente de novo.'), semMemoria: tx('Ele pediu mais memória do que este computador tem livre.'),
  internet: tx('Faltou internet para baixar o que o app precisa.'), disco: tx('Falta espaço em disco neste computador.'), baixar: tx('Não consegui pegar o código do app. Confira a internet e tente de novo.'),
  preparo: tx('Não deu para instalar o que o app precisa.'), preparoTempo: tx('A instalação passou de 10 minutos e foi parada.'), parou: tx('Ele ligou e parou em seguida.'),
  naoRespondeu: tx('Ele ligou, mas não respondeu em 2 minutos.'), erro500: tx('Ele ligou, mas a primeira página dá erro.'), naRede: tx('Ele ligou, mas aceita conexão de outros computadores da rede.'), caiu: tx('Ele estava aberto e parou sozinho.'),
};
const FALTAS = { dominio: tx('Falta um endereço para abrir apps neste servidor.'), porta: tx('Outro programa está usando a porta dos apps neste computador. Reinicie o Revy Agents e tente de novo.') };
const RELER_ABRINDO = 1000, RELER_ABERTO = 5000, COPIADO_MS = 1600;

// ---------- o que dizer (funções puras) ----------

export const porQueNaoAbriu = (app) => (app.motivo === 'ferramenta' ? tx`Falta neste computador um programa que o app usa: ${app.detalhe}.` : MOTIVOS[app.motivo] ?? MOTIVOS.parou);
/** Quanto falta, em passos que não ficam pulando; sem medida da vez anterior, nada. */
export function quantoFalta(s) {
  if (!Number.isFinite(s) || s === null) return '';
  if (s <= 5) return tx('Quase lá');
  if (s <= 55) return tx`Falta cerca de ${Math.ceil(s / 5) * 5} segundos`;
  const m = Math.max(1, Math.round(s / 60)); return m === 1 ? tx('Falta cerca de 1 minuto') : tx`Falta cerca de ${m} minutos`;
}

const el = (tag, classe, ...filhos) => { const n = document.createElement(tag); if (classe) n.className = classe; n.append(...filhos.filter((f) => f != null && f !== '')); return n; };
const COPIAR = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 9h10v11H9zM15 9V4H5v11h4"/></svg>';

/**
 * `pedir(url, dados)`: o do chat. `mandar(texto, numero)`: manda ao Desenvolvedor, nesta conversa, uma mensagem ligada à tarefa. `rosto(id, tamanho)`:
 * o personagem do time. `reler()`: a conversa toda (abrir um app fecha o outro).
 */
export function criarAppsNoChat({ pedir, mandar, rosto, reler }) {
  const itens = new Map(); // número da tarefa -> { numero, no, app, pr, minha, aba, recusa, mexeu, ... }

  const botao = (x, texto, k, fazer, classe = '') => {
    const b = el('button', `ch-bt ${classe}`.trim(), texto); b.type = 'button'; b.dataset.k = k; b.disabled = x.mexendo === true; b.addEventListener('click', () => fazer(x)); return b;
  };
  const titulo = (texto) => el('b', 'ap-t', texto);

  function blocoIndo(x) {
    const falta = el('span', 'ap-falta'), barra = el('div', 'ap-barra', el('i')), t = titulo(tx('Abrindo o app')); t.id = `ap-t-${x.numero}`; falta.setAttribute('aria-hidden', 'true');
    barra.setAttribute('role', 'progressbar'); barra.setAttribute('aria-labelledby', t.id); barra.setAttribute('aria-valuemin', '0'); barra.setAttribute('aria-valuemax', '100');
    return el('div', 'ap-b indo', el('div', 'ap-topo', t, falta), barra, el('ol', 'ap-passos', ...PASSOS.map((p) => el('li', '', p))));
  }
  function andar(x) {
    const { passo = 0, progresso = 0, faltaS = null } = x.app, b = x.no.querySelector('.ap-b.indo'); if (!b) return;
    const pct = Math.round(progresso * 100), barra = b.querySelector('.ap-barra');
    // Nunca anda para trás: a estimativa pode crescer quando um passo demora mais que da outra vez.
    x.pct = Math.max(x.pct ?? 0, pct); barra.firstChild.style.width = `${x.pct}%`; barra.setAttribute('aria-valuenow', String(x.pct));
    b.querySelector('.ap-falta').textContent = quantoFalta(faltaS);
    [...b.querySelectorAll('li')].forEach((li, i) => { li.className = i < passo ? 'feito' : i === passo ? 'agora' : 'depois'; if (i === passo) li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current'); });
  }
  function copia(nome, valor) {
    const rot = el('span', '', nome), b = el('button', 'ap-copia', rot, el('b', '', valor)); b.type = 'button'; b.insertAdjacentHTML('beforeend', COPIAR); b.setAttribute('aria-label', tx`Copiar ${nome}: ${valor}`);
    b.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(valor); rot.textContent = tx('Copiado'); } catch { rot.textContent = tx('Não copiou'); }
      setTimeout(() => { rot.textContent = nome; }, COPIADO_MS);
    });
    return b;
  }
  const blocoAberto = (x) => el('div', 'ap-b aberto', titulo(tx('O app está aberto')),
    x.app.acesso?.length ? el('div', 'ap-acessos', ...x.app.acesso.map((a) => el('div', 'ap-acesso', copia(tx('Usuário'), a.usuario), a.senha ? copia(tx('Senha'), a.senha) : null))) : null);
  function blocoErro(x) {
    const p = el('p', '', x.recusa?.texto ?? porQueNaoAbriu(x.app));
    if (x.recusa?.guia) { const a = el('a', '', tx('Como configurar')); a.href = x.recusa.guia; a.target = '_blank'; a.rel = 'noopener noreferrer'; p.append(' ', a); }
    return el('div', 'ap-b erro', rosto('dev', 76), el('div', '', titulo(!x.recusa && x.app.motivo === 'caiu' ? tx('O app parou') : tx('O app não abriu')), p));
  }
  const blocoPedido = (texto) => el('div', 'ap-b pedido', rosto('dev', 64), el('p', '', texto));

  function partes(x) {
    const { app } = x, abrir = (texto, classe) => botao(x, texto, 'app-abrir', ligar, classe);
    if (app.estado === 'abrindo') return [blocoIndo(x), botao(x, tx('Cancelar'), 'app-parar', parar)];
    if (app.estado === 'aberto') return [blocoAberto(x), botao(x, x.aba ? tx('Abrir de novo') : tx('Abrir o app'), 'app-entrar', (y) => entrar(y, { clique: true }), 'cheio'), botao(x, tx('Parar'), 'app-parar', parar)];
    if (x.recusa) return [blocoErro(x), app.estado === 'descobrir' ? null : abrir(tx('Tentar de novo'))];
    if (app.estado === 'descobrir') return app.pedido ? [blocoPedido(tx('Pedido mandado. O Desenvolvedor vai descobrir como abrir e avisa aqui.'))] : [null, botao(x, tx('Pedir para o Desenvolvedor descobrir como abrir'), 'app-pedir', pedirConserto)];
    if (app.estado === 'erro') {
      if (app.pedido) return [blocoPedido(tx('Pedido mandado. O Desenvolvedor está arrumando e avisa aqui quando der para abrir.')), abrir(tx('Tentar de novo'))];
      return [blocoErro(x), app.arrumar ? botao(x, tx('Pedir para o Desenvolvedor arrumar'), 'app-pedir', pedirConserto, 'cheio') : null, abrir(tx('Tentar de novo'), app.arrumar ? '' : 'cheio')];
    }
    return [null, abrir(tx('Abrir o app'), 'cheio')];
  }
  // Só refaz o que mudou de verdade: o andamento muda a cada segundo sem trocar nenhum elemento, nem o foco.
  function pintar(x) {
    const { passo, progresso, faltaS, ...fixo } = x.app, assBloco = JSON.stringify([fixo, x.recusa]), ass = JSON.stringify([assBloco, x.aba, x.mexendo, x.pr]);
    if (ass !== x.ass) {
      const focado = x.no.contains(document.activeElement), [bloco, ...botoes] = partes(x), pr = x.pr ? el('a', '', tx('Abrir a PR')) : null;
      if (pr) { pr.href = x.pr; pr.target = '_blank'; pr.rel = 'noopener noreferrer'; }
      // O bloco é lido em voz alta quando muda: só entra outro quando o que ele diz mudou.
      if (assBloco !== x.assBloco) x.viva.replaceChildren(...(bloco ? [bloco] : []));
      x.ass = ass; x.assBloco = assBloco; x.no.dataset.estado = x.app.estado; x.acoes.replaceChildren(...[...botoes, pr].filter(Boolean));
      if (focado) (x.acoes.querySelector('button:not(:disabled)') ?? x.acoes.querySelector('a') ?? x.no).focus({ preventScroll: true });
    }
    if (x.app.estado === 'abrindo') andar(x); else x.pct = 0;
  }

  /** O servidor disse como está. `desde`: quando a leitura saiu; a de antes de um clique não vale mais. */
  function aplicar(x, app, desde = performance.now()) {
    if (x.mexendo || desde < x.mexeu) return;
    const antes = x.app.estado; x.app = app;
    if (app.estado !== 'aberto') x.aba = false;
    if (app.estado === 'abrindo') x.recusa = null;
    const ficouPronto = x.minha && antes === 'abrindo' && app.estado === 'aberto'; if (app.estado !== 'abrindo') x.minha = false;
    pintar(x);
    if (ficouPronto) entrar(x);
  }
  // Um pedido por vez em cada cartão: os botões esperam a resposta.
  async function mexer(x, rota) {
    x.mexendo = true; x.recusa = null; pintar(x);
    try {
      const r = await pedir(`/api/esteira/app/${rota}`, { numero: x.numero });
      if (r.falta) x.recusa = { texto: FALTAS[r.falta] ?? FALTAS.porta, guia: r.guia ?? null };
      return r;
    } catch (e) { x.recusa = { texto: e?.message || tx('Não foi possível concluir.') }; return null; } finally { x.mexendo = false; x.mexeu = performance.now(); }
  }
  async function ligar(x) {
    x.minha = true; const r = await mexer(x, 'abrir'); if (r?.app) aplicar(x, r.app); else pintar(x);
    if (!r || r.falta) x.minha = false; else reler();
  }
  async function parar(x) { x.minha = false; const r = await mexer(x, 'parar'); if (r?.app) aplicar(x, r.app); else pintar(x); }
  async function pedirConserto(x) {
    const descobrir = x.app.estado === 'descobrir', r = await mexer(x, 'pedir'); if (!r?.app) return pintar(x);
    aplicar(x, r.app); mandar(descobrir ? tx('Descobre como abrir este app e faz o botão Abrir o app funcionar.') : tx('O app não abriu. Arruma para ele abrir pelo botão Abrir o app.'), x.numero);
  }
  /**
   * Leva a pessoa ao app, em outra aba. No clique a aba nasce já, vazia, e recebe o endereço quando ele chega: alguns navegadores só deixam abrir
   * na hora do toque. Sozinho (acabou de abrir), o navegador pode barrar: aí o botão fica no cartão. O app nunca alcança esta página (`opener`).
   */
  async function entrar(x, { clique = false } = {}) {
    const doApp = Boolean(window.revyApp), aba = clique && !doApp ? window.open('about:blank', '_blank') : null; if (aba) aba.opener = null;
    const r = await mexer(x, 'entrar');
    if (!r?.url) { aba?.close(); if (r?.app) x.app = r.app; else reler(); return pintar(x); }
    if (aba) { aba.location.replace(r.url); x.aba = true; } else {
      // O app de computador manda o endereço ao navegador da pessoa e responde null: abriu mesmo assim.
      const nova = window.open(r.url, '_blank'); if (nova) nova.opener = null; x.aba = Boolean(nova) || doApp;
    }
    x.app = r.app; pintar(x);
  }

  return {
    /** O pedaço do cartão desta tarefa, o mesmo elemento a cada chamada; null se ela não tem app para abrir. */
    para(numero, pr = null) {
      const x = itens.get(numero); if (!x) return null;
      x.pr = pr; pintar(x); return x.no;
    },
    tem: (numero) => itens.has(numero),
    /** O que a leitura da conversa trouxe. */
    receber(apps = [], desde = performance.now()) {
      const vivos = new Set(apps.map((a) => a.numero));
      for (const n of itens.keys()) if (!vivos.has(n)) itens.delete(n);
      for (const app of apps) {
        const ja = itens.get(app.numero);
        if (ja) { aplicar(ja, app, desde); continue; }
        const viva = el('div', 'ap-viva'), acoes = el('div', 'ap-acoes'), no = el('div', 'ap', viva, acoes); viva.setAttribute('aria-live', 'polite'); no.tabIndex = -1;
        itens.set(app.numero, { numero: app.numero, no, viva, acoes, app, pr: null, minha: false, aba: false, recusa: null, mexeu: 0, mexendo: false, lidoEm: 0, ass: '', assBloco: '' });
      }
    },
    /** A cada segundo, com a página à vista: relê os que estão abrindo ou abertos. */
    tique() {
      for (const x of itens.values()) {
        const cada = { abrindo: RELER_ABRINDO, aberto: RELER_ABERTO }[x.app.estado], desde = performance.now();
        if (!cada || x.mexendo || x.lendo || desde - x.lidoEm < cada - 50) continue;
        x.lendo = true; x.lidoEm = desde;
        pedir(`/api/esteira/app?numero=${x.numero}`).then((r) => { if (r.app && itens.get(x.numero) === x) aplicar(x, r.app, desde); }).catch(() => {}).finally(() => { x.lendo = false; });
      }
    },
    /** A pessoa saiu da página enquanto o app abria: ao voltar ela encontra o botão, e nenhuma aba salta na frente dela. */
    saiu() { for (const x of itens.values()) x.minha = false; },
    limpar() { itens.clear(); },
  };
}
