// Tela Configurar (/agente?id=): o formulário de agente-form.mjs, as rotinas do agente e o Apagar.
import { montarFormulario } from '/agente-form.mjs';
import { avatarHtml, ajustarAvatares, escapar } from '/personagens.mjs';
import { marcaFonte } from '/galaxia.mjs';
import { pegar, enviar } from '/agente-api.mjs';
import { montarEsteira } from '/esteira-config.mjs';

const raiz = document.getElementById('config');
const id = new URLSearchParams(location.search).get('id') ?? '';
const nomeDaConta = (c) => { const t = (c.toolkit ?? '').charAt(0).toUpperCase() + (c.toolkit ?? '').slice(1); return c.apelido ? `${t} · ${c.apelido}` : t; };

function naoExiste(texto) {
  document.title = 'Configurar agente · Revy';
  raiz.innerHTML = `<div class="nao-existe vidro bloco"><p>${escapar(texto)}</p><a class="acao" href="/">Voltar para a Equipe</a></div>`;
}

let dados;
try {
  const [agentes, opcoes, rotinas] = await Promise.all([
    pegar(`/api/agentes?id=${encodeURIComponent(id)}`), pegar('/api/agentes/opcoes'),
    pegar('/api/rotinas').catch(() => null), // módulo de rotinas desligado: o bloco some
  ]);
  if (!agentes.agentes?.[0] || !Array.isArray(opcoes.contas)) throw Object.assign(new Error('O painel respondeu de um jeito inesperado.'), { status: 502 });
  dados = { agente: agentes.agentes[0], opcoes, csrf: agentes.csrf, rotinas };
} catch (e) {
  naoExiste(e.status === 404 ? 'Esse agente não existe mais.' : e.status === 403 ? 'Só o dono configura agentes.' : e.message);
  throw e;
}
const { opcoes, csrf } = dados;
let agente = dados.agente;
const minhas = Array.isArray(dados.rotinas?.rotinas) ? dados.rotinas.rotinas.filter((r) => r.agente === id) : null;
const ehRevy = agente.revy === true;
const idsDasOpcoes = new Set(opcoes.contas.map((c) => c.id));
// Conta que o agente guarda mas que sumiu das opções: aparece apagada e não vai no salvar.
const sumidas = ehRevy ? [] : agente.contas.filter((c) => !idsDasOpcoes.has(c.id));
const inicial = { ...agente, contas: agente.contas.filter((c) => idsDasOpcoes.has(c.id)).map((c) => c.id) };

document.title = `Configurar ${agente.nome} · Revy`;
const relogio = '<span class="brand-chip" aria-hidden="true"><svg viewBox="0 0 24 24" class="inline-icon"><circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/></svg></span>';
const linhaRotina = (r) => `<li><div class="linha fixa">${relogio}<span class="txt"><strong>${escapar(r.nome)}</strong><small>${escapar(r.quando ?? '')}</small></span><button type="button" class="troca" role="switch" data-r="${escapar(r.id)}" aria-checked="${r.ligada === true}" aria-label="${escapar(r.nome)}"></button></div></li>`;
function pastilhaSumida(c) {
  const m = marcaFonte(c.toolkit);
  return `<span class="brand-chip" aria-hidden="true">${m ? `<svg viewBox="${m.vb}">${m.miolo}</svg>` : escapar([...c.toolkit][0].toUpperCase())}</span>`;
}

raiz.innerHTML = `<a class="acao fantasma voltar" href="/conversa?agente=${encodeURIComponent(id)}">← Voltar para a conversa</a>
<h1 id="t-config">Configurar ${escapar(agente.nome)}</h1>
<div class="bloco vidro"><div class="retrato"><span data-re="retrato"></span><div><b>Personagem</b><button type="button" class="acao" id="trocar-p" aria-expanded="false">Trocar personagem</button></div></div></div>
<div id="form"></div>
${sumidas.length ? `<ul class="linhas" id="sumidas">${sumidas.map((c) => `<li class="desconectada"><div class="linha fixa">${pastilhaSumida(c)}<span class="txt"><strong>${escapar(nomeDaConta(c))}</strong><small>Desconectada. Sai do agente quando você salvar.</small></span></div></li>`).join('')}</ul>` : ''}
${minhas ? `<div class="bloco vidro"><h2>O que ele faz sozinho</h2><ul class="linhas" id="rotinas">${minhas.map(linhaRotina).join('') || '<li><p class="vazio">Nenhuma rotina ainda. Peça uma na conversa.</p></li>'}</ul><p class="erro" id="erro-rotina" role="alert" hidden></p></div>` : ''}
<button type="button" class="acao pri" id="salvar" disabled>Salvar</button>
<p class="erro" id="erro" role="alert" hidden></p>
${ehRevy ? '' : `<div class="bloco vidro apagar-bloco"><button type="button" class="acao perigo" id="apagar-abrir">Apagar ${escapar(agente.nome)}</button></div>`}`;

