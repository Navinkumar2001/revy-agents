// Tela Rotinas: o calendário (Dia, Semana ou Mês) com o rosto de quem faz cada uma, e a página de uma rotina (?id=), no mesmo
// desenho de Novo agente. Só o dono chega aqui. O DOM sai de createElement/textContent: nada que venha do servidor vira HTML.
import { tx, txDado } from './idioma.mjs';
import { maiuscula } from './chat-forma.mjs';
import { tecnicoLigado } from './preferencias.mjs';
import { lerJson } from './resposta.mjs';
import { mostrarAviso } from '/toast.mjs';
import { ocupar } from '/espera.mjs';
import { mostrarPersonagem } from '/personagens.mjs';
import { csrfDaRede, pegarRapido } from '/pegar-rapido.mjs';
import {
  dataCurta, diaDaSemana, diaSP, diasEmTexto, diasEntre, horaSP, lerHorario, marcaDe, mesDe, minutoSP, nomeDoDia, ORDEM_SEMANA, PALAVRA,
  PARTES, parteDoDia, passadoCurto, proximaVez, SEMANA, SEMANA_CURTA, semanaDe, somarDias, somarMeses, tituloDosDias, vezesDoDia,
} from '/rotinas-dia.mjs';

const $ = (id) => document.getElementById(id);
const NS = 'http://www.w3.org/2000/svg';
const MINUTO = 60000;
const CABEM = 6; // cartões por dia na Semana; acima disso, 5 e "+N"
const ROSTOS = 4; // rostos por dia no Mês; acima disso, 3 e "+N"
const PERSONAGENS = ['revy', 'trabalho', 'divulgacao', 'financas', 'agenda', 'vendas', 'atendimento', 'carreira', 'prospeccao', 'ideias', 'saude', 'professor', 'advogado', 'medico', 'chef', 'viagem', 'designer', 'dados', 'economias'];
const MARCA = { ok: '<path d="m5 12.5 4.5 4.5L19 7.5"/>', falha: '<path d="M6 6l12 12M18 6 6 18"/>', alerta: '<path d="M12 5v8M12 18.5v.01"/>' };

let dados = null, csrf = null, desvio = 0, lendo = false, salvando = false;
let vista = 'semana', dia = null; // dia: null enquanto a pessoa não andou (segue o de hoje, mesmo se virar a meia-noite)
let aberta = null, detalhe = null, rascunho = null, foco = null;

function elemento(tag, texto, classe) {
  const n = document.createElement(tag);
  if (texto !== undefined) n.textContent = texto;
  if (classe) n.className = classe;
  return n;
}
function botao(texto, classe) { const b = elemento('button', texto, classe); b.type = 'button'; return b; }
// Os caminhos são constantes do código acima: nunca texto do servidor.
function icone(caminhos) {
  const n = document.createElementNS(NS, 'svg');
  n.setAttribute('viewBox', '0 0 24 24'); n.setAttribute('aria-hidden', 'true'); n.innerHTML = caminhos;
  return n;
}
async function resposta(r) {
  if (r.status === 401) { location.href = '/entrar'; throw new Error(tx('Entre novamente.')); }
  const d = await lerJson(r);
  if (!r.ok) throw Object.assign(new Error(d.erro || tx('Não foi possível concluir. Tente de novo.')), { status: r.status });
  return d;
}
const buscar = (rota) => fetch(rota, { cache: 'no-store' }).then(resposta);
// O que abre do guardado vem sem csrf: aí vale o da rede.
const pedir = async (rota, corpo) => fetch(rota, { method: 'POST', headers: { 'content-type': 'application/json', 'x-painel-csrf': csrf || await csrfDaRede() }, body: JSON.stringify(corpo) }).then(resposta);
const semPonto = (texto) => String(texto).replace(/\.+$/, '');

const agoraIso = () => new Date(Date.now() + desvio).toISOString();
const contexto = () => { const agora = agoraIso(); return { hoje: diaSP(agora), agoraMin: minutoSP(agora) }; };
const eventoDe = (id) => dados?.eventos.find((x) => x.id === id);
const rotinaDe = (id) => eventoDe(id) ?? dados?.rotinas.find((x) => x.id === id);
const pessoaNome = (id) => dados.pessoas.find((p) => p.id === id)?.nome ?? id;
// Com mais de uma pessoa no painel, o nome de quem pediu acompanha o da rotina.
const dePessoa = (r) => (dados.pessoas.length > 1 ? pessoaNome(r.pessoa) : '');

