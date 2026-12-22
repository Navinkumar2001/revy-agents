// Conversa de um card da esteira do Desenvolvedor: perguntas com botões (AskUserQuestion).
// Tudo que vem do modelo passa por `escapar`; nada aqui monta HTML com texto cru.
import { escapar } from './personagens.mjs';
import { ICONE_SETA, tempoEmPalavras } from './passos-trilho.mjs';

// Nome de cada etapa para o dono, em português comum; o id (grill, produto, dev, pr...) fica só no código.
export const ROTULO_ETAPA = Object.freeze({
  grill: 'Entender', produto: 'Plano', design: 'Tela', aprovacao: 'Aprovação', dev: 'Fazer', qa: 'Testar', review: 'Conferir', seguranca: 'Segurança', pr: 'Revisar',
  // O turno curto que responde ao dono com o card parado ou na fila (esteira.mjs, turnoDeResposta): não é etapa do trilho.
  resposta: 'Responder',
});
const ESTADOS = ['feita', 'agora', 'falta'];
// Onde o card trabalha, para o dono: o projeto ou o nome do repo em palavras ("dono/loja-nova" vira "Loja nova").
// O slug inteiro (dono/repo) só vai na dica: não é texto da tela.
const emPalavras = (slug) => { const t = String(slug).replace(/[-_]+/g, ' ').trim(); return t ? t[0].toUpperCase() + t.slice(1) : String(slug); };
export function ondeDoCard({ repo, projeto } = {}) {
  if (!repo) return { texto: null, dica: '' };
  return { texto: emPalavras(projeto || repo.split('/').pop()), dica: `${repo}${projeto ? ` · projeto ${projeto}` : ''}` };
}
// O que a conversa mostra quando o card anda sem nada na tela: entre o Aprovar e a etapa, entre duas etapas, ou por horas quando
// o limite da conta acaba. `trabalhando` usa o cartão de trabalho; `volta` é uma fala com a hora (a do aparelho). Texto puro.
const DEMOROU = 90_000; // a fila anda a cada minuto: passou disso, outro card está na frente
export function esperaDoCard({ estado, retomarEm, motivo, atualizado } = {}, agora = new Date()) {
  if (estado === 'fazendo') return { tipo: 'trabalhando', texto: 'Começando…' };
  if (estado !== 'na-fila') return null;
  const volta = retomarEm ? new Date(retomarEm) : null;
  if (!volta || !(volta > agora)) return { tipo: 'trabalhando', texto: agora - new Date(atualizado ?? agora) > DEMOROU ? 'Esperando a vez…' : 'Começando…' };
  const hora = volta.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  const quando = volta.toDateString() === agora.toDateString() ? `às ${hora}` : `em ${volta.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}, às ${hora}`;
  return { tipo: 'volta', texto: `${String(motivo ?? '').startsWith('limite') ? 'O limite de uso acabou. ' : ''}Continuo sozinho ${quando}.` };
}
// A bolinha da lista de conversas: quem está com o card agora. Terminado não leva nenhuma.
export const BOLINHA = Object.freeze({ trabalhando: 'Trabalhando', voce: 'Esperando você', fila: 'Na fila' });
export function bolinhaDoCard({ estado, esperandoVoce } = {}) {
  if (esperandoVoce === true || ['spec-para-aprovar', 'travou', 'pr-pronta', 'conferir'].includes(estado)) return 'voce';
  if (['grill', 'produto', 'fazendo'].includes(estado)) return 'trabalhando';
  return estado === 'na-fila' ? 'fila' : null;
}
// O que os testes e a conferência acharam, no card concluído, em palavras de gente (antes "QA: nada barrado"); etapa que
// nunca fechou fica de fora.
const BARREIRA = { qa: ['Testes', 'pediram ajuste', 'passaram de primeira'], review: ['Conferência', 'pediu ajuste', 'sem pedido de ajuste'] };
export function linhaDeBarreira(barrou) {
  const partes = Object.entries(BARREIRA).filter(([k]) => typeof barrou?.[k] === 'boolean').map(([k, [nome, sim, nao]]) => `${nome}: ${barrou[k] ? sim : nao}`);
  return partes.join(' · ');
}
export const rotuloDaEtapa = (etapa) => ROTULO_ETAPA[etapa] ?? String(etapa);

