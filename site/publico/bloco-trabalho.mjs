// O bloco de trabalho do chat (mockup aprovado em 19 dez 2026, variante B "por tarefa"): o agente trabalhando, com o rosto
// dele respirando e a frase do momento; dentro, os passos juntados pelo que ele está fazendo. Aqui só o cálculo, sem
// `document`: conversa.js desenha. Vale para todo agente e todo modelo: nada aqui olha nome de agente.
//
// As falas curtas do agente entre os passos (os eventos `texto`: "Rodando os testes do que mudou.", "Revisando o código.")
// viram títulos de grupo e os passos seguintes entram nele. A fala curta que fecha um grupo ("Testes passaram.") vira o
// selo dele. Sem nenhuma fala, o bloco é a lista simples de sempre.
import { tx, txDado } from './idioma.mjs';
import { fraseDoPasso, passoNaLista } from './cartao.mjs';
import { rotuloDaEtapa } from './esteira-conversa.mjs';
import { resumirComando } from './resumo-comando.mjs';
import { falhou } from './passos.mjs';
import { detalheVisivel } from './preferencias.mjs';

// Fala curta: uma linha só, até 160 letras (a mesma régua do balão curto do chat). Texto maior é o agente explicando: fica
// como texto dentro do grupo.
export const MAX_FALA = 160;
export const ehFala = (t) => typeof t === 'string' && t.trim().length > 0 && t.trim().length <= MAX_FALA && !t.trim().includes('\n');
const semPonto = (t) => t.trim().replace(/[.…:;,!]+$/, '');
const ehFerramenta = (p) => Boolean(p) && !p.texto && !p.divisor && !p.comentario && !p.reinicio;
// Resultado que não deu certo ("Um teste falhou. Voltei para arrumar.") não leva o selo verde.
const RUIM = /\b(falhou|falharam|erro|erros|problemas?|não consegui|travou|recusou)\b/i;
export const resultadoBom = (t) => !RUIM.test(String(t ?? ''));

const contar = (n, um, varios) => (n === 1 ? `1 ${um}` : `${n} ${varios}`);
export const textoDosPassos = (n) => contar(n, tx('passo'), tx('passos'));
export const textoDasFalhas = (n) => (n ? contar(n, tx('falhou'), tx('falharam')) : '');

// `passos`: a lista do turno (passos.mjs), na ordem, com a `decisao` de cada um (passos.mjs, comDecisao): o passo que espera
// o "sim" do dono (ou que ele recusou) não conta como falha. `fim`: o turno acabou. `resposta`: o texto da resposta gravada; o último
// texto dos passos que é ela mesma sai, para não aparecer duas vezes (no selo e no balão).
// Devolve { etapa, simples, grupos }: `etapa` é o nome da etapa da esteira (o primeiro divisor), `simples` diz que não há
// fala nenhuma (a lista vai sem grupos) e cada grupo tem { titulo, tipo, itens, passos, falhas, resultado, resultadoBom, atual }.
// O grupo sem fala antes ("Começando") tem `titulo` null; `tipo` 'etapa' é uma segunda etapa no mesmo turno.
export function montarBloco(passos, { fim = false, resposta = '' } = {}) {
  let lista = (Array.isArray(passos) ? passos : []).filter(Boolean);
  const ultimo = lista.at(-1), fala = String(resposta ?? '').trim();
  if (fim && ultimo?.texto && fala && fala.startsWith(ultimo.texto.trim())) lista = lista.slice(0, -1);
  // A etapa da esteira é a do último divisor. Com uma etapa só no começo, ela vai no topo do bloco ("Conferir · ..."); com
  // duas ou mais no mesmo turno, cada uma abre um grupo com o nome dela.
  const nomeDa = (p) => (p.etapa ? rotuloDaEtapa(p.etapa) : String(p.rotulo ?? '').replace(/^Começou a etapa /, ''));
  const divisores = lista.filter((p) => p.divisor);
  const etapa = divisores.length ? nomeDa(divisores.at(-1)) : null;
  const soNoTopo = divisores.length === 1 && lista[0].divisor;
  const grupos = [], novo = (titulo = null, tipo = null) => ({ titulo, tipo, itens: [], passos: 0, falhas: 0, resultado: null, resultadoBom: true });
  let g = novo();
  const fechar = () => { if (g.itens.length || g.titulo || g.resultado) grupos.push(g); };
  lista.forEach((p, i) => {
    if (p.divisor) {
      if (soNoTopo) return;
      fechar(); g = novo(nomeDa(p), 'etapa'); return;
    }
    if (p.texto && ehFala(p.texto)) {
      // Fecha o grupo a fala que vem depois de passos e antes de outra fala (ou no fim do turno). Ao vivo, a última fala é o
      // que ele começou agora: título.
      const prox = lista.slice(i + 1).find((x) => !x.comentario && !x.reinicio);
      const fecha = g.passos > 0 && !g.resultado && (prox ? Boolean(prox.divisor || (prox.texto && ehFala(prox.texto))) : fim);
      if (fecha) { g.resultado = semPonto(p.texto); g.resultadoBom = resultadoBom(p.texto); return; }
      fechar(); g = novo(semPonto(p.texto), 'fala'); return;
    }
    g.itens.push(p);
    if (ehFerramenta(p)) { g.passos++; if (falhou(p)) g.falhas++; }
  });
  fechar();
  const simples = !grupos.some((x) => x.titulo);
  return { etapa, simples, grupos: grupos.map((x, i) => ({ ...x, atual: !fim && i === grupos.length - 1 })) };
}

