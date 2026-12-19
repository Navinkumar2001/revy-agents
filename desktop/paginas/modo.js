for (const botao of document.querySelectorAll("[data-modo]")) {
  botao.addEventListener("click", () => window.revy.escolherModo(botao.dataset.modo));
}
