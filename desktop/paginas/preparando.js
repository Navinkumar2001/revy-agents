const itens = [...document.querySelectorAll("[data-passo]")];
const ordem = itens.map((li) => li.dataset.passo);
let voltar = false;

window.revy.aoProgresso((p) => {
  if (p.erro) {
    document.getElementById("titulo").textContent = "Algo parou no caminho";
    document.getElementById("sub").textContent = "Nada se perdeu. Dá para tentar de novo.";
    document.getElementById("erro").textContent = p.erro;
    document.getElementById("form").hidden = false;
    voltar = Boolean(p.voltar);
    document.getElementById("voltar").hidden = !voltar;
    return;
  }
  const i = ordem.indexOf(p.passo);
  if (i < 0) return;
  itens.forEach((li, j) => { li.className = j < i ? "feito" : j === i ? "agora" : ""; });
  document.getElementById("detalhe").textContent = p.texto ?? "";
});
document.getElementById("form").addEventListener("submit", (e) => {
  e.preventDefault();
  if (voltar) window.revy.escolherModo("local");
  else window.revy.tentarDeNovo();
});
document.getElementById("voltar").addEventListener("click", () => window.revy.escolherModo("local"));