// A contagem no título do grupo: "6 passos"; o grupo atual ainda sem passo está "pensando"; o feito sem passo, nada.
export const contaDoGrupo = (g) => (g.passos ? textoDosPassos(g.passos) : g.atual ? tx('pensando') : '');

// O passo como a pessoa lê: o comando de shell vira frase de gente ("Rodando testes · 3 arquivos", resumo-comando.mjs) e o
// comando inteiro vai em `comando`, para o "ver comando" da linha. O Trace lê os passos crus e continua com o comando todo.
export function passoDeGente(p) {
  const q = passoNaLista(p);
  if (!q || q.texto || q.divisor || q.comentario || q.reinicio || fraseDoPasso(q.rotulo) !== 'Rodando um comando' || typeof q.detalhe !== 'string' || !q.detalhe.trim()) return q;
  const r = resumirComando(q.detalhe);
  // `gente`: o detalhe é frase ("3 arquivos", "Python"); no comando que não reconheci ele é o próprio comando, e fica em mono.
  return { ...q, rotulo: r.frase, detalhe: r.detalhe, comando: q.detalhe, ...(r.frase !== 'Rodando um comando' && { gente: true }) };
}

// A frase viva do topo do bloco e o detalhe dela (o arquivo, a busca, o resumo do comando), ao lado. `tecnico`: a preferência da pessoa.
export function fraseViva(passos, { parcial = '', tecnico } = {}) {
  const lista = (Array.isArray(passos) ? passos : []).filter((p) => p && !p.comentario && !p.reinicio);
  const rodando = lista.findLast((p) => ehFerramenta(p) && p.ok === undefined);
  if (rodando?.decisao) return { frase: tx('Esperando seu sim…'), detalhe: '' };
  if (rodando && !rodando.modelo) { const p = passoDeGente(rodando); return { frase: `${txDado(p.comando ? p.rotulo : fraseDoPasso(p.rotulo))}…`, detalhe: detalheVisivel(p, tecnico), ...(p.gente && { gente: true }) }; }
  if (String(parcial ?? '').trim()) return { frase: tx('Escrevendo a resposta…'), detalhe: '' };
  const ultimo = lista.findLast((p) => !p.divisor);
  if (ultimo?.texto && ehFala(ultimo.texto)) return { frase: `${semPonto(txDado(ultimo.texto))}…`, detalhe: '' };
  if (ultimo && ehFerramenta(ultimo) && ultimo.decisao?.estado === 'esperando') return { frase: tx('Esperando seu sim…'), detalhe: '' };
  if (ultimo && ehFerramenta(ultimo) && falhou(ultimo)) return { frase: tx('Um passo falhou; vendo o que fazer…'), detalhe: '' };
  return { frase: tx('Pensando…'), detalhe: '' };
}

