// Busca por palavra (spec do agente da empresa, seção 4): a pasta do brain, o texto dos arquivos de
// projeto (PDF, docx, xlsx, pptx, csv) e o histórico de conversas. É `tsvector` em português no Postgres,
// o mesmo critério do índice de `mensagens`. O índice da pasta é refeito pelo timer quando o HEAD do git muda.
import { spawnSync } from "node:child_process";
import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { lerDocumento } from "../arquivos/documentos.mjs";
import { PERFIL_REFLEXAO, lerPessoas } from "../pessoas/pessoa.mjs";
import { PASTAS_INTERNAS } from "../comum/caminhos.mjs";
import { podeVer } from "./projetos.mjs";
import { doAgenteNoPedido, restritoNoPedido } from "./projetos-do-agente.mjs";
import { antesDaPerda } from "./projeto-perdido.mjs";
import { RESPOSTA_COM_WHATSAPP } from "../conexoes/whatsapp-pessoal/rastro.mjs";
import { semAcento as normalizar } from "../comum/util.mjs";
import { fuso } from "../comum/fuso.mjs";

export const MAX_RESULTADOS = 10;
const CANDIDATOS = 100;
const MAX_TRECHO = 240;
const PASTAS = ["Spaces", "Projects", "Resources", "Skills", "Archives"];
const ARQUIVO_DE_RAIZ = /^[A-Z][A-Z_]*\.md$/;
const EXTENSOES = new Set(["md", "txt", "csv", "pdf", "docx", "xlsx", "pptx"]);
const COM_LINHA = new Set(["md", "txt", "csv"]);
export const SEM_BANCO = "Não consegui buscar agora: o banco está fora do ar. Avise o dono.";

const extensao = (n) => n.split(".").pop().toLowerCase();

// Os arquivos que a busca alcança: os mesmos lugares que o `ler`. Pasta oculta e link ficam de fora;
// `_indice.md` também (é navegação e traz linhas de projeto alheio).
export function arquivosIndexaveis(raiz) {
  const achados = [];
  const andar = (rel) => {
    let itens;
    try { itens = readdirSync(join(raiz, rel), { withFileTypes: true }); } catch { return; }
    for (const d of itens) {
      if (d.name.startsWith(".")) continue;
      const caminho = `${rel}/${d.name}`;
      if (d.isDirectory()) andar(caminho);
      else if (d.isFile() && d.name !== "_indice.md" && EXTENSOES.has(extensao(d.name))) achados.push(caminho);
    }
  };
  for (const n of readdirSync(raiz, { withFileTypes: true })) {
    if (PASTAS_INTERNAS.includes(n.name)) continue;
    else if (n.isFile() && ARQUIVO_DE_RAIZ.test(n.name)) achados.push(n.name);
    else if (n.isDirectory() && PASTAS.includes(n.name)) andar(n.name);
  }
  return achados.sort();
}

export function cabecaDoGit(raiz) {
  const r = spawnSync("git", ["rev-parse", "HEAD"], { cwd: raiz, encoding: "utf8", timeout: 10_000 });
  return r.status === 0 ? r.stdout.trim() : null;
}

