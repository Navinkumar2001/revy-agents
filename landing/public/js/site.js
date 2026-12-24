import * as emPortugues from "./conversas.js";
import * as emIngles from "./conversas.en.js";
import { EN, T } from "./textos.js";
import { ICONES } from "./icones.js";
import { acordar, som, tocar } from "./sons.js";

const { AGENTES, FABRICA, PESSOAS, QUADRO, RIVAIS, ROTINAS } = EN ? emIngles : emPortugues;
// Os caminhos partem deste arquivo, porque a página em inglês fica em /en/.
const ASSETS = new URL("../assets/", import.meta.url).pathname;
const $ = (id) => document.getElementById(id), ids = Object.keys(AGENTES);
const el = (tag, classe, html) => { const e = document.createElement(tag); if (classe) e.className = classe; if (html !== undefined) e.innerHTML = html; return e; };
const rosto = (id) => `<img class="rosto cor-${id}" src="${ASSETS}turma/${id}-rosto.webp" alt="" width="128" height="128">`;
const calmo = matchMedia("(prefers-reduced-motion: reduce)").matches;
const espera = (ms) => new Promise((ok) => setTimeout(ok, calmo ? Math.min(ms, 120) : ms));
for (const ev of ["pointerdown", "keydown"]) addEventListener(ev, acordar, { capture: true });

/* ---- Demo ---- */
const MODELOS = { claude: "Claude", deepseek: "DeepSeek" };
const estado = Object.fromEntries(ids.map((id) => [id, { nos: null, conta: 0, modelo: "claude", feitas: new Set(), vez: 0, ocupado: false }]));
let atual = "revy", vista = "conversa";
const tela = $("tela");
const noFim = () => { tela.scrollTop = tela.scrollHeight; };

const botaoDe = (id) => { const b = el("button", "", `<img src="${ASSETS}turma/${id}.webp" alt="" width="512" height="512">`); b.type = "button"; b.dataset.id = id; b.setAttribute("aria-label", `${AGENTES[id].nome}, ${AGENTES[id].papel}`); return b; };
$("elenco").append(...ids.map(botaoDe));
const doLado = Object.fromEntries(ids.map((id) => { const b = el("button", "", `${rosto(id)}<span>${AGENTES[id].nome}</span>`); b.type = "button"; b.dataset.id = id; return [id, b]; }));
const historico = el("div", "historico");
$("agentes").append(...Object.values(doLado));
$("vistas").append(...Object.entries(T.telas).map(([v, nome]) => { const b = el("button", "", `${ICONES[v]}<span>${nome}</span>`); b.type = "button"; b.dataset.vista = v; b.addEventListener("click", () => abrirVista(v)); return b; }));
for (const lugar of ["elenco", "agentes"]) $(lugar).addEventListener("click", (e) => { const b = e.target.closest("button[data-id]"); if (!b) return; if (lugar === "elenco") pular(b.dataset.id); abrir(b.dataset.id); });
$("denovo").innerHTML = `${ICONES.nova}<span>${T.novaConversa}</span>`; $("escrever").querySelector(".mandar").innerHTML = ICONES.enviar;

