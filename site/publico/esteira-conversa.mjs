// Conversa de um card da esteira do Desenvolvedor: faixa de etapas e perguntas com botões (AskUserQuestion).
// Tudo que vem do modelo passa por `escapar`; nada aqui monta HTML com texto cru.
import { escapar } from './personagens.mjs';

// Nome de cada etapa para o dono, em português comum; o id (grill, produto, dev, pr...) fica só no código.
export const ROTULO_ETAPA = Object.freeze({
  grill: 'Entender', produto: 'Plano', design: 'Tela', aprovacao: 'Aprovação', dev: 'Fazer', qa: 'Testar', review: 'Conferir', seguranca: 'Segurança', pr: 'Revisar',
});
const MARCA = { feita: '✓', agora: '▸', falta: '○' };
// Onde o card trabalha, para o dono: o projeto ou o nome do repo em palavras ("dono/loja-nova" vira "Loja nova").
// O slug inteiro (dono/repo) só vai na dica: não é texto da tela.
const emPalavras = (slug) => { const t = String(slug).replace(/[-_]+/g, ' ').trim(); return t ? t[0].toUpperCase() + t.slice(1) : String(slug); };
export function ondeDoCard({ repo, projeto } = {}) {
  if (!repo) return { texto: null, dica: '' };
  return { texto: emPalavras(projeto || repo.split('/').pop()), dica: `${repo}${projeto ? ` · projeto ${projeto}` : ''}` };
}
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

// ---- QA, Review e achados em discordância (Task 8). Todo texto que veio de arquivo do card entra escapado. ----
const urlDoPrint = (numero, nome) => `/api/esteira/print?numero=${encodeURIComponent(numero)}&nome=${encodeURIComponent(nome)}`;
const miniatura = (numero, nome) => `<a class="es-print" href="${escapar(urlDoPrint(numero, nome))}" target="_blank" rel="noopener noreferrer"><img src="${escapar(urlDoPrint(numero, nome))}" alt="${escapar(nome)}" loading="lazy"></a>`;

// `criterios`: [{ numero, passou, titulo, evidencia, prints }]. `prints`: todos os nomes em prints/ (os que nenhum critério cita
// entram numa fileira à parte). Sem critério e sem print, só aparece se o QA está rodando (`emAndamento`).
export function qaHtml({ criterios, prints, numero, emAndamento = false } = {}) {
  const lista = Array.isArray(criterios) ? criterios : [], todos = Array.isArray(prints) ? prints : [];
  if (!lista.length && !todos.length) return emAndamento ? '<section class="es-caixa es-qa" aria-label="QA"><h3 class="es-titulo">QA</h3><p class="es-nota">O QA está rodando. Os critérios aparecem quando ele fechar.</p></section>' : '';
  const citados = new Set(lista.flatMap((c) => (Array.isArray(c?.prints) ? c.prints : [])));
  const itens = lista.map((c) => {
    const donos = (Array.isArray(c?.prints) ? c.prints : []).filter((p) => todos.includes(p));
    return `<li class="es-criterio ${c?.passou ? 'passou' : 'falhou'}"><span class="es-marca-q" aria-label="${c?.passou ? 'Passou' : 'Falhou'}">${c?.passou ? '✓' : '✗'}</span><div class="es-criterio-txt"><strong>C${escapar(c?.numero ?? '')} ${escapar(c?.titulo ?? '')}</strong>${c?.evidencia ? `<span class="es-evidencia">${escapar(c.evidencia)}</span>` : ''}${donos.length ? `<span class="es-prints">${donos.map((p) => miniatura(numero, p)).join('')}</span>` : ''}</div></li>`;
  }).join('');
  const soltos = todos.filter((p) => !citados.has(p));
  return `<section class="es-caixa es-qa" aria-label="QA"><h3 class="es-titulo">QA</h3>${itens ? `<ul class="es-criterios">${itens}</ul>` : ''}${soltos.length ? `<span class="es-prints" aria-label="Prints">${soltos.map((p) => miniatura(numero, p)).join('')}</span>` : ''}</section>`;
}

