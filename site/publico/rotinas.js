// Tela Rotinas (peça 11): a semana em 5 colunas (Hoje, Amanhã e os três dias seguintes), cada uma em Manhã / Tarde / Noite,
// a faixa das que rodam o dia todo e a ficha lateral com o interruptor e a troca de horário. Só o dono chega aqui.
// O DOM sai de createElement/textContent: nada que venha do servidor vira HTML.
import { tx } from './idioma.mjs';
import { DIAS } from '/criar.mjs';
import { mostrarAviso } from '/toast.mjs';
import {
  dataCurta, diaDaSemana, diaEmPalavras, diasEmTexto, faixaDeDias, fraseDoCartao, horaSP, lerHorario, minutoSP, nomeDoDia, PALAVRA,
  parteDoDia, passadoCurto, proximaEmPalavras, quandoFoi, SEMANA, SEMANA_CURTA, somarDias, vezesDoDia, diasEntre,
} from '/rotinas-dia.mjs';

const $ = (id) => document.getElementById(id);
const NS = 'http://www.w3.org/2000/svg';
const MINUTO = 60000;
const DIAS_NA_TELA = 5;
const ANTES = -14, DEPOIS = 30;
const ICONE = {
  entregue: '<path d="m6.5 12.5 3.5 3.5 7.5-8"/>', nada: '<path d="M7.5 12h9"/>', 'sem entrega': '<path d="M12 7v6"/><path d="M12 16.8v.01"/>',
  falha: '<path d="m8 8 8 8M16 8l-8 8"/>', 'sem registro': '<path d="M9.8 9.6a2.3 2.3 0 1 1 3.2 2.1c-.6.3-1 .8-1 1.4v.3"/><path d="M12 16.8v.01"/>',
  previsto: '<circle cx="12" cy="12" r="4.5"/>', desligada: '<path d="M10 8.5v7M14 8.5v7"/>',
};
const ICONE_FICHA = {
  rotina: '<rect x="4" y="5" width="16" height="16" rx="3"/><path d="M8 3v4m8-4v4M4 11h16m-11 5h6"/>',
  lembrete: '<path d="M12 21s-6.5-5.6-6.5-10.5a6.5 6.5 0 0 1 13 0C18.5 15.4 12 21 12 21Z"/><circle cx="12" cy="10.5" r="2.3"/>',
  faixa: '<path d="M4.5 12a7.5 7.5 0 0 1 13-5.1L19.5 9M19.5 4v5h-5"/><path d="M19.5 12a7.5 7.5 0 0 1-13 5.1L4.5 15M4.5 20v-5h5"/>',
};
const RAIO = '<path d="M13 3 5 13.5h6L10 21l8-10.5h-6L13 3Z"/>';

let dados = null, csrf = null, desvio = 0, detalhe = null, aberta = null, origem = null, salvando = false, lendo = false;
let baseHorario = null, inicio = 0, escolhido = 0;

function elemento(tag, texto, classe) {
  const n = document.createElement(tag);
  if (texto !== undefined) n.textContent = texto;
  if (classe) n.className = classe;
  return n;
}
// Os caminhos são constantes do código acima: nunca texto do servidor.
function icone(caminhos) {
  const n = document.createElementNS(NS, 'svg');
  n.setAttribute('viewBox', '0 0 24 24'); n.setAttribute('aria-hidden', 'true'); n.innerHTML = caminhos;
  return n;
}

async function resposta(r) {
  if (r.status === 401) { location.href = '/entrar'; throw new Error(tx('Entre novamente.')); }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(d.erro || tx('Não foi possível concluir. Tente de novo.')), { status: r.status });
  return d;
}
const buscar = (rota) => fetch(rota, { cache: 'no-store' }).then(resposta);
const pedir = (rota, corpo) => fetch(rota, { method: 'POST', headers: { 'content-type': 'application/json', 'x-painel-csrf': csrf }, body: JSON.stringify(corpo) }).then(resposta);

const agoraIso = () => new Date(Date.now() + desvio).toISOString();
const pessoaNome = (id) => dados.pessoas.find((p) => p.id === id)?.nome ?? id;
const variasPessoas = () => dados.pessoas.length > 1;
const eventoDe = (id) => dados?.eventos?.find((x) => x.id === id);
const rotinaDe = (id) => eventoDe(id) ?? dados?.rotinas.find((x) => x.id === id);

