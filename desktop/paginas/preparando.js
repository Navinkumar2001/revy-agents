// A tela "preparando": a barra (a conta fica em progresso.js), os passos e o erro. O app manda os avisos por
// window.revy.aoProgresso: { passo, texto, fracao?, teto? }, { passo: "pronto" } ou { erro, voltar }.
const { criarProgresso, suavizar, porcento, textoDaFalta } = window.RevyProgresso;
const relogio = () => performance.now() / 1000;
const conta = criarProgresso({ inicio: relogio() });
const $ = (id) => document.getElementById(id);
const itens = [...document.querySelectorAll("[data-passo]")];
const nomeDe = (id) => itens.find((li) => li.dataset.passo === id)?.querySelector(".nome").textContent ?? "";
const parado = matchMedia("(prefers-reduced-motion: reduce)");
const barra = $("barra");

let mostrado = 0, quadro = relogio(), anunciado = null, pctMostrado = -1, faltaEm = -Infinity, erroMostrado = false, acabou = false;

function mostrarErro(foto) {
  erroMostrado = true;
  $("tela").dataset.estado = "erro";
  $("titulo").textContent = RevyTextos.traduzir("Algo parou no caminho");
  $("sub").textContent = RevyTextos.traduzir("Nada se perdeu. Dá para tentar de novo.");
  $("erro").textContent = RevyTextos.traduzir(foto.erro);
  $("resta").textContent = "";
  $("form").hidden = false;
  $("voltar").hidden = !foto.voltar;
}

function pintar() {
  const t = relogio();
  const foto = conta.andar(t);
  const dt = t - quadro;
  quadro = t;
  mostrado = parado.matches ? Math.max(mostrado, foto.valor) : suavizar(mostrado, foto.valor, dt, { tau: foto.fim ? 0.1 : 0.18 });

  barra.style.setProperty("--v", mostrado.toFixed(4));
  const pct = porcento(mostrado, foto.fim);
  if (pct !== pctMostrado) {
    pctMostrado = pct;
    $("numero").textContent = String(pct);
    barra.setAttribute("aria-valuenow", String(pct));
    barra.setAttribute("aria-valuetext", `${pct}%${foto.atual ? `, ${nomeDe(foto.atual)}` : ""}`);
  }

  for (const li of itens) {
    const p = foto.passos.find((x) => x.id === li.dataset.passo);
    if (!p) continue;
    if (li.className !== p.estado) li.className = p.estado;
    if (p.estado === "agora" || p.estado === "erro") li.setAttribute("aria-current", "step");
    else li.removeAttribute("aria-current");
    const detalhe = p.estado === "agora" || p.estado === "erro" ? RevyTextos.traduzir(p.texto) : "";
    const caixa = li.querySelector(".detalhe");
    if (caixa.textContent !== detalhe) caixa.textContent = detalhe;
  }

  // O leitor de tela ouve a troca de passo, não cada número.
  const anuncio = foto.fim ? RevyTextos.traduzir("Pronto. Abrindo o painel.") : nomeDe(foto.atual);
  if (anuncio !== anunciado && !foto.erro) {
    anunciado = anuncio;
    $("anuncio").textContent = anuncio;
  }

  // Quanto falta muda no máximo a cada 3 s, para não ficar pulando.
  if (t - faltaEm >= 3 || foto.faltaS === null) {
    const texto = RevyTextos.traduzir(textoDaFalta(foto.faltaS));
    if ($("resta").textContent !== texto) { $("resta").textContent = texto; faltaEm = t; }
  }

  if (foto.erro && !erroMostrado) mostrarErro(foto);
  if (foto.fim && !acabou) {
    acabou = true;
    $("tela").dataset.estado = "pronto";
    $("titulo").textContent = RevyTextos.traduzir("Pronto");
    $("sub").textContent = RevyTextos.traduzir("Abrindo o painel.");
  }
  return !foto.erro && !(foto.fim && mostrado >= 1); // false: nada mais muda
}

// Com movimento reduzido a barra não desliza: muda quando chega novidade e uma vez por segundo.
function seguir() {
  if (pintar() && !parado.matches) requestAnimationFrame(seguir);
}
seguir();
setInterval(() => { if (parado.matches) pintar(); }, 1000);
parado.addEventListener("change", () => { if (!parado.matches) requestAnimationFrame(seguir); });

window.revy.aoProgresso((p) => {
  conta.receber(p, relogio());
  pintar();
});
$("form").addEventListener("submit", (e) => {
  e.preventDefault();
  if (!$("voltar").hidden) window.revy.escolherModo("local");
  else window.revy.tentarDeNovo();
});
$("voltar").addEventListener("click", () => window.revy.escolherModo("local"));