// Os passos do card para a peça de passos (passos-trilho.mjs). Etapa pulada não entra. Etapa feita que deixou um arquivo
// (`arquivos`) leva o link que abre ele; `ms` é o tempo da etapa, quando o servidor o manda.
const ARQUIVO_DA_ETAPA = { grill: ['decisoes', 'Ver as decisões'], produto: ['spec', 'Ver o plano'] };
export function passosDoCard(etapas, arquivos = null) {
  return (Array.isArray(etapas) ? etapas : []).filter((e) => e && ESTADOS.includes(e.estado)).map((e) => {
    const [chave, texto] = (e.estado === 'feita' && Object.hasOwn(ARQUIVO_DA_ETAPA, e.etapa) && ARQUIVO_DA_ETAPA[e.etapa]) || [];
    return { id: e.etapa, nome: rotuloDaEtapa(e.etapa), estado: e.estado, ...(Number.isFinite(e.ms) && e.ms >= 0 && { ms: e.ms }), ...(chave && arquivos?.[chave] && { link: { chave, texto } }) };
  });
}
// Quem está com o card, para a cor e o texto da peça: travou, esperando o dono (aprovar o plano, responder, revisar a PR),
// pronto, ou trabalhando. Cancelado e na fila não respiram: situação nula, só o texto.
export function situacaoDoCard({ card, perguntaAberta } = {}) {
  const estado = card?.estado;
  if (estado === 'cancelado') return { situacao: null, rotulo: 'Cancelado' };
  if (estado === 'feito') return { situacao: 'pronto', rotulo: 'Pronto' };
  // Parado pelo Parar do dono: espera você (a próxima mensagem segue), não é erro. Travado com pergunta aberta (a de desfazer,
  // quando o QA quer desfazer o que o dono pediu): espera a resposta dele, também não é erro.
  if (estado === 'travou') return card?.parado === true ? { situacao: 'voce', rotulo: 'Parado' } : perguntaAberta?.id ? { situacao: 'voce', rotulo: 'Esperando você' } : { situacao: 'travou', rotulo: 'Travou' };
  if (card?.esperandoVoce === true || Boolean(perguntaAberta?.id) || ['spec-para-aprovar', 'pr-pronta'].includes(estado)) return { situacao: 'voce', rotulo: 'Esperando você' };
  if (estado === 'na-fila') return { situacao: null, rotulo: 'Na fila' };
  // O card com a PR pronta voltou só para responder ao dono (`respondendo`, do servidor): as etapas seguem todas feitas e o fim do
  // trilho diz o que ele faz, não "Fazer".
  if (card?.respondendo === true) return { situacao: 'trabalhando', rotulo: 'Respondendo' };
  return { situacao: 'trabalhando', rotulo: 'Trabalhando' };
}

// A pergunta do agente vira uma fala da conversa, uma por vez (conversa.js desenha). `valor` é o rótulo como o agente mandou, e é
// ele que volta na resposta; `rotulo` sai sem a marca "(Recommended)", que vira `recomendada`.
const RECOMENDADA = /\s*\((?:recommended|recomendad[oa])\)/i;
export function opcoesDaPergunta(p) {
  return (Array.isArray(p?.options) ? p.options : []).filter((o) => typeof o?.label === 'string' && o.label.trim())
    .map((o) => ({ valor: o.label, rotulo: o.label.replace(RECOMENDADA, '').trim(), descricao: typeof o.description === 'string' ? o.description : '', recomendada: RECOMENDADA.test(o.label) }));
}
export const semMarca = (texto) => String(texto ?? '').replace(new RegExp(RECOMENDADA.source, 'gi'), '');
// As respostas dadas em ordem, no formato do AskUserQuestion: { [question]: texto }.
export const respostasEmOrdem = (perguntas, textos) => Object.fromEntries((perguntas ?? []).map((p, i) => [p.question, textos[i]]).filter(([, v]) => typeof v === 'string' && v));

