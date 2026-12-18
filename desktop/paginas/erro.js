window.revy.endereco().then((endereco) => {
  document.getElementById("onde").textContent = endereco;
});
document.getElementById("form").addEventListener("submit", (e) => {
  e.preventDefault();
  window.revy.tentarDeNovo();
});
// Volta sozinho quando a conexão voltar.
window.addEventListener("online", () => window.revy.tentarDeNovo());
