const form = document.getElementById("form");
const campo = document.getElementById("endereco");
const erro = document.getElementById("erro");

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  erro.textContent = "";
  const resposta = await window.revy.salvarEndereco(campo.value);
  if (!resposta.ok) RevyTextos.escrever(erro, resposta.erro);
});
