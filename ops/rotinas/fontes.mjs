// Lê a fonte de uma rotina por evento e devolve itens { id, titulo, url, resumo, github? }. Dado de terceiro (título,
// assunto, corpo) só é carregado como texto, nunca interpretado. Falha de leitura lança: quem chama conta a falha.
import { criarLeituras } from "../conexoes/composio-mcp.mjs";
import { lerResposta } from "../conexoes/fontes-coleta.mjs";
import { chamarComposio as chamarComposioPadrao } from "../conexoes/composio.mjs";
import { contasPermitidas as contasPermitidasPadrao } from "../conexoes/composio-donas.mjs";

const MAX_TITULO = 200, MAX_ID = 200, MAX_VALOR = 300;
const corta = (v, n) => String(v).replace(/[\r\n]+/g, " ").trim().slice(0, n);
const primitivo = (v) => (typeof v === "string" || typeof v === "number" || typeof v === "boolean") ? v : null;

function doGitHub(b) {
  const slug = b?.repository?.nameWithOwner, numero = b?.number;
  if (typeof slug !== "string" || !slug || !Number.isInteger(numero)) return null;
  const autor = typeof b.author?.login === "string" ? b.author.login : "";
  return { id: `${slug}#${numero}`, titulo: corta(b.title ?? "", MAX_TITULO), url: typeof b.url === "string" ? b.url : null, resumo: { autor }, github: { slug, numero, autor } };
}

// Caminho "a.b.c" dentro de um objeto; "" é o próprio objeto.
const caminho = (obj, via) => via === "" ? obj : via.split(".").reduce((o, k) => (o !== null && typeof o === "object" ? o[k] : undefined), obj);

async function doComposio({ raiz, pessoa, gatilho: g, chamarComposio, contasPermitidas }) {
  const contas = await contasPermitidas(raiz, pessoa, g.toolkit);
  const quer = String(g.conta).toLowerCase();
  const conta = contas.find((c) => c.id === g.conta || String(c.apelido ?? "").toLowerCase() === quer);
  if (!conta) throw new Error("a conta da fonte não está liberada para esta pessoa");
  const chamar = chamarComposio({ raiz });
  if (!chamar) throw new Error("Composio não está em modo leitura");
  const { executar } = criarLeituras({ tools: [g.tool], chamar, conta: conta.id });
  const { d } = lerResposta(await executar(g.tool, g.args), `a fonte ${g.toolkit}`);
  const lista = caminho(d, g.lista);
  if (!Array.isArray(lista)) throw new Error("a resposta da fonte não trouxe a lista");
  const itens = [];
  for (const bruto of lista) {
    const idBruto = primitivo(caminho(bruto, g.campoId));
    if (idBruto === null || idBruto === "") continue;
    const resumo = {};
    for (const via of g.resumo) {
      const v = primitivo(caminho(bruto, via));
      if (v !== null) resumo[via] = corta(v, MAX_VALOR);
    }
    const primeiro = g.resumo.length ? resumo[g.resumo[0]] : "";
    itens.push({ id: corta(idBruto, MAX_ID), titulo: primeiro ? corta(primeiro, MAX_TITULO) : "", url: null, resumo });
  }
  return itens;
}

export async function lerFonte({ raiz, pessoa, gatilho, github, chamarComposio = chamarComposioPadrao, contasPermitidas = contasPermitidasPadrao }) {
  if (gatilho?.tipo === "github") return (await github.buscar(gatilho.alvo, gatilho.consulta)).map(doGitHub).filter(Boolean);
  if (gatilho?.tipo === "composio") return doComposio({ raiz, pessoa, gatilho, chamarComposio, contasPermitidas });
  throw new Error("tipo de fonte desconhecido");
}