// ---- QA, Review e achados em discordância. Todo texto que veio de arquivo do card entra escapado. ----
// QA e Review são uma linha cada, recolhida: o sinal (cor só nele), a frase, e um chevron do details. O que falhou (ou é grave)
// abre sozinho; `aberto` (a escolha da pessoa) e `todos` ("Ver todos") vêm de conversa.js, que os guarda por card, etapa e rodada.
const plural = (n, um, varios) => (n === 1 ? um : varios);
const linha = (ok, frase) => `<summary><span class="es-sinal ${ok ? 'ok' : 'falha'}" aria-hidden="true">${ok ? '✓' : '✗'}</span><span class="es-frase">${escapar(frase)}</span></summary>`;
const verTodos = (n) => `<button type="button" class="es-ver-todos" data-ver-todos>Ver todos (${n})</button>`;

// `criterios`: [{ numero, passou, titulo, evidencia }]. `prints`: os nomes em prints/, só para contar no link da página de prints.
export function qaHtml({ criterios, prints, numero, aberto, todos = false } = {}) {
  const lista = (Array.isArray(criterios) ? criterios : []).filter(Boolean), imagens = Array.isArray(prints) ? prints : [];
  if (!lista.length && !imagens.length) return '';
  const falhas = lista.filter((c) => !c.passou), mostrados = falhas.length && !todos ? falhas : lista;
  const frase = falhas.length ? `Testes: ${falhas.length} de ${lista.length} ${plural(falhas.length, 'falhou', 'falharam')}` : `Testes: ${lista.length} de ${lista.length} ${plural(lista.length, 'passou', 'passaram')}`;
  const itens = mostrados.map((c) => `<li class="es-criterio ${c.passou ? 'passou' : 'falhou'}"><span class="es-marca-q" aria-label="${c.passou ? 'Passou' : 'Falhou'}">${c.passou ? '✓' : '✗'}</span><div class="es-criterio-txt"><strong>C${escapar(c.numero ?? '')} ${escapar(c.titulo ?? '')}</strong>${c.evidencia ? `<span class="es-evidencia">${escapar(c.evidencia)}</span>` : ''}${c.pendente ? '<span class="es-evidencia">conferir no ar</span>' : ''}</div></li>`).join('');
  const corpo = `${itens ? `<ul class="es-criterios">${itens}</ul>` : ''}${falhas.length && !todos && lista.length > falhas.length ? verTodos(lista.length) : ''}`;
  // Rodada nova ainda sem critério (o qa.md anterior já foi guardado): só o link dos prints que existem.
  const link = imagens.length ? `<a class="es-link-prints" href="/card/${encodeURIComponent(numero)}/prints" target="_blank" rel="noopener noreferrer">Ver prints (${imagens.length})</a>` : '';
  if (!lista.length) return `<div class="es-recolhe es-qa"><p class="es-simples"><span class="es-frase">Prints do teste</span></p>${link}</div>`;
  return `<div class="es-recolhe es-qa${link ? ' com-link' : ''}"><details${aberto ?? falhas.length > 0 ? ' open' : ''}>${linha(!falhas.length, frase)}${corpo}</details>${link}</div>`;
}

// Tela proposta do Design: a miniatura da própria tela, e o link que a abre inteira em outra aba (cobre a miniatura toda). O iframe é só
// para ver: `inert` tira foco e clique, o sandbox é só allow-scripts (nunca allow-same-origin) e a rota ainda manda a CSP sandbox dela,
// então a página roda sem ler o painel, os cookies ou a API. `versao` (arquivos.designVersao) entra como `&v=`, que a rota ignora: o
// endereço muda quando o Design reescreve a tela.
const urlDoDesign = (numero, versao) => `/api/esteira/design?numero=${encodeURIComponent(numero)}${versao != null ? `&v=${encodeURIComponent(versao)}` : ''}`;
export function designHtml(numero, versao) {
  const url = escapar(urlDoDesign(numero, versao));
  return `<div class="es-mini"><div class="es-mini-tela"><iframe sandbox="allow-scripts" src="${url}" title="Miniatura da tela" referrerpolicy="no-referrer" tabindex="-1" aria-hidden="true" inert></iframe></div><a class="es-tela" href="${url}" target="_blank" rel="noopener noreferrer" aria-label="Abrir a tela (abre em outra aba)"><span>Abrir a tela</span><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 12 12 4M5.5 4H12v6.5"/></svg></a></div>`;
}

