// Tela Rotinas (peça 11): o dia como raias (uma por rotina, as horas da esquerda para a direita, o agora cortando todas),
// a lista de todas as rotinas e a ficha lateral com o interruptor e a troca de horário. Só o dono chega aqui.
// O DOM sai de createElement/textContent: nada que venha do servidor vira HTML.
import { DIAS } from '/criar.mjs';
import { colide, diaEmPalavras, horaSP, janelaDeHoras, naoRodaHoje, ordemDaLista, ordemDasRaias, passadoCurto, posicao, proximaEmPalavras, resumoDoDia } from '/rotinas-dia.mjs';

const $ = (id) => document.getElementById(id);
const NS = 'http://www.w3.org/2000/svg';
const MINUTO = 60000;
// O que cada estado diz na dica e no leitor de tela.
const TEXTO = {
  previsto: 'Vai rodar', entregue: 'Mensagem entregue', nada: 'Rodou, mas não tinha nada a avisar', falha: 'Falhou',
  'sem entrega': 'Nada entregue', 'sem registro': 'Sem registro: não dá para saber se rodou', desligada: 'Desligada, não roda',
};
const COR = { previsto: 'var(--amber)', entregue: 'var(--green)', nada: 'var(--amber)', 'sem entrega': 'var(--amber)', falha: 'var(--red)', 'sem registro': '#8090ad', desligada: '#6f7c97' };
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

let dados = null, csrf = null, desvio = 0, detalhe = null, aberta = null, origem = null, salvando = false, lendo = false;
let inicio = 7, fim = 20, baseHorario = null;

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
  if (r.status === 401) { location.href = '/entrar'; throw new Error('Entre novamente.'); }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(d.erro || 'Não foi possível concluir. Tente de novo.'), { status: r.status });
  return d;
}
const buscar = (rota) => fetch(rota, { cache: 'no-store' }).then(resposta);
const pedir = (rota, corpo) => fetch(rota, { method: 'POST', headers: { 'content-type': 'application/json', 'x-painel-csrf': csrf }, body: JSON.stringify(corpo) }).then(resposta);

const agoraIso = () => new Date(Date.now() + desvio).toISOString();
const pessoaNome = (id) => dados.pessoas.find((p) => p.id === id)?.nome ?? id;
const variasPessoas = () => dados.pessoas.length > 1;
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
const rotinaDe = (id) => dados?.rotinas.find((x) => x.id === id);

// O texto da execução: o da linha do log que casou (mesma regra de [t, t+60 min)), senão o do estado.
function textoDaExecucao(r, h) {
  if (h.estado === 'previsto' || h.estado === 'desligada' || h.estado === 'sem registro') return TEXTO[h.estado];
  const t = Date.parse(h.quando), u = r.ultimas.find((x) => Date.parse(x.quando) >= t && Date.parse(x.quando) < t + 3600e3);
  return u?.texto ?? TEXTO[h.estado];
}

function avatar(pessoa) { const a = elemento('span', pessoaNome(pessoa)[0].toUpperCase(), 'av'); a.setAttribute('aria-hidden', 'true'); return a; }
function etiquetas(r) {
  const e = [];
  if (r.deUmaVez) e.push(elemento('span', 'Uma vez', 'etq uma-vez'));
  if (!r.ligada) e.push(elemento('span', 'Desligada', 'etq desligada'));
  return e;
}