function pular(id) { const b = $("elenco").querySelector(`[data-id=${id}]`); b.classList.remove("pula"); void b.offsetWidth; b.classList.add("pula"); }
function pintarLados() {
  document.body.dataset.cor = atual;
  for (const b of $("elenco").children) b.setAttribute("aria-pressed", String(b.dataset.id === atual));
  for (const b of Object.values(doLado)) {
    b.setAttribute("aria-current", String(vista === "conversa" && b.dataset.id === atual)); b.querySelector(".conta")?.remove();
    const n = estado[b.dataset.id].conta; if (n) b.append(el("span", "conta", String(n)));
  }
  for (const b of $("vistas").children) b.setAttribute("aria-current", String(b.dataset.vista === vista && vista !== "conversa"));
  const a = AGENTES[atual], naConversa = vista === "conversa";
  pintarHistorico();
  $("quem").innerHTML = naConversa ? `${rosto(atual)}<span>${a.nome}</span><small>${a.papel}</small>` : T.telas[vista];
  $("escrever").hidden = $("sugestoes").hidden = !naConversa;
  $("modelo").innerHTML = `${ICONES[estado[atual].modelo]}<span>${MODELOS[estado[atual].modelo]}</span>${ICONES.seta}`; $("modelo").setAttribute("aria-label", T.modelo(MODELOS[estado[atual].modelo]));
  $("texto").placeholder = T.mensagemPara(a.nome);
  $("menu").hidden = true; $("modelo").setAttribute("aria-expanded", "false");
}
// Como no painel: as conversas de hoje ficam embaixo do agente aberto. Clicar leva até a pergunta.
function pintarHistorico() {
  const falas = vista === "conversa" ? nosDe(atual).filter((n) => n.className === "eu") : [];
  historico.replaceChildren(...(falas.length ? [el("small", "", T.hoje)] : []), ...falas.map((n) => { const b = el("button", "", "<span></span>"); b.type = "button"; b.firstChild.textContent = n.textContent; b.addEventListener("click", () => tela.scrollTo({ top: n.offsetTop - tela.offsetTop - 16, behavior: calmo ? "auto" : "smooth" })); return b; }));
  if (falas.length) doLado[atual].after(historico); else historico.remove();
}
function pintarSugestoes() {
  const e = estado[atual], livres = AGENTES[atual].conversas.map((c, i) => [c, i]).filter(([, i]) => !e.feitas.has(i));
  $("sugestoes").replaceChildren(...(e.ocupado ? [] : livres).map(([c, i]) => { const b = el("button", "", c.pede); b.type = "button"; b.addEventListener("click", () => conversar(atual, i, c.pede)); return b; }));
  if (vista === "conversa") noFim(); // as sugestões mudam a altura da conversa
}
const falaDela = (id, dentro) => { const f = el("div", `ela cor-${id}`); f.append(...dentro); return f; };
function nosDe(id) { return estado[id].nos ??= [falaDela(id, [el("div", "dito", AGENTES[id].oi)])]; }
function por(id, no) { nosDe(id).push(no); if (id === atual && vista === "conversa") { tela.append(no); noFim(); } }
function abrir(id) {
  atual = id; vista = "conversa"; estado[id].conta = 0; pintarLados(); pintarSugestoes();
  tela.className = "tela"; tela.replaceChildren(...nosDe(id)); noFim();
}
function abrirVista(v) {
  if (v === "conversa") return abrir(atual);
  vista = v; pintarLados(); tela.className = "tela livre"; tela.scrollTop = 0;
  if (v === "equipe") {
    const c = el("div", "cards"); c.append(...ids.map((id) => { const b = el("button", `cor-${id}`, `<img src="${ASSETS}turma/${id}.webp" alt="" width="512" height="512"><span><b>${AGENTES[id].nome}</b>${AGENTES[id].papel}</span>`); b.type = "button"; b.addEventListener("click", () => abrir(id)); return b; }));
    return tela.replaceChildren(c);
  }
  const s = el("div", "semana");
  T.dias.forEach((dia, i) => { const d = el("div", "", `<h4>${dia}</h4>`); for (const [n, hora, nome, id] of ROTINAS) if (n === i) { const b = el("button", `cor-${id}`, `<b>${hora}${rosto(id)}</b>${nome}`); b.type = "button"; b.addEventListener("click", () => abrir(id)); d.append(b); } s.append(d); });
  tela.replaceChildren(s);
}