// Ícones dos passos (traço de 24px, sem preenchimento), pela frase do passo. Só constantes: entram por innerHTML.
export const ICONES = Object.freeze({
  arq: 'M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5M9 13h6M9 17h4',
  busca: 'M11 4a7 7 0 1 0 0 14a7 7 0 1 0 0-14zM20 20l-4.2-4.2',
  plano: 'M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01',
  edit: 'M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4',
  term: 'M4 5h16v14H4zM8 10l2.5 2L8 14M13 15h3',
  nav: 'M3 5h18v14H3zM3 9h18M6 7h.01M9 7h.01',
  web: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18zM3 12h18M12 3c3 3.5 3 14.5 0 18M12 3c-3 3.5-3 14.5 0 18',
  pag: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
  agenda: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
  email: 'M3 6h18v12H3zM3 7l9 6 9-6',
  nota: 'M6 3h12v18l-6-4-6 4z',
  pin: 'M12 21s7-6.3 7-12a7 7 0 1 0-14 0c0 5.7 7 12 7 12zM12 7a2 2 0 1 0 0 4a2 2 0 1 0 0-4z',
  rasc: 'M14 4l6 6M4 20l1-5L15 5l4 4L9 19zM13 20h7',
  pensar: 'M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z',
  erro: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18zM9 9l6 6M15 9l-6 6',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  ponto: 'M12 9.5a2.5 2.5 0 1 0 0 5a2.5 2.5 0 1 0 0-5z',
  aviso: 'M12 3l10 18H2zM12 10v5M12 18h.01',
  chev: 'M9 6l6 6-6 6',
  // O passo que um pedido de aprovação segurou (passos.mjs, decisaoDoPasso): o relógio enquanto espera, o traço se não foi feito.
  relogio: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18zM12 7.5V12l3 2',
  barrado: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18zM8 12h8',
  // O painel reiniciou no meio do turno (retomar-chat.mjs): a volta, não um passo.
  reinicio: 'M20 12a8 8 0 1 1-2.4-5.7M20 4v4.5h-4.5',
});
const POR_FRASE = {
  'Lendo arquivos': 'arq', 'Gerando o arquivo': 'arq', 'Editando arquivos': 'edit', 'Procurando nos arquivos': 'busca',
  'Rodando um comando': 'term', 'Lendo a saída de um comando': 'term', 'Acompanhando um comando': 'term', 'Parando um comando': 'term',
  'Usando o navegador': 'nav', 'Pesquisando na web': 'web', 'Pesquisando o nicho': 'web', 'Lendo uma página': 'pag',
  'Olhando a agenda': 'agenda', 'Mexendo na agenda': 'agenda', 'Lendo o e-mail': 'email', 'Mandando o e-mail': 'email',
  'Lendo as anotações': 'nota', 'Anotando': 'nota', 'Anotando uma preferência': 'nota', 'Olhando os lembretes': 'nota',
  'Montando o plano': 'plano', 'Organizando as tarefas': 'plano', 'Olhando a prospecção': 'plano',
  'Chamada ao modelo': 'pensar', 'Buscando lojas no Maps': 'pin', 'Escrevendo um rascunho': 'rasc',
};
const ICONE_DA_DECISAO = { esperando: 'relogio', pediu: 'relogio', aceito: 'check', recusado: 'barrado', expirado: 'barrado' };
export function iconeDoPasso(p) {
  if (p?.decisao) return ICONE_DA_DECISAO[p.decisao.estado] ?? 'relogio';
  if (p?.ok === false) return 'erro';
  if (p?.comando) return 'term';
  return POR_FRASE[fraseDoPasso(p?.rotulo)] ?? 'ponto';
}
export const svgDoIcone = (nome, classe = '') => `<svg class="${classe}" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="${ICONES[nome] ?? ICONES.ponto}"/></svg>`;

// A linha de andamento do servidor que é um resultado ("Testes passaram.", "Está no ar.") leva o check verde.
const RESULTADO = /^(testes passaram|está no ar|entrou na main|pronto para você ver)\b/i;
export const linhaDeResultado = (texto) => RESULTADO.test(String(texto ?? '').trim());