// ---- linha do dia ----
function raia(r) {
  const li = elemento('li'), b = elemento('button', undefined, 'raia');
  b.type = 'button'; b.dataset.rotina = r.id; b.dataset.ligada = String(r.ligada); if (r.deUmaVez) b.dataset.umaVez = '';
  const info = elemento('span', undefined, 'raia-info'), nome = elemento('span', undefined, 'raia-nome');
  nome.append(elemento('span', r.nome), ...etiquetas(r));
  if (variasPessoas()) info.append(avatar(r.pessoa)); else info.classList.add('sem-av');
  info.append(nome, elemento('span', r.quando, 'raia-quando'));
  const pista = elemento('span', undefined, 'pista');
  if (r.hoje === null) {
    const f = elemento('span', undefined, 'faixa'); f.dataset.faixa = '';
    f.style.setProperty('--n', String((fim - inicio) * 2));
    f.append(elemento('span', r.quando), elemento('span', `${r.vezesHoje} vezes hoje`, 'vezes'));
    pista.append(f);
  } else {
    for (const h of r.hoje) {
      const m = elemento('span', undefined, 'execucao'), p = posicao(h.quando, inicio, fim), ponto = elemento('i', undefined, 'ponto');
      m.dataset.execucao = h.quando; m.dataset.estado = h.estado; if (r.deUmaVez) m.dataset.umaVez = '';
      m.style.setProperty('--pos', p.toFixed(4)); if (p > 0.86) m.classList.add('perto-do-fim');
      ponto.append(icone(ICONE[h.estado])); m.append(ponto);
      if (r.hoje.length <= 4) m.append(elemento('time', horaSP(h.quando)));
      pista.append(m);
    }
  }
  const fala = r.hoje === null ? `${r.vezesHoje} vezes hoje.` : r.hoje.map((h) => `Hoje às ${horaSP(h.quando)}: ${textoDaExecucao(r, h)}.`).join(' ');
  b.setAttribute('aria-label', `${r.nome}${variasPessoas() ? `, de ${pessoaNome(r.pessoa)}` : ''}. ${r.quando}.${r.ligada ? '' : ' Desligada.'} ${fala}`);
  b.append(info, pista); li.append(b);
  return li;
}

function resumo() {
  const conta = resumoDoDia(dados.rotinas), partes = [];
  const parte = (n, texto, classe) => { if (!n) return; const s = elemento('span', undefined, classe); s.append(elemento('b', String(n)), ` ${texto}`); partes.push(s); };
  parte(conta.entregue, conta.entregue === 1 ? 'entregue' : 'entregues');
  parte(conta.nada, 'sem nada a avisar');
  parte(conta['sem entrega'], 'sem entrega');
  parte(conta.falha, conta.falha === 1 ? 'falhou' : 'falharam', 'r-falha');
  parte(conta['sem registro'], 'sem registro');
  const p = $('hoje-resumo'); p.replaceChildren();
  if (partes.length) { p.append('Até agora: '); partes.forEach((s, i) => { if (i) p.append(i === partes.length - 1 ? ' e ' : ', '); p.append(s); }); p.append('.'); }
  else p.append('Nada rodou ainda hoje.');
  if (conta.previsto) { p.append(' Faltam '); p.append(elemento('b', String(conta.previsto))); p.append(' hoje.'); }
}

// O rótulo de hora que ficaria por baixo da pílula do agora some; a conta é em px, do que está na tela. O primeiro e o último também.
function ajustarEixo() {
  const pilula = $('agora-hora').getBoundingClientRect();
  const rotulos = [...document.querySelectorAll('#eixo-horas .eixo-h')];
  for (const n of rotulos) {
    n.classList.remove('perto-do-agora');
    if (!n.offsetWidth) continue;
    const h = Number(n.dataset.h);
    if (h === inicio || h === fim || colide(n.getBoundingClientRect(), pilula, 6)) n.classList.add('perto-do-agora');
  }
}

function posicionarAgora() {
  const agora = agoraIso(), grade = $('grade'), p = posicao(agora, inicio, fim);
  grade.style.setProperty('--agora', p.toFixed(4));
  const b = $('agora-hora');
  b.textContent = `Agora ${horaSP(agora)}`;
  // A linha fica no horário; só o rótulo desliza para caber na camada. De madrugada e perto da meia-noite
  // a pílula passaria da borda e a página rolaria de lado no telefone.
  const largura = b.parentElement.parentElement.getBoundingClientRect().width, meia = b.offsetWidth / 2, x = p * largura;
  b.style.setProperty('--dx', `${Math.min(Math.max(-x, -meia), largura - x - 2 * meia)}px`);
  ajustarEixo();
}