const retrato = raiz.querySelector('[data-re=retrato]');
const pintarRetrato = (personagem) => { retrato.innerHTML = avatarHtml({ nome: agente.nome, personagem }, 120); ajustarAvatares(retrato); };
const salvar = document.getElementById('salvar'), erro = document.getElementById('erro');
let es = null;
const f = montarFormulario({ raiz: document.getElementById('form'), opcoes, inicial, aoMudar: (e) => { pintarRetrato(e.personagem); salvar.disabled = false; es?.mostrar(e.modelo === 'claude'); } });
// O aoMudar do primeiro desenho não conta como mudança.
salvar.disabled = true;

// Só o agente Claude com esteira (o Desenvolvedor) ganha as seções de como trabalha, repos e freios.
if (inicial.modelo === 'claude' && inicial.esteira) {
  const caixa = document.createElement('div'); caixa.id = 'esteira';
  salvar.before(caixa);
  es = montarEsteira({ raiz: caixa, esteira: inicial.esteira, opcoes, aoMudar: () => { salvar.disabled = false; } });
}

// As contas que sumiram ficam no fim do bloco de contas, junto das outras.
const sumidasUl = document.getElementById('sumidas');
if (sumidasUl) { const bloco = raiz.querySelector('[data-af=contas]')?.closest('.af-bloco'); if (bloco) bloco.append(sumidasUl); }

// A grade de personagens é o primeiro bloco do formulário e começa fechada.
const grade = raiz.querySelector('#form .af-bloco'), trocar = document.getElementById('trocar-p');
grade.hidden = true;
trocar.addEventListener('click', () => { grade.hidden = !grade.hidden; trocar.setAttribute('aria-expanded', String(!grade.hidden)); });

function aviso(texto) {
  document.querySelector('.toast')?.remove();
  const t = document.createElement('div'); t.className = 'toast'; t.textContent = texto;
  document.getElementById('avisos').append(t); setTimeout(() => t.remove(), 2600);
}

salvar.addEventListener('click', async () => {
  f.travar(true); es?.travar(true); salvar.disabled = true; erro.hidden = true;
  try {
    const mais = es?.estado();
    await enviar('/api/agentes/salvar', csrf, { id, dados: mais ? { ...f.estado(), esteira: mais.esteira } : f.estado() });
    // A rota de comandos só aceita repo que já está salvo na esteira: vem depois do salvar do agente.
    if (mais && f.estado().modelo === 'claude') {
      for (const c of mais.comandos) {
        try { await enviar('/api/esteira/comandos', csrf, c); }
        catch (e) { e.parcial = `Salvo, mas a checagem de ${c.projeto} não foi gravada: ${e.message}`; throw e; }
      }
      es.salvo();
    }
    // O que a tela mostra do nome e das contas passa a ser o que ficou salvo.
    const salvo = f.estado();
    agente = { ...agente, nome: salvo.nome.trim() };
    document.title = `Configurar ${agente.nome} · Revy`;
    document.getElementById('t-config').textContent = `Configurar ${agente.nome}`;
    const abrir = document.getElementById('apagar-abrir'); if (abrir) abrir.textContent = `Apagar ${agente.nome}`;
    document.getElementById('sumidas')?.remove(); // salvou sem elas: o agente não as guarda mais
    pintarRetrato(salvo.personagem);
    f.travar(false); es?.travar(false); aviso('Salvo');
  } catch (e) {
    f.travar(false); es?.travar(false); salvar.disabled = false; erro.textContent = e.parcial ?? e.message; erro.hidden = false;
  }
});

document.getElementById('rotinas')?.addEventListener('click', async (ev) => {
  const b = ev.target.closest('button[data-r]'); if (!b) return;
  const liga = b.getAttribute('aria-checked') !== 'true', aviso = document.getElementById('erro-rotina');
  b.disabled = true; aviso.hidden = true;
  try { await enviar('/api/rotinas/ligar', csrf, { id: b.dataset.r, ligada: liga }); b.setAttribute('aria-checked', String(liga)); }
  catch (e) { aviso.textContent = e.message; aviso.hidden = false; }
  b.disabled = false;
});

const dlg = document.getElementById('apagar');
document.getElementById('apagar-abrir')?.addEventListener('click', () => {
  const n = minhas?.length ?? 0;
  const sim = document.getElementById('apagar-sim'), msg = document.getElementById('apagar-erro');
  document.getElementById('apagar-titulo').textContent = `Apagar ${agente.nome}?`;
  document.getElementById('apagar-texto').textContent = `${agente.nome} sai da equipe.${n === 1 ? ' A rotina dele passa para a Revy.' : n > 1 ? ` As ${n} rotinas dele passam para a Revy.` : ''} Os arquivos dele são apagados.`;
  msg.textContent = ''; sim.textContent = `Apagar ${agente.nome}`; sim.disabled = false;
  sim.onclick = async () => {
    sim.disabled = true; sim.textContent = 'Apagando…';
    try { await enviar('/api/agentes/apagar', csrf, { id }); location.assign('/'); }
    catch (e) { msg.textContent = e.message || 'Não foi possível apagar. Tente de novo.'; sim.disabled = false; sim.textContent = `Apagar ${agente.nome}`; }
  };
  dlg.showModal(); document.getElementById('apagar-nao').focus();
});
document.getElementById('apagar-nao').addEventListener('click', () => dlg.close());

