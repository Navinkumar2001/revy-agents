import { tx } from './idioma.mjs';
import { diferenca } from '/diff.mjs';
import { ROTULOS, tipoDe, destino, filtrarPorSkill, podeAprovar, quando, textoAprovada, linhasDoCaso, fatoSubstituido, blocosDoDiff, contagemDoDiff, resumoDaProposta, dataCurta } from '../fila-modelo.mjs';
import { semJson } from './resposta.mjs';
import { partesDoParecer } from './parecer.mjs';

function el(tag, texto, classe) {
  const n = document.createElement(tag);
  if (texto !== undefined) n.textContent = texto;
  if (classe) n.className = classe;
  return n;
}
const SINAL = { adicionada: '+', removida: '−', igual: '' };
const linhaDiff = l => { const d = el('div', undefined, 'dl ' + l.tipo); d.append(el('span', SINAL[l.tipo], 'dl-sinal'), el('span', l.texto || ' ', 'dl-texto')); return d; };
// Diff em blocos: mudanças com pouco contexto, trechos iguais resumidos e sequências longas recolhidas.
function blocosDiff(antes, depois) {
  const linhas = diferenca(antes, depois), { adicionadas, removidas } = contagemDoDiff(linhas);
  const caixa = el('div', undefined, 'fila-diff'); caixa.setAttribute('role', 'group'); caixa.setAttribute('aria-label', tx('Alterações propostas'));
  const resumo = el('p', undefined, 'fila-diff-resumo');
  resumo.append(el('span', '+' + adicionadas, 'mais'), el('span', '−' + removidas, 'menos'), tx(' linhas'));
  caixa.append(resumo);
  if (!adicionadas && !removidas) { caixa.append(el('p', tx('Sem diferença em relação ao arquivo atual.'), 'fila-vazio')); return caixa; }
  for (const b of blocosDoDiff(linhas)) {
    if (b.tipo === 'linha') caixa.append(linhaDiff(b.linha));
    else if (b.tipo === 'pulo') caixa.append(el('div', tx('mais ') + b.n + (b.n === 1 ? tx(' linha igual') : tx(' linhas iguais')), 'dl-pulo'));
    else {
      const d = el('details', undefined, 'dl-dobra ' + b.rotulo);
      d.append(el('summary', tx('mais ') + b.linhas.length + (b.rotulo === 'removida' ? (b.linhas.length === 1 ? tx(' linha removida') : tx(' linhas removidas')) : (b.linhas.length === 1 ? tx(' linha adicionada') : tx(' linhas adicionadas')))));
      for (const l of b.linhas) d.append(linhaDiff(l));
      caixa.append(d);
    }
  }
  return caixa;
}
function recolhivel(titulo, conteudo, aberto) {
  const d = el('details', undefined, 'fila-mais'); d.open = Boolean(aberto);
  d.append(el('summary', titulo), conteudo); return d;
}
const fato = (rotulo, valor) => { const d = el('div', undefined, 'fila-fato'); d.append(el('dt', rotulo), el('dd', valor)); return d; };
function caso(c) {
  const d = el('div', undefined, 'fila-caso'), [nome, pedido, espera] = linhasDoCaso(c).map(l => l.replace(/^[^:]+: /, ''));
  d.append(el('strong', nome), el('span', pedido, 'fila-caso-pedido'), el('span', tx('Espera: ') + espera, 'fila-caso-espera')); return d;
}
// Bloco "O que pode dar errado" (até 5 itens) para quem aprova.
function riscos(p) {
  if (!Array.isArray(p.riscos) || !p.riscos.length) return null;
  const b = el('div', undefined, 'fila-riscos'), ul = el('ul');
  for (const r of p.riscos.slice(0, 5)) ul.append(el('li', r));
  b.append(el('strong', tx('O que pode dar errado')), ul); return b;
}
// Itens "rótulo: valor" em negrito e bullet: é o que substitui a linha crua no cartão e no pop-up.
function listaDeItens(itens) {
  const ul = el('ul', undefined, 'fila-itens');
  for (const { rotulo, valor } of itens) { const li = el('li'); li.append(el('b', rotulo + ': '), valor); ul.append(li); }
  return ul;
}
function linkDaFonte(link) {
  const a = el('a', link.texto, 'fila-fonte'); a.href = link.url; a.target = '_blank'; a.rel = 'noopener noreferrer';
  return a;
}
function resumoLinha(p) {
  const r = resumoDaProposta(p), c = el('div', undefined, 'fila-corpo');
  c.append(el('p', r.titulo, 'fila-titulo'));
  if (r.itens.length) c.append(listaDeItens(r.itens));
  if (r.link) c.append(linkDaFonte(r.link));
  return c;
}
// Pop-up da proposta de fato: a frase em destaque, os campos, os avisos completos e a linha crua só sob pedido.
function detalheLinha(p) {
  const r = resumoDaProposta(p), c = el('div', undefined, 'fila-corpo');
  const itens = r.itens.filter(i => i.rotulo !== 'Substitui' && i.rotulo !== 'Atenção');
  if (r.fato) itens.push({ rotulo: tx('Anotado em'), valor: dataCurta(r.fato.data) });
  c.append(el('p', r.titulo, 'fila-det-titulo'), listaDeItens(itens));
  if (r.link) c.append(linkDaFonte(r.link));
  const avisos = corpo(p, true);
  avisos.querySelector('.fila-linha')?.remove();
  c.append(...avisos.childNodes, recolhivel(tx('Ver como fica gravado'), el('pre', p.linha)));
  return c;
}
// `multi`: fila compartilhada ligada. Só ela troca o horário cru da rotina pelo texto do servidor e o "ninguém" por "só quem pediu".
function corpo(p, multi) {
  const c = el('div', undefined, 'fila-corpo'), tipo = tipoDe(p);
  if (tipo === 'linha') {
    c.append(el('pre', p.linha, 'fila-linha'));
    if (p.substitui) {
      const velho = fatoSubstituido(p.substitui), aviso = el('div', undefined, 'fila-aviso');
      aviso.append(el('strong', tx('Substitui:')), el('p', velho ? velho.texto + (velho.ate ? tx` (até ${velho.ate})` : '') : p.substitui));
      c.append(aviso);
    }
    if (p.caso) {
      const aviso = el('div', undefined, 'fila-aviso');
      aviso.append(el('strong', tx('Caso de regressão que vai para casos.json:')), el('pre', linhasDoCaso(p.caso).join('\n')));
      c.append(aviso);
    }
    if (p.existentes?.length) {
      const aviso = el('div', undefined, 'fila-aviso'); aviso.append(el('strong', tx('Já existe algo parecido:')));
      for (const e of p.existentes) aviso.append(el('p', e));
      c.append(aviso);
    }
  } else if (tipo === 'skill') {
    const fatos = el('dl', undefined, 'fila-fatos');
    fatos.append(fato(tx('Quando usar'), p.quando || '—'));
    if (p.recomendacao || p.parecer) {
      const par = el('dd'), { rotulo, itens, resto } = partesDoParecer(p.parecer);
      par.append(el('span', tx(p.recomendacao ?? 'sem parecer'), 'fila-parecer ' + (/^aprov/i.test(p.recomendacao ?? '') ? 'bom' : 'ruim')));
      if (rotulo) par.append(el('span', rotulo, 'fila-parecer-rotulo'));
      if (itens.length) { const ol = el('ul', undefined, 'fila-parecer-itens'); for (const t of itens) ol.append(el('li', t)); par.append(ol); }
      if (resto) par.append(itens.length ? el('p', resto, 'fila-parecer-resto') : ' ' + resto);
      const f = el('div', undefined, 'fila-fato'); f.append(el('dt', tx('Parecer')), par); fatos.append(f);
    }
    c.append(fatos);
    if (Array.isArray(p.casos) && p.casos.length) {
      const lista = el('div', undefined, 'fila-casos'); for (const x of p.casos) lista.append(caso(x));
      c.append(recolhivel(tx("Casos de teste (") + p.casos.length + ")", lista));
    } else c.append(el('p', tx('Proposta antiga, sem casos de teste.'), 'fila-aviso'));
    c.append(recolhivel(tx('Ver o SKILL.md'), el('pre', p.conteudo)));
  } else if (tipo === 'arquivo') {
    const fatos = el('dl', undefined, 'fila-fatos');
    fatos.append(fato(tx('De'), 'arquivos/' + p.origem), fato(tx('Para'), p.caminho), fato(tx('Tamanho'), Math.max(1, Math.round((p.bytes ?? 0) / 1024)) + ' KB')); c.append(fatos);
  } else if (tipo === 'script') {
    // Quem aprova precisa ler o código: nível 3 roda direto na máquina.
    const fatos = el('dl', undefined, 'fila-fatos');
    fatos.append(fato(tx('Script'), p.skill + '/' + p.acao), fato(tx('Nível'), p.nivel === 3 ? tx('3 · roda na máquina') : String(p.nivel)));
    if (p.tools?.length) fatos.append(fato(tx('Tools'), p.tools.join(', ')));
    if (p.resumo) fatos.append(fato(tx('O que faz'), p.resumo));
    if (p.nivel === 3) {
      fatos.append(fato(tx('Chaves do .env'), p.chaves?.length ? p.chaves.join(', ') : tx('nenhuma')), fato(tx('Grava em'), p.grava?.length ? p.grava.join(', ') : tx('nada fora da saída')));
      fatos.append(fato(tx('Aprovações'), p.aprovacoes?.length ? p.aprovacoes.map(a => '@' + a.por + ' (' + a.papel + ')').join(', ') + tx(' · falta ') + (p.aguardando ?? tx('dono e desenvolvedor')) : tx('precisa de um dono e de um desenvolvedor')));
    }
    if (p.recomendacao || p.parecer) fatos.append(fato(tx('Revisão'), tx(p.recomendacao ?? 'sem parecer') + (p.parecer ? ' · ' + p.parecer : '')));
    c.append(fatos);
    if (riscos(p)) c.append(riscos(p));
    if (p.avisos?.length) c.append(el('p', tx('Avisos: ') + p.avisos.map(a => tx(a)).join('; '), 'fila-aviso'));
    c.append(recolhivel(tx('Ver o código'), el('pre', p.codigo ?? '')), recolhivel(tx('Ver os casos de teste'), el('pre', JSON.stringify(p.casos ?? [], null, 2))));
  } else if (tipo === 'arquivar') {
    const fatos = el('dl', undefined, 'fila-fatos');
    fatos.append(fato(tx('Arquivo'), p.caminho), fato(tx('Sem mudança desde'), p.mudouEm ?? '—'), fato(tx('Última leitura do agente'), p.lidoEm ?? tx('nunca')), fato(tx('Vai para'), p.destino));
    c.append(fatos, el('p', tx('Aprovar só move o arquivo. Ele continua no git e pode voltar.'), 'fila-vazio'));
  } else if (tipo === 'cron') {
    const fatos = el('dl', undefined, 'fila-fatos');
    if (p.nome) fatos.append(fato(tx('Nome'), p.nome));
    // Rotina de um agente específico (a da Revy não manda o campo).
    if (p.agenteNome) fatos.append(fato(tx('Agente'), p.agenteNome));
    // `quandoTexto` vem do servidor ("Todo dia, às 09:25"); o cron cru só se faltar, ou na dica do horário personalizado.
    // Rotina por evento: o servidor manda Dispara, Quem faz, Entrega e Pode no lugar do horário (que ela não tem).
    const quando = Array.isArray(p.evento) ? p.evento.map(([rotulo, texto]) => fato(rotulo, texto)) : [fato(tx('Horário'), p.quandoTexto || p.horario)];
    if (p.personalizado && !p.evento) quando[0].querySelector('dd').title = p.horario;
    fatos.append(...quando, fato(tx('Pedido'), p.pedido), fato(tx('Envia para'), (p.enviaPara || []).join(', ') || (multi ? tx('só quem pediu') : tx('ninguém')))); c.append(fatos);
    // O que a rotina pode fazer sem perguntar: aprovar a rotina aprova estas ações.
    // Claude Code não usa a lista de ações (o que ele pode está na linha Pode): "só lê e responde" seria falso.
    const claudeCode = p.executorTipo === 'claude-code';
    if (!claudeCode) c.append(el('p', p.acoes?.length ? tx('Ações com efeito aprovadas junto: ') + p.acoes.join(', ') : tx('Sem ação com efeito: só lê e responde.'), p.acoes?.length ? 'fila-aviso' : 'fila-vazio'));
    if (riscos(p)) c.append(riscos(p));
  } else {
    if (p.motivo) c.append(el('p', p.motivo.replace(/^limpeza: /, tx('Limpeza da semana: ')), 'fila-vazio'));
    if (p.mudou) c.append(el('p', tx('O arquivo mudou depois desta proposta. Não dá para aprovar; recuse e peça de novo ao agente.'), 'fila-aviso'));
    const diff = blocosDiff(p.atual ?? '', p.conteudo), n = contagemDoDiff(diferenca(p.atual ?? '', p.conteudo));
    c.append(recolhivel(tx('Ver o que muda (+') + n.adicionadas + ' −' + n.removidas + ')', diff, true));
  }
  return c;
}