// ---- rotinas por evento ----
function faixaDeEvento(r) {
  const li = elemento('li'), b = elemento('button', undefined, 'faixa');
  b.type = 'button'; b.dataset.rotina = r.id; b.dataset.foco = `${r.id}|evento`; b.dataset.ligada = String(r.ligada); b.dataset.evento = '';
  const hora = elemento('span', undefined, 'faixa-hora'); hora.append(icone(RAIO), elemento('span', r.ligada ? tx('A cada 15 min') : tx('Parada')));
  const u = !r.ligada ? { estado: 'desligada', texto: tx('Desligada') } : r.ultimas?.[0]?.resultado === 'falha' ? ultimaFrase(r) : { estado: 'entregue', texto: tx('Em dia') };
  const ult = elemento('span', undefined, 'faixa-ultima'); ult.dataset.estado = u.estado; ult.append(bola(u.estado), elemento('span', u.texto));
  b.append(hora, elemento('span', r.nome, 'faixa-nome'), elemento('span', r.quando, 'faixa-dias'), ult);
  b.setAttribute('aria-label', `${r.nome}. ${r.quando}. ${u.texto}.`);
  li.append(b);
  return li;
}
function desenharEventos() {
  const eventos = dados?.eventos ?? [];
  const temEventos = eventos.length > 0, temHorario = (dados?.rotinas ?? []).length > 0;
  $('eventos').hidden = !temEventos;
  $('horario-t').hidden = !temEventos || !temHorario;
  $('eventos-lista').replaceChildren(...eventos.map(faixaDeEvento));
  const nav = document.querySelector('.dias-nav');
  if (nav) nav.hidden = !temHorario;
  $('dias-tira').hidden = !temHorario;
  $('colunas').hidden = !temHorario;
  if (!temHorario) $('dia-todo').hidden = true;
}

function avatar(pessoa) { const a = elemento('span', pessoaNome(pessoa)[0].toUpperCase(), 'av'); a.setAttribute('aria-hidden', 'true'); return a; }
// A bolinha de estado: cheia = já rodou (verde deu certo, âmbar não entregou, rosa falhou); anel = ainda vai rodar; tracejada = desligada.
function bola(estado) { const i = elemento('i', undefined, 'bola'); i.dataset.estado = estado; i.setAttribute('aria-hidden', 'true'); return i; }
// A última vez em uma frase curta: "Entregue hoje às 09:00".
function ultimaFrase(r) {
  if (!r.ligada) return { estado: 'desligada', texto: tx('Desligada') };
  const u = r.ultimas[0];
  if (!u) return { estado: 'nunca', texto: r.deUmaVez ? tx('Ainda não tocou') : tx('Ainda não rodou') };
  return { estado: u.resultado, texto: `${PALAVRA[u.resultado] ?? tx('Rodou')} ${quandoFoi(u.quando, dados.dia)}` };
}

// ---- a semana ----
function faixaDoDia(r, h) {
  const li = elemento('li'), b = elemento('button', undefined, 'faixa');
  b.type = 'button'; b.dataset.rotina = r.id; b.dataset.foco = `${r.id}|faixa`; b.dataset.ligada = String(r.ligada); if (r.deUmaVez) b.dataset.umaVez = '';
  const u = ultimaFrase(r), ult = elemento('span', undefined, 'faixa-ultima'); ult.dataset.estado = u.estado;
  ult.append(bola(u.estado), elemento('span', u.texto));
  const dias = diasEmTexto(r, dados.dia, h);
  b.append(elemento('span', h.intervalo, 'faixa-hora'), elemento('span', r.nome, 'faixa-nome'), elemento('span', dias, 'faixa-dias'), ult);
  b.setAttribute('aria-label', `${r.nome}${variasPessoas() ? tx`, de ${pessoaNome(r.pessoa)}` : ''}. ${dias}, ${h.intervalo.toLowerCase()}. ${u.texto}.`);
  li.append(b);
  return li;
}