// ---- Quem fala com ele (acesso por pessoa) ----
// Bloco à parte: o dono vê todas as pessoas e liga ou desliga o agente para cada uma (grava na hora).
// O dono e a Revy não têm troca: o dono usa todos os agentes e todos falam com a Revy. Aparece como "Sempre ligado" (cadeado), não como chave apagada.
const CANAIS = {
  telegram: { nome: 'Telegram', marca: () => marcaFonte('telegram') },
  whatsapp: { nome: 'WhatsApp', marca: () => ({ vb: '0 0 24 24', miolo: '<path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" d="M4 20l1.3-4.2A8 8 0 1 1 8.4 18.8Z"/><path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" d="M9 9.5c.4 2.4 2.1 4.1 5 5l1.2-1.3-1.8-1-.8.6c-.9-.4-1.5-1-1.9-1.9l.6-.8-1-1.8Z"/>' }) },
};
const canalHtml = (c) => {
  const m = CANAIS[c]?.marca(); if (!m) return '';
  return `<span class="canal"><svg viewBox="${m.vb}" aria-hidden="true">${m.miolo}</svg>${CANAIS[c].nome}</span>`;
};
function quemFalaHtml(pessoas, todosIds) {
  const linhas = [...pessoas].sort((a, b) => (b.papel === 'dono') - (a.papel === 'dono')).map((p) => {
    const fixa = p.papel === 'dono' || ehRevy, liga = fixa || p.agentes === 'todos' || (Array.isArray(p.agentes) && p.agentes.includes(id));
    const canais = (agente.quem.find((q) => q.pessoa === p.id)?.canais ?? [...(p.whatsapp ? ['whatsapp'] : []), ...(p.telegram ? ['telegram'] : [])]).map(canalHtml).join('');
    const dica = p.papel === 'dono' ? 'Sempre ligado para você' : 'Todo mundo fala com a Revy';
    const chave = fixa
      ? `<span class="fixo" title="${dica}" aria-label="${escapar(p.nome)}: ${dica}"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>Sempre ligado</span>`
      : `<button type="button" class="troca" role="switch" data-p="${escapar(p.id)}" aria-checked="${liga}" aria-label="${escapar(p.nome)}"></button>`;
    return `<li><div class="quem-linha"><strong>${escapar(p.nome)}</strong><span class="canais">${canais}</span>${chave}</div></li>`;
  }).join('');
  return `<h2>Quem fala com ele</h2><ul class="quem-lista" id="quem-lista">${linhas}</ul>${ehRevy ? '' : '<a class="acao fantasma" id="quem-liberar" href="/pessoas">+ Liberar para outra pessoa</a>'}<p class="erro" id="erro-quem" role="alert" hidden></p>`;
}
async function montarQuemFala() {
  let pessoas, todosIds;
  try {
    const [p, a] = await Promise.all([pegar('/api/pessoas'), pegar('/api/agentes')]);
    pessoas = p.pessoas; todosIds = a.agentes.filter((x) => !x.revy).map((x) => x.id);
  } catch { return; } // sem a lista de pessoas o bloco não aparece
  const bloco = document.createElement('div'); bloco.className = 'bloco vidro'; bloco.id = 'quem-fala';
  raiz.insertBefore(bloco, document.getElementById('salvar'));
  const desenhar = () => { bloco.innerHTML = quemFalaHtml(pessoas, todosIds); };
  desenhar();
  let ocupado = false;
  bloco.addEventListener('click', async (ev) => {
    const b = ev.target.closest('button[data-p]'); if (!b || ocupado) return;
    const pessoa = pessoas.find((x) => x.id === b.dataset.p), liga = b.getAttribute('aria-checked') !== 'true';
    const atuais = pessoa.agentes === 'todos' ? todosIds : pessoa.agentes;
    const novos = liga ? [...atuais, id] : atuais.filter((x) => x !== id);
    const aviso = document.getElementById('erro-quem'); aviso.hidden = true; ocupado = true; b.setAttribute('aria-disabled', 'true');
    try { await enviar('/api/pessoas/agentes', csrf, { pessoa: pessoa.id, agentes: novos }); pessoa.agentes = novos; b.setAttribute('aria-checked', String(liga)); }
    catch (e) { aviso.textContent = e.message; aviso.hidden = false; }
    b.removeAttribute('aria-disabled'); ocupado = false;
  });
}
await montarQuemFala();