// Tela proposta do Design: o design.html do card num iframe de origem opaca. O sandbox é só allow-scripts, nunca
// allow-same-origin: o HTML roda sem ler o painel, os cookies ou a API (a rota ainda manda a CSP sandbox dela).
// `versao` (arquivos.designVersao): entra como `&v=`, que a rota ignora; muda o src quando o Design reescreve a tela.
const urlDoDesign = (numero, versao) => `/api/esteira/design?numero=${encodeURIComponent(numero)}${versao != null ? `&v=${encodeURIComponent(versao)}` : ''}`;
export function designHtml(numero, versao) {
  const url = escapar(urlDoDesign(numero, versao));
  return `<section class="es-design" aria-label="Tela proposta"><div class="es-design-topo"><h4 class="es-subtitulo">Tela proposta</h4><a class="es-link" href="${url}" target="_blank" rel="noopener noreferrer">Abrir em tela cheia</a></div><iframe sandbox="allow-scripts" src="${url}" title="Tela proposta" referrerpolicy="no-referrer" loading="lazy"></iframe></section>`;
}

// `achados`: [{ id, bloqueante, local, texto }]; os bloqueantes primeiro. `existe`: o review.md já foi escrito.
export function achadosHtml(achados, { existe = false } = {}) {
  const lista = (Array.isArray(achados) ? achados : []).filter(Boolean);
  if (!lista.length) return existe ? '<section class="es-caixa es-review" aria-label="Review"><h3 class="es-titulo">Review</h3><p class="es-nota">Sem achados.</p></section>' : '';
  const ordenados = [...lista.filter((a) => a.bloqueante), ...lista.filter((a) => !a.bloqueante)];
  const itens = ordenados.map((a) => `<li class="es-achado ${a.bloqueante ? 'bloqueante' : 'leve'}"><span class="es-etiqueta">${a.bloqueante ? 'Bloqueante' : 'Leve'}</span><div class="es-achado-txt"><strong>${escapar(a.id ?? '')} <code>${escapar(a.local ?? '')}</code></strong><span>${escapar(a.texto ?? '')}</span></div></li>`).join('');
  return `<section class="es-caixa es-review" aria-label="Review"><h3 class="es-titulo">Review</h3><ul class="es-achados">${itens}</ul></section>`;
}

// Um achado de que o Dev discorda: o motivo dele e as duas decisões do dono, com um "Por quê" opcional.
export function discordanciaHtml({ achado, motivo, local = '', texto = '' }) {
  const id = escapar(achado ?? '');
  return `<form class="es-discorda" data-achado="${id}" novalidate><p class="es-discorda-q"><strong>${id}</strong>${local ? ` <code>${escapar(local)}</code>` : ''}${texto ? ` ${escapar(texto)}` : ''}</p><p class="es-discorda-motivo"><span class="es-etiqueta">O Dev discorda</span> ${escapar(motivo ?? '')}</p><label class="es-outro"><span>Por quê</span><input type="text" name="porque-${id}" maxlength="4000" autocomplete="off" placeholder="Opcional"></label><div class="es-acoes"><button type="button" class="es-secundario" data-decisao="manter">Manter achado</button><button type="button" class="es-secundario" data-decisao="descartar">Descartar achado</button></div></form>`;
}

// [Retomar] de um card travado sem discordância pendente; o texto é opcional.
export function retomarHtml() {
  return '<form class="es-retomar" novalidate><label class="es-outro"><span>O que mudar</span><input type="text" name="retomar" maxlength="4000" autocomplete="off" placeholder="Opcional"></label><div class="es-acoes"><button type="submit" class="primary-button">Retomar</button></div></form>';
}

// Comentário de terceiro na PR (o vigia o grava; o dono decide). Tudo escapado; o link só vale para https://github.com/.
// `decidido`: 'atendido' | 'ignorado' troca os botões pelo resultado.
export function comentarioHtml({ id, autor, texto, url, local } = {}, { decidido = null } = {}) {
  const link = typeof url === 'string' && url.startsWith('https://github.com/') ? `<a class="es-link" href="${escapar(url)}" target="_blank" rel="noopener noreferrer">ver no GitHub</a>` : '';
  const fim = decidido === 'atendido' ? '<span class="es-etiqueta es-decidido">Atendido</span>' : decidido === 'ignorado' ? '<span class="es-etiqueta es-decidido">Ignorado</span>'
    : `<button type="button" class="primary-button" data-acao="atender" data-id="${escapar(id ?? '')}">Atender</button><button type="button" class="es-secundario" data-acao="ignorar" data-id="${escapar(id ?? '')}">Ignorar</button>`;
  return `<article class="es-comentario" data-id="${escapar(id ?? '')}"><p class="es-comentario-quem"><strong>Comentário de ${escapar(autor ?? '')}</strong>${local ? ` <code>${escapar(local)}</code>` : ''}</p><p class="es-comentario-texto">${escapar(texto ?? '')}</p><div class="es-acoes">${fim}${link}</div></article>`;
}