function cartao(r, x, estado, dia, k) {
  const li = elemento('li'), b = elemento('button', undefined, 'vez');
  b.type = 'button'; b.dataset.rotina = r.id; b.dataset.foco = `${r.id}|${dia}|${x.min}`; b.dataset.estado = estado; b.dataset.ligada = String(r.ligada);
  if (r.deUmaVez) b.dataset.lembrete = '';
  const texto = elemento('span', undefined, 'vez-texto');
  texto.append(elemento('span', r.nome, 'vez-nome'));
  if (variasPessoas()) texto.append(elemento('span', pessoaNome(r.pessoa), 'vez-quem'));
  const frase = fraseDoCartao(r, estado);
  if (frase) {
    const f = elemento('span', undefined, 'vez-frase');
    if (PALAVRA[estado] || !r.ligada) f.append(bola(estado));
    f.append(elemento('span', frase)); texto.append(f);
  }
  b.append(elemento('span', x.texto, 'vez-hora'), texto);
  const quando = k === 0 ? tx('hoje') : k === 1 ? tx('amanhã') : k === -1 ? tx('ontem') : SEMANA[diaDaSemana(dia)];
  b.setAttribute('aria-label', tx`${r.nome}${variasPessoas() ? tx`, de ${pessoaNome(r.pessoa)}` : ''}, ${quando} às ${x.texto}${frase ? `: ${frase}` : estado === 'previsto' ? tx(': ainda vai rodar') : ''}.`);
  li.append(b);
  return li;
}

function coluna(dia, i, ctx) {
  const k = diasEntre(ctx.hoje, dia);
  const col = elemento('section', undefined, 'coluna'); col.id = `dia-${dia}`; col.dataset.dia = dia;
  col.dataset.quando = k < 0 ? 'passou' : k === 0 ? 'hoje' : 'vem';
  if (i === escolhido) col.dataset.escolhido = '';
  col.setAttribute('aria-labelledby', `cab-${dia}`);
  const cab = elemento('h2', undefined, 'coluna-cab'); cab.id = `cab-${dia}`;
  const sub = k >= -1 && k <= 1 ? `${SEMANA[diaDaSemana(dia)]}, ${dataCurta(dia)}` : dataCurta(dia);
  cab.append(elemento('span', nomeDoDia(ctx.hoje, dia), 'coluna-nome'), elemento('span', sub, 'coluna-data'));

  const vezes = vezesDoDia(dados.rotinas, dia, ctx), corpo = elemento('div', undefined, 'coluna-corpo');
  if (!vezes.length) corpo.append(elemento('p', tx('Nada programado'), 'vazio'));
  let parte = null, ul = null, agoraPosto = k !== 0;
  const linhaAgora = () => { const d = elemento('div', undefined, 'agora'); d.setAttribute('aria-hidden', 'true'); d.append(elemento('span', tx`Agora, ${horaSP(agoraIso())}`)); return d; };
  for (const { r, x, estado } of vezes) {
    if (!agoraPosto && x.min > ctx.agoraMin) { corpo.append(linhaAgora()); agoraPosto = true; ul = null; }
    const p = parteDoDia(x.min);
    if (p !== parte) { parte = p; corpo.append(elemento('h3', p, 'parte')); ul = null; }
    if (!ul) { ul = elemento('ul', undefined, 'vezes'); corpo.append(ul); }
    ul.append(cartao(r, x, estado, dia, k));
  }
  if (!agoraPosto && vezes.length) corpo.append(linhaAgora());
  col.append(cab, corpo);
  return col;
}

function tira(dia, i, ctx) {
  const b = elemento('button', undefined, 'tira-dia'); b.type = 'button';
  b.dataset.foco = `tira|${dia}`; b.setAttribute('aria-controls', `dia-${dia}`); b.setAttribute('aria-pressed', String(i === escolhido));
  if (dia === ctx.hoje) b.dataset.hoje = '';
  const falhou = vezesDoDia(dados.rotinas, dia, ctx).some((v) => v.estado === 'falha');
  if (falhou) b.dataset.falhou = '';
  const k = diasEntre(ctx.hoje, dia), d = new Date(`${dia}T12:00:00Z`).getUTCDate();
  b.append(elemento('span', k >= -1 && k <= 1 ? nomeDoDia(ctx.hoje, dia) : `${SEMANA_CURTA[diaDaSemana(dia)]} ${d}`, 'tira-nome'));
  b.setAttribute('aria-label', `${nomeDoDia(ctx.hoje, dia)}, ${dataCurta(dia)}${falhou ? tx(', uma falhou') : ''}`);
  b.addEventListener('click', () => { escolhido = i; redesenharSemana(); });
  return b;
}