// `achados`: [{ id, bloqueante, local, texto }]; os bloqueantes primeiro. `existe`: o review.md já foi escrito.
export function achadosHtml(achados, { existe = false, aberto, todos = false } = {}) {
  const lista = (Array.isArray(achados) ? achados : []).filter(Boolean);
  if (!lista.length) return existe ? `<div class="es-recolhe es-review"><p class="es-simples"><span class="es-sinal ok" aria-hidden="true">✓</span><span class="es-frase">Conferência: nada a corrigir</span></p></div>` : '';
  const graves = lista.filter((a) => a.bloqueante), leves = lista.filter((a) => !a.bloqueante);
  const ordenados = [...graves, ...leves], mostrados = graves.length && !todos ? graves : ordenados;
  const frase = graves.length ? `Conferência: ${graves.length} ${plural(graves.length, 'problema', 'problemas')} para corrigir` : `Conferência: nada grave, ${leves.length} ${plural(leves.length, 'observação', 'observações')}`;
  const itens = mostrados.map((a) => `<li class="es-achado ${a.bloqueante ? 'bloqueante' : 'leve'}"><span class="es-etiqueta">${a.bloqueante ? 'Bloqueante' : 'Leve'}</span><div class="es-achado-txt"><strong>${escapar(a.id ?? '')} <code>${escapar(a.local ?? '')}</code></strong><span>${escapar(a.texto ?? '')}</span></div></li>`).join('');
  return `<div class="es-recolhe es-review"><details${aberto ?? graves.length > 0 ? ' open' : ''}>${linha(!graves.length, frase)}<ul class="es-achados">${itens}</ul>${graves.length && !todos && leves.length ? verTodos(lista.length) : ''}</details></div>`;
}

// Um achado de que o Dev discorda: o motivo dele e as duas decisões do dono, com um "Por quê" opcional.
export function discordanciaHtml({ achado, motivo, local = '', texto = '' }) {
  const id = escapar(achado ?? '');
  return `<form class="es-discorda" data-achado="${id}" novalidate><p class="es-discorda-q"><strong>${id}</strong>${local ? ` <code>${escapar(local)}</code>` : ''}${texto ? ` ${escapar(texto)}` : ''}</p><p class="es-discorda-motivo"><span class="es-etiqueta">O Dev discorda</span> ${escapar(motivo ?? '')}</p><label class="es-outro"><span>Por quê</span><input type="text" name="porque-${id}" maxlength="4000" autocomplete="off" placeholder="Opcional"></label><div class="es-acoes"><button type="button" class="es-secundario" data-decisao="manter">Manter achado</button><button type="button" class="es-secundario" data-decisao="descartar">Descartar achado</button></div></form>`;
}

// [Retomar] de um card parado ou travado sem discordância pendente. Para mudar algo, a pessoa escreve no campo da conversa.
export function retomarHtml() {
  return '<div class="es-retomar"><button type="button" class="es-secundario">Retomar</button><span>ou escreva abaixo o que mudar</span></div>';
}

// Comentário de terceiro na PR (o vigia o grava; o dono decide). Tudo escapado; o link só vale para https://github.com/.
// `decidido`: 'atendido' | 'ignorado' troca os botões pelo resultado.
export function comentarioHtml({ id, autor, texto, url, local } = {}, { decidido = null } = {}) {
  const link = typeof url === 'string' && url.startsWith('https://github.com/') ? `<a class="es-link" href="${escapar(url)}" target="_blank" rel="noopener noreferrer">ver no GitHub</a>` : '';
  const fim = decidido === 'atendido' ? '<span class="es-etiqueta es-decidido">Atendido</span>' : decidido === 'ignorado' ? '<span class="es-etiqueta es-decidido">Ignorado</span>'
    : `<button type="button" class="primary-button" data-acao="atender" data-id="${escapar(id ?? '')}">Atender</button><button type="button" class="es-secundario" data-acao="ignorar" data-id="${escapar(id ?? '')}">Ignorar</button>`;
  return `<article class="es-comentario" data-id="${escapar(id ?? '')}"><p class="es-comentario-quem"><strong>Comentário de ${escapar(autor ?? '')}</strong>${local ? ` <code>${escapar(local)}</code>` : ''}</p><p class="es-comentario-texto">${escapar(texto ?? '')}</p><div class="es-acoes">${fim}${link}</div></article>`;
}

