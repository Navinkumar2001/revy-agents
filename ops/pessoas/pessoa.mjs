// Área privada de cada pessoa: privado/<pessoa>/ é o workspace do perfil dela no
// gateway. O sandbox prende o perfil a essa pasta, então nenhum outro lê o que
// está ali.
//
// O gateway carrega AGENTS.md e companhia da raiz do workspace do perfil. Por
// isso cada área privada tem uma CÓPIA desses arquivos, refeita por sincronizar.
// A cópia não é versionada (.gitignore) e não é editável de verdade: o que o
// agente mudar nela é desfeito na rodada seguinte.
//
// Cadastrar uma pessoa de ponta a ponta (cadastrar) emite o token dela no
// timesheet, confere de quem é, grava no .env e no registro e monta a área
// privada. remover desfaz tudo isso, menos a pasta: é o histórico dela.
//
//   node ops/pessoas/pessoa.mjs adicionar <pessoa> [--numero +55...]   registro e área privada, sem timesheet
//   node ops/pessoas/pessoa.mjs adicionar <pessoa> --numero +55... --usuario <email> [--perguntar]
//   node ops/pessoas/pessoa.mjs ligar <pessoa> --usuario <email>        timesheet para quem já está no registro
//   node ops/pessoas/pessoa.mjs remover <pessoa>
//   node ops/pessoas/pessoa.mjs sincronizar
//   (todos aceitam --raiz <dir>)
//
// adicionar com --numero e --usuario e remover de quem tem timesheet falam com o timesheet. Lêem
// TS_API_URL e TS_MCP_URL do ambiente ou do .env da raiz; TS_ADMIN_EMAIL e
// TS_ADMIN_SENHA só do ambiente, nunca do .env nem de argumento.
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { PERFIL_REFLEXAO, variavelDoToken } from "./pessoa-base.mjs";
import { lerCrons } from "../aprovacao/crons.mjs";
import { clienteTimesheet } from "./timesheet.mjs";
import { arquivoPessoas } from "../comum/caminhos.mjs";

// Perfil de sistema da reflexão noturna e da promoção mensal (ops/empresa/aprendizado.mjs): não é pessoa,
// não tem WhatsApp nem navegador, e vê a pasta da empresa como um dono. O nome fica reservado.
export { PERFIL_REFLEXAO };
export const COPIAS = ["AGENTS.md", "RULES.md", "SOUL.md", "IDENTITY.md", "USER.md", "WORKSPACE.md", "TOOLS.md", "SKILLS.md", "HEARTBEAT.md"];

const MEMORIA_INICIAL = `# MEMORY.md

O que esta pessoa me pediu para lembrar. Só este perfil lê. Um fato por linha, com data: \`- AAAA-MM-DD: fato\`.

`;

// O gateway não tem credencial de MCP por agente: há uma entrada de MCP por
// pessoa, e o nome da tool leva o nome da entrada (brain_ana__ler). Os textos da
// empresa dizem brain__ler; aqui eles ganham o prefixo de quem vai ler.
// O timesheet segue a mesma regra (timesheet_ana__...).
export function paraPerfil(texto, pessoa) {
  return texto.replaceAll("brain__", `brain_${pessoa}__`).replaceAll("timesheet__", `timesheet_${pessoa}__`)
    .replaceAll("mcp:brain:", `mcp:brain_${pessoa}:`).replaceAll("mcp:timesheet:", `mcp:timesheet_${pessoa}:`);
}

// Quem existe: config/pessoas.json, slug -> { numero?, timesheet?: { usuario, id, tokenId } }.
const FRASE_LIGADAS = /Em [^.]*? estão ligadas\./;
const FRASE_COM_TIMESHEET = "Estão ligadas `brain`, `area-privada` e `timesheet` (tools `timesheet__*`).";

export function lerPessoas(raiz) {
  const arquivo = arquivoPessoas(raiz);
  return validarPermissoes(existsSync(arquivo) ? JSON.parse(readFileSync(arquivo, "utf8")) : {});
}