function desenharSemana() {
  const hoje = dados.dia, ctx = { hoje, agoraMin: minutoSP(agoraIso()) };
  escolhido = Math.min(escolhido, DIAS_NA_TELA - 1);
  const dias = Array.from({ length: DIAS_NA_TELA }, (_, i) => somarDias(hoje, inicio + i));
  const lidas = dados.rotinas.map((r) => ({ r, h: lerHorario(r) })), todoDia = lidas.filter(({ h }) => h.intervalo);
  $('dia-todo').hidden = !todoDia.length;
  $('dia-todo-lista').replaceChildren(...todoDia.map(({ r, h }) => faixaDoDia(r, h)));
  $('dias-faixa').textContent = faixaDeDias([dias[0], dias.at(-1)]);
  $('dias-hoje').hidden = inicio === 0;
  $('dias-antes').setAttribute('aria-disabled', String(inicio <= ANTES));
  $('dias-depois').setAttribute('aria-disabled', String(inicio >= DEPOIS));
  const colunas = $('colunas');
  colunas.dataset.dias = String(DIAS_NA_TELA);
  colunas.replaceChildren(...dias.map((dia, i) => coluna(dia, i, ctx)));
  $('dias-tira').replaceChildren(...dias.map((dia, i) => tira(dia, i, ctx)));
}

// Redesenhar não pode tirar o foco de quem está navegando pelos cartões, pela tira ou pelas setas.
function guardarFoco() {
  const f = document.activeElement;
  if (!f || !f.closest?.('main')) return null;
  return f.dataset?.foco ? `[data-foco="${f.dataset.foco}"]` : f.id ? `#${f.id}` : null;
}
function redesenharSemana() {
  const seletor = guardarFoco();
  desenharSemana();
  if (seletor) document.querySelector(seletor)?.focus();
}
function desenhar() {
  $('rotinas-dia').textContent = diaEmPalavras(dados.dia);
  const vazio = !dados.rotinas.length && !(dados.eventos ?? []).length;
  $('rotinas-vazio').hidden = !vazio;
  $('semana').hidden = vazio;
  desenharEventos();
  if (!vazio && dados.rotinas.length) redesenharSemana();
  if (aberta) {
    if (rotinaDe(aberta)) preencherFicha(aberta);
    else { origem = null; $('ficha-rotina').close(); }
  }
}

// Andar um dia: ‹ › e as setas do teclado (fora de campo e com a ficha fechada).
function andar(passo) {
  if (!dados) return;
  const novo = Math.min(DEPOIS, Math.max(ANTES, inicio + passo));
  if (novo === inicio) return;
  inicio = novo; redesenharSemana();
}
$('dias-antes').addEventListener('click', () => andar(-1));
$('dias-depois').addEventListener('click', () => andar(1));
$('dias-hoje').addEventListener('click', () => { inicio = 0; escolhido = 0; desenharSemana(); $('dias-depois').focus(); });
document.addEventListener('keydown', (e) => {
  if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || !dados || $('ficha-rotina').open) return;
  if (e.target.closest?.('input, select, textarea, [contenteditable]')) return;
  if (e.key === 'ArrowLeft') { e.preventDefault(); andar(-1); } else if (e.key === 'ArrowRight') { e.preventDefault(); andar(1); }
});

// ---- ficha ----
const ficha = $('ficha-rotina');
// Rotina de um agente apagado: passou desligada para a Revy, e a ficha diz de quem era.
function deQuemEra(p, r) { if (r.veioDe) p.append(tx` Era do agente ${r.veioDe}, que foi apagado.`); }
function textoLigada(r) {
  const p = $('ficha-liga-texto'); p.replaceChildren();
  if (r.ligada) p.append(elemento('b', tx('Ligada.')), tx(' Roda no horário abaixo.'));
  else p.append(elemento('b', tx('Desligada.')), tx(' Não roda até você ligar de novo. O pedido e o horário ficam guardados.'));
  deQuemEra(p, r);
}
function proximaTexto(r) {
  const p = $('ficha-proxima'); p.replaceChildren();
  if (!r.ligada) p.append(tx('Sem próxima: está desligada.'));
  else if (r.proxima) p.append(tx('Próxima: '), elemento('b', proximaEmPalavras(r.proxima, dados.dia)));
  else p.append(tx('Fora dos próximos 7 dias.'));
}