function cartaoPedido(p, aoDecidir) {
  const c = el("div", "pedido", `<small class="topo-pedido"><i></i>${T.precisa}</small><b class="t">${p.pedido}</b><dl>${p.dados.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("")}</dl><div class="b"><button type="button">${T.aceitar}</button><button type="button">${T.recusar}</button></div>`);
  const [sim, nao] = c.querySelectorAll("button");
  const decidir = (ok) => { c.classList.add("decidido"); c.querySelector("small").innerHTML = ok ? T.aprovado : T.recusado; c.querySelector(".b").replaceWith(el("div", "feito", ok ? p.sim : T.nadaFeito)); tocar(ok ? "feito" : "enviar"); aoDecidir(ok); };
  sim.addEventListener("click", () => decidir(true)); nao.addEventListener("click", () => decidir(false));
  return c;
}
// A conversa roda até o fim mesmo se a pessoa trocar de agente; o que chega fora da tela vira contador e aviso.
async function conversar(id, i, texto) {
  const e = estado[id]; if (e.ocupado) return;
  const vez = ++e.vez, vale = () => e.vez === vez, c = AGENTES[id].conversas[i];
  e.ocupado = true; if (c) e.feitas.add(i);
  por(id, el("div", "eu")); nosDe(id).at(-1).textContent = texto; pintarHistorico(); noFim(); tocar("enviar"); pintarSugestoes();
  const pontos = falaDela(id, [el("div", "pontos", "<i></i><i></i><i></i>")]);
  await espera(420); if (!vale()) return; por(id, pontos); await espera(750); if (!vale()) return;
  const tirar = () => { pontos.remove(); const n = nosDe(id), k = n.indexOf(pontos); if (k >= 0) n.splice(k, 1); };
  tirar();
  let bloco = null; const caixa = () => { if (!bloco) { bloco = falaDela(id, []); por(id, bloco); } return bloco; };
  // O trabalho aparece passo a passo e, quando acaba, vira uma linha que abre e fecha.
  const quantos = c ? c.faz.filter((x) => x.passo).length : 0, comecou = Date.now(); let trab = null;
  const guardar = () => { if (!trab || trab.classList.contains("pronto")) return; trab.classList.add("pronto"); trab.open = false; trab.firstChild.innerHTML = `${T.passos(quantos)}, ${Math.max(1, Math.round((Date.now() - comecou) / 1000))} s${ICONES.seta}`; };
  const chegou = (nome) => { const longe = id !== atual || vista !== "conversa"; if (longe) { e.conta++; pintarLados(); } tocar(longe ? "aviso" : nome); if (!longe) noFim(); };
  for (const x of c ? c.faz : [{ diz: T.semRoteiro }]) {
    if (x.passo) { if (!trab) { trab = el("details", "trab", `<summary>${rosto(id)}<em>${T.trabalhando}</em></summary><div></div>`); trab.open = true; caixa().append(trab); }
      const p = el("div", "passo", x.passo); trab.lastChild.append(p); noFim(); await espera(950); if (!vale()) return; p.classList.add("ok"); }
    if (x.diz) { guardar(); const d = el("div", "dito", x.diz); for (const b of d.querySelectorAll("[data-l]")) b.style.width = `${b.dataset.l}%`; caixa().append(d); chegou("resposta"); await espera(900); if (!vale()) return; }
    if (x.pedido) { guardar();
      const ok = await new Promise((decidiu) => { caixa().append(cartaoPedido(x, decidiu)); chegou("aviso"); }); if (!vale()) return;
      await espera(800); if (!vale()) return; caixa().append(el("div", "dito", ok ? x.depois : x.nao)); chegou("resposta");
    }
    if (x.aviso) setTimeout(() => { if (vale()) avisar(x.aviso, x.texto); }, 1600);
  }
  e.ocupado = false; if (id === atual) pintarSugestoes();
}
function avisar(id, texto) {
  por(id, falaDela(id, [el("div", "dito", texto)]));
  if (id === atual && vista === "conversa") { tocar("resposta"); return; }
  estado[id].conta++; pintarLados();
  const b = el("button", "", `${rosto(id)}<span><b>${AGENTES[id].nome}</b>${texto}</span>`); b.type = "button"; b.addEventListener("click", () => { b.remove(); abrir(id); });
  $("avisos").replaceChildren(b); tocar("aviso"); pular(id); setTimeout(() => b.remove(), 7000);
}
$("escrever").addEventListener("submit", (ev) => {
  ev.preventDefault(); const texto = $("texto").value.trim(); if (!texto || estado[atual].ocupado) return; $("texto").value = "";
  conversar(atual, AGENTES[atual].conversas.findIndex((c, i) => !estado[atual].feitas.has(i) && c.chaves.test(texto)), texto);
});
$("denovo").addEventListener("click", () => { const e = estado[atual]; e.vez++; Object.assign(e, { nos: null, ocupado: false, conta: 0 }); e.feitas.clear(); abrir(atual); });
const pintarSom = () => { $("som").innerHTML = som.ligado ? ICONES.somSim : ICONES.somNao; $("som").setAttribute("aria-pressed", String(som.ligado)); $("som").setAttribute("aria-label", som.ligado ? T.desligarSom : T.ligarSom); };
$("som").addEventListener("click", () => { som.ligado = !som.ligado; pintarSom(); tocar("resposta"); }); pintarSom();
$("menu").append(...Object.entries(MODELOS).map(([m, nome]) => { const b = el("button", "", `${ICONES[m]}${nome}`); b.type = "button"; b.addEventListener("click", () => { const mudou = estado[atual].modelo !== m; estado[atual].modelo = m; pintarLados(); if (mudou) { por(atual, el("div", "troca", T.usa(AGENTES[atual].nome, nome))); tocar("feito"); } $("modelo").focus(); }); return b; }));
$("modelo").addEventListener("click", () => { const abre = $("menu").hidden; $("menu").hidden = !abre; $("modelo").setAttribute("aria-expanded", String(abre)); [...$("menu").children].forEach((b, i) => b.setAttribute("aria-checked", String(Object.keys(MODELOS)[i] === estado[atual].modelo))); });
document.addEventListener("click", (e) => { if (!e.target.closest(".escrever")) { $("menu").hidden = true; $("modelo").setAttribute("aria-expanded", "false"); } });
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("menu").hidden) { $("menu").hidden = true; $("modelo").focus(); } });
abrir("revy");
// A primeira conversa começa sozinha quando a janela aparece, sem som (o navegador só libera depois de um clique).
new IntersectionObserver((v, o) => { if (v.some((x) => x.isIntersecting)) { o.disconnect(); setTimeout(() => { if (atual === "revy" && !estado.revy.vez) conversar("revy", 0, AGENTES.revy.conversas[0].pede); }, 900); } }, { threshold: .35 }).observe(document.querySelector(".janela"));

