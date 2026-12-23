// Área privada de cada pessoa: privado/<pessoa>/ é o workspace do perfil dela no
// gateway. O sandbox prende o perfil a essa pasta, então nenhum outro lê o que
// está ali.
//
// O gateway carrega AGENTS.md e companhia da raiz do workspace do perfil. Por
// isso cada área privada tem uma CÓPIA desses arquivos, refeita por sincronizar.
// A cópia não é versionada (.gitignore) e não é editável de verdade: o que o
// agente mudar nela é desfeito na rodada seguinte.
//
// registrar cadastra uma pessoa (registro e área privada). remover tira do registro, menos a
// pasta: é o histórico dela.
//
//   node ops/pessoas/pessoa.mjs adicionar <pessoa> [--numero +55...]   registro e área privada
//   node ops/pessoas/pessoa.mjs remover <pessoa>
//   node ops/pessoas/pessoa.mjs papel <pessoa> dono|colaborador
//   node ops/pessoas/pessoa.mjs sincronizar
//   (todos aceitam --raiz <dir>)
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { PERFIL_REFLEXAO, PESSOA_COLETA, variavelDoToken } from "./pessoa-base.mjs";
import { definirVariavel } from "../comum/env-arquivo.mjs";
import { lerCrons } from "../aprovacao/crons.mjs";
import { donoDoTelegram } from "../canal/telegram.mjs";
import { arquivoPessoas } from "../comum/caminhos.mjs";
import { raizDoWorkspace } from "../comum/raizes.mjs";
import { REVY, idValido, lerAgentes } from "../agente/agentes.mjs";
import { indiceDeSkills } from "../skills/skills-do-motor.mjs";
import { ID_CONTA } from "../comum/util.mjs";
import { lerSenhas, removerSenha } from "./senha.mjs";

// Perfil de sistema da reflexão noturna e da promoção mensal (ops/empresa/aprendizado.mjs): não é pessoa,
// não tem Telegram nem navegador, e vê a pasta do brain como um dono. O nome fica reservado.
export { PERFIL_REFLEXAO, PESSOA_COLETA };
export const COPIAS = ["AGENTS.md", "RULES.md", "SOUL.md", "IDENTITY.md", "USER.md", "WORKSPACE.md", "TOOLS.md", "SKILLS.md", "HEARTBEAT.md"];

const MEMORIA_INICIAL = `# MEMORY.md

O que esta pessoa me pediu para lembrar. Só este perfil lê. Um fato por linha, com data: \`- AAAA-MM-DD: fato\`.

`;

// O gateway não tem credencial de MCP por agente: há uma entrada de MCP por
// pessoa, e o nome da tool leva o nome da entrada (brain_ana__ler). Os textos da
// empresa dizem brain__ler; aqui eles ganham o prefixo de quem vai ler.
export function paraPerfil(texto, pessoa) {
  return texto.replaceAll("brain__", `brain_${pessoa}__`).replaceAll("mcp:brain:", `mcp:brain_${pessoa}:`);
}

// Quem existe: config/pessoas.json, slug -> { numero?, dono?, desenvolvedor?, liberado?, contas?, agirSemAprovacao? }.

export function lerPessoas(raiz) {
  const arquivo = arquivoPessoas(raiz);
  return validarPermissoes(existsSync(arquivo) ? JSON.parse(readFileSync(arquivo, "utf8")) : {});
}

// O nome de exibição do dono (`nome` no perfil dele, opcional), para o que sai assinado em nome da instalação.
// Sem dono, sem nome ou com o arquivo ilegível: null.
export function nomeDoDono(raiz) {
  try {
    const pessoas = lerPessoas(raiz);
    const dono = Object.keys(pessoas).sort().find((p) => pessoas[p]?.dono === true);
    const nome = dono ? pessoas[dono].nome : null;
    return typeof nome === "string" && nome.trim() ? nome.trim() : null;
  } catch { return null; }
}

