const $ = (id) => document.getElementById(id);
const msg = (id, texto, tipo = "") => { const m = $(id); m.textContent = RevyTextos.traduzir(texto); m.className = `msg ${tipo}`.trim(); };

async function pintar() {
  const e = await window.revy.devEstado();
  $("sem-acesso").hidden = e.acesso;
  $("estado-github").textContent = RevyTextos.traduzir(e.github.logado ? `pronto${e.github.conta ? ` · ${e.github.conta}` : ""}` : "falta");
  $("entrar-github").textContent = RevyTextos.traduzir(e.github.logado ? "Entrar com outra conta" : "Entrar no GitHub");
  $("estado-navegador").textContent = RevyTextos.traduzir(e.navegador ? "pronto" : "falta");
  $("baixar-navegador").hidden = e.navegador;
  if (e.navegador) msg("msg-navegador", "Pronto. O QA usa este navegador.", "ok");
  $("estado-node").textContent = RevyTextos.traduzir("pronto");
  $("texto-node").textContent = RevyTextos.traduzir(`O Revy Agents já traz Node ${e.node.versao}, npm ${e.node.npm} e git ${e.node.git} para rodar os testes dos seus projetos.`);
}

$("entrar-github").addEventListener("click", async () => {
  $("entrar-github").disabled = true;
  msg("msg-github", "Preparando (na primeira vez o Revy Agents baixa o GitHub CLI, uns 15 MB)…");
  const r = await window.revy.devGithub();
  $("entrar-github").disabled = false;
  $("caixa-codigo").hidden = true;
  if (r.ok) msg("msg-github", "Pronto. O Desenvolvedor já clona, envia e abre PR com a sua conta.", "ok");
  else msg("msg-github", r.erro, "erro");
  pintar();
});
window.revy.aoCodigoDoGithub((codigo) => {
  $("codigo").textContent = codigo;
  $("caixa-codigo").hidden = false;
  msg("msg-github", "Cole o código na página do GitHub e autorize. Esta tela segue sozinha quando você terminar.");
});
$("copiar").addEventListener("click", () => navigator.clipboard.writeText($("codigo").textContent));
$("abrir-github").addEventListener("click", () => window.revy.abrirLink("https://github.com/login/device"));

$("baixar-navegador").addEventListener("click", async () => {
  $("baixar-navegador").disabled = true;
  msg("msg-navegador", "Baixando…");
  const r = await window.revy.devNavegador();
  $("baixar-navegador").disabled = false;
  if (!r.ok) msg("msg-navegador", r.erro, "erro");
  pintar();
});
window.revy.aoAndamentoDoNavegador((linha) => msg("msg-navegador", linha));

for (const a of document.querySelectorAll("a[data-externo]")) a.addEventListener("click", (e) => { e.preventDefault(); window.revy.abrirLink(a.href); });
$("abrir").addEventListener("click", () => window.revy.abrirPainel());
pintar();