// criarFila({ container, skill?, csrf: () => token, aoResolver?, aoExpirar?, aoMudar?, aoLer?, sino? }) -> { atualizar, abrirProposta }
// `sino` ({ modelo, montar, oculto? }, de notificacoes.js): cada proposta vira um item do sino, com o conteúdo inteiro recolhido; a linha
// de estado só aparece quando tem o que dizer (aprovada, já resolvida, erro).
// `aoMudar(n)` avisa quantas propostas pendentes há, para a pílula da Conversa.
// `aoLer({ pendentes, multipessoa })` entrega a resposta de cada leitura.
// `multipessoa` (vindo de /api/fila) liga o cartão legível e o pop-up; ausente, a fila é a de uma pessoa e nada disso existe.
export function criarFila({ container, skill, csrf, aoResolver, aoExpirar, aoMudar, aoLer, sino }) {
  const estado = el('p', tx('Lendo propostas…'), 'fila-status'), lista = el(sino ? 'ul' : 'div', undefined, sino ? 'fila-lista notif-itens' : 'fila-lista');
  if (sino) estado.hidden = true;
  estado.setAttribute('role', 'status');
  container.replaceChildren(estado, lista);
  let ocupado = false, aviso = '', ultima, itens = [], dialogo, multi = false;
  // `resolvida`: a chave da lista no momento em que "já foi resolvida" apareceu (null = não aparece). Sai quando a lista muda ou alguém decide.
  let resolvida = null;
  async function pedir(url, dados) {
    const resposta = await fetch(url, dados ? {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Painel-CSRF': csrf() }, body: JSON.stringify(dados),
    } : { cache: 'no-store' });
    let corpoJson;
    try { corpoJson = await resposta.json(); } catch { throw new Error(semJson(resposta.status)); }
    if (!resposta.ok) {
      const erro = new Error(corpoJson.erro || tx('Não foi possível concluir. Tente novamente.')); erro.status = resposta.status;
      if (resposta.status === 401) aoExpirar?.(erro.message);
      throw erro;
    }
    return corpoJson;
  }
  async function resolver(p, acao, botoes, retorno) {
    resolvida = null; ocupado = true; for (const b of botoes) b.disabled = true; retorno.textContent = acao === 'aprovar' ? tx('Aprovando…') : tx('Recusando…');
    try {
      const r = await pedir(`/api/fila/${acao}`, { id: p.id });
      ocupado = false;
      aviso = acao === 'aprovar' ? textoAprovada(r.commit) : tx('Proposta recusada.');
      await atualizar(); await aoResolver?.({ acao, proposta: p, resposta: r });
      return true;
    } catch (e) {
      ocupado = false; retorno.textContent = e.message; retorno.className = 'fila-retorno problem';
      for (const b of botoes) b.disabled = acao === 'aprovar' && b.dataset.acao === 'aprovar' && !podeAprovar(p);
      if (e.status === 404 || e.status === 409) atualizar();
      return false;
    }
  }
  // Pop-up de leitura: um <dialog> nativo prende o foco, fecha com Esc e devolve o foco a quem abriu.
  function fecharDetalhe() { dialogo?.close(); }
  function mostrarDetalhe(p) {
    resolvida = null;
    if (!dialogo) {
      dialogo = el('dialog', undefined, 'fila-det');
      dialogo.setAttribute('aria-labelledby', 'fila-det-rotulo');
      dialogo.addEventListener('click', e => { if (e.target === dialogo) fecharDetalhe(); });
      document.body.append(dialogo);
    }
    const i = itens.findIndex(x => x.id === p.id), topo = el('header');
    const rotulo = el('h2', resumoDaProposta(p).rotulo, 'fila-det-rotulo'); rotulo.id = 'fila-det-rotulo';
    const x = el('button', '×', 'fila-det-x'); x.type = 'button'; x.setAttribute('aria-label', tx('Fechar')); x.addEventListener('click', fecharDetalhe);
    topo.append(rotulo, el('span', `@${p.pessoa}${quando(p.criadaEm) ? ' · ' + quando(p.criadaEm) : ''}`, 'fila-det-meta'), x);
    const miolo = el('div', undefined, 'fila-det-miolo');
    miolo.append(tipoDe(p) === 'linha' ? detalheLinha(p) : corpo(p, true));
    const aprovar = el('button', tx('Aprovar')), recusar = el('button', tx('Recusar')), retorno = el('p', undefined, 'fila-retorno');
    const ant = el('button', tx('Anterior')), prox = el('button', tx('Próxima')), pos = el('span', tx`${i + 1} de ${itens.length}`, 'fila-det-pos');
    aprovar.dataset.acao = 'aprovar'; recusar.dataset.acao = 'recusar'; aprovar.disabled = !podeAprovar(p);
    for (const b of [aprovar, recusar, ant, prox]) b.type = 'button';
    ant.disabled = i <= 0; prox.disabled = i >= itens.length - 1;
    ant.addEventListener('click', () => mostrarDetalhe(itens[i - 1])); prox.addEventListener('click', () => mostrarDetalhe(itens[i + 1]));
    // Decidiu: segue para a próxima da fila, ou fecha quando acabou.
    const decidir = async acao => {
      if (!await resolver(p, acao, [aprovar, recusar], retorno)) return;
      if (itens.length) mostrarDetalhe(itens[Math.min(i, itens.length - 1)]); else fecharDetalhe();
    };
    aprovar.addEventListener('click', () => decidir('aprovar')); recusar.addEventListener('click', () => decidir('recusar'));
    const nav = el('div', undefined, 'fila-det-nav'); nav.append(ant, pos, prox);
    const acoes = el('div', undefined, 'fila-det-acoes'); acoes.append(recusar, aprovar);
    const rodape = el('footer'); rodape.append(nav, acoes, retorno);
    dialogo.replaceChildren(topo, miolo, rodape);
    if (!dialogo.open) dialogo.showModal();
    miolo.scrollTop = 0; x.focus();
  }
  // Abre o pop-up de uma proposta. Se outro dono já a resolveu, diz isso no lugar do contador e a gaveta segue como está.
  async function abrirProposta(id) {
    if (!multi) return;
    if (!itens.some(x => x.id === id)) await atualizar();
    const p = itens.find(x => x.id === id);
    if (p) mostrarDetalhe(p);
    else { resolvida = ultima ?? ''; estado.textContent = tx('Essa proposta já foi resolvida.'); estado.hidden = false; }
  }
  // Item do sino: rosto, frase, o que fazer e a ação com verbo; o conteúdo (diff, código, casos) fica em "Ver os detalhes",
  // que na fila compartilhada abre o pop-up e na de uma pessoa abre no lugar.
  function itemDoSino(p) {
    const m = sino.modelo(p, { tipo: tipoDe(p), resumo: resumoDaProposta(p), multi });
    const retorno = el('p', undefined, 'fila-retorno');
    const li = sino.montar(m, {
      pri: () => resolver(p, 'aprovar', [...li.querySelectorAll('.notif-pe button')], retorno),
      sec: () => resolver(p, 'recusar', [...li.querySelectorAll('.notif-pe button')], retorno),
      mais: multi ? () => mostrarDetalhe(p) : corpo(p, false),
    });
    li.classList.add('fila-card', tipoDe(p));
    const pri = li.querySelector('.notif-pri');
    if (pri) { pri.dataset.acao = 'aprovar'; pri.disabled = !podeAprovar(p); }
    li.querySelector('.notif-sec')?.setAttribute('data-acao', 'recusar');
    li.querySelector('.notif-retorno')?.replaceWith(retorno);
    return li;
  }
  function cartao(p) {
    if (sino) return itemDoSino(p);
    const card = el('article', undefined, `fila-card ${tipoDe(p)}`);
    const topo = el('header'), quem = el('strong', `@${p.pessoa}`);
    const tipo = el('span', ROTULOS[tipoDe(p)], 'fila-tipo');
    const hora = el('span', quando(p.criadaEm), 'fila-quando');
    topo.append(tipo, quem, hora);
    const dest = el('h3', destino(p), 'fila-destino');
    const aprovar = el('button', tx('Aprovar')), recusar = el('button', tx('Recusar')), retorno = el('p', undefined, 'fila-retorno');
    aprovar.type = recusar.type = 'button'; aprovar.dataset.acao = 'aprovar'; recusar.dataset.acao = 'recusar'; aprovar.disabled = !podeAprovar(p);
    const botoes = [aprovar, recusar];
    aprovar.addEventListener('click', () => resolver(p, 'aprovar', botoes, retorno));
    recusar.addEventListener('click', () => resolver(p, 'recusar', botoes, retorno));
    const rodape = el('footer'); rodape.append(aprovar, recusar);
    if (!multi) { card.append(topo, dest, corpo(p), rodape, retorno); return card; }
    // O cartão inteiro abre o pop-up; botão, link, bloco recolhível e texto sendo selecionado seguem fazendo o que já faziam.
    card.tabIndex = 0; card.setAttribute('aria-label', tx('Abrir proposta: ') + resumoDaProposta(p).titulo);
    card.addEventListener('click', e => {
      if (e.target.closest('a,button,details') || String(getSelection())) return;
      mostrarDetalhe(p);
    });
    card.addEventListener('keydown', e => {
      if (e.target !== card || (e.key !== 'Enter' && e.key !== ' ')) return;
      e.preventDefault(); mostrarDetalhe(p);
    });
    // Fato: frase e bullets, sem a linha crua nem o caminho. Os outros tipos seguem inteiros, porque quem aprova precisa ler o conteúdo no cartão.
    if (tipoDe(p) === 'linha') { tipo.textContent = resumoDaProposta(p).rotulo; card.append(topo, resumoLinha(p), rodape, retorno); }
    // Rotina: o nome do arquivo não diz nada a quem aprova.
    else card.append(topo, ...(tipoDe(p) === 'cron' ? [] : [dest]), corpo(p, true), rodape, retorno);
    return card;
  }
  async function atualizar() {
    if (ocupado) return;
    try {
      const { pendentes, multipessoa } = await pedir('/api/fila');
      if (ocupado) return;
      multi = multipessoa === true; itens = filtrarPorSkill(pendentes, skill);
      // No sino, o que o dono dispensou não entra (sino.oculto); a proposta segue decidível nas outras telas.
      if (sino?.oculto) itens = itens.filter(p => !sino.oculto(sino.modelo(p, { tipo: tipoDe(p), resumo: resumoDaProposta(p), multi })));
      if (!multi) { fecharDetalhe(); resolvida = null; }
      // Só redesenha se a fila mudou: a leitura periódica não pode tirar foco, rolagem nem aviso de um cartão.
      // O formato do cartão entra na chave: o módulo liga e desliga sem recarregar a página.
      const chave = JSON.stringify([multi, itens]);
      if (chave !== ultima) { ultima = chave; if (chave !== resolvida) resolvida = null; lista.replaceChildren(...itens.map(cartao)); }
      aoLer?.({ pendentes, multipessoa: multi });
      estado.textContent = resolvida !== null ? tx('Essa proposta já foi resolvida.') : (aviso ? aviso + ' ' : '') + (itens.length ? `${itens.length} ${itens.length === 1 ? tx('proposta pendente') : tx('propostas pendentes')}` : (skill ? tx('Nenhuma proposta pendente para esta skill.') : tx('Nenhuma proposta pendente.')));
      if (sino) estado.hidden = resolvida === null && !aviso;
      aoMudar?.(itens.length);
    } catch (e) { estado.textContent = e.message; estado.hidden = false; }
  }
  atualizar();
  return { atualizar, abrirProposta };
}