// "O que faz": o pedido e as ações com efeito, vindos de GET /api/rotinas/<id> (o pedido não vai na lista).
function desenharFaz(r) {
  const alvo = $('ficha-faz');
  if (!detalhe || detalhe.id !== r.id) { alvo.replaceChildren(elemento('p', detalhe?.falhou === r.id ? tx('Não deu para ler o pedido agora.') : tx('Carregando…'))); return; }
  const d = detalhe, faz = [elemento('p', d.pedido, 'pedido')];
  if (d.projeto) faz.push(elemento('h4', tx('Projeto')), elemento('p', d.projeto));
  faz.push(elemento('h4', tx('Ações com efeito')));
  if (!d.acoes.length) faz.push(elemento('p', tx('Nenhuma: só lê e responde. Uma ação nova vira pergunta antes.')));
  else {
    const ul = elemento('ul');
    for (const a of d.acoes) {
      const li = elemento('li'), regra = a.sim === 'nao' ? 'passa direto' : a.sim === 'liberada' ? tx('passa sem "sim" para quem já recebeu; destinatário novo pergunta') : tx`pede "sim" a cada vez (${Math.min(a.aprovadas, 5)} de 5 aprovadas)`;
      li.append(elemento('code', a.tool), elemento('span', regra));
      if (a.destinatarios.length) li.append(elemento('small', tx`Já recebeu: ${a.destinatarios.join(', ')}`));
      ul.append(li);
    }
    faz.push(ul);
  }
  if (d.versaoMudou) faz.push(elemento('p', tx('O horário ou o pedido mudou depois da aprovação: as ações ficam puladas até um novo "sim".'), 'aviso'));
  alvo.replaceChildren(...faz);
}

function textoEvento(r) {
  const p = $('ficha-liga-texto'); p.replaceChildren();
  if (r.ligada) p.append(elemento('b', tx('Ligada.')), tx(' Olha a cada 15 minutos, em dias úteis das 8h às 19h, e só trabalha quando chega algo novo.'));
  else p.append(elemento('b', tx('Desligada.')), tx(' Não olha até você ligar de novo. O que vigia e o pedido ficam guardados.'));
  deQuemEra(p, r);
}
function notaConversa(texto) {
  const so = $('ficha-so-conversa');
  so.replaceChildren(texto + ' ', Object.assign(elemento('a', tx('Mudar pela conversa')), { href: '/conversa?de=rotinas' }));
}
function olhouTexto(r) {
  if (!r.olhou) return tx('Ainda não olhou.');
  const olhou = typeof r.olhou === 'number' ? r.olhou : Date.parse(r.olhou);
  if (!Number.isFinite(olhou)) return tx('Ainda não olhou.');
  const min = Math.max(0, Math.floor((Date.parse(agoraIso()) - olhou) / MINUTO));
  return tx`Olhou há ${min} min.`;
}
function preencherEvento(r) {
  ficha.dataset.ligada = String(r.ligada);
  $('ficha-ico').replaceChildren(icone(RAIO));
  $('ficha-nome').textContent = r.nome;
  $('ficha-quem').replaceChildren(tx`Rotina por evento · ${String(r.quem).replace(/^Quem faz:\s*/, '')}`);
  $('ficha-liga-caixa').hidden = false; $('ficha-uma-vez').hidden = true;
  $('ficha-liga-rotulo').textContent = tx('Vigiar');
  if (!salvando) { $('ficha-ligada').setAttribute('aria-checked', String(r.ligada)); textoEvento(r); }
  $('ficha-quando').textContent = r.quando; $('ficha-quando').removeAttribute('title');
  $('ficha-proxima').replaceChildren(r.ligada ? olhouTexto(r) : tx('Parada: não está olhando.'));
  $('ficha-horario').hidden = true;
  const so = $('ficha-so-conversa'); so.hidden = false;
  notaConversa(tx('O que ela vigia só muda pela conversa.'));
  const d = detalhe && detalhe.id === r.id ? detalhe : null;
  const canais = d && Array.isArray(d.canal) ? d.canal : [];
  $('ficha-canal').replaceChildren(...canais.map((c) => elemento('li', c, c === 'Destino inválido' ? 'invalido' : undefined)));
  desenharFaz(r);
  const ultimas = Array.isArray(r.ultimas) ? r.ultimas : [];
  $('ficha-ultimas').replaceChildren(...(ultimas.length ? ultimas.map((u) => {
    const li = elemento('li'), ponto = elemento('i', undefined, 'ponto'); li.dataset.estado = u.resultado;
    ponto.append(icone(ICONE[u.resultado] ?? ICONE['sem registro']));
    li.append(ponto, elemento('span', u.texto), elemento('time', passadoCurto(u.quando, dados.dia)));
    const url = typeof u.url === 'string' && u.url.startsWith('https://github.com/') ? u.url : null;
    if (url) {
      const acoes = elemento('div', undefined, 'item-acoes');
      const a = elemento('a', tx('Abrir no GitHub'));
      a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer';
      acoes.append(a); li.append(acoes);
    }
    return li;
  }) : [elemento('li', tx('Ainda não disparou.'), 'nunca')]));
  $('ficha-conversa').textContent = tx('Mudar o que vigia ou quem recebe pela conversa');
}