// ---- Linhas de andamento e fase do servidor (o card as manda; o servidor antigo não manda nada, e a tela fica como era) ----
const SO_CAMINHO = /^\/(?![/\\])[^\s\u0000-\u001f]*$/;
// Só caminho do painel ou endereço https do GitHub viram link; qualquer outra coisa fica sem link. `link` é texto ou { texto, url }.
export function linkDoAndamento(link) {
  const url = typeof link === 'string' ? link : typeof link?.url === 'string' ? link.url : null;
  if (!url) return null;
  const texto = typeof link?.texto === 'string' && link.texto.trim() ? link.texto.trim() : /\/pull\/\d+$/.test(url) ? 'Ver as mudanças' : 'Abrir';
  if (SO_CAMINHO.test(url)) return { texto, href: url };
  try { const u = new URL(url); return u.protocol === 'https:' && u.hostname === 'github.com' ? { texto, href: u.href } : null; } catch { return null; }
}
const horaBrt = (ms) => new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(ms);
// A fase viva do servidor: { nome, texto, desde } ou null; `desde` vem em ms. Sem texto ou sem hora de começo, não há o que mostrar.
export function faseViva(fase) {
  const desde = typeof fase?.desde === 'number' ? fase.desde : Date.parse(fase?.desde);
  if (typeof fase?.texto !== 'string' || !fase.texto.trim() || !Number.isFinite(desde)) return null;
  return { nome: typeof fase.nome === 'string' ? fase.nome : '', texto: fase.texto.trim(), desde };
}
// As linhas prontas para a tela, na ordem recebida (a do servidor: mais velha primeiro). Enquanto a fase está viva, a linha que
// começa com o texto dela ("Rodando os testes" e "Rodando os testes do que mudou.") fica de fora: só o cartão aparece, e a linha entra quando a fase acaba.
export function linhasDeAndamento(andamento, fase = null) {
  const viva = faseViva(fase);
  const linhas = (Array.isArray(andamento) ? andamento : []).filter((e) => e && typeof e.texto === 'string' && e.texto.trim() && Number.isFinite(Date.parse(e.quando)))
    .slice(-60).map((e, i) => {
      const ms = Date.parse(e.quando), texto = e.texto.trim();
      return { id: String(e.id ?? `${i}:${ms}`), texto, ms, hora: horaBrt(ms), link: linkDoAndamento(e.link), noAr: /^Está no ar\b/.test(texto), etapa: e.etapa === true };
    });
  if (viva) {
    const i = linhas.findLastIndex((l) => l.texto.startsWith(viva.texto) && l.ms >= viva.desde - 30_000);
    if (i >= 0) linhas.splice(i, 1);
  }
  return linhas;
}