// Permissões por pessoa (Projects/2026-10-19-spec-agente-da-empresa.md, seção 6). Além do papel
// (dono ou colaborador), cada perfil pode ter:
//   desenvolvedor: true      marca à parte do papel; aprova script de nível 3 (fase 7)
//   liberado: [{ tool, modo, ate? }]
//                            exceção por tool de integração: modo leitura ou escrita, validade
//                            opcional (AAAA-MM-DD, vale até o fim do dia). Quem aplica é ops/aprovacao/permissoes.mjs.
//   contas: [id]             contas da Composio que a pessoa pode usar dentro de um agente (segundo portão; o primeiro
//                            são as `contas` do agente). Sem o campo vale a união dos agentes dela (contasDoColaborador,
//                            ops/conexoes/composio-donas.mjs); [] é nenhuma.
//   agirSemAprovacao: true   o que ela pede com efeito não espera o cartão do dono (aprovadorDe, ops/aprovacao/aprovacao.mjs).
// A pasta do brain e o navegador não entram por exceção: são da própria pessoa ou do dono.
const TOOL_DE_INTEGRACAO = /^[a-z0-9][a-z0-9_-]*__[A-Za-z0-9_-]+$/;
const NAO_LIBERAVEL = /^brain(_[a-z0-9-]+)?__|^playwright(_[a-z0-9-]+)?__|^timesheet(_[a-z0-9-]+)?__|^whatsapp(_[a-z0-9-]+)?__/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATA = /^(\d{4})-(\d{2})-(\d{2})$/;

function dataValida(texto) {
  const m = DATA.exec(texto);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}