function preencherFicha(id) {
  const r = rotinaDe(id);
  if (!r) return;
  if (eventoDe(id)) return preencherEvento(r);
  $('ficha-liga-rotulo').textContent = tx('Rodar no horário');
  $('ficha-conversa').textContent = tx('Mudar o pedido ou quem recebe pela conversa');
  notaConversa(tx('Este horário só muda pela conversa.'));
  ficha.dataset.ligada = String(r.ligada);
  $('ficha-ico').replaceChildren(icone(ICONE_FICHA[r.deUmaVez ? 'lembrete' : r.hoje === null ? 'faixa' : 'rotina']));
  $('ficha-nome').textContent = r.nome;
  const quem = $('ficha-quem'); quem.replaceChildren();
  const tipo = r.deUmaVez ? tx('Lembrete') : tx('Rotina');
  if (variasPessoas()) quem.append(avatar(r.pessoa), tx`${tipo} de ${pessoaNome(r.pessoa)}`); else quem.append(tipo);
  $('ficha-liga-caixa').hidden = r.deUmaVez && r.ligada;
  $('ficha-uma-vez').hidden = !r.deUmaVez;
  if (!salvando) { $('ficha-ligada').setAttribute('aria-checked', String(r.ligada)); textoLigada(r); }
  $('ficha-quando').textContent = r.quando;
  // Sem frase curta para o horário (HORARIO_PERSONALIZADO em ops/aprovacao/crons.mjs): o cron cru fica na dica.
  if (r.personalizado && r.horario) $('ficha-quando').title = r.horario; else $('ficha-quando').removeAttribute('title');
  proximaTexto(r);
  const editavel = r.editavel && !r.deUmaVez;
  $('ficha-horario').hidden = !editavel;
  $('ficha-so-conversa').hidden = Boolean(editavel);
  if (editavel && !salvando) {
    // Uma leitura nova não apaga o que a pessoa está digitando: só troca o valor se o campo ainda é o da leitura anterior.
    const igual = baseHorario?.id === id && lerHora() === baseHorario.hora && $('ficha-dias').value === baseHorario.dias;
    if (igual || baseHorario?.id !== id) { porHora(r.editavel.hora); $('ficha-dias').value = r.editavel.dias; }
    baseHorario = { id, ...r.editavel };
    mudouHorario();
  }
  $('ficha-canal').replaceChildren(...r.canal.map((c) => elemento('li', c, c === 'Destino inválido' ? 'invalido' : undefined)));
  desenharFaz(r);
  $('ficha-ultimas').replaceChildren(...(r.ultimas.length ? r.ultimas.map((u) => {
    const li = elemento('li'), ponto = elemento('i', undefined, 'ponto'); li.dataset.estado = u.resultado;
    ponto.append(icone(ICONE[u.resultado])); li.append(ponto, elemento('span', u.texto), elemento('time', passadoCurto(u.quando, dados.dia)));
    return li;
  }) : [elemento('li', tx('Ainda não rodou.'), 'nunca')]));
}

function abrirFicha(id, botao) {
  aberta = id; baseHorario = null; detalhe = null;
  origem = botao.dataset.foco ? `[data-foco="${botao.dataset.foco}"]` : null;
  $('ficha-erro').hidden = true; $('ficha-apagar-confirma').hidden = true; $('ficha-pe').hidden = false;
  preencherFicha(id);
  ficha.showModal(); ficha.querySelector('.ficha-rolo').scrollTop = 0; $('ficha-nome').focus();
  const comDetalhe = (novo) => {
    detalhe = novo;
    const r = rotinaDe(id);
    if (!r) return;
    if (eventoDe(id)) preencherEvento(r); else desenharFaz(r);
  };
  buscar(`/api/rotinas/${encodeURIComponent(id)}`)
    .then((d) => { if (aberta === id) comDetalhe(d); })
    .catch(() => { if (aberta === id) comDetalhe({ falhou: id }); });
}
ficha.addEventListener('close', () => {
  const volta = origem && document.querySelector(origem);
  aberta = null; baseHorario = null; detalhe = null;
  (volta ?? $('nova-rotina')).focus();
});
ficha.addEventListener('click', (e) => { if (e.target === ficha) ficha.close(); });
$('ficha-fechar').addEventListener('click', () => ficha.close());
document.addEventListener('click', (e) => {
  const b = e.target.closest('button[data-rotina]');
  if (b && dados) abrirFicha(b.dataset.rotina, b);
});