function desenharDia() {
  ({ inicio, fim } = janelaDeHoras(agoraIso(), dados.rotinas));
  $('grade').style.setProperty('--horas', String(fim - inicio));
  const horas = [];
  for (let h = inicio; h <= fim; h++) {
    const s = elemento('span', `${String(h).padStart(2, '0')}:00`, 'eixo-h'); s.dataset.h = String(h);
    s.style.setProperty('--pos', ((h - inicio) / (fim - inicio)).toFixed(4));
    if (h % 3 === 0) s.classList.add('a-cada-3');
    horas.push(s);
  }
  $('eixo-horas').replaceChildren(...horas);
  $('raias').replaceChildren(...ordemDasRaias(dados.rotinas).map(raia));
  const fora = naoRodaHoje(dados.rotinas);
  $('nao-hoje').hidden = !fora.length;
  $('nao-hoje-lista').replaceChildren(...fora.map((r) => {
    const li = elemento('li'), b = elemento('button', undefined, 'cedo');
    b.type = 'button'; b.dataset.rotina = r.id; b.dataset.ligada = String(r.ligada); if (r.deUmaVez) b.dataset.umaVez = '';
    if (variasPessoas()) b.append(avatar(r.pessoa));
    const prox = !r.ligada ? 'Desligada' : r.proxima ? `${r.deUmaVez ? 'Lembrete' : 'Próxima'}: ${proximaEmPalavras(r.proxima, dados.dia)}` : 'Fora dos próximos 7 dias';
    b.append(elemento('b', r.nome), elemento('small', prox));
    li.append(b);
    return li;
  }));
  resumo();
  posicionarAgora();
}

// ---- lista ----
function desenharLista() {
  $('todas-conta').textContent = plural(dados.rotinas.length, 'rotina', 'rotinas');
  $('lista-rotinas').replaceChildren(...ordemDaLista(dados.rotinas).map((r) => {
    const li = elemento('li'), b = elemento('button', undefined, 'linha-rotina');
    b.type = 'button'; b.dataset.abrir = r.id; b.dataset.ligada = String(r.ligada);
    const nome = elemento('span', undefined, 'lr-nome');
    if (variasPessoas()) nome.append(avatar(r.pessoa));
    nome.append(elemento('b', r.nome), ...etiquetas(r));
    const canal = elemento('span', undefined, 'lr-canal');
    canal.append(...r.canal.map((c) => elemento('span', c, c === 'Destino inválido' ? 'invalido' : undefined)));
    const u = r.ultimas[0], ult = elemento('span', undefined, 'lr-ultima');
    if (u) {
      const mini = elemento('i', undefined, 'marca-mini'); mini.dataset.estado = u.resultado;
      ult.dataset.resultado = u.resultado; ult.append(mini, elemento('span', u.texto), elemento('small', passadoCurto(u.quando, dados.dia)));
    } else { ult.classList.add('nunca'); ult.append(elemento('span', 'Ainda não rodou')); }
    b.append(nome, elemento('span', r.quando, 'lr-quando'), canal, ult);
    li.append(b);
    return li;
  }));
}

// Redesenhar não pode tirar o foco de quem está navegando pelas raias ou pela lista.
function desenhar() {
  const foco = document.activeElement?.closest?.('main') ? document.activeElement : null;
  const seletor = foco?.dataset?.rotina ? `button[data-rotina="${foco.dataset.rotina}"]` : foco?.dataset?.abrir ? `[data-abrir="${foco.dataset.abrir}"]` : null;
  $('rotinas-dia').textContent = diaEmPalavras(dados.dia);
  const vazio = !dados.rotinas.length;
  $('rotinas-vazio').hidden = !vazio;
  $('linha-do-dia').hidden = vazio;
  $('todas').hidden = vazio;
  if (!vazio) { desenharDia(); desenharLista(); }
  if (seletor) document.querySelector(seletor)?.focus();
  if (aberta) {
    if (rotinaDe(aberta)) preencherFicha(aberta);
    else { origem = null; $('ficha-rotina').close(); }
  }
}

