// Tela Conexões: uma linha por conta (e-mail) (GET /api/estado, só o dono), com o rosto de quem a usa (GET /api/agentes).
// Clicar na linha abre as ligações daquela conta, uma por app (renomear, remover); à direita, "Conectar nova".
import { avatarHtml, ajustarAvatares, FAZ_REVY } from '/personagens.mjs';
import { criarLigarApp } from '/ligar-app.mjs';
import { esperarTela } from '/espera.mjs';
import { criarPassoComposio } from '/composio-passo.mjs';
import { criarContasDoApp } from '/contas-app.mjs';
import { elemento, nomeDoApp, pastilha, porEmail, miolo, linhaDoApp, separarConexoes } from '/contas-lista.mjs';
import { pegarRapido, csrfDaRede } from '/pegar-rapido.mjs';
import { criarWhatsappPessoal } from '/whatsapp-pessoal.mjs';

const SO_REVY = [{ id: 'revy', nome: 'Revy', personagem: 'revy', faz: FAZ_REVY, contas: [] }];

async function api(rota, corpo) {
  const token = await csrfDaRede();
  const r = await fetch(rota, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Painel-CSRF': token }, body: JSON.stringify(corpo || {}) });
  if (r.status === 401) { location.href = '/entrar'; throw new Error('Sessão encerrada.'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.erro);
  return j;
}

// Abrindo a página, as leituras vêm do guardado (pegar-rapido.mjs) e o dado novo da rede chega por `aoAtualizar`;
// depois de abrir (voltar à aba, ligar, remover), a leitura é sempre da rede.
const daRede = (url) => fetch(url, { cache: 'no-store' });
const lerAgentes = async (r) => (r.ok ? (await r.json()).agentes : SO_REVY); // colaborador (403): só a Revy
async function agentes(ler = daRede) {
  try { return await lerAgentes(await ler('/api/agentes')); } catch {}
  return SO_REVY; // rede fora: só a Revy
}

// `leitura`: null quando leu; 'so-dono' no 403 (colaborador não lê as contas do escritório); 'falhou' em erro ou rede fora.
// Nenhum dos dois é "nenhuma conta conectada".
async function lerConexoes(r) {
  try {
    if (r.ok) { const e = await r.json(); return { todas: e.conexoes ?? [], leitura: null, composio: e.composioLigada !== false }; }
    return { todas: [], leitura: r.status === 403 ? 'so-dono' : 'falhou', composio: true };
  } catch { return { todas: [], leitura: 'falhou', composio: true }; }
}
async function conexoes(ler = daRede) {
  try { return await lerConexoes(await ler('/api/estado')); } catch { return { todas: [], leitura: 'falhou', composio: true }; }
}

let lista = SO_REVY, itens = [], soApps = [], aberta = null, leitura = null; // aberta: toolkit do app cujo painel de contas está aberto
const ul = document.getElementById('conectadas');
const contasDoApp = criarContasDoApp({ elemento, api, aoMudar: () => atualizar() });

// Todo agente, a Revy inclusive, entra quando guarda o id da conta. Ordem da equipe.
const quemUsa = (conta) => lista.filter((a) => (a.contas ?? []).some((c) => c.id === conta.id));

function rostosDe(usam) {
  const rostos = elemento('span', undefined, 'usam'); rostos.title = `Usada por ${usam.map((a) => a.nome).join(', ')}`;
  rostos.innerHTML = usam.map((a) => avatarHtml(a, 34, 'redondo')).join(''); ajustarAvatares(rostos);
  return rostos;
}

function linha(g, i) {
  const li = elemento('li'), id = `conta-${i}`;
  const usam = lista.filter((a) => g.ligacoes.some(({ conta }) => quemUsa(conta).includes(a)));
  const b = elemento('button', undefined, 'linha linha-conta'); b.type = 'button'; b.dataset.conta = g.chave; b.setAttribute('aria-controls', id);
  const [marcas, txt] = miolo(g);
  const rostos = rostosDe(usam);
  const seta = elemento('span', undefined, 'seta'); seta.setAttribute('aria-hidden', 'true');
  b.append(marcas, txt, rostos, seta);
  const aberto = aberta === g.chave; b.setAttribute('aria-expanded', String(aberto));
  b.addEventListener('click', () => { aberta = aberta === g.chave ? null : g.chave; desenhar(); });
  li.append(b); li.style.setProperty('--i', i);
  if (aberto) {
    const painel = elemento('div', undefined, 'conta-painel'); painel.id = id;
    for (const { item } of g.ligacoes) painel.append(contasDoApp(item, { quem: g.chave, nomeApp: nomeDoApp(item.toolkit), chip: pastilha }));
    li.append(painel);
  }
  return li;
}

function semLeitura() {
  const li = elemento('li', undefined, 'conexoes-vazio');
  if (leitura === 'so-dono') { li.textContent = 'Só o dono vê as contas conectadas do escritório.'; return li; }
  const b = elemento('button', 'Tentar de novo', 'acao'); b.type = 'button';
  b.addEventListener('click', async () => { b.disabled = true; await atualizar(); ul.querySelector('button:not([disabled]), a[href]')?.focus(); });
  li.classList.add('falhou'); li.append(elemento('span', 'Não consegui ler as contas agora.'), b);
  return li;
}

function desenhar() {
  if (leitura) { aberta = null; ul.replaceChildren(semLeitura()); return; }
  const grupos = porEmail(itens);
  if (aberta && !grupos.some((g) => g.chave === aberta)) aberta = null;
  const apps = soApps.map((item, i) => {
    const usam = quemUsa(item);
    return linhaDoApp(item, grupos.length + i, usam.length ? rostosDe(usam) : null);
  });
  ul.replaceChildren(...(grupos.length || apps.length ? [...grupos.map((g, i) => linha(g, i)), ...apps] : [elemento('li', 'Nenhuma conta conectada.', 'conexoes-vazio')]));
}

// Sem a Composio ligada a página é só o cartão do primeiro passo; ligou, volta a tela normal.
const passo = document.getElementById('passo'), duas = document.querySelector('.duas'), aviso = document.getElementById('aviso');
function mostrarPasso(sim) {
  if (sim && !passo.querySelector('.passo-composio')) {
    const h1 = document.createElement('h1'); h1.textContent = 'Conexões';
    passo.append(h1, criarPassoComposio({ api, aoLigar: async ({ aviso: a } = {}) => { await atualizar(); aviso.textContent = a ?? ''; aviso.hidden = !a; } }));
  }
  if (!sim) passo.replaceChildren();
  passo.hidden = !sim; duas.hidden = sim;
  // O WhatsApp não depende da Composio: sem ela, vem logo abaixo do primeiro passo.
  if (sim) passo.after(whatsapp.elemento); else document.querySelector('aside').append(whatsapp.elemento);
}
const whatsapp = criarWhatsappPessoal({ api, aoMudar: () => {} });

function aplicar({ todas, leitura: l, composio }, { soSeMudou } = {}) {
  mostrarPasso(!composio);
  if (!composio) return;
  // Releitura em segundo plano (voltar à aba) que falha não troca a lista boa pelo erro.
  if (soSeMudou && l && !leitura) return;
  leitura = l;
  ({ itens, soApps } = separarConexoes(todas));
  desenhar();
}
async function atualizar(opcoes) { aplicar(await conexoes(), opcoes); }

// O dado novo da rede só redesenha se ninguém está digitando num painel de contas aberto.
const digitando = () => ul.contains(document.activeElement) && /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName);
const ja = {};
await esperarTela(async () => {
  // O WhatsApp pessoal lê o estado na rede (QR e conexão não podem vir do guardado), junto com as outras leituras.
  const zap = whatsapp.atualizar();
  const [l, c] = await Promise.all([
    agentes((u) => pegarRapido(u, async (r) => { ja.agentes = true; lista = await lerAgentes(r).catch(() => lista); if (!digitando()) desenhar(); })),
    conexoes((u) => pegarRapido(u, async (r) => { ja.conexoes = true; if (!digitando()) aplicar(await lerConexoes(r), { soSeMudou: true }); })),
  ]);
  if (!ja.agentes) lista = l;
  if (!ja.conexoes) aplicar(c); else desenhar();
  document.getElementById('nova').append(criarLigarApp({ api, aoLigar: () => atualizar() }));
  await zap;
});
// OAuth feito em outra aba: ao voltar para esta, lê de novo.
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') atualizar({ soSeMudou: true }); });
window.addEventListener('focus', () => atualizar({ soSeMudou: true }));