const mostrarErro = (texto) => { $('ficha-erro').textContent = texto; $('ficha-erro').hidden = false; };
const semPonto = (texto) => String(texto).replace(/\.+$/, '');
// A rotina devolvida pelo servidor entra no lugar da antiga e a página inteira se redesenha com ela.
function trocar(nova) {
  if (!nova) return;
  const eventos = dados.eventos ?? (dados.eventos = []);
  const i = eventos.findIndex((x) => x.id === nova.id);
  if (i >= 0) eventos[i] = nova;
  else {
    const j = dados.rotinas.findIndex((x) => x.id === nova.id);
    if (j >= 0) dados.rotinas[j] = nova;
  }
  desenhar();
}

// Liga/desliga: o interruptor anda na hora; se o servidor recusar, volta ao que era. aria-disabled, não disabled:
// ganhar `disabled` com o foco nele tira o foco do botão.
const chave = $('ficha-ligada');
function travar(sim) {
  salvando = sim;
  chave.setAttribute('aria-disabled', String(sim));
  $('ficha-salvar-horario').setAttribute('aria-disabled', String(sim));
}
chave.addEventListener('click', async () => {
  const r = rotinaDe(aberta);
  if (!r || salvando) return;
  const evento = Boolean(eventoDe(aberta));
  const novo = !r.ligada;
  chave.setAttribute('aria-checked', String(novo)); chave.setAttribute('aria-busy', 'true'); travar(true);
  $('ficha-liga-texto').textContent = novo ? tx('Ligando…') : tx('Desligando…'); $('ficha-erro').hidden = true;
  try {
    const d = await pedir('/api/rotinas/ligar', { id: r.id, ligada: novo });
    chave.removeAttribute('aria-busy'); travar(false);
    trocar(d.rotina);
  } catch (e) {
    chave.removeAttribute('aria-busy'); travar(false);
    chave.setAttribute('aria-checked', String(r.ligada));
    if (evento) textoEvento(r); else textoLigada(r);
    mostrarErro(tx`Não deu para ${novo ? 'ligar' : 'desligar'}: ${semPonto(e.message)}. A rotina continua ${r.ligada ? 'ligada' : 'desligada'}; tente de novo.`);
  }
});

// Troca de horário: os mesmos formatos do formulário de criação.
$('ficha-dias').replaceChildren(...DIAS.map(([valor, rotulo]) => { const o = elemento('option', rotulo); o.value = valor; return o; }));
function mudouHorario() {
  const r = rotinaDe(aberta), botao = $('ficha-salvar-horario');
  botao.disabled = !r?.editavel || (lerHora() === r.editavel.hora && $('ficha-dias').value === r.editavel.dias);
}
// A hora é de 24 h por dois seletores: não depende da língua do navegador (o campo de hora do navegador mostra "06:00 PM" em inglês).
// Minuto de 5 em 5, mais o valor atual quando não é múltiplo de 5. O que vai ao servidor segue "HH:MM".
const selHora = $('ficha-hora-h'), selMinuto = $('ficha-hora-m');
const opcao = (v) => { const o = elemento('option', v); o.value = v; return o; };
selHora.replaceChildren(...Array.from({ length: 24 }, (_, i) => opcao(String(i).padStart(2, '0'))));
function minutosCom(atual) {
  const v = Array.from({ length: 12 }, (_, i) => String(i * 5).padStart(2, '0'));
  if (atual && !v.includes(atual)) v.push(atual);
  selMinuto.replaceChildren(...v.sort().map(opcao));
}
minutosCom(null);
const lerHora = () => `${selHora.value}:${selMinuto.value}`;
function porHora(hora) { const [h, m] = hora.split(':'); minutosCom(m); selHora.value = h; selMinuto.value = m; }
selHora.addEventListener('change', mudouHorario); selMinuto.addEventListener('change', mudouHorario);
$('ficha-dias').addEventListener('change', mudouHorario);
$('ficha-horario').addEventListener('submit', async (e) => {
  e.preventDefault();
  const r = rotinaDe(aberta), botao = $('ficha-salvar-horario');
  if (!r || salvando || botao.disabled) return;
  const hora = lerHora(), dias = $('ficha-dias').value;
  botao.textContent = tx('Salvando…'); botao.setAttribute('aria-busy', 'true'); travar(true); $('ficha-erro').hidden = true;
  try {
    const d = await pedir('/api/rotinas/horario', { id: r.id, hora, dias });
    botao.textContent = tx('Salvar horário'); botao.removeAttribute('aria-busy'); travar(false);
    baseHorario = null;
    trocar(d.rotina);
    mostrarAviso(tx('Horário salvo. A próxima execução já segue o novo.'), { ms: 4000 });
  } catch (err) {
    botao.textContent = tx('Salvar horário'); botao.removeAttribute('aria-busy'); travar(false);
    mostrarErro(tx`Não deu para salvar o horário: ${semPonto(err.message)}.`);
  }
  if (document.activeElement === botao || document.activeElement === document.body) selHora.focus();
});