// ---- dica do ponteiro ----
$('raias').addEventListener('pointerover', (e) => {
  const m = e.target.closest('.execucao'); if (!m) return;
  const r = rotinaDe(m.closest('[data-rotina]').dataset.rotina), h = r?.hoje?.find((x) => x.quando === m.dataset.execucao);
  if (!h) return;
  const caixa = m.querySelector('.ponto').getBoundingClientRect(), dica = $('dica');
  $('dica-hora').textContent = `${h.estado === 'previsto' || h.estado === 'desligada' ? 'Hoje às' : 'Hoje,'} ${horaSP(h.quando)}`;
  $('dica-texto').textContent = textoDaExecucao(r, h);
  dica.style.setProperty('--c', COR[h.estado]);
  dica.style.setProperty('--x', `${Math.round(caixa.left + caixa.width / 2)}px`);
  dica.style.setProperty('--y', `${Math.round(caixa.top)}px`);
  dica.hidden = false;
});
$('raias').addEventListener('pointerout', (e) => { if (e.target.closest('.execucao') && !e.relatedTarget?.closest?.('.execucao')) $('dica').hidden = true; });
addEventListener('scroll', () => { $('dica').hidden = true; }, { passive: true });

// ---- ficha ----
const ficha = $('ficha-rotina');
function textoLigada(r) {
  const p = $('ficha-liga-texto'); p.replaceChildren();
  if (r.ligada) p.append(elemento('b', 'Ligada.'), ' Roda no horário abaixo.');
  else p.append(elemento('b', 'Desligada.'), ' Não roda até você ligar de novo. O pedido e o horário ficam guardados.');
}
function proximaTexto(r) {
  const p = $('ficha-proxima'); p.replaceChildren();
  if (!r.ligada) p.append('Sem próxima: está desligada.');
  else if (r.proxima) p.append('Próxima: ', elemento('b', proximaEmPalavras(r.proxima, dados.dia)));
  else p.append('Fora dos próximos 7 dias.');
}

// "O que faz": o pedido e as ações com efeito, vindos de GET /api/rotinas/<id> (o pedido não vai na lista).
function desenharFaz(r) {
  const alvo = $('ficha-faz');
  if (!detalhe || detalhe.id !== r.id) { alvo.replaceChildren(elemento('p', detalhe?.falhou === r.id ? 'Não deu para ler o pedido agora.' : 'Carregando…')); return; }
  const d = detalhe, faz = [elemento('p', d.pedido, 'pedido')];
  if (d.projeto) faz.push(elemento('h4', 'Projeto'), elemento('p', d.projeto));
  faz.push(elemento('h4', 'Ações com efeito'));
  if (!d.acoes.length) faz.push(elemento('p', 'Nenhuma: só lê e responde. Uma ação nova vira pergunta antes.'));
  else {
    const ul = elemento('ul');
    for (const a of d.acoes) {
      const li = elemento('li'), regra = a.sim === 'nao' ? 'passa direto' : a.sim === 'liberada' ? 'passa sem "sim" para quem já recebeu; destinatário novo pergunta' : `pede "sim" a cada vez (${Math.min(a.aprovadas, 5)} de 5 aprovadas)`;
      li.append(elemento('code', a.tool), elemento('span', regra));
      if (a.destinatarios.length) li.append(elemento('small', `Já recebeu: ${a.destinatarios.join(', ')}`));
      ul.append(li);
    }
    faz.push(ul);
  }
  if (d.versaoMudou) faz.push(elemento('p', 'O horário ou o pedido mudou depois da aprovação: as ações ficam puladas até um novo "sim".', 'aviso'));
  alvo.replaceChildren(...faz);
}

