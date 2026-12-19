// Repos só leitura (config/cliente.json, `repos.soLeitura`): repos de terceiros que o dono lê no chat sem nunca empurrar.
// Push desligado no clone (pushurl inválido), sem gh, sem API do GitHub, remoto intocável, fetch feito pelo servidor antes de
// cada mensagem e escrita só pelo fluxo liberado do ciclo. Lista vazia (o padrão): nenhum repo tem esse tratamento.
// Sem dependências: o hook (trava-hook.mjs) carrega este arquivo num processo à parte, a cada comando.

// Mesmo formato do `repoValido` da esteira: dono do GitHub, barra, nome sem começar com "-" e sem "..".
const SLUG = /^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?\/[A-Za-z0-9._][A-Za-z0-9._-]*$/;
export const slugValido = (s) => typeof s === "string" && SLUG.test(s) && !s.includes("..") && s.split("/")[1] !== ".";

const escapar = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const baixo = (s) => String(s ?? "").trim().toLowerCase();

// Só os slugs válidos da lista, sem repetir (sem diferenciar maiúscula).
export function listaSoLeitura(lista) {
  const vistos = new Set();
  return (Array.isArray(lista) ? lista : []).filter((s) => slugValido(s) && !vistos.has(baixo(s)) && vistos.add(baixo(s)));
}

// A pasta local de um repo só leitura em ~/repos é o nome dele (a regra de sempre da conversa comum).
export const nomeDaPasta = (slug) => String(slug).split("/")[1];

// O slug da lista que é `slug` (a grafia da lista), ou null.
export const slugSoLeitura = (slug, lista) => listaSoLeitura(lista).find((s) => baixo(s) === baixo(slug)) ?? null;

// O slug da lista cuja pasta é um trecho de `caminho` (clone ou worktree em .worktrees/<nome>/<id>), ou null.
export function pastaSoLeitura(caminho, lista) {
  const partes = String(caminho ?? "").split(/[\\/]+/).map(baixo);
  return listaSoLeitura(lista).find((s) => partes.includes(baixo(nomeDaPasta(s)))) ?? null;
}

// O slug da lista que o remoto cita (`dono/nome` ou `dono:nome`, em qualquer lugar da URL), ou null.
export function remotoSoLeitura(remoto, lista) {
  const url = String(remoto ?? "");
  return listaSoLeitura(lista).find((s) => { const [d, n] = s.split("/"); return new RegExp(`${escapar(d)}[/:]${escapar(n)}`, "i").test(url); }) ?? null;
}

// O texto cita o nome de algum repo só leitura (conservador: qualquer trecho, sem fronteira).
export const citaSoLeitura = (texto, lista) => listaSoLeitura(lista).some((s) => baixo(texto).includes(baixo(nomeDaPasta(s))));

// A URL https do repo só leitura: o único destino de push do fluxo liberado e o único remoto aceito no fetch do servidor.
export const urlSoLeitura = (slug) => `https://github.com/${slug}.git`;
export const urlEhDe = (url, slug) => slugValido(slug) && new RegExp(`^https://github\\.com/${escapar(slug)}(?:\\.git)?/?$`, "i").test(String(url ?? ""));

// Argumento do hook: o servidor monta `--so-leitura a/b,c/d` no comando que vai no --settings, e o modelo não grava o
// --settings. Slug válido não tem aspa, espaço, `$` nem crase, então vai entre aspas duplas sem escape.
export const argumentoDoHook = (lista) => { const l = listaSoLeitura(lista); return l.length ? ` --so-leitura "${l.join(",")}"` : ""; };
export function lerArgumentoDoHook(argv) {
  const i = argv.indexOf("--so-leitura");
  return i < 0 ? [] : listaSoLeitura(String(argv[i + 1] ?? "").split(","));
}