// Põe o índice em dia. Se o HEAD é o mesmo já indexado, não faz nada. Senão varre a pasta e extrai o texto
// só dos arquivos cujo tamanho ou data mudou; o que sumiu sai do índice. Um arquivo que não abre (PDF
// escaneado, protegido) fica de fora e não para a rodada.
export async function atualizarIndice({ raiz, banco, cabeca = cabecaDoGit(raiz) }) {
  const estado = (await banco.consultar("select valor from busca_estado where chave = 'cabeca'")).rows[0]?.valor;
  if (cabeca && estado === cabeca) return { pulado: true, indexados: 0, removidos: 0 };
  const conhecidos = new Map((await banco.consultar("select caminho, assinatura from busca_arquivos")).rows.map((r) => [r.caminho, r.assinatura]));
  const agora = arquivosIndexaveis(raiz);
  let indexados = 0;
  for (const caminho of agora) {
    const st = statSync(join(raiz, caminho));
    const assinatura = `${st.size}:${Math.floor(st.mtimeMs)}`;
    if (conhecidos.get(caminho) === assinatura) continue;
    let texto;
    try { texto = await lerDocumento({ raiz, pessoa: PERFIL_REFLEXAO, caminho }); } catch { texto = null; }
    if (!texto?.trim()) {
      await banco.consultar("delete from busca_arquivos where caminho = $1", [caminho]);
      continue;
    }
    await banco.consultar(
      "insert into busca_arquivos (caminho, assinatura, texto) values ($1, $2, $3) on conflict (caminho) do update set assinatura = $2, texto = $3, indexado = now()",
      [caminho, assinatura, texto.replaceAll("\u0000", "")],
    );
    indexados++;
  }
  const presentes = new Set(agora);
  const sumidos = [...conhecidos.keys()].filter((c) => !presentes.has(c));
  if (sumidos.length) await banco.consultar("delete from busca_arquivos where caminho = any($1::text[])", [sumidos]);
  // Sem git (raiz de teste) o HEAD é vazio: o índice fica marcado como feito e a próxima rodada varre de novo.
  await banco.consultar("insert into busca_estado (chave, valor) values ('cabeca', $1) on conflict (chave) do update set valor = $1", [cabeca ?? ""]);
  return { pulado: false, indexados, removidos: sumidos.length };
}

// A primeira linha que tem alguma das palavras (por prefixo, já que o português flexiona); sem achar, a primeira.
function trechoDe(texto, consulta) {
  const termos = normalizar(consulta).split(/[^a-z0-9]+/).filter((t) => t.length >= 2).map((t) => t.slice(0, Math.max(4, t.length - 2)));
  const linhas = texto.split("\n");
  let i = linhas.findIndex((l) => { const n = normalizar(l); return termos.some((t) => n.includes(t)); });
  if (i < 0) i = linhas.findIndex((l) => l.trim());
  if (i < 0) return { linha: 1, trecho: "" };
  const limpa = linhas[i].replace(/\s+/g, " ").trim();
  return { linha: i + 1, trecho: limpa.length > MAX_TRECHO ? `${limpa.slice(0, MAX_TRECHO)}…` : limpa };
}

// E entre as palavras; se nada tem todas, o OU.
const CONSULTA_E = "plainto_tsquery('portuguese', $1)";
const CONSULTA_OU = "replace(plainto_tsquery('portuguese', $1)::text, ' & ', ' | ')::tsquery";

async function nosArquivos({ raiz, pessoa, banco, texto }) {
  for (const consulta of [CONSULTA_E, CONSULTA_OU]) {
    // De cem em cem até encher o teto: o que a pessoa ou o agente não vê, na frente, não esconde o que ele vê.
    const vistos = [];
    for (let pulo = 0, cheia = true; cheia && vistos.length < MAX_RESULTADOS; pulo += CANDIDATOS) {
      const { rows } = await banco.consultar(
        `select caminho, texto from busca_arquivos where to_tsvector('portuguese', texto) @@ ${consulta}
         order by ts_rank(to_tsvector('portuguese', texto), ${consulta}) desc, caminho limit ${CANDIDATOS} offset ${pulo}`,
        [texto],
      );
      vistos.push(...rows.filter((r) => podeVer(raiz, pessoa, r.caminho)));
      cheia = rows.length === CANDIDATOS;
    }
    if (vistos.length) {
      return vistos.slice(0, MAX_RESULTADOS).map((r) => {
        const { linha, trecho } = trechoDe(r.texto, texto);
        // Linha só onde ela existe no arquivo de verdade; num PDF o texto é extraído e a linha não diria nada.
        return `${r.caminho}${COM_LINHA.has(extensao(r.caminho)) ? ` (linha ${linha})` : ""}: ${trecho}`;
      });
    }
  }
  return [];
}