// Quem faz: o agente da rotina; sem agente (ou com um que não existe mais), a Revy.
function agenteDe(r) {
  const a = dados.agentes.find((x) => x.id === (r.agente ?? 'revy')) ?? dados.agentes.find((x) => x.id === 'revy') ?? { id: 'revy', nome: 'Revy', personagem: 'revy' };
  return { ...a, personagem: PERSONAGENS.includes(a.personagem) ? a.personagem : 'revy' };
}
function rosto(a) {
  const i = elemento('img', undefined, `rt-rosto cor-${a.personagem}`);
  i.src = `/personagens/${a.personagem}-rosto.png`; i.alt = '';
  return i;
}
function marca(estado) {
  const m = marcaDe(estado);
  if (!m) return null;
  const i = elemento('i', undefined, 'rt-marca'); i.dataset.marca = m; i.append(icone(MARCA[m]));
  return i;
}

// ---- o calendário ----
function diaEmTexto(d, hoje) { const k = diasEntre(hoje, d); return `${nomeDoDia(hoje, d)}${Math.abs(k) <= 1 ? `, ${SEMANA[diaDaSemana(d)]}` : ''}, ${dataCurta(d)}`; }
// O cartão de uma execução: `grande` no Dia, pequeno na Semana.
function cartao({ r, x, estado }, d, ctx, { grande = false, proximo = false } = {}) {
  const a = agenteDe(r), m = marcaDe(estado), b = botao(undefined, `rt-cartao cor-${a.personagem}`);
  b.dataset.rotina = r.id; b.dataset.foco = `${r.id}|${d}|${x.min}`;
  if (m) b.dataset.marca = m;
  if (estado === 'sem registro') b.dataset.passou = ''; // a hora passou e o motor não anotou nada
  if (grande) b.dataset.grande = '';
  if (proximo) b.dataset.proximo = '';
  const texto = elemento('span', undefined, 'rt-cartao-texto'), quem = dePessoa(r);
  texto.append(elemento('time', x.texto), elemento('span', r.nome, 'rt-cartao-nome'));
  if (quem) texto.append(elemento('span', quem, 'rt-cartao-quem'));
  const cara = elemento('span', undefined, 'rt-cara'); cara.append(rosto(a));
  const sinal = marca(estado); if (sinal) cara.append(sinal);
  b.append(texto, cara);
  if (proximo) b.append(elemento('em', tx('Próxima')));
  b.setAttribute('aria-label', [`${x.texto}, ${r.nome}`, a.nome, quem, diaEmTexto(d, ctx.hoje), PALAVRA[estado]].filter(Boolean).join(', '));
  return b;
}
function cabeca(d, ctx) {
  const b = botao(undefined, 'rt-dia');
  b.dataset.dia = d; b.dataset.foco = `dia|${d}`;
  if (d === ctx.hoje) b.dataset.hoje = '';
  if (vista === 'dia') b.setAttribute('aria-pressed', String(d === dia));
  b.setAttribute('aria-label', diaEmTexto(d, ctx.hoje));
  b.append(elemento('span', SEMANA_CURTA[diaDaSemana(d)]), elemento('b', String(Number(d.slice(8)))));
  return b;
}
function sete(classe, filhos) { const n = elemento('div', undefined, `rt-sete ${classe}`); n.append(...filhos); return n; }

