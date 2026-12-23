// Configurar do Desenvolvedor: as etapas da esteira ("Como ele trabalha", numa janela). Cada chave grava na hora. Os freios ficam no
// padrão ou no que já está gravado; o repo, o modelo e a conta são de cada card, escolhidos no "Novo pedido" da conversa.
// `montarEsteira` desenha a seção e devolve o que gravar.
import { tx, txHtml } from './idioma.mjs';
import { escapar } from './personagens.mjs';
import { rotuloDaEtapa } from './esteira-conversa.mjs';

// Cada etapa com o nome do quadro e o que ela faz, em palavras do dono. As skills de cada uma (ids) ficam em "Detalhes".
const ETAPAS = [
  ['grill', tx('Faz perguntas até entender o pedido.')], ['produto', tx('Escreve o plano para você aprovar.')], ['design', tx('Desenha a tela antes de fazer.')],
  ['dev', tx('Escreve o código e roda os testes.')], ['qa', tx('Testa o que foi feito.')], ['review', tx('Revisa o código antes de entregar.')], ['seguranca', tx('Procura falhas de segurança.')],
].map(([id, faz]) => [id, rotuloDaEtapa(id), faz]);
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
  const etapaHtml = ([id, nome, faz]) => {
    const travada = DEPOIS.has(id);
    return `<li><div class="linha fixa"><span class="txt"><strong>${nome}</strong><small>${faz}</small></span>`
      + `${travada ? txHtml('<span class="es-tag">chega depois</span>') : ''}<button type="button" class="troca" role="switch" data-etapa="${id}" aria-checked="${etapas[id] === true}" aria-label="${nome}"${travada ? ' disabled' : ''}></button></div></li>`;
  };
  const comSkills = ETAPAS.filter(([id]) => opcoes.skills?.[id]?.length);
  const detalhes = comSkills.length ? txHtml`<details class="es-detalhes"><summary>Detalhes</summary><dl>${comSkills.map(([id, nome]) => `<dt>${nome}</dt><dd class="es-skills-lista">${escapar(opcoes.skills[id].join(', '))}</dd>`).join('')}</dl></details>` : '';
  raiz.innerHTML = txHtml`<p class="es-nota">Ele pode rodar qualquer comando no servidor, sem trava. Ligue só as etapas que você quer.</p><ul class="linhas">${ETAPAS.map(etapaHtml).join('')}</ul>${detalhes}`;

  raiz.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-etapa]'); if (!b || b.disabled) return;
    etapas[b.dataset.etapa] = b.getAttribute('aria-checked') !== 'true'; b.setAttribute('aria-checked', String(etapas[b.dataset.etapa]));
    aoMudar?.();
  });

  return {
    // Vai no salvar do agente. Sem `freios` (o servidor mantém os gravados) e sem `repos` (a lista antiga some neste salvar).
    estado: () => ({ esteira: { etapas: { ...etapas } } }),
    // O que ficou gravado: volta a chave que o servidor recusou.
    receber(novo) {
      Object.assign(etapas, novo?.etapas);
      for (const e of DEPOIS) etapas[e] = false;
      for (const b of raiz.querySelectorAll('button[data-etapa]')) b.setAttribute('aria-checked', String(etapas[b.dataset.etapa] === true));
    },
  };
}
