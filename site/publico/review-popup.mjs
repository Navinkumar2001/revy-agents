// Pop-up "Ver review" do pedido de review (sino e "Esperando você"): o corpo inteiro e os comentários um por um, para o dono
// ler antes de decidir. Texto da review é dado de terceiro: entra só por textContent. Os botões do rodapé são os do
// cartão: clicar aqui fecha o pop-up e clica o botão do cartão, que decide e mostra o retorno como sempre.
const el = (tag, texto, classe) => { const n = document.createElement(tag); if (texto !== undefined) n.textContent = texto; if (classe) n.className = classe; return n; };

export const temReview = (a) => a?.tipo === 'review';

// Link só para página https (a url vem do gh; nada de javascript: nem data:).
const linkSeguro = (u) => { try { const x = new URL(String(u ?? '')); return x.protocol === 'https:' ? x.href : ''; } catch { return ''; } };
const numeroDe = (a) => (Number.isInteger(a?.review?.numero) ? a.review.numero : /#(\d+)/.exec(String(a?.titulo ?? ''))?.[1] ?? '');

// As três respostas que a review pode levar ao GitHub, no pop-up do sino. O `evento` é o que vai no POST de
// /api/aprovacoes/decidir; o servidor confere de novo (ops/rotinas/constantes.mjs). Nenhuma vem marcada: a escolha é sempre do dono.
export const ESCOLHAS_DO_REVIEW = Object.freeze([
  Object.freeze({ evento: 'REQUEST_CHANGES', rotulo: 'Pedir mudanças', dica: (autor) => `${autor || 'Quem abriu a PR'} precisa corrigir antes do merge.`, feito: 'Pedido de mudanças: mando ao GitHub em até 1 min.' }),
  Object.freeze({ evento: 'APPROVE', rotulo: 'Aprovar a PR', dica: () => 'Os comentários vão junto, mas a PR pode entrar.', feito: 'PR aprovada: mando ao GitHub em até 1 min.' }),
  Object.freeze({ evento: 'COMMENT', rotulo: 'Só comentar', dica: () => 'Manda os comentários sem aprovar nem barrar.', feito: 'Comentários: mando ao GitHub em até 1 min.' }),
]);

let dialogo = null, origem = null;
function fechar() { if (dialogo?.open) dialogo.close(); }
function montar() {
  dialogo = el('dialog', undefined, 'rev-pop');
  dialogo.setAttribute('aria-labelledby', 'rev-pop-titulo');
  // Clique no fundo (fora da caixa) fecha; Esc fecha pelo próprio <dialog>.
  dialogo.addEventListener('click', (e) => { if (e.target === dialogo) fechar(); });
  dialogo.addEventListener('close', () => { const o = origem; origem = null; if (o?.isConnected) o.focus(); });
  document.body.append(dialogo);
}

// `a`: o pedido como /api/aprovacoes/pendentes manda (publicaComReview). Dois rodapés:
// - `escolher(evento)` e `descartar()` (o sino): uma escolha entre ESCOLHAS_DO_REVIEW, "Mandar review" e "Descartar review";
//   `resumo` é a frase do cartão, repetida sob o título.
// - `botoes` (a Equipe): função que devolve os botões de decisão do cartão, na ordem; é chamada de novo no clique, porque a
//   lista pode ter sido redesenhada com o pop-up aberto.
export function abrirReview(a, { de, botoes = () => [], escolher, descartar, resumo } = {}) {
  if (!dialogo) montar();
  origem = de ?? document.activeElement;
  const rv = a?.review ?? {}, n = numeroDe(a), url = linkSeguro(rv.url);
  const titulo = el('h2', n ? `Review da PR #${n}` : 'Review', 'rev-pop-titulo'); titulo.id = 'rev-pop-titulo';
  const x = el('button', '×', 'rev-pop-x'); x.type = 'button'; x.setAttribute('aria-label', 'Fechar'); x.addEventListener('click', fechar);
  const topo = el('header'), cab = el('div', undefined, 'rev-pop-cab');
  cab.append(titulo);
  if (resumo) cab.append(el('p', resumo, 'rev-pop-resumo'));
  if (url) { const ir = el('a', 'Abrir a PR no GitHub', 'rev-pop-link'); ir.href = url; ir.target = '_blank'; ir.rel = 'noopener noreferrer'; cab.append(ir); }
  topo.append(cab, x);

  const miolo = el('div', undefined, 'rev-pop-miolo'); miolo.tabIndex = 0; miolo.setAttribute('aria-label', 'Texto da review');
  // A explicação em português para o dono vem primeiro; a review em inglês, como vai ao GitHub, logo abaixo.
  if (typeof rv.explicacao === 'string' && rv.explicacao.trim()) {
    miolo.append(el('p', rv.explicacao, 'rev-pop-explica'), el('h3', 'A review, como vai para o GitHub', 'rev-pop-sub'));
  }
  const comentarios = Array.isArray(rv.comentarios) ? rv.comentarios : [];
  if (typeof rv.corpo !== 'string') {
    // Pedido antigo, sem o corpo guardado: o aviso que já existia.
    miolo.append(el('p', 'Este pedido é de antes do pop-up: aqui vai o aviso que chegou para você.', 'rev-pop-nota'), el('div', String(a?.texto ?? '') || 'Sem texto.', 'rev-pop-corpo'));
  } else {
    miolo.append(el('div', rv.corpo.trim() ? rv.corpo : 'A review não tem resumo, só os comentários abaixo.', `rev-pop-corpo${rv.corpo.trim() ? '' : ' vazio'}`));
    if (comentarios.length) {
      const sec = el('section', undefined, 'rev-pop-coms'); sec.setAttribute('aria-labelledby', 'rev-pop-coms-t');
      const h = el('h3', comentarios.length === 1 ? '1 comentário no código' : `${comentarios.length} comentários no código`); h.id = 'rev-pop-coms-t';
      const ol = el('ol');
      for (const c of comentarios) {
        const li = el('li', undefined, 'rev-pop-com');
        li.append(el('code', `${c?.caminho || '(sem arquivo)'}${Number.isInteger(c?.linha) ? `:${c.linha}` : ''}`), el('p', String(c?.texto ?? '')));
        ol.append(li);
      }
      sec.append(h, ol); miolo.append(sec);
    }
  }

  const pe = el('footer'), acoes = el('div', undefined, 'rev-pop-acoes');
  if (typeof escolher === 'function') {
    const autor = /^#\d+ de (.+)$/.exec((Array.isArray(a?.detalhes) ? a.detalhes : []).find((d) => d?.[0] === 'PR')?.[1] ?? '')?.[1];
    const grupo = el('fieldset', undefined, 'rev-pop-escolha'); grupo.append(el('legend', 'O que mandar ao GitHub?'));
    const mandar = el('button', 'Mandar review', 'rev-pop-pri'); mandar.type = 'button'; mandar.disabled = true;
    for (const e of ESCOLHAS_DO_REVIEW) {
      const rotulo = el('label'), r = el('input'), texto = el('span', e.rotulo);
      r.type = 'radio'; r.name = 'rev-pop-evento'; r.value = e.evento;
      r.addEventListener('change', () => { mandar.disabled = false; });
      texto.append(el('small', e.dica(autor)));
      rotulo.append(r, texto); grupo.append(rotulo);
    }
    const fora = el('button', 'Descartar review', 'rev-pop-descartar'); fora.type = 'button';
    mandar.addEventListener('click', () => {
      const ev = grupo.querySelector('input:checked')?.value;
      if (!ESCOLHAS_DO_REVIEW.some((e) => e.evento === ev)) return;
      origem = de?.isConnected ? de : null; fechar(); escolher(ev);
    });
    fora.addEventListener('click', () => { origem = de?.isConnected ? de : null; fechar(); descartar?.(); });
    acoes.append(fora, mandar); pe.append(grupo, acoes);
    dialogo.replaceChildren(topo, miolo, pe);
    if (!dialogo.open) dialogo.showModal();
    miolo.scrollTop = 0; miolo.focus();
    return dialogo;
  }
  botoes().forEach((b, i) => {
    const novo = el('button', b.textContent, i === 0 ? 'rev-pop-pri' : undefined); novo.type = 'button'; novo.disabled = b.disabled;
    novo.addEventListener('click', () => {
      const atual = botoes()[i];
      // O foco volta ao "Ver review" do cartão, que segue na tela mostrando o retorno; sumiu, vai ao botão decidido.
      origem = de?.isConnected ? de : atual ?? null; fechar();
      atual?.click();
    });
    acoes.append(novo);
  });
  pe.append(acoes);
  dialogo.replaceChildren(topo, miolo, pe);
  if (!dialogo.open) dialogo.showModal();
  miolo.scrollTop = 0;
  // O foco vai ao texto (rola pelas setas), nunca direto ao Enviar: um Enter perdido não decide nada.
  miolo.focus();
  return dialogo;
}
