const $ = (id) => document.getElementById(id);
const campos = ["nome", "email", "senha", "confirmacao", "pasta"];

window.revy.pastaPadrao().then((p) => { if (!$("pasta").value) $("pasta").value = p; });
$("escolher").addEventListener("click", async () => {
  const p = await window.revy.escolherPasta();
  if (p) $("pasta").value = p;
});
$("voltar").addEventListener("click", () => window.revy.voltar());

$("form").addEventListener("submit", async (e) => {
  e.preventDefault();
  for (const el of document.querySelectorAll("[data-erro]")) el.textContent = "";
  const dados = Object.fromEntries(campos.map((c) => [c, $(c).value]));
  dados.acessoCompleto = document.querySelector('input[name="acesso"]:checked')?.value === "completo";
  $("criar").disabled = true;
  const r = await window.revy.comecarLocal(dados);
  $("criar").disabled = false;
  if (r?.erros) {
    for (const [campo, frase] of Object.entries(r.erros)) document.querySelector(`[data-erro="${campo}"]`).textContent = RevyTextos.traduzir(frase);
    const primeiro = campos.find((c) => r.erros[c]);
    if (primeiro) $(primeiro === "pasta" ? "escolher" : primeiro).focus();
  }
});