const DESENHO = {
  dia(ctx) {
    const vezes = vezesDoDia(dados.rotinas, dia, ctx), proxima = dia === ctx.hoje ? vezes.find((v) => v.estado === 'previsto') : null;
    const partes = elemento('div', undefined, 'rt-partes');
    for (const [, nome] of PARTES) {
      const p = elemento('section', undefined, 'rt-parte'), daParte = vezes.filter((v) => parteDoDia(v.x.min) === nome);
      p.append(elemento('h3', nome), ...(daParte.length ? daParte.map((v) => cartao(v, dia, ctx, { grande: true, proximo: v === proxima })) : [elemento('p', tx('Livre'), 'rt-livre')]));
      partes.append(p);
    }
    return [sete('rt-cabecas', semanaDe(dia).map((d) => cabeca(d, ctx))), partes];
  },
  semana(ctx) {
    const dias = semanaDe(dia), rola = elemento('div', undefined, 'rt-rola'), dentro = elemento('div');
    dentro.append(sete('rt-cabecas', dias.map((d) => cabeca(d, ctx))), sete('rt-colunas', dias.map((d) => {
      const c = elemento('div', undefined, 'rt-coluna'), vezes = vezesDoDia(dados.rotinas, d, ctx), n = vezes.length > CABEM ? CABEM - 1 : CABEM;
      c.dataset.dia = d;
      if (d === ctx.hoje) c.dataset.hoje = '';
      c.append(...vezes.slice(0, n).map((v) => cartao(v, d, ctx)));
      if (vezes.length > n) {
        const mais = botao(tx`+${vezes.length - n} mais`, 'rt-mais'); mais.dataset.dia = d; mais.dataset.foco = `mais|${d}`;
        mais.setAttribute('aria-label', tx`Mais ${vezes.length - n} em ${diaEmTexto(d, ctx.hoje)}`);
        c.append(mais);
      }
      return c;
    })));
    rola.append(dentro);
    return [rola];
  },
  mes(ctx) {
    const dias = mesDe(dia), grade = elemento('div', undefined, 'rt-sete rt-mes');
    grade.append(...ORDEM_SEMANA.map((d) => elemento('span', SEMANA_CURTA[d])), ...Array.from({ length: (diaDaSemana(dias[0]) + 6) % 7 }, () => elemento('i')));
    for (const d of dias) {
      const vezes = vezesDoDia(dados.rotinas, d, ctx), quem = [...new Map(vezes.map((v) => { const a = agenteDe(v.r); return [a.id, a]; })).values()];
      const b = botao(undefined, 'rt-quadro'), falhou = vezes.some((v) => v.estado === 'falha'), rostos = elemento('span', undefined, 'rt-rostos');
      b.dataset.dia = d; b.dataset.foco = `dia|${d}`;
      if (d < ctx.hoje) b.dataset.passou = '';
      if (d === ctx.hoje) b.dataset.hoje = '';
      if (falhou) b.dataset.falhou = '';
      rostos.append(...quem.slice(0, quem.length > ROSTOS ? ROSTOS - 1 : ROSTOS).map(rosto));
      if (quem.length > ROSTOS) rostos.append(elemento('em', `+${quem.length - ROSTOS + 1}`));
      b.append(elemento('b', String(Number(d.slice(8)))), rostos);
      b.setAttribute('aria-label', [diaEmTexto(d, ctx.hoje), vezes.length === 1 ? tx('1 vez') : tx`${vezes.length} vezes`, falhou ? tx('uma falhou') : ''].filter(Boolean).join(', '));
      grade.append(b);
    }
    return [grade];
  },
};

