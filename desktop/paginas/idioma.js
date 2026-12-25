// A escolha de idioma das telas da primeira abertura (modo.html, primeira.html, local.html). A tela troca na hora, sem perder o que
// já foi digitado, e o processo principal guarda (main.mjs, revy:trocar-idioma). O endereço troca junto, para Recarregar não desfazer.
for (const opcao of document.querySelectorAll('input[name="idioma"]')) {
  opcao.checked = opcao.value === RevyTextos.atual();
  opcao.addEventListener("change", () => {
    RevyTextos.usar(opcao.value);
    RevyTextos.traduzirPagina(document);
    history.replaceState(null, "", `?idioma=${opcao.value}`);
    window.revy.trocarIdioma(opcao.value);
  });
}