/* ---- O que faz ---- */
{
  $("feitos").append(...T.feitos.map(([hora, id, texto]) => el("li", "", `<time>${hora}</time>${rosto(id)}<span><b>${AGENTES[id].nome}</b>${texto}</span>`)));
  $("dias").append(...T.semana.map(([d, dia], i) => { const b = el("button", "", d); b.type = "button"; b.setAttribute("aria-label", dia); b.setAttribute("aria-pressed", String(i < 5)); b.addEventListener("click", () => { b.setAttribute("aria-pressed", String(b.getAttribute("aria-pressed") !== "true")); tocar("enviar"); }); return b; }));
  $("tomadas").append(...Object.entries(MODELOS).map(([m, nome]) => { const b = el("button", "", `${ICONES[m]}${nome}`); b.type = "button"; b.setAttribute("aria-pressed", String(m === "claude")); b.addEventListener("click", () => { for (const x of $("tomadas").children) x.setAttribute("aria-pressed", String(x === b)); tocar("feito"); }); return b; }));
}
/* ---- Empresas ---- */
$("liberados").append(...ids.map((id) => { const d = el("div", `cor-${id}`, `<img src="${ASSETS}turma/${id}.webp" alt="" loading="lazy" width="512" height="512"><b>${AGENTES[id].nome}</b><small></small>`); d.dataset.id = id; return d; }));
function verComo(p) {
  for (const b of $("pessoas").children) b.setAttribute("aria-pressed", String(b.dataset.nome === p.nome));
  for (const d of $("liberados").children) { const pode = p.agentes.includes(d.dataset.id); d.classList.toggle("fora", !pode); d.querySelector("small").textContent = pode ? AGENTES[d.dataset.id].papel : T.naoAparece; }
  $("regras").innerHTML = p.regras.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("");
}
$("pessoas").append(...PESSOAS.map((p) => { const b = el("button", "", `<b>${p.nome}</b>${p.papel}`); b.type = "button"; b.dataset.nome = p.nome; b.addEventListener("click", () => { verComo(p); tocar("enviar"); }); return b; })); verComo(PESSOAS[1]);
/* ---- Fábrica de software ---- */
{
  $("encomenda").innerHTML = `<b>${T.voce}</b>${T.encomenda}`;
  const passos = FABRICA.map((f, i) => { const b = el("button", "", `<img src="${ASSETS}turma/${f.quem}.webp" alt="" loading="lazy" width="512" height="512"><b>${f.papel}</b><small>${f.faz}</small>`); b.type = "button"; b.addEventListener("click", () => { clearInterval(anda); mostrar(i); tocar("enviar"); }); return b; });
  // Todas as peças ficam na mesma célula da grade, então a altura não muda ao trocar de etapa.
  const pecas = FABRICA.map((f) => el("div", "", `<div><h3>${f.titulo}</h3><p>${f.texto}</p></div>${f.peca}`));
  $("linha").append(...passos); $("peca").append(...pecas);
  let anda, atualP = 0;
  function mostrar(n) { atualP = n; passos.forEach((b, i) => { b.setAttribute("aria-pressed", String(i === n)); b.classList.toggle("feita", i < n); }); pecas.forEach((d, i) => { d.classList.toggle("sai", i !== n); d.inert = i !== n; }); }
  mostrar(0);
  if (!calmo) new IntersectionObserver((v) => { clearInterval(anda); if (v.at(-1).isIntersecting && !$("linha").dataset.mexeu) anda = setInterval(() => mostrar((atualP + 1) % passos.length), 2600); }, { threshold: .4 }).observe($("linha"));
  $("linha").addEventListener("click", () => { $("linha").dataset.mexeu = "1"; });
  // O quadro é uma figura: o botão da coluna "com você" não clica.
  $("colunas").innerHTML = QUADRO.map((q) => `<div><p><img src="${ASSETS}turma/${q.quem}-rosto.webp" alt="" loading="lazy" width="160" height="160"><b>${q.papel}</b></p><div><b>${q.tarefa}</b><span>${q.onde}</span>${q.botao ? `<u>${q.botao}</u>` : `<i style="--feito:${q.feito}"></i>`}</div></div>`).join("");
}
/* ---- A gravação da fábrica: anda sozinha quando aparece, como uma animação ---- */
function animacao(v, barra) {
  const caps = [...barra.children], ini = caps.map((b) => Number(b.dataset.t));
  const marcar = () => { const n = ini.findLastIndex((s) => v.currentTime >= s - .05); caps.forEach((b, i) => b.setAttribute("aria-pressed", String(i === n))); };
  marcar(); v.addEventListener("timeupdate", marcar); v.addEventListener("seeked", marcar);
  let carregado, parado = calmo;
  // Baixa inteiro antes de tocar: assim dá para pular de etapa em qualquer servidor.
  const carregar = () => carregado ??= fetch(v.getAttribute("src")).then((r) => { if (!r.ok) throw r.status; return r.blob(); }).then((b) => new Promise((ok) => { const onde = v.currentTime; v.addEventListener("loadedmetadata", () => { v.currentTime = onde; ok(); }, { once: true }); v.src = URL.createObjectURL(b); v.load(); })).catch(() => {});
  // Se o navegador não deixar tocar com som, toca mudo.
  const tocarFilme = () => v.play().catch(() => { if (v.muted) return; v.muted = true; v.play().catch(() => {}); });
  caps.forEach((b, i) => b.addEventListener("click", async () => { await carregar(); v.currentTime = ini[i]; marcar(); if (!calmo) { parado = false; tocarFilme(); } }));
  v.addEventListener("click", async () => { await carregar(); parado = !v.paused; if (parado) v.pause(); else tocarFilme(); });
  let aparece; new IntersectionObserver(async (e) => { aparece = e.at(-1).isIntersecting; if (!aparece) return v.pause(); if (parado) return; await carregar(); if (aparece && !parado) tocarFilme(); }, { threshold: .3 }).observe(v);
  return (doComeco) => { if (doComeco) v.currentTime = 0; parado = false; tocarFilme(); };
}
animacao($("filme"), $("capitulos"));
// O caso do CRM tem um corte em pé para o celular, com a tela do tamanho que dá para ler.
{
  const v = $("caso");
  if (matchMedia("(max-width: 760px)").matches) Object.assign(v, { poster: `${v.dataset.cel}.webp`, src: `${v.dataset.cel}.mp4`, width: 880, height: 1100 });
  const rodar = animacao(v, $("caso-capitulos")), somBotao = $("caso-som"), ver = $("caso-ver");
  const pintar = () => { somBotao.innerHTML = `${v.muted ? ICONES.somNao : ICONES.somSim}<span>${v.muted ? T.somDoVideo : T.semSomDoVideo}</span>`; somBotao.setAttribute("aria-pressed", String(!v.muted)); ver.hidden = !(calmo && v.paused); };
  ver.innerHTML = ICONES.tocar; ver.setAttribute("aria-label", T.verVideo);
  for (const ev of ["volumechange", "play", "pause"]) v.addEventListener(ev, pintar);
  somBotao.addEventListener("click", () => { v.muted = !v.muted; if (!v.muted) rodar(true); pintar(); });
  ver.addEventListener("click", () => rodar(false));
  somBotao.hidden = false; pintar();
}
// Um vídeo com som por vez.
document.addEventListener("volumechange", (e) => { if (e.target.muted) return; for (const outro of document.querySelectorAll("video")) if (outro !== e.target) outro.muted = true; }, true);
/* ---- Comparar ---- */
function comparar(id) {
  const r = RIVAIS[id]; for (const b of $("rivais").children) b.setAttribute("aria-pressed", String(b.dataset.id === id));
  $("placar").innerHTML = `<div class="placar"><div class="nos cab">Revy Agents<img src="${ASSETS}turma/revy.webp" alt="" width="512" height="512"></div><div class="deles cab">${r.nome}</div>${r.linhas.map(([t, a, b]) => `<div class="nos"><small>${t}</small><span>${a}</span></div><div class="deles"><small>${t}</small><span>${b}</span></div>`).join("")}</div>
  <div class="escolha"><div><h3>${T.escolha("Revy Agents")}</h3><p>${r.nos}</p></div><div><h3>${T.escolhaO(r.nome)}</h3><p>${r.eles}</p></div></div>
  <p class="fontes">${T.conferido} ${r.fontes.map(([n, u]) => `<a href="${u}">${n}</a>`).join(", ")}.</p>`;
}
$("rivais").append(...Object.entries(RIVAIS).map(([id, r]) => { const b = el("button", "", r.nome); b.type = "button"; b.dataset.id = id; b.addEventListener("click", () => comparar(id)); return b; })); comparar("openbot");
/* ---- Baixar ---- */
if (/Windows/.test(navigator.userAgent)) { $("baixar-ja").textContent = T.baixarWindows; $("baixar-ja").href = document.querySelector("#baixar article .botao").href; }
else if (/Macintosh/.test(navigator.userAgent)) $("baixar-ja").textContent = T.baixarMac;
$("copiar").addEventListener("click", async () => { const b = $("copiar"); try { await navigator.clipboard.writeText($("comando").textContent); b.textContent = T.copiado; tocar("feito"); } catch { getSelection().selectAllChildren($("comando")); b.textContent = T.selecionado; } setTimeout(() => { b.textContent = T.copiar; }, 2400); });
$("turma").innerHTML = ["carreira", "vendas", "agenda", "prospeccao", "revy", "financas", "trabalho", "atendimento", "designer", "divulgacao"].map((a) => `<i${a === "revy" ? ' class="escuro"' : ""}><img src="${ASSETS}turma/${a}.webp" alt="" loading="lazy" width="512" height="512"></i>`).join("");