const ehDono = (raiz, pessoa) => lerPessoas(raiz)[pessoa]?.dono === true;
const dia = (d) => new Intl.DateTimeFormat("en-CA", { timeZone: fuso() }).format(d);

async function nasConversas({ raiz, pessoa, banco, texto }) {
  const dono = ehDono(raiz, pessoa);
  // Agente que não vê todos os projetos acha só conversa dele, e de projeto que vê: a de outro agente contaria o resto.
  const pares = restritoNoPedido(raiz) ? (await banco.consultar("select distinct agente, projeto from conversas")).rows.filter((c) => doAgenteNoPedido(raiz, c)) : null;
  if (pares && !pares.length) return [];
  // E começada depois de ele perder um projeto: a de antes pode ter o que ele leu. Os pares são todos do mesmo agente.
  let corte;
  try { corte = pares ? antesDaPerda(raiz, pares[0].agente) : { perdeu: 0, cortadas: [] }; } catch { return []; }
  for (const consulta of [CONSULTA_E, CONSULTA_OU]) {
    const { rows } = await banco.consultar(
      `select m.texto, c.titulo, c.pessoa, c.atualizada from mensagens m join conversas c on c.id = m.conversa
       where to_tsvector('portuguese', m.texto) @@ ${consulta} and not c.oculta and ($2::boolean or c.pessoa = $3) and not ${RESPOSTA_COM_WHATSAPP}
         and ($4::jsonb is null or $4::jsonb @> jsonb_build_array(jsonb_build_object('agente', c.agente, 'projeto', c.projeto)))
         and c.criada > to_timestamp($5::float8 / 1000) and not c.id::text = any($6::text[])
       order by ts_rank(to_tsvector('portuguese', m.texto), ${consulta}) desc, c.atualizada desc limit ${MAX_RESULTADOS}`,
      [texto, dono, pessoa, pares && JSON.stringify(pares), corte.perdeu, corte.cortadas],
    );
    if (rows.length) {
      return rows.map((r) => `conversa "${r.titulo || "sem título"}" (${dia(r.atualizada)}${dono ? `, ${r.pessoa}` : ""}): ${trechoDe(r.texto, texto).trecho}`);
    }
  }
  return [];
}

// `onde`: "empresa" (pasta e arquivos), "conversas", ou vazio para os dois. Banco fora vira frase, não erro.
export async function buscar({ raiz, pessoa, abrirBanco, texto, onde }) {
  const termo = String(texto ?? "").trim();
  if (!termo) throw new Error("texto: diga o que buscar");
  if (onde !== undefined && onde !== null && onde !== "" && !["empresa", "conversas"].includes(onde)) throw new Error('onde: use "empresa" ou "conversas" (ou deixe vazio para os dois)');
  let arquivos = [], conversas = [];
  try {
    const banco = await abrirBanco();
    if (onde !== "conversas") {
      // Índice nunca feito: o timer ainda não rodou, e "não achei" seria mentira.
      const feito = (await banco.consultar("select 1 from busca_estado where chave = 'cabeca'")).rowCount > 0;
      if (!feito) await atualizarIndice({ raiz, banco });
      arquivos = await nosArquivos({ raiz, pessoa, banco, texto: termo });
    }
    if (onde !== "empresa") conversas = await nasConversas({ raiz, pessoa, banco, texto: termo });
  } catch (e) {
    if (e?.status === 503) return SEM_BANCO;
    throw e;
  }
  // Intercala (arquivos primeiro) até o teto, para uma fonte não esconder a outra.
  const todos = [];
  for (let i = 0; todos.length < MAX_RESULTADOS && (i < arquivos.length || i < conversas.length); i++) {
    if (arquivos[i]) todos.push(arquivos[i]);
    if (conversas[i] && todos.length < MAX_RESULTADOS) todos.push(conversas[i]);
  }
  if (!todos.length) return `Não achei "${termo}". Sem resultado, não há fonte para citar.`;
  return todos.map((l) => `- ${l}`).join("\n");
}
