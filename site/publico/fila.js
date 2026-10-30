import { diferenca } from '../diff.mjs';
import { ROTULOS, tipoDe, destino, filtrarPorSkill, podeAprovar, quando, textoAprovada, linhasDoCaso, blocosDoDiff, contagemDoDiff } from '../fila-modelo.mjs';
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
  const caixa = el('div', undefined, 'fila-diff'); caixa.setAttribute('role', 'group'); caixa.setAttribute('aria-label', 'Alterações propostas');
  const resumo = el('p', undefined, 'fila-diff-resumo');
  resumo.append(el('span', '+' + adicionadas, 'mais'), el('span', '−' + removidas, 'menos'), ' linhas');
  caixa.append(resumo);
  if (!adicionadas && !removidas) { caixa.append(el('p', 'Sem diferença em relação ao arquivo atual.', 'fila-vazio')); return caixa; }
  for (const b of blocosDoDiff(linhas)) {
    if (b.tipo === 'linha') caixa.append(linhaDiff(b.linha));
    else if (b.tipo === 'pulo') caixa.append(el('div', 'mais ' + b.n + (b.n === 1 ? ' linha igual' : ' linhas iguais'), 'dl-pulo'));
    else {
      const d = el('details', undefined, 'dl-dobra ' + b.rotulo);
      d.append(el('summary', 'mais ' + b.linhas.length + (b.rotulo === 'removida' ? (b.linhas.length === 1 ? ' linha removida' : ' linhas removidas') : (b.linhas.length === 1 ? ' linha adicionada' : ' linhas adicionadas'))));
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
  d.append(el('strong', nome), el('span', pedido, 'fila-caso-pedido'), el('span', 'Espera: ' + espera, 'fila-caso-espera')); return d;
}
// Bloco "O que pode dar errado" (até 5 itens) para quem aprova.
function riscos(p) {
  if (!Array.isArray(p.riscos) || !p.riscos.length) return null;
  const b = el('div', undefined, 'fila-riscos'), ul = el('ul');
  for (const r of p.riscos.slice(0, 5)) ul.append(el('li', r));
  b.append(el('strong', 'O que pode dar errado'), ul); return b;
}
function corpo(p) {
  const c = el('div', undefined, 'fila-corpo'), tipo = tipoDe(p);
  if (tipo === 'linha') {
    c.append(el('pre', p.linha, 'fila-linha'));
    if (p.caso) {
      const aviso = el('div', undefined, 'fila-aviso');
      aviso.append(el('strong', 'Caso de regressão que vai para casos.json:'), el('pre', linhasDoCaso(p.caso).join('\n')));
      c.append(aviso);
    }
    if (p.existentes?.length) {
      const aviso = el('div', undefined, 'fila-aviso'); aviso.append(el('strong', 'Já existe algo parecido:'));
      for (const e of p.existentes) aviso.append(el('p', e));
      c.append(aviso);
    }
  } else if (tipo === 'skill') {
    const fatos = el('dl', undefined, 'fila-fatos');
    fatos.append(fato('Quando usar', p.quando || '—'));
    if (p.recomendacao || p.parecer) {
      const par = el('dd'), { rotulo, itens, resto } = partesDoParecer(p.parecer);
      par.append(el('span', p.recomendacao ?? 'sem parecer', 'fila-parecer ' + (/^aprov/i.test(p.recomendacao ?? '') ? 'bom' : 'ruim')));
      if (rotulo) par.append(el('span', rotulo, 'fila-parecer-rotulo'));
      if (itens.length) { const ol = el('ul', undefined, 'fila-parecer-itens'); for (const t of itens) ol.append(el('li', t)); par.append(ol); }
      if (resto) par.append(itens.length ? el('p', resto, 'fila-parecer-resto') : ' ' + resto);
      const f = el('div', undefined, 'fila-fato'); f.append(el('dt', 'Parecer'), par); fatos.append(f);
    }
    c.append(fatos);
    if (Array.isArray(p.casos) && p.casos.length) {
      const lista = el('div', undefined, 'fila-casos'); for (const x of p.casos) lista.append(caso(x));
      c.append(recolhivel("Casos de teste (" + p.casos.length + ")", lista));
    } else c.append(el('p', 'Proposta antiga, sem casos de teste.', 'fila-aviso'));
    c.append(recolhivel('Ver o SKILL.md', el('pre', p.conteudo)));
  } else if (tipo === 'arquivo') {
    const fatos = el('dl', undefined, 'fila-fatos');
    fatos.append(fato('De', 'arquivos/' + p.origem), fato('Para', p.caminho), fato('Tamanho', Math.max(1, Math.round((p.bytes ?? 0) / 1024)) + ' KB')); c.append(fatos);
  } else if (tipo === 'script') {
    // Quem aprova precisa ler o código: nível 3 roda direto na máquina.
    const fatos = el('dl', undefined, 'fila-fatos');
    fatos.append(fato('Script', p.skill + '/' + p.acao), fato('Nível', p.nivel === 3 ? '3 · roda na máquina' : String(p.nivel)));
    if (p.tools?.length) fatos.append(fato('Tools', p.tools.join(', ')));
    if (p.resumo) fatos.append(fato('O que faz', p.resumo));
    if (p.nivel === 3) {
      fatos.append(fato('Chaves do .env', p.chaves?.length ? p.chaves.join(', ') : 'nenhuma'), fato('Grava em', p.grava?.length ? p.grava.join(', ') : 'nada fora da saída'));
      fatos.append(fato('Aprovações', p.aprovacoes?.length ? p.aprovacoes.map(a => '@' + a.por + ' (' + a.papel + ')').join(', ') + ' · falta ' + (p.aguardando ?? 'dono e desenvolvedor') : 'precisa de um dono e de um desenvolvedor'));
    }
    if (p.recomendacao || p.parecer) fatos.append(fato('Revisão', (p.recomendacao ?? 'sem parecer') + (p.parecer ? ' · ' + p.parecer : '')));
    c.append(fatos);
    if (riscos(p)) c.append(riscos(p));
    if (p.avisos?.length) c.append(el('p', 'Avisos: ' + p.avisos.join('; '), 'fila-aviso'));
    c.append(recolhivel('Ver o código', el('pre', p.codigo ?? '')), recolhivel('Ver os casos de teste', el('pre', JSON.stringify(p.casos ?? [], null, 2))));
  } else if (tipo === 'arquivar') {
    const fatos = el('dl', undefined, 'fila-fatos');
    fatos.append(fato('Arquivo', p.caminho), fato('Sem mudança desde', p.mudouEm ?? '—'), fato('Última leitura do agente', p.lidoEm ?? 'nunca'), fato('Vai para', p.destino));
    c.append(fatos, el('p', 'Aprovar só move o arquivo. Ele continua no git e pode voltar.', 'fila-vazio'));
  } else if (tipo === 'cron') {
    const fatos = el('dl', undefined, 'fila-fatos');
    if (p.nome) fatos.append(fato('Nome', p.nome));
    fatos.append(fato('Horário', p.horario), fato('Pedido', p.pedido), fato('Envia para', (p.enviaPara || []).join(', ') || 'ninguém')); c.append(fatos);
    // O que a rotina pode fazer sem perguntar: aprovar a rotina aprova estas ações.
    c.append(el('p', p.acoes?.length ? 'Ações com efeito aprovadas junto: ' + p.acoes.join(', ') : 'Sem ação com efeito: só lê e responde.', p.acoes?.length ? 'fila-aviso' : 'fila-vazio'));
    if (riscos(p)) c.append(riscos(p));
  } else {
    if (p.motivo) c.append(el('p', p.motivo.replace(/^limpeza: /, 'Limpeza da semana: '), 'fila-vazio'));
    if (p.mudou) c.append(el('p', 'O arquivo mudou depois desta proposta. Não dá para aprovar; recuse e peça de novo ao agente.', 'fila-aviso'));
    const diff = blocosDiff(p.atual ?? '', p.conteudo), n = contagemDoDiff(diferenca(p.atual ?? '', p.conteudo));
    c.append(recolhivel('Ver o que muda (+' + n.adicionadas + ' −' + n.removidas + ')', diff, true));
  }
  return c;
}

// criarFila({ container, skill?, csrf: () => token, aoResolver?, aoExpirar?, aoMudar? }) -> { atualizar}
// `aoMudar(n)` avisa quantas propostas pendentes há, para a pílula da Conversa.
export function criarFila({ container, skill, csrf, aoResolver, aoExpirar, aoMudar }) {
  const estado = el('p', 'Lendo propostas…', 'fila-status'), lista = el('div', undefined, 'fila-lista');
  estado.setAttribute('role', 'status');
  container.replaceChildren(estado, lista);
  let ocupado = false, aviso = '', ultima;
  async function pedir(url, dados) {
    const resposta = await fetch(url, dados ? {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Painel-CSRF': csrf() }, body: JSON.stringify(dados),
    } : { cache: 'no-store' });
    let corpoJson;
    try { corpoJson = await resposta.json(); } catch { throw new Error(semJson(resposta.status)); }
    if (!resposta.ok) {
      const erro = new Error(corpoJson.erro || 'Não foi possível concluir. Tente novamente.'); erro.status = resposta.status;
      if (resposta.status === 401) aoExpirar?.(erro.message);
      throw erro;
    }
    return corpoJson;
  }
  async function resolver(p, acao, botoes, retorno) {
    ocupado = true; for (const b of botoes) b.disabled = true; retorno.textContent = acao === 'aprovar' ? 'Aprovando…' : 'Recusando…';
    try {
      const r = await pedir(`/api/fila/${acao}`, { id: p.id });
      ocupado = false;
      aviso = acao === 'aprovar' ? textoAprovada(r.commit) : 'Proposta recusada.';
      await atualizar(); await aoResolver?.({ acao, proposta: p, resposta: r });
    } catch (e) {
      ocupado = false; retorno.textContent = e.message; retorno.className = 'fila-retorno problem';
      for (const b of botoes) b.disabled = acao === 'aprovar' && b.dataset.acao === 'aprovar' && !podeAprovar(p);
      if (e.status === 404 || e.status === 409) atualizar();
    }
  }
  function cartao(p) {
    const card = el('article', undefined, `fila-card ${tipoDe(p)}`);
    const topo = el('header'), quem = el('strong', `@${p.pessoa}`);
    const tipo = el('span', ROTULOS[tipoDe(p)], 'fila-tipo');
    const hora = el('span', quando(p.criadaEm), 'fila-quando');
    topo.append(tipo, quem, hora);
    const dest = el('h3', destino(p), 'fila-destino');
    const aprovar = el('button', 'Aprovar'), recusar = el('button', 'Recusar'), retorno = el('p', undefined, 'fila-retorno');
    aprovar.type = recusar.type = 'button'; aprovar.dataset.acao = 'aprovar'; recusar.dataset.acao = 'recusar'; aprovar.disabled = !podeAprovar(p);
    const botoes = [aprovar, recusar];
    aprovar.addEventListener('click', () => resolver(p, 'aprovar', botoes, retorno));
    recusar.addEventListener('click', () => resolver(p, 'recusar', botoes, retorno));
    const rodape = el('footer'); rodape.append(aprovar, recusar);
    card.append(topo, dest, corpo(p), rodape, retorno); return card;
  }
  async function atualizar() {
    if (ocupado) return;
    try {
      const { pendentes } = await pedir('/api/fila');
      if (ocupado) return;
      const itens = filtrarPorSkill(pendentes, skill);
      // Só redesenha se a fila mudou: a leitura periódica não pode tirar foco, rolagem nem aviso de um cartão.
      const chave = JSON.stringify(itens);
      if (chave !== ultima) { ultima = chave; lista.replaceChildren(...itens.map(cartao)); }
      estado.textContent = (aviso ? aviso + ' ' : '') + (itens.length ? `${itens.length} ${itens.length === 1 ? 'proposta pendente' : 'propostas pendentes'}` : (skill ? 'Nenhuma proposta pendente para esta skill.' : 'Nenhuma proposta pendente.'));
      aoMudar?.(itens.length);
    } catch (e) { estado.textContent = e.message; }
  }
  atualizar();
  return { atualizar };
}
