const $ = (id) => document.getElementById(id);
const GUIAS = {
  "opencode-go": ["Crie a sua conta em <a href=\"https://opencode.ai\" data-externo>opencode.ai</a> e assine o OpenCode Go.", "Copie a sua chave de API.", "Cole aqui."],
  deepseek: ["Crie a sua conta em <a href=\"https://platform.deepseek.com\" data-externo>platform.deepseek.com</a> e ponha crédito.", "Crie uma chave de API e copie.", "Cole aqui."],
};
let aba = "opencode-go";

function mensagem(el, texto, tipo) {
  el.textContent = texto ?? "";
  el.className = `msg ${tipo ?? ""}`;
}

function mostrarAba(nova) {
  aba = nova;
  for (const b of document.querySelectorAll("[data-aba]")) b.setAttribute("aria-pressed", String(b.dataset.aba === nova));
  $("form-chave").hidden = nova === "claude";
  $("form-claude").hidden = nova !== "claude";
  if (GUIAS[nova]) {
    // Os textos são fixos, deste arquivo: não há dado de fora no innerHTML.
    $("guia-chave").innerHTML = GUIAS[nova].map((t) => `<li>${t}</li>`).join("");
    ligarLinks($("guia-chave"));
  }
}

function ligarLinks(raiz) {
  for (const a of raiz.querySelectorAll("a[data-externo]")) {
    a.addEventListener("click", (e) => { e.preventDefault(); window.revy.abrirLink(a.href); });
  }
}

for (const b of document.querySelectorAll("[data-aba]")) b.addEventListener("click", () => mostrarAba(b.dataset.aba));
ligarLinks(document);
mostrarAba(aba);

$("form-chave").addEventListener("submit", async (e) => {
  e.preventDefault();
  const chave = $("chave").value.trim();
  if (!chave) return mensagem($("msg-chave"), "Cole a chave primeiro.", "erro");
  $("botao-chave").disabled = true;
  mensagem($("msg-chave"), "Conectando…");
  const r = await window.revy.conectarChave(aba, chave);
  $("botao-chave").disabled = false;
  if (r.ok) { $("chave").value = ""; mensagem($("msg-chave"), "Conectado. A Revy reinicia sozinha em alguns segundos.", "ok"); }
  else mensagem($("msg-chave"), r.erro, "erro");
});

$("claude-comecar").addEventListener("click", async () => {
  $("claude-comecar").disabled = true;
  mensagem($("msg-claude"), "Abrindo o navegador…");
  const r = await window.revy.claudeComecar();
  $("claude-comecar").disabled = false;
  if (!r.ok) return mensagem($("msg-claude"), r.erro, "erro");
  mensagem($("msg-claude"), "Depois de autorizar, cole o código.");
  $("campo-codigo").hidden = $("acoes-codigo").hidden = false;
  $("codigo").focus();
});

$("form-claude").addEventListener("submit", async (e) => {
  e.preventDefault();
  const codigo = $("codigo").value.trim();
  if (!codigo) return;
  $("botao-codigo").disabled = true;
  const r = await window.revy.claudeCodigo(codigo);
  $("botao-codigo").disabled = false;
  $("codigo").value = "";
  if (r.ok) mensagem($("msg-claude"), "Claude conectado.", "ok");
  else mensagem($("msg-claude"), r.erro, "erro");
});

$("form-composio").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("botao-composio").disabled = true;
  mensagem($("msg-composio"), "Conferindo com a Composio…");
  const r = await window.revy.ligarComposio($("composio-url").value, $("composio-chave").value);
  $("botao-composio").disabled = false;
  if (r.ok) { $("composio-chave").value = ""; mensagem($("msg-composio"), r.aviso ?? "Composio ligada. Escolha os apps no painel, em Conexões.", "ok"); }
  else mensagem($("msg-composio"), r.erro, "erro");
});

$("abrir").addEventListener("click", () => window.revy.abrirPainel());

// Com Acesso completo, o caminho para preparar o Desenvolvedor (GitHub, navegador).
window.revy.devEstado().then((e) => { document.getElementById("bloco-dev").hidden = !e.acesso; }).catch(() => {});
document.getElementById("preparar-dev").addEventListener("click", () => window.revy.abrirDesenvolvedor());
