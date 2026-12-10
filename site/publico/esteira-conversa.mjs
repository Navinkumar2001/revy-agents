// Conversa de um card da esteira do Desenvolvedor: faixa de etapas e perguntas com botões (AskUserQuestion).
// Tudo que vem do modelo passa por `escapar`; nada aqui monta HTML com texto cru.
import { escapar } from './personagens.mjs';

export const ROTULO_ETAPA = Object.freeze({
  grill: 'Grill', produto: 'Spec', design: 'Design', aprovacao: 'Aprovação', dev: 'Dev', qa: 'QA', review: 'Review', seguranca: 'Segurança', pr: 'PR',
});
const MARCA = { feita: '✓', agora: '▸', falta: '○' };
export const rotuloDaEtapa = (etapa) => ROTULO_ETAPA[etapa] ?? String(etapa);

// Etapas puladas não entram. `etapas`: [{ etapa, estado: feita | agora | falta | pulada }].
export function faixaHtml(etapas) {
  const itens = (Array.isArray(etapas) ? etapas : []).filter((e) => e && MARCA[e.estado]);
  return `<ol class="es-faixa" aria-label="Etapas do card">${itens.map((e) => `<li class="es-etapa ${e.estado}"${e.estado === 'agora' ? ' aria-current="step"' : ''}><span class="es-marca" aria-hidden="true">${MARCA[e.estado]}</span> ${escapar(rotuloDaEtapa(e.etapa))}</li>`).join(' ')}</ol>`;
}

// `perguntas`: [{ question, header, options: [{ label, description }], multiSelect }]. Campos: q<i> (opções) e o<i> (Outro).
export function perguntaHtml({ id, perguntas }) {
  const grupos = (Array.isArray(perguntas) ? perguntas : []).map((p, i) => {
    const multi = p?.multiSelect === true, tipo = multi ? 'checkbox' : 'radio';
    const opcoes = (Array.isArray(p?.options) ? p.options : []).map((o) => `<label class="es-opcao"><input type="${tipo}" name="q${i}" value="${escapar(o?.label ?? '')}"><span class="es-opcao-txt"><span class="es-opcao-rotulo">${escapar(o?.label ?? '')}</span>${o?.description ? `<span class="es-opcao-desc">${escapar(o.description)}</span>` : ''}</span></label>`).join('');
    return `<fieldset class="es-grupo" data-i="${i}"><legend class="es-pergunta-q">${p?.header ? `<span class="es-cabeca">${escapar(p.header)}</span> ` : ''}${escapar(p?.question ?? '')}</legend>${opcoes}<label class="es-outro"><span>Outro</span><input type="text" name="o${i}" data-outro maxlength="4000" autocomplete="off" aria-label="Outro: ${escapar(p?.question ?? '')}"></label></fieldset>`;
  }).join('');
  return `<form class="es-pergunta" data-id="${escapar(id ?? '')}" novalidate>${grupos}<div class="es-acoes"><button type="submit" class="primary-button">Responder</button></div></form>`;
}

// `dados`: FormData (ou algo com get/getAll). Devolve { [question]: rótulo | rótulos separados por vírgula | texto livre }.
// "Outro" preenchido vale no lugar da escolha; em múltipla escolha soma ao que está marcado. Pergunta sem resposta fica de fora.
export function respostasDoFormulario(dados, perguntas) {
  const respostas = {};
  (perguntas ?? []).forEach((p, i) => {
    const marcados = dados.getAll(`q${i}`).map(String);
    const livre = String(dados.get(`o${i}`) ?? '').trim();
    const partes = p?.multiSelect === true ? [...marcados, ...(livre ? [livre] : [])] : livre ? [livre] : marcados.slice(0, 1);
    if (partes.length) respostas[p.question] = partes.join(', ');
  });
  return respostas;
}