export function validarPermissoes(pessoas) {
  for (const [pessoa, perfil] of Object.entries(pessoas ?? {})) {
    if (pessoa === PESSOA_COLETA) throw new Error(`nome reservado: ${pessoa} (é a coleta de fatos das fontes)`);
    if (!perfil || typeof perfil !== "object") continue; // o resto do perfil é conferido em ops/agente/config.mjs
    if (perfil.nome !== undefined && !(typeof perfil.nome === "string" && perfil.nome.trim().length >= 2 && perfil.nome.length <= 60 && !/[\r\n\t]/.test(perfil.nome))) throw new Error(`${pessoa}: nome deve ser um texto de 2 a 60 caracteres, numa linha`);
    if (perfil.desenvolvedor !== undefined && typeof perfil.desenvolvedor !== "boolean") throw new Error(`${pessoa}: desenvolvedor deve ser booleano`);
    if (perfil.agentes !== undefined && perfil.agentes !== "todos" && !(Array.isArray(perfil.agentes) && perfil.agentes.every(idValido))) throw new Error(`${pessoa}: agentes deve ser "todos" ou uma lista de ids de agente`);
    if (perfil.timesheetAcoes !== undefined && typeof perfil.timesheetAcoes !== "boolean") throw new Error(`${pessoa}: timesheetAcoes deve ser booleano`);
    if (perfil.agirSemAprovacao !== undefined && typeof perfil.agirSemAprovacao !== "boolean") throw new Error(`${pessoa}: agirSemAprovacao deve ser booleano`);
    if (perfil.contas !== undefined && !(Array.isArray(perfil.contas) && perfil.contas.every((c) => typeof c === "string" && ID_CONTA.test(c)) && new Set(perfil.contas).size === perfil.contas.length)) throw new Error(`${pessoa}: contas deve ser uma lista de ids de conta, sem repetição`);
    if (perfil.timesheet !== undefined) {
      const t = perfil.timesheet;
      if (!t || typeof t !== "object" || Array.isArray(t) || typeof t.usuario !== "string" || !EMAIL.test(t.usuario) || (t.id !== undefined && !UUID.test(t.id)) || (t.tokenId !== undefined && !UUID.test(t.tokenId))) throw new Error(`${pessoa}: timesheet deve ser { usuario (e-mail), id? (uuid), tokenId? (uuid) }`);
    }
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

// Uma instalação tem um dono só (decisão de 11 dez 2026): ninguém vira dono enquanto existe outro.
function conferirUmDono(pessoas, pessoa) {
  const outro = Object.keys(pessoas).sort().find((p) => p !== pessoa && pessoas[p]?.dono === true);
  if (outro) throw new Error(`Esta instalação já tem um dono (${outro}). Só pode haver um.`);
}

// Papel, marca, exceções, contas e "agir sem aprovação" de uma vez (tela Pessoas do painel). Número fica.
// Sem marca e sem exceção, as chaves saem do arquivo. Não deixa o registro sem dono: o painel e as
// integrações dependem de um. `contas` e `agirSemAprovacao` ausentes ficam como estão; o dono não os guarda.
export function definirPermissoes(raiz, pessoa, { papel, desenvolvedor = false, liberado = [], contas, agirSemAprovacao } = {}) {
  if (!["dono", "colaborador"].includes(papel)) throw new Error("papel inválido: use dono ou colaborador");
  const pessoas = lerPessoas(raiz);
  if (!Object.hasOwn(pessoas, pessoa)) throw new Error("pessoa não cadastrada");
  if (papel !== "dono" && pessoas[pessoa].dono === true && !Object.entries(pessoas).some(([p, perfil]) => p !== pessoa && perfil.dono === true)) throw new Error("não dá para tirar o último dono");
  if (papel === "dono" && pessoas[pessoa].dono !== true) conferirUmDono(pessoas, pessoa);
  if (agirSemAprovacao !== undefined && typeof agirSemAprovacao !== "boolean") throw new Error(`${pessoa}: agirSemAprovacao deve ser booleano`);
  const { dono, desenvolvedor: _d, liberado: _l, contas: contasAntes, agirSemAprovacao: agirAntes, ...resto } = pessoas[pessoa];
  const colaborador = papel !== "dono";
  const novasContas = colaborador ? (contas === undefined ? contasAntes : contas) : undefined;
  const agir = colaborador ? (agirSemAprovacao === undefined ? agirAntes : agirSemAprovacao) : undefined;
  const novo = { ...resto, ...(papel === "dono" ? { dono: true } : {}), ...(desenvolvedor === true ? { desenvolvedor: true } : {}), ...(Array.isArray(liberado) && liberado.length ? { liberado } : {}),
    ...(novasContas !== undefined ? { contas: novasContas } : {}), ...(agir === true ? { agirSemAprovacao: true } : {}) };
  if (desenvolvedor !== true && desenvolvedor !== false) throw new Error(`${pessoa}: desenvolvedor deve ser booleano`);
  validarPermissoes({ [pessoa]: { ...novo, liberado } });
  gravarPessoas(raiz, { ...pessoas, [pessoa]: novo });
}

// Agentes (além da Revy, que toda pessoa tem) que a pessoa pode usar: "todos" ou uma lista de ids.
// O dono sempre usa todos. Sem o campo, só a Revy. Id que não existe mais é ignorado.
export function agentesDaPessoa(perfil, agentes) {
  const ids = Object.keys(agentes).filter((id) => id !== REVY);
  const lista = perfil?.dono === true || perfil?.agentes === "todos" ? ids : Array.isArray(perfil?.agentes) ? ids.filter((id) => perfil.agentes.includes(id)) : [];
  return lista.sort();
}

// Quais agentes a pessoa pode usar (tela Pessoas do painel). Lista vazia tira o campo; id que não existe sai.
export function definirAgentesDaPessoa(raiz, pessoa, lista) {
  const pessoas = lerPessoas(raiz);
  if (!Object.hasOwn(pessoas, pessoa)) throw new Error("pessoa não cadastrada");
  if (pessoas[pessoa].dono === true) throw new Error("O dono usa todos os agentes.");
  if (lista !== "todos" && !Array.isArray(lista)) throw new Error('agentes deve ser "todos" ou uma lista de ids de agente');
  const { agentes: _a, ...resto } = pessoas[pessoa];
  const existentes = Object.keys(lerAgentes(raiz)).filter((id) => id !== REVY);
  const escolhidos = lista === "todos" ? "todos" : existentes.filter((id) => lista.includes(id));
  const novo = escolhidos === "todos" || escolhidos.length ? { ...resto, agentes: escolhidos } : resto;
  gravarPessoas(raiz, { ...pessoas, [pessoa]: novo });
  return novo;
}

// Toda escrita do registro passa aqui: além das permissões, no máximo um dono. Ler um registro antigo com dois continua
// valendo (lerPessoas não confere); só gravar é recusado.
export function validarUmDono(pessoas) {
  const donos = Object.keys(pessoas ?? {}).sort().filter((p) => pessoas[p]?.dono === true);
  if (donos.length > 1) throw new Error(`Só pode haver um dono por instalação, e o registro teria ${donos.length} (${donos.join(", ")}).`);
  return pessoas;
}

export function gravarPessoas(raiz, pessoas) {
  validarPermissoes(pessoas);
  validarUmDono(pessoas);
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

// Papel da empresa escolhido pelo operador. Não vem do texto do agente.
export function definirPapel(raiz, pessoa, papel) {
  if (!["dono", "colaborador"].includes(papel)) throw new Error("papel inválido: use dono ou colaborador");
  const pessoas = lerPessoas(raiz);
  if (!Object.hasOwn(pessoas, pessoa)) throw new Error("pessoa não cadastrada");
  if (papel !== "dono" && pessoas[pessoa].dono === true && !Object.entries(pessoas).some(([p, perfil]) => p !== pessoa && perfil?.dono === true)) throw new Error("não dá para tirar o último dono");
  if (papel === "dono" && pessoas[pessoa].dono !== true) conferirUmDono(pessoas, pessoa);
  const { dono, ...perfil } = pessoas[pessoa];
  pessoas[pessoa] = papel === "dono" ? { ...perfil, dono: true } : perfil;
  gravarPessoas(raiz, pessoas);
}

// Id do Telegram de uma pessoa (peça 4): quem o bot atende com o módulo telegramMultipessoa. O do dono do bot muda à mão: ele carrega grupo e tópicos.
export function definirTelegram(raiz, pessoa, id) {
  const pessoas = lerPessoas(raiz);
  if (!Object.hasOwn(pessoas, pessoa)) throw new Error("pessoa não cadastrada");
  if (id !== null && !(Number.isSafeInteger(id) && id > 0)) throw new Error("id do Telegram inválido: use o número da conta");
  if (pessoa === donoDoTelegram(pessoas)?.[0]) throw new Error("o Telegram do dono do bot muda à mão em config/pessoas.json");
  if (id !== null) {
    const outra = Object.keys(pessoas).find((p) => p !== pessoa && pessoas[p]?.telegram?.id === id);
    if (outra) throw new Error(`id do Telegram já é de ${outra}`);
  }
  const atual = pessoas[pessoa];
  if (id === null) {
    const { telegram, ...resto } = atual;
    pessoas[pessoa] = resto;
  } else {
    pessoas[pessoa] = { ...atual, telegram: { ...(atual.telegram ?? {}), id } };
  }
  gravarPessoas(raiz, pessoas);
  return { pessoa, id };
}

function copiar(raiz, pasta, pessoa, topoDoAgentsMd = "") {
  for (const nome of COPIAS) {
    if (!existsSync(join(raiz, nome))) continue;
    const texto = readFileSync(join(raiz, nome), "utf8");
    const adaptado = paraPerfil(nome === "SKILLS.md" ? indiceDeSkills(raiz, texto) : texto, pessoa);
    writeFileSync(join(pasta, nome), nome === "AGENTS.md" ? topoDoAgentsMd + adaptado : adaptado);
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

export function adicionar(raiz, pessoa) {
  if (typeof pessoa !== "string" || !SLUG.test(pessoa)) throw new Error("nome inválido: use minúsculas, números e hífen");
  const pasta = join(raiz, "privado", pessoa);
  mkdirSync(join(pasta, "memory"), { recursive: true });
  if (!existsSync(join(pasta, "MEMORY.md"))) writeFileSync(join(pasta, "MEMORY.md"), MEMORIA_INICIAL);
  copiar(raiz, pasta, pessoa);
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

// EQUIPE.md da Revy: quem ela pode chamar com perguntar_ao_agente. Sem agentes o arquivo sai, e o AGENTS.md
// da pessoa (copiar, com a linha de LINHA_EQUIPE só quando há equipe) deixa de mandar lê-lo.
const LINHA_EQUIPE = "Leia EQUIPE.md antes de responder.\n\n";
function sincronizarEquipe(pasta, pessoa, agentes, ids) {
  const arquivo = join(pasta, "EQUIPE.md");
  if (ids.length === 0) { rmSync(arquivo, { force: true }); return; }
  const lista = ids.map((id) => `- ${agentes[id].nome} (perguntar_ao_agente com agente "${id}"): ${agentes[id].faz}`).join("\n");
  writeFileSync(arquivo, `# Sua equipe

Você é a Revy de ${pessoa}. Estes agentes trabalham com você:

${lista}

Regras:
1. Mensagem que começa com o nome de um agente desta lista ("<Nome>, ...", "<Nome>: ..."): passe direto para ele com perguntar_ao_agente, sem responder antes.
2. Assunto que é claramente de um deles: passe para ele.
3. O resto você mesma responde.
4. Nome de agente que não está nesta lista: chame perguntar_ao_agente do mesmo jeito; ela responde o que dizer.
5. Repasse o texto que a tool devolver sem mudar.
6. Quando a pessoa aprovar ("sim") um pedido que um agente fez, chame perguntar_ao_agente de novo com o mesmo pedido.
`);
}

export const donoDe = (registro) => Object.keys(registro).sort().find((n) => registro[n]?.dono === true);

export function sincronizar(raiz) {
  const base = join(raiz, "privado");
  if (!existsSync(base)) return [];
  const pessoas = readdirSync(base).filter((n) => /^[a-z][a-z0-9-]*$/.test(n) && statSync(join(base, n)).isDirectory());
  const registro = lerPessoas(raiz); // registro quebrado falha aqui, antes de copiar
  // agentes.json quebrado não impede as cópias das pessoas: só a parte dos agentes é pulada (nada é apagado) e o erro
  // sobe no fim, para o passo do timer virar alerta e a CLI sair com erro.
  let agentes = null, erroAgentes = null;
  try { agentes = lerAgentes(raiz); } catch (err) { erroAgentes = err; }
  for (const pessoa of pessoas) {
    const equipe = agentes && registro[pessoa] ? agentesDaPessoa(registro[pessoa], agentes) : null;
    // a linha do AGENTS.md vale exatamente quando o EQUIPE.md existe depois da sincronização (sem agentes.json legível, o arquivo fica como está)
    const temEquipe = equipe ? equipe.length > 0 : existsSync(join(base, pessoa, "EQUIPE.md"));
    copiar(raiz, join(base, pessoa), pessoa, temEquipe ? LINHA_EQUIPE : "");
    if (equipe) sincronizarEquipe(join(base, pessoa), pessoa, agentes, equipe);
    if (agentes && registro[pessoa]) sincronizarAgentes(raiz, join(base, pessoa), pessoa, agentes, agentesDaPessoa(registro[pessoa], agentes), registro[pessoa], donoDe(registro));
    juntarDiario(join(base, pessoa));
  }
  if (erroAgentes) throw erroAgentes;
  return pessoas;
}

// Cada agente que a pessoa usa (agentesDaPessoa: o dono, todos; o colaborador, os liberados) tem a pasta
// privado/<pessoa>/agentes/<id>/, com as cópias da área e o AGENTE.md. A pasta de agente que não existe mais em
// config/agentes.json sai, só se tem AGENTE.md (foi a sincronização que a criou); a de acesso tirado fica (histórico),
// e o que está fora de agentes/ não se mexe. Pessoa fora do registro nem entra aqui. O .gitignore da pasta
// deixa tudo fora do git do workspace.
export const pastaDoAgente = (raiz, pessoa, id) => join(raiz, "privado", pessoa, "agentes", id);
// A pasta de uma entrada, uma só em qualquer motor: o workspace dela no OpenClaw (ops/agente/config.mjs) e onde o Claude Code
// guarda e lê o que é do agente (site/servidor/claude-code.mjs). A Revy usa a da pessoa.
export const pastaDaEntrada = (raiz, pessoa, id) => (id === REVY ? join(raiz, "privado", pessoa) : pastaDoAgente(raiz, pessoa, id));
function sincronizarAgentes(raiz, pasta, pessoa, agentes, ids, ficha, dono) {
  const base = join(pasta, "agentes");
  const existentes = Object.keys(agentes).filter((id) => id !== REVY);
  if (ids.length === 0 && !existsSync(base)) return;
  mkdirSync(base, { recursive: true });
  writeFileSync(join(base, ".gitignore"), "*\n");
  for (const entrada of readdirSync(base, { withFileTypes: true })) {
    if (entrada.isDirectory() && !existentes.includes(entrada.name) && existsSync(join(base, entrada.name, "AGENTE.md"))) rmSync(join(base, entrada.name), { recursive: true, force: true });
  }
  for (const id of ids) {
    const { nome, faz, instrucoes, contas } = agentes[id];
    // Agente com a conta timesheet e pessoa sem login: diz o que responder (o registro não tem nome de exibição, vale o slug).
    const semLogin = Array.isArray(contas) && contas.includes("timesheet") && !ficha?.timesheet
      ? `

Se ${pessoa} não tiver acesso ao timesheet, responda "Você ainda não tem login no timesheet. Peça ao ${dono ?? "dono"}."` : "";
    const dir = pastaDoAgente(raiz, pessoa, id);
    mkdirSync(dir, { recursive: true });
    copiar(raiz, dir, pessoa, `Você é ${nome}, um agente da equipe. Leia AGENTE.md antes de cada tarefa.\n\n`);
    writeFileSync(join(dir, "AGENTE.md"), `# ${nome}\n\n${faz}\n\n## Instruções\n\n${instrucoes}${semLogin}\n`);
  }
}

// ---- cadastro de ponta a ponta ----

const SLUG = /^[a-z](?:[a-z0-9]|-(?=[a-z0-9]))*$/;
const NUMERO = /^\+[1-9]\d{7,14}$/;

// Confere nome, número e repetição contra o registro; devolve o registro lido.
// numero undefined: pessoa sem número, nada a conferir nele.
function conferirNovaPessoa(raiz, pessoa, numero) {
  if (typeof pessoa !== "string" || !SLUG.test(pessoa)) throw new Error("nome inválido: use minúsculas, números e hífen");
  if (pessoa === PERFIL_REFLEXAO) throw new Error(`nome reservado: ${pessoa} (é o perfil da reflexão noturna)`);
  if (pessoa === PESSOA_COLETA) throw new Error(`nome reservado: ${pessoa} (é a coleta de fatos das fontes)`);
  if (numero !== undefined && (typeof numero !== "string" || !NUMERO.test(numero))) throw new Error(`número inválido: ${numero} (use +55... com DDD)`);
  const registro = lerPessoas(raiz);
  if (registro[pessoa]) throw new Error(`${pessoa} já está cadastrada: remova antes`);
  const dono = numero === undefined ? undefined : Object.keys(registro).find((p) => registro[p].numero === numero);
  if (dono) throw new Error(`${numero} já é de ${dono}`);
  return registro;
}

// Entra no registro (com ou sem número) e ganha a área privada.
export function registrar(raiz, { pessoa, numero }) {
  const registro = conferirNovaPessoa(raiz, pessoa, numero);
  gravarPessoas(raiz, { ...registro, [pessoa]: numero === undefined ? {} : { numero } });
  adicionar(raiz, pessoa);
  return { pessoa, numero };
}

// Tira a pessoa do registro. A pasta privado/<pessoa>/ fica.
export function remover(raiz, { pessoa }) {
  const registro = lerPessoas(raiz);
  if (!registro[pessoa]) throw new Error(`${pessoa} não está cadastrada`);
  // A senha sai antes: as sessões abertas dela no painel caem junto.
  if (Object.hasOwn(lerSenhas(raiz), pessoa)) removerSenha(raiz, pessoa);
  const { [pessoa]: _, ...resto } = registro;
  gravarPessoas(raiz, resto);
  definirVariavel(raiz, variavelDoToken(pessoa), null); // o token do timesheet não fica no .env
  // Não apaga: quem tira o cron é o operador. Fica a lista para o CLI avisar.
  const crons = lerCrons(raiz).filter((c) => c.pessoa === pessoa).map((c) => c.id);
  return { pessoa, crons };
}

// Texto da resposta de `gateway.sh agent --json`, do mesmo jeito que ops/evals/rodar.mjs.
export function textoDaResposta(saida) {
  const meta = saida?.result?.meta ?? {};
  return meta.finalAssistantVisibleText ?? (saida?.result?.payloads ?? []).map((p) => p.text).join("\n");
}

// ---- CLI ----

const USO = "uso: pessoa.mjs adicionar <pessoa> [--numero +55...] | remover <pessoa> | papel <pessoa> dono|colaborador | sincronizar | telegram <pessoa> <id>|--tirar";

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const args = process.argv.slice(2);
  const opcao = (nome) => {
    const i = args.indexOf(nome);
    return i >= 0 ? args[i + 1] : undefined;
  };
  const raiz = resolve(opcao("--raiz") ?? raizDoWorkspace());
  const [comando, pessoa] = args;
  const numero = opcao("--numero");
  try {
    if (comando === "adicionar") {
      registrar(raiz, { pessoa, numero });
      console.log(join(raiz, "privado", pessoa));
      console.log("reinicie o gateway para a config nova valer");
    } else if (comando === "remover" && pessoa) {
      const feito = remover(raiz, { pessoa });
      console.log(`${feito.pessoa} removida; a pasta privado/${feito.pessoa}/ ficou`);
      if (feito.crons.length) console.log(`ainda há crons aprovados de ${feito.pessoa} (${feito.crons.join(", ")}): tire cada um com node ops/aprovacao/crons.mjs remover <id>`);
      console.log("reinicie o gateway para a config nova valer");
    } else if (comando === "papel" && pessoa) {
      definirPapel(raiz, pessoa, args[2]);
      console.log("papel atualizado; reinicie o gateway para a config nova valer");
    } else if (comando === "telegram" && pessoa) {
      const bruto = args[2];
      const id = bruto === "--tirar" ? null : /^[1-9]\d{0,14}$/.test(bruto) ? Number(bruto) : NaN;
      definirTelegram(raiz, pessoa, id);
      console.log("telegram atualizado; reinicie o gateway para a config nova valer");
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
