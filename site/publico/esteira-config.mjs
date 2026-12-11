// Configurar do Desenvolvedor: as etapas da esteira. Os freios ficam no padrão ou no que já está gravado; o repo, o modelo
// e a conta são de cada card, escolhidos no "Novo pedido" da conversa. `montarEsteira` desenha a seção e devolve o que salvar.
import { escapar } from './personagens.mjs';

const ETAPAS = [['grill', 'Grill'], ['produto', 'Produto'], ['design', 'Design'], ['dev', 'Código'], ['qa', 'QA'], ['review', 'Review'], ['seguranca', 'Segurança']];
// Sem `opcoes.etapasNoAr` (servidor antigo), vale a lista de antes: design, QA, Review e Segurança chegam depois.
const NO_AR_ANTES = ['grill', 'produto', 'dev'];

export function montarEsteira({ raiz, esteira, opcoes, aoMudar }) {
  const padrao = opcoes.esteiraPadrao ?? {};
  const etapas = { ...padrao.etapas, ...esteira?.etapas };
  // Ainda sem skill pronta (fora de etapasNoAr): aparecem desligadas e travadas.
  const noAr = new Set(Array.isArray(opcoes.etapasNoAr) ? opcoes.etapasNoAr : NO_AR_ANTES);
  const DEPOIS = new Set(ETAPAS.map(([id]) => id).filter((id) => !noAr.has(id)));
  for (const e of DEPOIS) etapas[e] = false;

  raiz.classList.add('esteira-config');
  const etapaHtml = ([id, nome]) => {
    const travada = DEPOIS.has(id);
    return `<li><div class="linha fixa"><span class="txt"><strong>${nome}</strong><small class="es-skills">${escapar((opcoes.skills?.[id] ?? []).join(', '))}</small></span>`
      + `${travada ? '<span class="es-tag">chega depois</span>' : ''}<button type="button" class="troca" role="switch" data-etapa="${id}" aria-checked="${etapas[id] === true}" aria-label="${nome}"${travada ? ' disabled' : ''}></button></div></li>`;
  };
  raiz.innerHTML = `<div class="af-bloco vidro"><h2>Como ele trabalha</h2><p class="es-nota">Roda com shell livre na VPS, sem sandbox.</p><ul class="linhas">${ETAPAS.map(etapaHtml).join('')}</ul></div>`;

  raiz.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-etapa]'); if (!b || b.disabled) return;
    etapas[b.dataset.etapa] = b.getAttribute('aria-checked') !== 'true'; b.setAttribute('aria-checked', String(etapas[b.dataset.etapa]));
    aoMudar?.();
  });

  return {
    // Vai no salvar do agente. Sem `freios` (o servidor mantém os gravados) e sem `repos` (a lista antiga some neste salvar).
    estado: () => ({ esteira: { etapas: { ...etapas } } }),
    mostrar: (sim) => { raiz.hidden = !sim; },
    travar: (sim) => raiz.querySelectorAll('button').forEach((x) => {
      if (sim) { x.dataset.travado = x.disabled ? '' : '1'; x.disabled = true; } else if (x.dataset.travado === '1') { x.disabled = false; delete x.dataset.travado; }
    }),
  };
}