// ---- Nível do card e o que a etapa gastou (o servidor antigo não manda nada disso, e a tela fica como era) ----
export const NIVEIS_TELA = Object.freeze([
  { valor: 'rapida', rotulo: 'Rápida', frase: 'Faço e reviso.' },
  { valor: 'normal', rotulo: 'Normal', frase: 'Faço, testo o que mudou e reviso.' },
  { valor: 'cuidadosa', rotulo: 'Cuidadosa', frase: 'Faço, testo tudo e reviso com atenção à segurança.' },
]);
// `valor` desconhecido (ou ausente) não mostra nada; `pode` só vale com `podeTrocarNivel === true`.
export function nivelDoCard(c) {
  const n = typeof c?.nivel === 'string' ? NIVEIS_TELA.find((x) => x.valor === c.nivel) : null;
  return n ? { valor: n.valor, rotulo: n.rotulo, pode: c.podeTrocarNivel === true } : null;
}
// `emLinha`: sem poder trocar o nível vai para dentro da lista de passos, como a linha "Nível: Normal".
export function nivelHtml(n, { aberto = false, enviando = false, emLinha = false } = {}) {
  if (!n) return '';
  const nome = `<span class="es-nivel-nome">${escapar(n.rotulo)}</span>`;
  const dentro = n.pode ? `<button type="button" class="es-nivel-trocar" aria-expanded="${aberto}" aria-haspopup="true" aria-label="Nível: ${escapar(n.rotulo)}. Trocar"${enviando ? ' disabled' : ''}>${nome}${ICONE_SETA}</button>` : nome;
  if (emLinha && !n.pode) return `<span class="es-nivel es-nivel-linha">Nível: ${nome}</span>`;
  return `<span class="es-nivel" role="group" aria-label="Nível da tarefa">${dentro}</span>`;
}
// Três opções de um grupo de rádio: Tab chega em cada uma, e as setas (conversa.js) andam entre elas.
export function opcoesDeNivelHtml(atual, { enviando = false } = {}) {
  const itens = NIVEIS_TELA.map((n) => `<button type="button" role="radio" class="es-opcao es-nivel-opcao" data-nivel="${n.valor}" aria-checked="${n.valor === atual}"${enviando ? ' disabled' : ''}><span class="es-opcao-rotulo">${n.rotulo}</span><span class="es-opcao-desc">${n.frase}</span></button>`).join('');
  return `<div class="es-nivel-opcoes" role="radiogroup" aria-label="Nível da tarefa">${itens}</div>`;
}
const finito = (x) => Number.isFinite(x) && x >= 0;
// "820 mil tokens", "1,3 mi tokens": compacto, para a linha técnica do card.
const tokensCompactos = (n) => {
  if (n < 1000) return `${n} ${n === 1 ? 'token' : 'tokens'}`;
  if (n < 999_500) return `${Math.round(n / 1000)} mil tokens`;
  return `${String(Math.round(n / 100_000) / 10).replace('.', ',')} mi tokens`;
};
// "Levou 24 min de trabalho." Com os detalhes técnicos ligados (preferência da pessoa): "Levou 24 min de trabalho · 1,3 mi
// tokens · 85% cache." A soma dos quatro campos; sem dado, nada. Sem o modo técnico não há token na tela.
export function linhaDeGasto(g, { tecnico = false } = {}) {
  if (!g || typeof g !== 'object') return null;
  const campos = [g.entrada, g.cacheLido, g.cacheEscrito, g.saida];
  const tokens = campos.every(finito) ? Math.round(campos.reduce((a, b) => a + b, 0)) : null;
  const ms = finito(g.ms) ? g.ms : null;
  if (!ms && !tokens) return null;
  const partes = [ms ? `Levou ${tempoEmPalavras(ms)} de trabalho` : 'Levou pouco tempo'];
  if (tecnico && tokens) {
    partes.push(tokensCompactos(tokens));
    if (g.cacheLido > 0) partes.push(`${Math.round(g.cacheLido / tokens * 100)}% cache`);
  } else if (!ms) return null;
  return `${partes.join(' · ')}.`;
}