let ultimaVista = '';
function desenharCalendario() {
  const ctx = contexto();
  const seguindoHoje = dia === null;
  if (seguindoHoje) dia = ctx.hoje;
  $('rt-titulo').textContent = tituloDosDias(vista === 'mes' ? [dia] : semanaDe(dia));
  $('rt-hoje').disabled = dia === ctx.hoje;
  for (const [id, mes, semana] of [['rt-antes', tx('Mês anterior'), tx('Semana anterior')], ['rt-depois', tx('Próximo mês'), tx('Próxima semana')]]) $(id).setAttribute('aria-label', vista === 'mes' ? mes : semana);
  for (const b of $('rt-vistas').children) b.setAttribute('aria-pressed', String(b.dataset.vista === vista));
  const rolado = $('rt-dias').querySelector('.rt-rola')?.scrollLeft, cara = `${vista}|${dia}`;
  $('rt-dias').replaceChildren(...DESENHO[vista](ctx));
  // No celular a semana rola de lado: abre no dia em foco e, ao redesenhar, fica onde a pessoa deixou.
  const rola = $('rt-dias').querySelector('.rt-rola');
  if (rola) rola.scrollLeft = cara === ultimaVista ? rolado ?? 0 : rola.querySelector(`.rt-coluna[data-dia="${dia}"]`).offsetLeft - rola.querySelector('.rt-coluna').offsetLeft;
  ultimaVista = cara;
  if (seguindoHoje) dia = null;
}
// As que não têm hora: o dia todo, quando algo acontece e as desligadas.
function faixa(titulo, rotinas, frase) {
  if (!rotinas.length) return [];
  const s = elemento('section'), l = elemento('div', undefined, 'rt-faixa');
  s.append(elemento('h2', titulo), l);
  l.append(...rotinas.map((r) => {
    const a = agenteDe(r), b = botao(undefined, `rt-pilula cor-${a.personagem}`), t = elemento('span'), falhou = r.ligada && r.ultimas[0]?.resultado === 'falha';
    b.dataset.rotina = r.id; b.dataset.foco = `${r.id}|faixa`;
    if (!r.ligada) b.dataset.desligada = '';
    if (falhou) b.dataset.falhou = '';
    t.append(elemento('span', r.nome), elemento('em', falhou ? `${tx('Falhou')}, ${passadoCurto(r.ultimas[0].quando, dados.dia)}` : frase(r)));
    const cara = elemento('span', undefined, 'rt-cara'); cara.append(rosto(a)); if (falhou) cara.append(marca('falha'));
    b.append(cara, t);
    return b;
  }));
  return [s];
}
function desenharLista() {
  const vazio = !dados.rotinas.length && !dados.eventos.length, seletor = document.activeElement?.dataset?.foco;
  $('rotinas-vazio').hidden = !vazio; $('calendario').hidden = !dados.rotinas.length;
  if (dados.rotinas.length) desenharCalendario();
  const diaTodo = dados.rotinas.filter((r) => r.ligada && lerHorario(r).intervalo);
  $('rt-faixas').replaceChildren(
    ...faixa(tx('O dia todo'), diaTodo, (r) => lerHorario(r).intervalo),
    // Horário que o motor não entende: não cai em dia nenhum do calendário, e daqui a pessoa conserta.
    ...faixa(tx('Sem horário'), dados.rotinas.filter((r) => r.ligada && !r.horario), (r) => r.quando),
    ...faixa(tx('Quando algo acontece'), dados.eventos.filter((r) => r.ligada), (r) => r.quando),
    ...faixa(tx('Desligadas'), [...dados.rotinas, ...dados.eventos].filter((r) => !r.ligada), (r) => r.quando),
  );
  if (seletor) document.querySelector(`[data-foco="${seletor}"]`)?.focus({ preventScroll: true });
}
function mudarDia(novo, novaVista = vista) {
  const hoje = contexto().hoje;
  dia = novo === hoje ? null : novo; vista = novaVista;
  desenharLista();
}
function andar(passo) {
  const atual = dia ?? contexto().hoje;
  mudarDia(vista === 'mes' ? somarMeses(atual, passo) : somarDias(atual, passo * 7));
}
$('rt-antes').addEventListener('click', () => andar(-1));
$('rt-depois').addEventListener('click', () => andar(1));
$('rt-hoje').addEventListener('click', () => { mudarDia(contexto().hoje); $('rt-depois').focus(); });
$('rt-vistas').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) mudarDia(dia ?? contexto().hoje, b.dataset.vista); });
$('lista').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b || !dados) return;
  if (b.dataset.rotina) { foco = b.dataset.foco; abrir(b.dataset.rotina); }
  else if (b.dataset.dia) { mudarDia(b.dataset.dia, 'dia'); document.querySelector(`[data-foco="dia|${b.dataset.dia}"]`)?.focus({ preventScroll: true }); }
});
// As setas do teclado: um dia no Dia, uma semana na Semana, um mês no Mês.
document.addEventListener('keydown', (e) => {
  if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || !dados?.rotinas.length || aberta || document.querySelector('dialog[open]')) return;
  if (e.target.closest?.('input, select, textarea, [contenteditable]') || !['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
  e.preventDefault();
  const passo = e.key === 'ArrowLeft' ? -1 : 1;
  if (vista === 'dia') mudarDia(somarDias(dia ?? contexto().hoje, passo)); else andar(passo);
});

// ---- a página de uma rotina ----
function mostrar() {
  aberta = new URLSearchParams(location.search).get('id');
  if (aberta && !rotinaDe(aberta)) { aberta = null; history.replaceState(null, '', '/rotinas'); }
  $('lista').hidden = Boolean(aberta); $('rotina').hidden = !aberta;
  detalhe = null; rascunho = null; $('erro').hidden = true;
  if (!aberta) {
    document.title = tx('Rotinas · Revy Agents');
    desenharLista();
    (foco && document.querySelector(`[data-foco="${foco}"]`))?.focus({ preventScroll: true });
    return;
  }
  const id = aberta;
  desenharRotina();
  buscar(`/api/rotinas/${encodeURIComponent(id)}`).then((d) => { detalhe = d; }, () => { detalhe = { falhou: true }; }).then(() => { if (aberta === id) desenharPedido(); });
}
let roladoNaLista = 0;
function abrir(id) {
  roladoNaLista = scrollY;
  history.pushState({ daLista: true }, '', `/rotinas?id=${encodeURIComponent(id)}`);
  mostrar(); scrollTo(0, 0); $('nome').focus({ preventScroll: true });
}
function voltar() {
  if (history.state?.daLista) history.back(); else { history.replaceState(null, '', '/rotinas'); mostrar(); }
}
addEventListener('popstate', () => { for (const d of document.querySelectorAll('dialog[open]')) d.close(); if (dados) { mostrar(); scrollTo(0, aberta ? 0 : roladoNaLista); } });
$('voltar').addEventListener('click', voltar);

function olhou(r) {
  const ms = Date.parse(r.olhou ?? '');
  if (!Number.isFinite(ms)) return tx('Ligada');
  const min = Math.max(0, Math.floor((Date.parse(agoraIso()) - ms) / MINUTO));
  return min < 1 ? tx('Olhou agora') : min < 60 ? tx`Olhou há ${min} min` : tx`Olhou ${passadoCurto(r.olhou, dados.dia)}`;
}
const salvo = (r) => ({ hora: r.editavel.hora, dias: [...r.editavel.dias] });
const mudou = (r) => Boolean(rascunho && r.editavel && (rascunho.hora !== r.editavel.hora || [...rascunho.dias].sort().join() !== [...r.editavel.dias].sort().join()));

function desenharRotina() {
  const r = rotinaDe(aberta), a = agenteDe(r), evento = Boolean(eventoDe(r.id));
  document.title = `${r.nome} · Revy Agents`;
  $('nome').textContent = r.nome;
  $('cena').className = `rt-cena cor-${a.personagem}`; $('cena').toggleAttribute('data-desligada', !r.ligada);
  mostrarPersonagem($('boneco'), a.personagem);
  const proxima = !r.ligada ? tx('Desligada') : evento ? olhou(r) : proximaVez(r, contexto());
  $('proxima').textContent = proxima ?? tx('Sem próxima vez');
  $('proxima-rotulo').textContent = r.ligada && !evento && proxima && !lerHorario(r).intervalo ? tx('Próxima') : '';
  $('conversar').textContent = tx`Conversar com ${a.nome}`; $('conversar').href = a.id === 'revy' ? '/conversa' : `/conversa?agente=${encodeURIComponent(a.id)}`;
  // Lembrete de uma vez ligado: toca no dia e sai da lista; não há o que desligar.
  $('ligada').hidden = Boolean(r.deUmaVez && r.ligada);
  if (!salvando) $('ligada').setAttribute('aria-checked', String(r.ligada));
  $('origem').hidden = !r.veioDe; $('origem').textContent = r.veioDe ? tx`Era do agente ${r.veioDe}, que foi apagado.` : '';
  $('horario').hidden = !r.editavel; $('quando').hidden = $('quando-mudar').hidden = Boolean(r.editavel);
  $('quando').textContent = r.quando;
  // Sem frase curta para o horário: o cron cru fica na dica.
  if (r.personalizado && r.horario) $('quando').title = r.horario; else $('quando').removeAttribute('title');
  desenharHorario();
  desenharUltimas(r, evento);
}
function desenharHorario() {
  const r = rotinaDe(aberta);
  if (!r.editavel) { $('dias-nome').textContent = ''; $('salvar-barra').hidden = true; return; }
  // Uma leitura nova não apaga o que a pessoa está mudando.
  const v = mudou(r) || salvando ? rascunho : (rascunho = salvo(r));
  const [h, m] = v.hora.split(':');
  if (![...$('hora-m').options].some((o) => o.value === m)) minutosCom(m);
  $('hora-h').value = h; $('hora-m').value = m;
  for (const b of $('dias').children) b.setAttribute('aria-pressed', String(v.dias.includes(Number(b.dataset.semana))));
  $('dias-nome').textContent = diasEmTexto(v.dias);
  $('salvar-barra').hidden = !mudou(r);
  $('salvar').textContent = salvando ? tx('Salvando…') : v.dias.length ? tx('Salvar') : tx('Escolha um dia');
  $('salvar').disabled = salvando || !v.dias.length; $('desfazer').disabled = salvando;
}
function desenharPedido() {
  const alvo = $('pedido'), d = detalhe;
  if (!d) { alvo.replaceChildren(elemento('span', undefined, 'osso'), elemento('span', undefined, 'osso')); alvo.setAttribute('aria-busy', 'true'); return; }
  alvo.removeAttribute('aria-busy');
  alvo.replaceChildren(elemento('p', d.falhou ? tx('Não deu para ler o pedido agora.') : d.pedido));
  if (d.versaoMudou) alvo.append(elemento('p', tx('O horário ou o pedido mudou depois da aprovação: as ações ficam puladas até um novo "sim".'), 'rt-atencao'));
}
function desenharUltimas(r, evento) {
  const alvo = $('ultimas');
  if (!r.ultimas.length) { alvo.replaceChildren(elemento('p', tx('Ainda não rodou.'), 'rt-texto')); return; }
  if (evento) {
    // Cada execução de evento é sobre um item (uma PR): a lista diz qual, com o link quando é do GitHub.
    const l = elemento('ul', undefined, 'rt-itens');
    l.append(...r.ultimas.map((u) => {
      const li = elemento('li'), github = typeof u.url === 'string' && u.url.startsWith('https://github.com/');
      const nome = elemento(github ? 'a' : 'span', u.texto);
      if (github) { nome.href = u.url; nome.target = '_blank'; nome.rel = 'noopener noreferrer'; }
      li.append(marca(u.resultado) ?? elemento('i', undefined, 'rt-marca'), nome, elemento('time', passadoCurto(u.quando, dados.dia)));
      return li;
    }));
    alvo.replaceChildren(l);
    return;
  }
  const h = lerHorario(r), comHora = Boolean(h.intervalo) || h.horas.length > 1, linha = elemento('div', undefined, 'rt-sete rt-ultimas');
  linha.append(...r.ultimas.map((u) => {
    const d = diaSP(u.quando), n = elemento(u.conversa ? 'a' : 'div', undefined, 'rt-vez');
    if (u.conversa) n.href = `/conversa?${r.agente ? `agente=${encodeURIComponent(r.agente)}&` : ''}abrir=${encodeURIComponent(u.conversa)}`;
    else n.setAttribute('role', 'img');
    n.dataset.marca = marcaDe(u.resultado); n.title = u.texto;
    n.setAttribute('aria-label', `${passadoCurto(u.quando, dados.dia)}: ${u.texto}`);
    n.append(elemento('span', d === dados.dia ? tx('Hoje') : SEMANA_CURTA[diaDaSemana(d)]), elemento('b', String(Number(d.slice(8)))));
    if (comHora) n.append(elemento('span', horaSP(u.quando)));
    n.append(marca(u.resultado) ?? elemento('i', undefined, 'rt-marca'));
    return n;
  }));
  alvo.replaceChildren(linha);
  // Por que a última vez não deu certo: só quando ela é a mais recente.
  if (marcaDe(r.ultimas[0].resultado) !== 'ok') alvo.append(elemento('p', r.ultimas[0].texto, 'rt-motivo'));
}

const mostrarErro = (texto) => { $('erro').textContent = texto; $('erro').hidden = false; $('erro').scrollIntoView({ block: 'nearest' }); };
// A rotina devolvida pelo servidor entra no lugar da antiga.
function trocar(nova) {
  if (!nova) return;
  for (const lista of [dados.eventos, dados.rotinas]) { const i = lista.findIndex((x) => x.id === nova.id); if (i >= 0) lista[i] = nova; }
}
// Só um pedido por vez. aria-disabled no interruptor, não disabled: ganhar `disabled` com o foco nele tira o foco do botão.
async function gravar(rota, corpo, falha) {
  const id = aberta;
  salvando = true; $('ligada').setAttribute('aria-disabled', 'true'); $('erro').hidden = true;
  let erro = null, d = null;
  try { d = await pedir(rota, corpo); } catch (e) { erro = e; }
  salvando = false; $('ligada').removeAttribute('aria-disabled');
  if (d) trocar(d.rotina);
  if (aberta === id) { if (d && rota.endsWith('horario')) rascunho = null; desenharRotina(); if (erro) mostrarErro(`${falha}: ${semPonto(erro.message)}.`); }
  else if (!aberta) desenharLista();
  return !erro;
}
$('ligada').addEventListener('click', () => {
  const r = rotinaDe(aberta);
  if (!r || salvando) return;
  $('ligada').setAttribute('aria-checked', String(!r.ligada));
  gravar('/api/rotinas/ligar', { id: r.id, ligada: !r.ligada }, r.ligada ? tx('Não deu para desligar') : tx('Não deu para ligar'));
});

// A hora é de 24 h por dois seletores: não depende da língua do navegador. Minuto de 5 em 5, mais o atual quando não é múltiplo.
const opcao = (v) => { const o = elemento('option', v); o.value = v; return o; };
const dois = (n) => String(n).padStart(2, '0');
$('hora-h').replaceChildren(...Array.from({ length: 24 }, (_, i) => opcao(dois(i))));
function minutosCom(atual) {
  const v = new Set(Array.from({ length: 12 }, (_, i) => dois(i * 5))); if (atual) v.add(atual);
  $('hora-m').replaceChildren(...[...v].sort().map(opcao));
}
minutosCom(null);
$('dias').replaceChildren(...ORDEM_SEMANA.map((d) => { const b = botao(SEMANA_CURTA[d]); b.dataset.semana = d; b.setAttribute('aria-label', SEMANA[d]); return b; }));
$('horario').addEventListener('change', () => { if (rascunho) { rascunho.hora = `${$('hora-h').value}:${$('hora-m').value}`; desenharHorario(); } });
$('dias').addEventListener('click', (e) => {
  const b = e.target.closest('button'), d = Number(b?.dataset.semana);
  if (!b || !rascunho || salvando) return;
  rascunho.dias = rascunho.dias.includes(d) ? rascunho.dias.filter((x) => x !== d) : [...rascunho.dias, d];
  desenharHorario();
});
$('desfazer').addEventListener('click', () => { rascunho = null; desenharHorario(); $('hora-h').focus(); });
$('salvar').addEventListener('click', async () => {
  const v = rascunho, pedido = gravar('/api/rotinas/horario', { id: aberta, hora: v.hora, dias: v.dias }, tx('Não deu para salvar o horário'));
  desenharHorario();
  if (await pedido) { mostrarAviso(tx('Horário salvo.'), { ms: 4000 }); $('hora-h').focus(); }
});

// ---- janelas ----
for (const d of document.querySelectorAll('dialog')) d.addEventListener('click', (e) => { if (e.target === d || e.target.closest('[data-fechar]')) d.close(); });
// Nova rotina: com um agente só, vai direto para a conversa; com mais, pergunta quem faz.
function novaRotina() {
  const ir = (id) => (id === 'revy' ? '/conversa?criar=rotina' : `/conversa?agente=${encodeURIComponent(id)}&criar=rotina`);
  const agentes = dados?.agentes ?? [];
  if (agentes.length < 2) { location.href = ir('revy'); return; }
  $('quem').replaceChildren(...agentes.map((x) => {
    const a = agenteDe({ agente: x.id }), n = elemento('a', undefined, 'rt-quem'); n.href = ir(a.id); n.append(rosto(a), elemento('span', a.nome));
    return n;
  }));
  $('dlg-quem').showModal();
}
$('nova-rotina').addEventListener('click', novaRotina);
document.querySelector('[data-nova]').addEventListener('click', novaRotina);

// Detalhes: para onde vai, o que ela pode fazer sozinha, o projeto, de quem é, e Apagar.
function desenharDetalhes() {
  const r = rotinaDe(aberta), d = detalhe ?? {}, partes = [];
  const bloco = (titulo, ...filhos) => { const s = elemento('section'); s.append(elemento('h3', titulo), ...filhos); partes.push(s); };
  if (dePessoa(r)) bloco(tx('De quem é'), elemento('p', dePessoa(r)));
  const canal = Array.isArray(d.canal) ? d.canal : r.canal ?? [];
  if (canal.length) bloco(tx('Para onde vai'), ...canal.map((c) => elemento('p', c)));
  if (d.projeto) bloco(tx('Projeto'), elemento('p', d.projeto));
  if (Array.isArray(d.acoes)) {
    const l = elemento('ul');
    l.append(...d.acoes.map((a) => {
      const li = elemento('li'), regra = a.sim === 'nao' ? tx('passa direto') : a.sim === 'liberada' ? tx('passa sem "sim" para quem já recebeu; destinatário novo pergunta') : tx`pede "sim" a cada vez (${Math.min(a.aprovadas, 5)} de 5 aprovadas)`;
      li.append(tecnicoLigado() ? elemento('code', a.tool) : elemento('b', maiuscula(txDado(a.frase))), elemento('span', regra));
      if (a.destinatarios.length) li.append(elemento('span', tx`Já recebeu: ${a.destinatarios.join(', ')}`));
      return li;
    }));
    bloco(tx('Ações com efeito'), d.acoes.length ? l : elemento('p', tx('Nenhuma: só lê e responde. Uma ação nova vira pergunta antes.')));
  }
  $('detalhes').replaceChildren(...partes);
}
function confirmarApagar(sim) { $('apagar').hidden = sim; $('apagar-confirma').hidden = !sim; }
$('detalhes-abrir').addEventListener('click', () => { desenharDetalhes(); confirmarApagar(false); $('dlg-detalhes').showModal(); });
$('apagar').addEventListener('click', () => { $('apagar-t').textContent = tx`Apagar "${rotinaDe(aberta).nome}"? Ela para de rodar e sai da lista.`; confirmarApagar(true); $('apagar-nao').focus(); });
$('apagar-nao').addEventListener('click', () => { confirmarApagar(false); $('apagar').focus(); });
$('apagar-sim').addEventListener('click', async () => {
  const id = aberta;
  try {
    await ocupar($('apagar-sim'), tx('Apagando…'), () => pedir('/api/rotinas/remover', { id }));
    dados.rotinas = dados.rotinas.filter((x) => x.id !== id); dados.eventos = dados.eventos.filter((x) => x.id !== id);
    $('dlg-detalhes').close(); foco = null; voltar(); mostrarAviso(tx('Rotina apagada.'), { ms: 4000 });
  } catch (e) { $('dlg-detalhes').close(); mostrarErro(tx`Não deu para apagar: ${semPonto(e.message)}.`); }
});

// ---- leitura ----
// Silenciosa (a cada 60 s e ao voltar para a aba): se falhar, a tela de antes fica como está.
// `guardada`: veio do navegador, então a hora dela é velha e não serve para acertar o relógio.
function aplicar(d, guardada = false) {
  if (salvando) return;
  const primeira = !dados, lista = (x) => (Array.isArray(x) ? x : []);
  if (d.csrf) csrf = d.csrf;
  if (!guardada) desvio = Date.parse(d.agora) - Date.now();
  dados = { dia: d.dia, pessoas: lista(d.pessoas), agentes: lista(d.agentes), rotinas: lista(d.rotinas), eventos: lista(d.eventos) };
  $('rotinas-carregando').hidden = $('rotinas-erro').hidden = true;
  if (primeira || (aberta && !rotinaDe(aberta))) mostrar(); else if (aberta) desenharRotina(); else desenharLista();
}
async function carregar({ silenciosa = false } = {}) {
  if (lendo || (silenciosa && salvando)) return;
  lendo = true;
  if (!silenciosa) { $('rotinas-erro').hidden = true; $('rotinas-carregando').hidden = false; $('rotinas').setAttribute('aria-busy', 'true'); $('rotinas-status').textContent = tx('Carregando as rotinas…'); }
  try {
    if (dados) aplicar(await buscar('/api/rotinas'));
    else {
      // A abertura desenha com o que o navegador guardou da última visita e troca quando a rede responde (pegar-rapido.mjs).
      let daRede = false;
      let r = await pegarRapido('/api/rotinas', (nova) => { daRede = true; resposta(nova).then(aplicar, () => {}); });
      let d = await resposta(r);
      // O endereço pede uma rotina que o guardado não tem (recém-criada): espera a rede, senão o ?id= se perdia.
      const pedida = new URLSearchParams(location.search).get('id');
      if (r.guardada && pedida && ![d.rotinas, d.eventos].flat().some((x) => x?.id === pedida)) {
        const nova = await r.rede;
        if (nova) { r = nova; d = await resposta(nova); }
      }
      if (!daRede) aplicar(d, r.guardada);
    }
  } catch (e) {
    if (!dados) { $('rotinas-carregando').hidden = true; $('lista').hidden = false; $('rotinas-erro').hidden = false; $('rotinas-erro-texto').textContent = e.message; }
  } finally { lendo = false; $('rotinas').setAttribute('aria-busy', 'false'); $('rotinas-status').textContent = ''; }
}
desenharPedido();
$('rotinas-tentar').addEventListener('click', () => carregar());
setInterval(() => { if (!document.hidden) carregar({ silenciosa: true }); }, MINUTO);
document.addEventListener('visibilitychange', () => { if (!document.hidden && dados) carregar({ silenciosa: true }); });
carregar();