// Permissões por pessoa (Projects/2026-10-19-spec-agente-da-empresa.md, seção 6). Além do papel
// (dono ou colaborador), cada perfil pode ter:
//   desenvolvedor: true      marca à parte do papel; aprova script de nível 3 (fase 7)
//   liberado: [{ tool, modo, ate? }]
//                            exceção por tool de integração: modo leitura ou escrita, validade
//                            opcional (AAAA-MM-DD, vale até o fim do dia). Quem aplica é ops/aprovacao/permissoes.mjs.
// A pasta da empresa, o timesheet e o navegador não entram por exceção: são da própria pessoa ou do dono.
const TOOL_DE_INTEGRACAO = /^[a-z0-9][a-z0-9_-]*__[A-Za-z0-9_-]+$/;
const NAO_LIBERAVEL = /^(brain|timesheet)(_[a-z0-9-]+)?__|^playwright(_[a-z0-9-]+)?__/i;
const DATA = /^(\d{4})-(\d{2})-(\d{2})$/;

function dataValida(texto) {
  const m = DATA.exec(texto);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}

export function validarPermissoes(pessoas) {
  for (const [pessoa, perfil] of Object.entries(pessoas ?? {})) {
    if (!perfil || typeof perfil !== "object") continue; // o resto do perfil é conferido em ops/agente/config.mjs
    if (perfil.desenvolvedor !== undefined && typeof perfil.desenvolvedor !== "boolean") throw new Error(`${pessoa}: desenvolvedor deve ser booleano`);
    if (perfil.liberado === undefined) continue;
    if (!Array.isArray(perfil.liberado)) throw new Error(`${pessoa}: liberado deve ser uma lista`);
    const vistas = new Set();
    for (const l of perfil.liberado) {
      if (!l || typeof l !== "object" || Array.isArray(l) || Object.keys(l).some((k) => !["tool", "modo", "ate"].includes(k)) || typeof l.tool !== "string") throw new Error(`${pessoa}: exceção inválida (use { tool, modo, ate? })`);
      if (!TOOL_DE_INTEGRACAO.test(l.tool)) throw new Error(`${pessoa}: tool inválida: ${l.tool} (use servidor__TOOL)`);
      if (NAO_LIBERAVEL.test(l.tool)) throw new Error(`${pessoa}: ${l.tool} não se libera por exceção`);
      if (!["leitura", "escrita"].includes(l.modo)) throw new Error(`${pessoa}: modo de ${l.tool} deve ser leitura ou escrita`);
      if (l.ate !== undefined && (typeof l.ate !== "string" || !dataValida(l.ate))) throw new Error(`${pessoa}: validade de ${l.tool} deve ser uma data AAAA-MM-DD`);
      const chave = l.tool.toLowerCase();
      if (vistas.has(chave)) throw new Error(`${pessoa}: tool repetida: ${l.tool}`);
      vistas.add(chave);
    }
  }
  return pessoas;
}

// Papel, marca e exceções de uma vez (tela Pessoas do painel). Número e timesheet ficam.
// Sem marca e sem exceção, as chaves saem do arquivo. Não deixa o registro sem dono: o painel e as
// integrações dependem de um.
export function definirPermissoes(raiz, pessoa, { papel, desenvolvedor = false, liberado = [] } = {}) {
  if (!["dono", "colaborador"].includes(papel)) throw new Error("papel inválido: use dono ou colaborador");
  const pessoas = lerPessoas(raiz);
  if (!Object.hasOwn(pessoas, pessoa)) throw new Error("pessoa não cadastrada");
  if (papel !== "dono" && pessoas[pessoa].dono === true && !Object.entries(pessoas).some(([p, perfil]) => p !== pessoa && perfil.dono === true)) throw new Error("não dá para tirar o último dono");
  const { dono, desenvolvedor: _d, liberado: _l, ...resto } = pessoas[pessoa];
  const novo = { ...resto, ...(papel === "dono" ? { dono: true } : {}), ...(desenvolvedor === true ? { desenvolvedor: true } : {}), ...(Array.isArray(liberado) && liberado.length ? { liberado } : {}) };
  if (desenvolvedor !== true && desenvolvedor !== false) throw new Error(`${pessoa}: desenvolvedor deve ser booleano`);
  validarPermissoes({ [pessoa]: { ...novo, liberado } });
  gravarPessoas(raiz, { ...pessoas, [pessoa]: novo });
}