function preencherFicha(id) {
  const r = rotinaDe(id);
  if (!r) return;
  ficha.dataset.ligada = String(r.ligada);
  $('ficha-ico').replaceChildren(icone(ICONE_FICHA[r.deUmaVez ? 'lembrete' : r.hoje === null ? 'faixa' : 'rotina']));
  $('ficha-nome').textContent = r.nome;
  const quem = $('ficha-quem'); quem.replaceChildren();
  const tipo = r.deUmaVez ? 'Lembrete' : 'Rotina';
  if (variasPessoas()) quem.append(avatar(r.pessoa), `${tipo} de ${pessoaNome(r.pessoa)}`); else quem.append(tipo);
  $('ficha-liga-caixa').hidden = r.deUmaVez;
  $('ficha-uma-vez').hidden = !r.deUmaVez;
  if (!salvando) { $('ficha-ligada').setAttribute('aria-checked', String(r.ligada)); textoLigada(r); }
  $('ficha-quando').textContent = r.quando;
  proximaTexto(r);
  const editavel = r.editavel && !r.deUmaVez;
  $('ficha-horario').hidden = !editavel;
  $('ficha-so-conversa').hidden = Boolean(editavel);
  if (editavel && !salvando) {
    // Uma leitura nova não apaga o que a pessoa está digitando: só troca o valor se o campo ainda é o da leitura anterior.
    const igual = baseHorario?.id === id && $('ficha-hora').value === baseHorario.hora && $('ficha-dias').value === baseHorario.dias;
    if (igual || baseHorario?.id !== id) { $('ficha-hora').value = r.editavel.hora; $('ficha-dias').value = r.editavel.dias; }
    baseHorario = { id, ...r.editavel };
    mudouHorario();
  }
  $('ficha-canal').replaceChildren(...r.canal.map((c) => elemento('li', c, c === 'Destino inválido' ? 'invalido' : undefined)));
  desenharFaz(r);
  $('ficha-ultimas').replaceChildren(...(r.ultimas.length ? r.ultimas.map((u) => {
    const li = elemento('li'), ponto = elemento('i', undefined, 'ponto'); li.dataset.estado = u.resultado;
    ponto.append(icone(ICONE[u.resultado])); li.append(ponto, elemento('span', u.texto), elemento('time', passadoCurto(u.quando, dados.dia)));
    return li;
  }) : [elemento('li', 'Ainda não rodou.', 'nunca')]));
}

function abrirFicha(id, botao) {
  aberta = id; baseHorario = null; detalhe = null;
  origem = botao.dataset.abrir ? `[data-abrir="${id}"]` : `button[data-rotina="${id}"]`;
  $('ficha-erro').hidden = true; $('ficha-apagar-confirma').hidden = true; $('ficha-pe').hidden = false;
  preencherFicha(id); $('dica').hidden = true;
  ficha.showModal(); ficha.querySelector('.ficha-rolo').scrollTop = 0; $('ficha-nome').focus();
  buscar(`/api/rotinas/${encodeURIComponent(id)}`)
    .then((d) => { if (aberta === id) { detalhe = d; desenharFaz(rotinaDe(id)); } })
    .catch(() => { if (aberta === id) { detalhe = { falhou: id }; desenharFaz(rotinaDe(id)); } });
}
ficha.addEventListener('close', () => {
  const volta = origem && document.querySelector(origem);
  aberta = null; baseHorario = null; detalhe = null;
  (volta ?? $('nova-rotina')).focus();
});
ficha.addEventListener('click', (e) => { if (e.target === ficha) ficha.close(); });
$('ficha-fechar').addEventListener('click', () => ficha.close());
document.addEventListener('click', (e) => {
  const b = e.target.closest('button[data-rotina], button[data-abrir]');
  if (b && dados) abrirFicha(b.dataset.rotina ?? b.dataset.abrir, b);
});

const mostrarErro = (texto) => { $('ficha-erro').textContent = texto; $('ficha-erro').hidden = false; };
const semPonto = (texto) => String(texto).replace(/\.+$/, '');
// A rotina devolvida pelo servidor entra no lugar da antiga e a página inteira se redesenha com ela.
function trocar(nova) {
  const i = dados.rotinas.findIndex((x) => x.id === nova.id);
  if (i >= 0) dados.rotinas[i] = nova;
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
  const novo = !r.ligada;
  chave.setAttribute('aria-checked', String(novo)); chave.setAttribute('aria-busy', 'true'); travar(true);
  $('ficha-liga-texto').textContent = novo ? 'Ligando…' : 'Desligando…'; $('ficha-erro').hidden = true;
  try {
    const d = await pedir('/api/rotinas/ligar', { id: r.id, ligada: novo });
    chave.removeAttribute('aria-busy'); travar(false);
    trocar(d.rotina);
  } catch (e) {
    chave.removeAttribute('aria-busy'); travar(false);
    chave.setAttribute('aria-checked', String(r.ligada)); textoLigada(r);
    mostrarErro(`Não deu para ${novo ? 'ligar' : 'desligar'}: ${semPonto(e.message)}. A rotina continua ${r.ligada ? 'ligada' : 'desligada'}; tente de novo.`);
  }
});