// Apagar: confirma na própria ficha.
$('ficha-apagar').addEventListener('click', () => {
  const r = rotinaDe(aberta);
  if (!r) return;
  $('apagar-t').textContent = tx`Apagar "${r.nome}"?`;
  $('ficha-pe').hidden = true; $('ficha-apagar-confirma').hidden = false; $('ficha-apagar-confirma').focus();
});
$('apagar-nao').addEventListener('click', () => { $('ficha-apagar-confirma').hidden = true; $('ficha-pe').hidden = false; $('ficha-apagar').focus(); });
$('apagar-sim').addEventListener('click', async () => {
  const id = aberta;
  try {
    await pedir('/api/rotinas/remover', { id });
    origem = null; ficha.close();
    dados.rotinas = dados.rotinas.filter((x) => x.id !== id);
    if (dados.eventos) dados.eventos = dados.eventos.filter((x) => x.id !== id);
    desenhar(); $('nova-rotina').focus();
  } catch (e) {
    $('ficha-apagar-confirma').hidden = true; $('ficha-pe').hidden = false;
    mostrarErro(tx`Não deu para apagar: ${semPonto(e.message)}.`);
  }
});

// ---- leitura ----
function falhaDeLeitura(texto) {
  $('rotinas-carregando').hidden = true; $('rotinas-erro').hidden = false; $('rotinas-erro-texto').textContent = texto;
  $('rotinas-vazio').hidden = true; $('semana').hidden = true;
  $('rotinas-dia').textContent = ''; $('rotinas').setAttribute('aria-busy', 'false'); $('rotinas-status').textContent = '';
}
// Silenciosa (a cada 60 s e ao voltar para a aba): se falhar, a tela de antes fica como está.
async function carregar({ silenciosa = false } = {}) {
  if (lendo || (silenciosa && salvando)) return;
  lendo = true;
  if (!silenciosa) {
    $('rotinas-erro').hidden = true; $('rotinas-carregando').hidden = false; $('rotinas').setAttribute('aria-busy', 'true');
    $('rotinas-status').textContent = tx('Carregando as rotinas…');
  }
  try {
    const d = await buscar('/api/rotinas');
    csrf = d.csrf; desvio = Date.parse(d.agora) - Date.now(); dados = { agora: d.agora, dia: d.dia, pessoas: d.pessoas, rotinas: d.rotinas, eventos: Array.isArray(d.eventos) ? d.eventos : [] };
    $('rotinas-carregando').hidden = true; $('rotinas-erro').hidden = true;
    $('rotinas').setAttribute('aria-busy', 'false'); $('rotinas-status').textContent = '';
    desenhar();
  } catch (e) {
    if (!silenciosa || !dados) falhaDeLeitura(e.message);
  } finally { lendo = false; }
}
$('rotinas-tentar').addEventListener('click', () => carregar());
setInterval(() => { if (!document.hidden) carregar({ silenciosa: true }); }, MINUTO);
document.addEventListener('visibilitychange', () => { if (!document.hidden && dados) carregar({ silenciosa: true }); });
// O "Agora" e o dia em curso andam pelo relógio da página, sem esperar a próxima leitura.
setInterval(() => { if (dados?.rotinas.length) redesenharSemana(); }, MINUTO);
carregar();