export function gravarPessoas(raiz, pessoas) {
  validarPermissoes(pessoas);
  const ordenado = Object.fromEntries(Object.entries(pessoas).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  mkdirSync(dirname(arquivoPessoas(raiz)), { recursive: true });
  writeFileSync(arquivoPessoas(raiz), JSON.stringify(ordenado, null, 2) + "\n");
}

// Marca à parte do papel: quem aprova, com o dono, os scripts de nível 3.
export function ehDesenvolvedor(raiz, pessoa) {
  try {
    const registro = lerPessoas(raiz);
    return Object.hasOwn(registro, pessoa) && registro[pessoa]?.desenvolvedor === true;
  } catch {
    return false;
  }
}

// Papel da empresa escolhido pelo operador. Não vem do texto do agente nem do
// papel do timesheet, que continua decidindo o acesso aos dados de lá.
export function definirPapel(raiz, pessoa, papel) {
  if (!["dono", "colaborador"].includes(papel)) throw new Error("papel inválido: use dono ou colaborador");
  const pessoas = lerPessoas(raiz);
  if (!Object.hasOwn(pessoas, pessoa)) throw new Error("pessoa não cadastrada");
  const { dono, ...perfil } = pessoas[pessoa];
  pessoas[pessoa] = papel === "dono" ? { ...perfil, dono: true } : perfil;
  gravarPessoas(raiz, pessoas);
}

// TOOLS.md antigo dizia que o timesheet não estava ligado; para quem tem, está. Desde 18 out a frase
// saiu (a tabela já dá o timesheet a todos) e o texto segue como está.
function toolsComTimesheet(texto) {
  return texto.replace(FRASE_LIGADAS, FRASE_COM_TIMESHEET);
}

function copiar(raiz, pasta, pessoa, comTimesheet) {
  for (const nome of COPIAS) {
    if (!existsSync(join(raiz, nome))) continue;
    let texto = readFileSync(join(raiz, nome), "utf8");
    if (comTimesheet && nome === "TOOLS.md") texto = toolsComTimesheet(texto);
    writeFileSync(join(pasta, nome), paraPerfil(texto, pessoa));
  }
  tirarSemeado(pasta);
}

// Área que o gateway criou antes de nós vem com o BOOTSTRAP.md do OpenClaw ("como você quer me chamar?")
// e um .git vazio, que faz o git do brain tratar a pasta como outro repositório e derruba o sync.
// .git com algum commit não é semente: fica.
export function tirarSemeado(pasta) {
  rmSync(join(pasta, "BOOTSTRAP.md"), { force: true });
  const git = join(pasta, ".git");
  const heads = join(git, "refs", "heads");
  const temCommit = existsSync(join(git, "packed-refs")) || (existsSync(heads) && readdirSync(heads).length > 0);
  if (existsSync(git) && !temCommit) rmSync(git, { recursive: true, force: true });
}

export function adicionar(raiz, pessoa, { timesheet } = {}) {
  if (typeof pessoa !== "string" || !/^[a-z][a-z0-9-]*$/.test(pessoa)) throw new Error("nome inválido: use minúsculas, números e hífen");
  const pasta = join(raiz, "privado", pessoa);
  mkdirSync(join(pasta, "memory"), { recursive: true });
  if (!existsSync(join(pasta, "MEMORY.md"))) writeFileSync(join(pasta, "MEMORY.md"), MEMORIA_INICIAL);
  copiar(raiz, pasta, pessoa, timesheet ?? Boolean(lerPessoas(raiz)[pessoa]?.timesheet));
  return pasta;
}

// O gateway grava um pedaço por reset (memory/AAAA-MM-DD-HHMM.md) e o agente procura o arquivo
// do dia (memory/AAAA-MM-DD.md). Junta os pedaços nele, só com a hora e a conversa.
export function juntarDiario(pasta) {
  const memoria = join(pasta, "memory");
  if (!existsSync(memoria)) return 0;
  const pedacos = readdirSync(memoria).map((n) => n.match(/^(\d{4}-\d{2}-\d{2})-(\d{2})(\d{2})\.md$/)).filter(Boolean).sort();
  for (const [nome, dia, hora, minuto] of pedacos) {
    const conversa = readFileSync(join(memoria, nome), "utf8").split("\n").filter((l) => /^(user|assistant): /.test(l)).join("\n");
    if (conversa) appendFileSync(join(memoria, `${dia}.md`), `## Conversa até ${hora}:${minuto}\n\n${conversa}\n\n`);
    unlinkSync(join(memoria, nome));
  }
  return pedacos.length;
}

export function sincronizar(raiz) {
  const base = join(raiz, "privado");
  if (!existsSync(base)) return [];
  const pessoas = readdirSync(base).filter((n) => /^[a-z][a-z0-9-]*$/.test(n) && statSync(join(base, n)).isDirectory());
  const registro = lerPessoas(raiz);
  for (const pessoa of pessoas) {
    copiar(raiz, join(base, pessoa), pessoa, Boolean(registro[pessoa]?.timesheet));
    juntarDiario(join(base, pessoa));
  }
  return pessoas;
}

// ---- cadastro de ponta a ponta ----

const SLUG = /^[a-z][a-z0-9-]*$/;
const TOKEN_SEGURO = /^[A-Za-z0-9_.-]+$/;
const NUMERO = /^\+[1-9]\d{7,14}$/;

// .env da raiz: troca a linha da chave (ou a acrescenta), preserva o resto.
// valor === null tira a linha. Devolve o texto anterior (null se não havia arquivo).
function trocarNoEnv(raiz, chave, valor) {
  const arquivo = join(raiz, ".env");
  const antes = existsSync(arquivo) ? readFileSync(arquivo, "utf8") : null;
  const linhas = antes === null ? [] : antes.split("\n");
  if (linhas.at(-1) === "") linhas.pop();
  const daChave = (l) => l.startsWith(`${chave}=`);
  const nova = valor === null ? [] : [`${chave}=${valor}`];
  const onde = linhas.findIndex(daChave);
  // No lugar da linha antiga, se houver; senão no fim.
  const resto = onde < 0 ? [...linhas, ...nova] : linhas.flatMap((l, i) => (i === onde ? nova : daChave(l) ? [] : [l]));
  if (resto.length) writeFileSync(arquivo, resto.join("\n") + "\n");
  else if (antes !== null) unlinkSync(arquivo);
  return antes;
}

function restaurarArquivo(arquivo, texto) {
  if (texto !== null) writeFileSync(arquivo, texto);
  else if (existsSync(arquivo)) unlinkSync(arquivo);
}

function lerOuNulo(arquivo) {
  return existsSync(arquivo) ? readFileSync(arquivo, "utf8") : null;
}

// Confere nome, número e repetição contra o registro; devolve o registro lido.
// numero undefined: pessoa sem número, nada a conferir nele.
function conferirNovaPessoa(raiz, pessoa, numero) {
  if (typeof pessoa !== "string" || !SLUG.test(pessoa)) throw new Error("nome inválido: use minúsculas, números e hífen");
  if (pessoa === PERFIL_REFLEXAO) throw new Error(`nome reservado: ${pessoa} (é o perfil da reflexão noturna)`);
  if (numero !== undefined && (typeof numero !== "string" || !NUMERO.test(numero))) throw new Error(`número inválido: ${numero} (use +55... com DDD)`);
  const registro = lerPessoas(raiz);
  if (registro[pessoa]) throw new Error(`${pessoa} já está cadastrada: remova antes`);
  const dono = numero === undefined ? undefined : Object.keys(registro).find((p) => registro[p].numero === numero);
  if (dono) throw new Error(`${numero} já é de ${dono}`);
  return registro;
}

// Pessoa sem timesheet: entra no registro (com ou sem número) e ganha a área privada.
export function registrar(raiz, { pessoa, numero }) {
  const registro = conferirNovaPessoa(raiz, pessoa, numero);
  gravarPessoas(raiz, { ...registro, [pessoa]: numero === undefined ? {} : { numero } });
  adicionar(raiz, pessoa);
  return { pessoa, numero };
}

export async function cadastrar(raiz, { pessoa, numero, usuario, timesheet }) {
  if (numero === undefined) throw new Error("número inválido: undefined (use +55... com DDD)");
  const registro = conferirNovaPessoa(raiz, pessoa, numero);
  return emitirELigar(raiz, { registro, pessoa, perfil: { numero }, usuario, timesheet });
}

// Quem já está no registro sem timesheet ganha o token, sem perder número nem papel.
export async function ligar(raiz, { pessoa, usuario, timesheet }) {
  const registro = lerPessoas(raiz);
  if (!registro[pessoa]) throw new Error(`${pessoa} não está cadastrada`);
  if (registro[pessoa].timesheet) throw new Error(`${pessoa} já tem timesheet: remova antes`);
  return emitirELigar(raiz, { registro, pessoa, perfil: registro[pessoa], usuario, timesheet });
}

async function emitirELigar(raiz, { registro, pessoa, perfil, usuario, timesheet }) {
  const { numero } = perfil;
  const achado = await timesheet.acharUsuario(usuario);
  // Os retratos vêm antes de emitir o token: nada que falhe depois fica sem como voltar.
  const arquivoRegistro = arquivoPessoas(raiz);
  const registroAntes = lerOuNulo(arquivoRegistro);
  const envAntes = lerOuNulo(join(raiz, ".env"));
  const { id: tokenId, token } = await timesheet.emitirToken(achado.id, `brain ${pessoa}`);
  try {
    // O gateway.sh lê o .env com source: nada fora deste conjunto entra ali.
    if (typeof token !== "string" || !TOKEN_SEGURO.test(token)) throw new Error("o timesheet devolveu um token com caracteres inesperados");
    const quem = await timesheet.quemSouEu(token);
    if (String(quem.id) !== String(achado.id)) throw new Error(`o token ligado a ${numero} não é de ${usuario}`);
    trocarNoEnv(raiz, variavelDoToken(pessoa), token);
    // O registro vai antes de adicionar: é ele que decide se a cópia do TOOLS.md liga o timesheet.
    gravarPessoas(raiz, { ...registro, [pessoa]: { ...perfil, timesheet: { usuario, id: achado.id, tokenId } } });
    adicionar(raiz, pessoa);
    return { pessoa, numero, usuario, nome: quem.nome ?? achado.name, papel: quem.papel ?? achado.role };
  } catch (err) {
    // Desfaz o que for possível; o erro de verdade é o que sobe. Primeiro o token,
    // para que nenhuma falha de arquivo o deixe vivo; cada passo é independente.
    try {
      await timesheet.revogarToken(tokenId);
    } catch {
      // melhor esforço: o token fica sem uso, sem registro nem .env apontando para ele
    }
    for (const [arquivo, texto] of [[join(raiz, ".env"), envAntes], [arquivoRegistro, registroAntes]]) {
      try {
        restaurarArquivo(arquivo, texto);
      } catch {
        // idem: não troca o erro original
      }
    }
    throw err;
  }
}

// Revoga o token antes de tirar a pessoa: se a revogação falha, ela continua
// no registro e no .env e dá para tentar de novo (404 conta como já revogado). A pasta privado/<pessoa>/ fica.
export async function remover(raiz, { pessoa, timesheet }) {
  const registro = lerPessoas(raiz);
  if (!registro[pessoa]) throw new Error(`${pessoa} não está cadastrada`);
  const tokenId = registro[pessoa].timesheet?.tokenId;
  let revogado = tokenId !== undefined;
  if (revogado) {
    try {
      await timesheet.revogarToken(tokenId);
    } catch (err) {
      // 404: o token já não existe no timesheet; seguir é o que a pessoa quer. O resto aborta.
      if (err?.status !== 404) throw err;
      revogado = false;
    }
  }
  trocarNoEnv(raiz, variavelDoToken(pessoa), null);
  const { [pessoa]: _, ...resto } = registro;
  gravarPessoas(raiz, resto);
  // Não apaga: quem tira o cron é o operador. Fica a lista para o CLI avisar.
  const crons = lerCrons(raiz).filter((c) => c.pessoa === pessoa).map((c) => c.id);
  return { pessoa, tokenRevogado: revogado, crons };
}

// O primeiro nome do usuário aparece no texto? Sem diferenciar maiúscula nem acento.
const semAcento = (t) => t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

export function conferirResposta(texto, nome) {
  const primeiro = semAcento(nome).trim().split(/\s+/)[0];
  if (!primeiro) return false;
  return new RegExp(`(?<![a-z0-9])${primeiro.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![a-z0-9])`).test(semAcento(texto));
}

// Texto da resposta de `gateway.sh agent --json`, do mesmo jeito que ops/evals/rodar.mjs.
export function textoDaResposta(saida) {
  const meta = saida?.result?.meta ?? {};
  return meta.finalAssistantVisibleText ?? (saida?.result?.payloads ?? []).map((p) => p.text).join("\n");
}

// ---- CLI ----

// KEY=VALOR simples, sem expansão. Só para ler TS_API_URL e TS_MCP_URL.
function lerEnv(raiz) {
  const arquivo = join(raiz, ".env");
  if (!existsSync(arquivo)) return {};
  const env = {};
  for (const linha of readFileSync(arquivo, "utf8").split("\n")) {
    const m = linha.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);
    if (m) env[m[1]] = m[2].trim().replace(/^(["'])(.*)\1$/, "$2");
  }
  return env;
}

function clienteDoAmbiente(raiz) {
  const env = lerEnv(raiz);
  const valor = { TS_API_URL: process.env.TS_API_URL || env.TS_API_URL, TS_MCP_URL: process.env.TS_MCP_URL || env.TS_MCP_URL, TS_ADMIN_EMAIL: process.env.TS_ADMIN_EMAIL, TS_ADMIN_SENHA: process.env.TS_ADMIN_SENHA };
  const falta = Object.keys(valor).find((k) => !valor[k]);
  if (falta) throw new Error(`falta a variável ${falta}` + (falta.startsWith("TS_ADMIN") ? " (só do ambiente, nunca do .env)" : " (ambiente ou .env)"));
  return clienteTimesheet({ apiUrl: valor.TS_API_URL, mcpUrl: valor.TS_MCP_URL, email: valor.TS_ADMIN_EMAIL, senha: valor.TS_ADMIN_SENHA });
}

// Pergunta ao gateway, pelo perfil da pessoa, quem ela é no timesheet. Custa dinheiro.
function perguntarQuemSou(raiz, pessoa) {
  const r = spawnSync("bash", ["ops/agente/gateway.sh", "agent", "--agent", pessoa, "--session-id", randomUUID(), "--message", "Quem sou eu no timesheet? Responda só com o meu nome.", "--json"], { cwd: raiz, encoding: "utf8", timeout: 120_000, maxBuffer: 16 * 1024 * 1024 });
  if (r.status !== 0) throw new Error("o gateway não respondeu: " + (r.stderr || "").trim().split("\n").pop());
  return textoDaResposta(JSON.parse(r.stdout.slice(r.stdout.indexOf("{"))));
}

const USO = "uso: pessoa.mjs adicionar <pessoa> [--numero +55... [--usuario <email> [--perguntar]]] | ligar <pessoa> --usuario <email> | remover <pessoa> | papel <pessoa> dono|colaborador | sincronizar";

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const args = process.argv.slice(2);
  const opcao = (nome) => {
    const i = args.indexOf(nome);
    return i >= 0 ? args[i + 1] : undefined;
  };
  const raiz = resolve(opcao("--raiz") ?? resolve(dirname(process.argv[1]), "..", ".."));
  const [comando, pessoa] = args;
  const numero = opcao("--numero");
  const usuario = opcao("--usuario");
  try {
    if (comando === "adicionar" && usuario === undefined) {
      registrar(raiz, { pessoa, numero });
      console.log(join(raiz, "privado", pessoa));
      console.log("reinicie o gateway para a config nova valer");
    } else if (comando === "adicionar" && numero !== undefined) {
      const feito = await cadastrar(raiz, { pessoa, numero, usuario, timesheet: clienteDoAmbiente(raiz) });
      console.log(`${feito.pessoa} cadastrada: ${feito.nome} (${feito.papel}), ${feito.numero}, timesheet de ${feito.usuario}`);
      console.log("reinicie o gateway para a config nova valer");
      if (args.includes("--perguntar")) {
        console.log("a pergunta só funciona se o gateway foi reiniciado depois do cadastro");
        if (!conferirResposta(perguntarQuemSou(raiz, pessoa), feito.nome)) {
          console.error(`atenção: a resposta do gateway não citou ${feito.nome.split(/\s+/)[0]}; ou o gateway não foi reiniciado depois do cadastro, ou o token de ${pessoa} está errado`);
          process.exit(3);
        }
      }
    } else if (comando === "ligar" && pessoa && usuario !== undefined) {
      const feito = await ligar(raiz, { pessoa, usuario, timesheet: clienteDoAmbiente(raiz) });
      console.log(`${feito.pessoa} ligada ao timesheet: ${feito.nome} (${feito.papel}), ${feito.usuario}`);
      console.log("reinicie o gateway para a config nova valer");
    } else if (comando === "remover" && pessoa) {
      const registrada = lerPessoas(raiz)[pessoa];
      // Só quem tem token no timesheet precisa de cliente (e das variáveis TS_*).
      const feito = await remover(raiz, { pessoa, timesheet: registrada && !registrada.timesheet ? undefined : clienteDoAmbiente(raiz) });
      console.log(`${feito.pessoa} removida (token ${feito.tokenRevogado ? "revogado" : "não havia"}); a pasta privado/${feito.pessoa}/ ficou`);
      if (feito.crons.length) console.log(`ainda há crons aprovados de ${feito.pessoa} (${feito.crons.join(", ")}): tire cada um com node ops/aprovacao/crons.mjs remover <id>`);
      console.log("reinicie o gateway para a config nova valer");
    } else if (comando === "papel" && pessoa) {
      definirPapel(raiz, pessoa, args[2]);
      console.log("papel atualizado; reinicie o gateway para a config nova valer");
    } else if (comando === "sincronizar") console.log(sincronizar(raiz).join("\n"));
    else {
      console.error(USO);
      process.exit(1);
    }
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
}
