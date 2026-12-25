// Lógica pura da fila de propostas: rótulos, filtro e textos. Sem DOM.
export const ROTULOS = { linha: 'Linha para a memória', skill: 'Nova skill', cron: 'Nova rotina', edicao: 'Edição de arquivo', arquivo: 'Anexo para o projeto', script: 'Script de skill', arquivar: 'Arquivar arquivo parado' };
export const tipoDe = p => ['skill', 'cron', 'edicao', 'arquivo', 'script', 'arquivar'].includes(p?.tipo) ? p.tipo : 'linha';
export function destino(p) {
  const tipo = tipoDe(p);
  if (tipo === 'skill') return `Skills/${p.nome}/SKILL.md`;
  if (tipo === 'cron') return 'config/crons.json';
  return p.caminho || '';
}
export function filtrarPorSkill(pendentes, skill) {
  if (!skill) return pendentes;
  const prefixo = `Skills/${skill}/`;
  return pendentes.filter(p => (typeof p.caminho === 'string' && p.caminho.startsWith(prefixo)) || (tipoDe(p) === 'skill' && p.nome === skill));
}
// Edição de arquivo que mudou desde a proposta não se aprova: peça outra.
export const podeAprovar = p => !(tipoDe(p) === 'edicao' && p.mudou);
export function textoDaEspera(espera) {
  if (!espera || typeof espera !== 'object' || Array.isArray(espera)) return '';
  return Object.entries(espera).map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(', ') : typeof v === 'string' ? v : JSON.stringify(v)}`).join('; ');
}
export function linhasDoCaso(caso) {
  return [
    `Caso: ${caso?.nome ?? '(sem nome)'}`,
    `Pedido: ${caso?.pedido ?? '(sem pedido)'}`,
    `Espera: ${textoDaEspera(caso?.espera)}`,
  ];
}
export function linhasDosCasos(casos) {
  return (Array.isArray(casos) ? casos : []).flatMap((c) => linhasDoCaso(c));
}
// O idioma da página, como em site/publico/idioma.mjs; no servidor, português.
const LOCALE = globalThis.document?.documentElement?.lang || 'pt-BR';
export function quando(iso) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString(LOCALE, { dateStyle: 'short', timeStyle: 'short', timeZone: fuso() });
}
// Os status são os de ops/empresa/git-sync.mjs: ok, limpo, offline, conflito, ocupado; e 'falhou' quando o sync lançou.
import { fuso } from "./fuso.mjs";
export const textoAprovada = commit => ['ok', 'limpo'].includes(commit)
  ? 'Aprovada e commitada.'
  : commit === 'offline' ? 'Aprovada e commitada aqui. O envio ao GitHub sai quando a rede voltar.'
  : `Aprovada e gravada. O commit sai depois (${commit || 'pendente'}).`;

// Colheita da semana (texto de ops/empresa/colheita.mjs formatar) em grupos, para a gaveta mostrar por tipo.
// Linha que não segue nenhum formato vai para `outros`, então nada some.
export function agruparColheita(texto) {
  const g = { propostas: [], erros: [], skills: [], numeros: [], lint: [], outros: [] };
  for (const bruta of String(texto ?? '').split('\n')) {
    const linha = bruta.trim();
    if (!linha || /^Colheita da semana:?$/.test(linha)) continue;
    let m;
    if ((m = linha.match(/^\d+\. Proposta de @(\S+) \(([^)]+)\): (.*)$/))) g.propostas.push({ pessoa: m[1], tipo: m[2], alvo: m[3] });
    else if ((m = linha.match(/^\d+\. Ainda vale\? \(([^)]*)\) (.*)$/))) g.propostas.push({ pessoa: '', tipo: 'ainda vale?', alvo: m[1], resumo: m[2] });
    else if ((m = linha.match(/^\d+\. Erro repetido: (.+?), (\d+) vezes?, (\d+) pessoas?, (.+)$/))) g.erros.push({ nome: m[1], vezes: +m[2], pessoas: +m[3], periodo: m[4] });
    else if ((m = linha.match(/^\d+\. Skill (\S+): (?:caso\(s\) (.+) falharam|falhou) \((.+)\)$/))) g.skills.push({ nome: m[1], casos: m[2] ? m[2].split(', ') : [], arquivo: m[3] });
    else if ((m = linha.match(/^\d+\. Na semana: (\d+) (.+)$/))) g.numeros.push({ valor: +m[1], rotulo: m[2] });
    else if ((m = linha.match(/^\d+\. Lint: (.*)$/))) g.lint.push({ texto: m[1] });
    else g.outros.push(linha);
  }
  return g;
}

// Diff por blocos: só as mudanças com `contexto` linhas ao redor. Trechos iguais viram `pulo`,
// e sequências longas de linhas só removidas ou só adicionadas viram `dobra` (as primeiras ficam visíveis).
export function blocosDoDiff(linhas, contexto = 2, visiveis = 4) {
  const mostrar = new Array(linhas.length).fill(false);
  linhas.forEach((l, i) => { if (l.tipo !== 'igual') for (let k = Math.max(0, i - contexto); k <= Math.min(linhas.length - 1, i + contexto); k++) mostrar[k] = true; });
  const saida = [];
  let puladas = 0, corrida = [];
  const fecharCorrida = () => {
    if (corrida.length > visiveis + 1) { saida.push(...corrida.slice(0, visiveis).map(l => ({ tipo: 'linha', linha: l })), { tipo: 'dobra', rotulo: corrida[0].tipo, linhas: corrida.slice(visiveis) }); }
    else saida.push(...corrida.map(l => ({ tipo: 'linha', linha: l })));
    corrida = [];
  };
  linhas.forEach((l, i) => {
    if (!mostrar[i]) { fecharCorrida(); puladas++; return; }
    if (puladas) { saida.push({ tipo: 'pulo', n: puladas }); puladas = 0; }
    if (l.tipo === 'igual') { fecharCorrida(); saida.push({ tipo: 'linha', linha: l }); }
    else { if (corrida.length && corrida[0].tipo !== l.tipo) fecharCorrida(); corrida.push(l); }
  });
  fecharCorrida();
  if (puladas) saida.push({ tipo: 'pulo', n: puladas });
  return saida;
}
export const contagemDoDiff = linhas => ({ adicionadas: linhas.filter(l => l.tipo === 'adicionada').length, removidas: linhas.filter(l => l.tipo === 'removida').length });

// Fato velho que a proposta substitui: "- data [tipo · até D · ...]: texto (via ...)" vira texto e prazo. O módulo de fatos não é servido ao navegador, por isso a leitura mínima fica aqui.
export function fatoSubstituido(linha) {
  const m = /^- \d{4}-\d{2}-\d{2}(?: \[(.*?)\])?:(?: (.*))?$/.exec(String(linha ?? ''));
  if (!m) return null;
  const ate = (m[1] ?? '').split(' · ').map(x => /^até (\d{4}-\d{2}-\d{2})$/.exec(x)?.[1]).find(Boolean) ?? null;
  const texto = (m[2] ?? '').replace(/\s*\(conf\. \d{4}-\d{2}-\d{2}\)$/, '').replace(/\s*\(via (?:@\S+?|coleta)\)$/, '');
  return { texto, ate };
}

// Linha de fato da proposta separada em campos, para o painel nunca mostrar colchete nem URL crua.
const TIPOS_DE_FATO = ['responsável', 'etapa', 'prazo', 'pendência', 'decisão', 'contato', 'contrato', 'regra'];
export function leituraDoFato(linha) {
  const m = /^- (\d{4}-\d{2}-\d{2})(?: \[(.*?)\])?:(?: (.*))?$/.exec(String(linha ?? ''));
  if (!m) return null;
  const f = { data: m[1], tipo: 'nota', ate: null, fonte: null, link: null, conferido: true, texto: '' };
  for (const p of (m[2] ?? '').split(' · ').filter(Boolean)) {
    const ate = /^até (\d{4}-\d{2}-\d{2})$/.exec(p), link = /^link (https:\/\/\S+)$/.exec(p);
    if (ate) f.ate = ate[1];
    else if (link) f.link ??= link[1];
    else if (p === 'não conferido') f.conferido = false;
    else if (TIPOS_DE_FATO.includes(p) && f.tipo === 'nota') f.tipo = p;
    else if (!/^(substituído|resolvido) /.test(p) && !p.startsWith('link ')) f.fonte = f.fonte ? f.fonte + ' · ' + p : p;
  }
  f.texto = (m[3] ?? '').replace(/\s*\(conf\. \d{4}-\d{2}-\d{2}\)$/, '').replace(/\s*\(via (?:@\S+?|coleta)\)$/, '');
  return f;
}
// "2026-12-20" em 20/12/2026 ou, na página em inglês, 12/20/2026.
export const dataCurta = dia => { if (!dia) return ''; const [a, m, d] = dia.split('-'); return (LOCALE.startsWith('en') ? [m, d, a] : [d, m, a]).join('/'); };
const maiuscula = t => t.charAt(0).toUpperCase() + t.slice(1);
// "Projects/assuntos-dos-donos/MEMORY.md" vira "Assuntos dos donos"; o caminho cru fica para o detalhe.
export function nomeDoDestino(caminho) {
  const c = String(caminho ?? '');
  if (c === 'MEMORY.md') return 'Memória da empresa';
  const m = /^(?:Projects|Spaces)\/([^/]+)\//.exec(c);
  return m ? maiuscula(m[1].replaceAll('-', ' ')) : c;
}
// O que o cartão, o aviso e o pop-up mostram: uma frase forte e itens "rótulo: valor".
export function resumoDaProposta(p) {
  const tipo = tipoDe(p), itens = [];
  const item = (rotulo, valor) => { if (valor) itens.push({ rotulo, valor }); };
  if (tipo !== 'linha') {
    const arquivo = destino(p).split('/').pop();
    const titulo = { skill: p.nome, cron: p.nome || p.pedido, script: p.resumo || p.acao, edicao: arquivo, arquivo, arquivar: arquivo }[tipo];
    item('Quando usar', p.quando); item('Horário', p.quandoTexto || p.horario); item('Vai para', tipo === 'arquivo' ? p.caminho : p.destino);
    return { titulo: titulo || ROTULOS[tipo], rotulo: ROTULOS[tipo], itens, link: null, fato: null };
  }
  const f = leituraDoFato(p.linha);
  if (!f) { item('Onde fica', nomeDoDestino(p.caminho)); return { titulo: String(p.linha ?? ''), rotulo: ROTULOS.linha, itens, link: null, fato: null }; }
  item('Prazo', dataCurta(f.ate)); item('Onde fica', nomeDoDestino(p.caminho));
  // Fonte da coleta: 'Gmail "assunto" de Nome (email)'. Quem mandou vira a linha "De".
  const origem = /^(\S+) "(.*)"(?: de (.+))?$/.exec(f.fonte ?? '');
  item('De', origem?.[3]); item('Fonte', origem ? `${origem[1]}: ${origem[2]}` : f.fonte);
  if (!f.conferido) item('Situação', 'não conferido');
  if (p.substitui) item('Substitui', fatoSubstituido(p.substitui)?.texto ?? p.substitui);
  if (p.existentes?.length) item('Atenção', 'já existe algo parecido');
  const canal = /^(\S+)/.exec(f.fonte ?? '')?.[1];
  return { titulo: f.texto || String(p.linha), rotulo: f.tipo === 'nota' ? ROTULOS.linha : maiuscula(f.tipo), itens, link: f.link ? { url: f.link, texto: canal ? 'Abrir em ' + canal : 'Abrir a fonte' } : null, fato: f };
}