// ---- O topo do card: a linha embaixo do trilho e o painel "Entregas do plano" (a API manda `entregas`; card antigo, null) ----
// "C1–C5", "C6, C8–C9": os critérios de uma entrega em faixas. Sem critério, ''.
export function faixaDeCriterios(nums) {
  const l = [...new Set((Array.isArray(nums) ? nums : []).filter((n) => Number.isInteger(n) && n > 0))].sort((a, b) => a - b);
  const partes = [];
  for (let i = 0; i < l.length; i++) {
    let j = i; while (j + 1 < l.length && l[j + 1] === l[j] + 1) j++;
    partes.push(j > i ? `C${l[i]}–C${l[j]}` : `C${l[i]}`); i = j;
  }
  return partes.join(', ');
}
// O endereço do commit no GitHub: só com repo `dono/nome` e um sha de verdade. Senão, null (o commit vai sem link).
export function urlDoCommit(repo, sha) {
  if (typeof repo !== 'string' || !/^[\w-][\w.-]*\/[\w-][\w.-]*$/.test(repo) || typeof sha !== 'string' || !/^[0-9a-f]{7,40}$/i.test(sha)) return null;
  return `https://github.com/${repo}/commit/${sha}`;
}
const ESTADOS_ENTREGA = ['feita', 'fazendo', 'falta'];
const CHIP = { feita: 'Feita', fazendo: 'Fazendo', falta: 'Falta' };
// A lista que a tela usa: só itens com título e estado conhecido. null quando não há lista.
export function entregasDaApi(e) {
  const itens = (Array.isArray(e?.itens) ? e.itens : []).filter((i) => i && typeof i.titulo === 'string' && i.titulo.trim() && ESTADOS_ENTREGA.includes(i.estado));
  return itens.length ? itens : null;
}
// Embaixo do trilho: "Fazendo a entrega 3 de 5 · Etapa 5 de 8". `passos`: os de passosDoCard (sem as puladas).
export function linhaDoTopo(passos, entregas) {
  const lista = (Array.isArray(passos) ? passos : []).filter((p) => p && ESTADOS.includes(p.estado));
  const i = lista.findIndex((p) => p.estado === 'agora');
  const etapa = i >= 0 ? `Etapa ${i + 1} de ${lista.length}` : '';
  const itens = entregasDaApi(entregas), partes = [];
  if (itens) {
    const fazendo = itens.map((x, k) => (x.estado === 'fazendo' ? k + 1 : 0)).filter(Boolean), feitas = itens.filter((x) => x.estado === 'feita').length;
    if (fazendo.length === 1) partes.push(`Fazendo a entrega ${fazendo[0]} de ${itens.length}`);
    else if (fazendo.length > 1) partes.push(`Fazendo as entregas ${fazendo.slice(0, -1).join(', ')} e ${fazendo.at(-1)} de ${itens.length}`);
    else if (feitas === itens.length) partes.push(`${feitas} de ${itens.length} entregas feitas`);
  }
  if (etapa) partes.push(etapa);
  return partes.join(' · ');
}
// O painel: cabeçalho (botão que abre e fecha, "2 de 5", a barrinha e o encaixe do link das mudanças) e um cartão por entrega.
// Tudo que veio do spec entra escapado; o commit só vira link pelo urlDoCommit.
export function entregasHtml(entregas, { aberto = true, repo = null } = {}) {
  const itens = entregasDaApi(entregas);
  if (!itens) return '';
  const feitas = itens.filter((x) => x.estado === 'feita').length;
  const barra = itens.map((x) => `<i class="${x.estado}"></i>`).join('');
  const cartoes = itens.map((x, k) => {
    const n = String(Number.isInteger(x.numero) ? x.numero : k + 1).padStart(2, '0'), crit = faixaDeCriterios(x.criterios);
    const sha = typeof x.commit === 'string' && /^[0-9a-f]{7,40}$/i.test(x.commit) ? x.commit : null, url = sha && urlDoCommit(repo, sha);
    const commit = sha ? (url ? `<a class="en-commit" href="${escapar(url)}" target="_blank" rel="noopener noreferrer" title="Ver o commit">${escapar(sha.slice(0, 7))}</a>` : `<span class="en-commit">${escapar(sha.slice(0, 7))}</span>`) : '';
    return `<li class="en-item ${x.estado}"${x.estado === 'fazendo' ? ' aria-current="step"' : ''}><div class="en-item-topo"><span class="en-num">${n}</span><span class="en-chip">${CHIP[x.estado]}</span></div>`
      + `<p class="en-titulo">${escapar(x.titulo)}</p>${crit || commit ? `<div class="en-pe">${crit ? `<span class="en-crit" title="Critérios de aceite">${crit}</span>` : ''}${commit}</div>` : ''}</li>`;
  }).join('');
  const seta = '<svg class="en-seta" viewBox="0 0 12 12" aria-hidden="true" focusable="false"><path d="m2.5 4.5 3.5 3.5 3.5-3.5"/></svg>';
  return `<div class="en-cab"><button type="button" class="en-abre" aria-expanded="${aberto}" aria-controls="entregas-lista"><span class="en-nome">Entregas do plano</span>`
    + `<span class="en-conta">${feitas} de ${itens.length}</span><span class="en-barra" aria-hidden="true">${barra}</span>${seta}</button><span class="en-lado" data-encaixe="entregas-lado"></span></div>`
    + `<ol class="en-lista" id="entregas-lista"${aberto ? '' : ' hidden'}>${cartoes}</ol>`;
}