// Troca de horário: os mesmos formatos do formulário de criação.
$('ficha-dias').replaceChildren(...DIAS.map(([valor, rotulo]) => { const o = elemento('option', rotulo); o.value = valor; return o; }));
function mudouHorario() {
  const r = rotinaDe(aberta), botao = $('ficha-salvar-horario');
  botao.disabled = !r?.editavel || ($('ficha-hora').value === r.editavel.hora && $('ficha-dias').value === r.editavel.dias) || !$('ficha-hora').value;
}
$('ficha-hora').addEventListener('input', mudouHorario);
$('ficha-dias').addEventListener('change', mudouHorario);
$('ficha-horario').addEventListener('submit', async (e) => {
  e.preventDefault();
  const r = rotinaDe(aberta), botao = $('ficha-salvar-horario');
  if (!r || salvando || botao.disabled) return;
  const hora = $('ficha-hora').value, dias = $('ficha-dias').value;
  botao.textContent = 'Salvando…'; botao.setAttribute('aria-busy', 'true'); travar(true); $('ficha-erro').hidden = true;
  try {
    const d = await pedir('/api/rotinas/horario', { id: r.id, hora, dias });
    botao.textContent = 'Salvar horário'; botao.removeAttribute('aria-busy'); travar(false);
    baseHorario = null;
    trocar(d.rotina);
    $('ficha-proxima').textContent = 'Horário salvo. A próxima execução já segue o novo.';
  } catch (err) {
    botao.textContent = 'Salvar horário'; botao.removeAttribute('aria-busy'); travar(false);
    mostrarErro(`Não deu para salvar o horário: ${semPonto(err.message)}.`);
  }
  if (document.activeElement === botao || document.activeElement === document.body) $('ficha-hora').focus();
});

// Apagar: confirma na própria ficha.
$('ficha-apagar').addEventListener('click', () => {
  const r = rotinaDe(aberta);
  if (!r) return;
  $('apagar-t').textContent = `Apagar "${r.nome}"?`;
  $('ficha-pe').hidden = true; $('ficha-apagar-confirma').hidden = false; $('ficha-apagar-confirma').focus();
});
$('apagar-nao').addEventListener('click', () => { $('ficha-apagar-confirma').hidden = true; $('ficha-pe').hidden = false; $('ficha-apagar').focus(); });
$('apagar-sim').addEventListener('click', async () => {
  const id = aberta;
  try {
    await pedir('/api/rotinas/remover', { id });
    origem = null; ficha.close();
    dados.rotinas = dados.rotinas.filter((x) => x.id !== id);
    desenhar(); $('nova-rotina').focus();
  } catch (e) {
    $('ficha-apagar-confirma').hidden = true; $('ficha-pe').hidden = false;
    mostrarErro(`Não deu para apagar: ${semPonto(e.message)}.`);
  }
});

// ---- leitura ----
function falhaDeLeitura(texto) {
  $('rotinas-carregando').hidden = true; $('rotinas-erro').hidden = false; $('rotinas-erro-texto').textContent = texto;
  $('rotinas-vazio').hidden = true; $('linha-do-dia').hidden = true; $('todas').hidden = true;
  $('rotinas-dia').textContent = ''; $('rotinas').setAttribute('aria-busy', 'false'); $('rotinas-status').textContent = '';
}
// Silenciosa (a cada 60 s e ao voltar para a aba): se falhar, a tela de antes fica como está.
async function carregar({ silenciosa = false } = {}) {
  if (lendo || (silenciosa && salvando)) return;
  lendo = true;
  if (!silenciosa) {
    $('rotinas-erro').hidden = true; $('rotinas-carregando').hidden = false; $('rotinas').setAttribute('aria-busy', 'true');
    $('rotinas-status').textContent = 'Carregando as rotinas…';
  }
  try {
    const d = await buscar('/api/rotinas');
    csrf = d.csrf; desvio = Date.parse(d.agora) - Date.now(); dados = { agora: d.agora, dia: d.dia, pessoas: d.pessoas, rotinas: d.rotinas };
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
// O agora anda pelo relógio da página, sem esperar a próxima leitura.
setInterval(() => { if (dados?.rotinas.length) posicionarAgora(); }, MINUTO);
addEventListener('resize', () => { if (dados?.rotinas.length) posicionarAgora(); });
carregar();
