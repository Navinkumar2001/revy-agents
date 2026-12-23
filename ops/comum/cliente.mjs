// Nomes por VPS: o motor é o mesmo para todo cliente, e o que muda de máquina para máquina (prefixo dos serviços,
// projeto do banco, pasta de dados, prefixo das branches) vem de config/cliente.json no workspace. Sem o arquivo,
// valem os padrões genéricos. Campo inválido vale o padrão e vira erro no log do mês; ler nunca lança.
// `ocultar` tira do painel o que o cliente não usa: as telas listadas em OCULTAVEIS somem do menu e a rota dá 404; "telegram"
// sai do mapa e da Saúde (cliente que não fala pelo Telegram).
// `terminal: false` tira o shell do dono: sem exec/process/Code Mode no agente, arquivos só na área privada e sem
// Claude Code no Chat. Para rodar fora de uma VPS dedicada (o PC do cliente), onde o shell lê o disco todo.
// `claudeSemTerminal: true` (app de desktop) devolve o Claude Code ao Chat mesmo com `terminal: false`, sem Bash e com
// arquivos só na worktree da conversa e na pasta do agente (claudeNoChat; o modo sai em site/servidor/claude-code.mjs).
// `local: true` marca a instalação no PC do cliente (sem VPS); `perfil` é o nome do perfil do OpenClaw (`~/.openclaw-<perfil>`),
// que BRAIN_PERFIL, quando existe, sobrepõe; menos nos serviços da instalação local (ops/operacao/servico.mjs).
// `repos` (ops/claude-code/so-leitura.mjs e repos.mjs): `soLeitura` são repos `dono/nome` de terceiros que o chat só lê (push
// desligado, sem gh, fetch pelo servidor); `donos` são as contas cujos repos a conversa comum aceita. Vazio, nos dois: nenhum
// repo só leitura, e qualquer `dono/nome` válido que o gh/git da pessoa clone.
// `esperarTestes: true` (canal `main`, pastas separadas): o commit só sobe com o `testes.yml` verde no GitHub, sem a espera de 10 min.
// `voltarSozinho: true` (pastas separadas): o deploy que derruba o painel ou o gateway volta ao commit anterior. ops/operacao/deploy.mjs.
// `modulos` liga as peças da fase 2, uma a uma ({ "pessoas": true }); o que não está lá, ou não é true, fica desligado.
import { readFileSync } from "node:fs";
import { join, posix } from "node:path";
import { registrarErro } from "./erros.mjs";
import { raizDoWorkspace } from "./raizes.mjs";
import { FUSO_PADRAO, fusoValido } from "./fuso.mjs";

export const MODULOS = Object.freeze([
  "pessoas", "fila", "whatsapp", "telegramMultipessoa", "memoriaProjetos", "coletaFontes",
  "entrevista", "voz", "rotinas", "promocaoMemoria", "contasClaude", "desenvolvedor", "telegramAgentes", "subagentes",
  // Ligado pelo painel quando alguém conecta o próprio WhatsApp (ops/conexoes/whatsapp-pessoal); `false` escrito à mão esconde a conexão.
  "whatsappPessoal", "rotinasEvento", "guardarSkill", "prospeccao",
]);

export const OCULTAVEIS = Object.freeze(["tela", "whatsapp", "telegram"]);

export const PADRAO_CLIENTE = Object.freeze({
  nome: "Brain",
  prefixoUnits: "brain-",
  rotuloMac: "dev.brain.",
  projetoBanco: "brain-banco",
  pastaDados: ".local/share/brain",
  prefixoBranch: "claude",
  canalMotor: "estavel",
  esperarTestes: false,
  voltarSozinho: false,
  usuarioSsh: null,
  ocultar: Object.freeze([]),
  terminal: true,
  claudeSemTerminal: false,
  local: false,
  perfil: null,
  idioma: "pt",
  // Quem lê o fuso é ops/comum/fuso.mjs. null: instalação nova, à espera do fuso do aparelho do dono (site/publico/fuso.mjs).
  fuso: FUSO_PADRAO,
  modulos: Object.freeze({}),
  repos: Object.freeze({ soLeitura: Object.freeze([]), donos: Object.freeze([]) }),
  // `donosMain`: donos cujo card pode ir direto na main; `orgsBarradas`: donos que nunca vão; `qaBarrado`: repos cujo card trava
  // ao chegar no QA (decisão 1 de 10 dez: um repo só leitura espera o ambiente de teste). Vazios no padrão: o cliente diz.
  // `sensivel` (opcional): prefixos de caminho que, mexidos por um card, pedem a conferência completa (ops/esteira/nivel.mjs).
  esteira: Object.freeze({ donosMain: Object.freeze([]), orgsBarradas: Object.freeze([]), qaBarrado: Object.freeze([]) }),
});

const texto = (v) => typeof v === "string" && v.trim() !== "";
const listaDeTextos = (v) => Array.isArray(v) && v.every(texto);
// Mesmo formato do `repoValido` da esteira (sem importar a esteira aqui): dono do GitHub e nome sem "..", sem "-" na frente.
const SLUG = /^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?\/[A-Za-z0-9._][A-Za-z0-9._-]*$/;
const DONO = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;
const slugs = (v) => Array.isArray(v) && v.every((s) => typeof s === "string" && SLUG.test(s) && !s.includes("..") && s.split("/")[1] !== ".");
const donos = (v) => Array.isArray(v) && v.every((d) => typeof d === "string" && DONO.test(d));
const REGRAS = {
  nome: texto,
  prefixoUnits: (v) => typeof v === "string" && /^[a-z][a-z0-9-]*-$/.test(v),
  rotuloMac: (v) => typeof v === "string" && /^[a-z][a-z0-9.-]*\.$/.test(v),
  projetoBanco: (v) => typeof v === "string" && /^[a-z0-9][a-z0-9_-]*$/.test(v),
  pastaDados: (v) => texto(v) && !posix.isAbsolute(v) && !/^[A-Za-z]:/.test(v) && !v.split(/[\\/]/).includes(".."),
  prefixoBranch: (v) => typeof v === "string" && /^[a-z0-9][a-z0-9-]*$/.test(v),
  canalMotor: (v) => v === "estavel" || v === "main",
  esperarTestes: (v) => typeof v === "boolean",
  voltarSozinho: (v) => typeof v === "boolean",
  terminal: (v) => typeof v === "boolean",
  claudeSemTerminal: (v) => typeof v === "boolean",
  local: (v) => typeof v === "boolean",
  perfil: (v) => typeof v === "string" && /^[a-z][a-z0-9-]{0,39}$/.test(v),
  idioma: (v) => v === "pt" || v === "en",
  fuso: (v) => v === null || fusoValido(v),
  ocultar: (v) => Array.isArray(v) && v.every((x) => OCULTAVEIS.includes(x)),
  repos: (v) => v !== null && typeof v === "object" && !Array.isArray(v) && (v.soLeitura === undefined || slugs(v.soLeitura)) && (v.donos === undefined || donos(v.donos)),
  esteira: (v) => v !== null && typeof v === "object" && !Array.isArray(v) && listaDeTextos(v.donosMain) && listaDeTextos(v.orgsBarradas) && (v.qaBarrado === undefined || listaDeTextos(v.qaBarrado)) && (v.sensivel === undefined || listaDeTextos(v.sensivel)),
  usuarioSsh: (v) => v === null || (typeof v === "string" && /^[^@\s]+@[^@\s]+$/.test(v)),
};

const copiarRepos = (v) => ({ soLeitura: [...(v.soLeitura ?? [])], donos: [...(v.donos ?? [])] });
const copiarEsteira = (v) => ({ donosMain: [...v.donosMain], orgsBarradas: [...v.orgsBarradas], qaBarrado: [...(v.qaBarrado ?? PADRAO_CLIENTE.esteira.qaBarrado)], ...(v.sensivel && { sensivel: [...v.sensivel] }) });

export function lerCliente(raiz = raizDoWorkspace(), { registrar = registrarErro } = {}) {
  const { cliente, problemas } = analisarCliente(raiz);
  for (const { frase } of problemas) {
    try { registrar(raiz, { origem: "agente", tipo: "cliente-invalido", frase, unico: true }); } catch { /* log indisponível */ }
  }
  return cliente;
}

// O que está errado no config/cliente.json, um item por campo trocado pelo padrão ({ campo, frase }); `campo` é "arquivo"
// quando o arquivo inteiro não serve. Sem arquivo não é problema. O vigia e a Saúde do painel leem isto (ops/operacao/vigia.mjs).
export const problemasDoCliente = (raiz = raizDoWorkspace()) => analisarCliente(raiz).problemas;

// O problema em linguagem de gente, com o arquivo e o campo. `repos` e o arquivo ilegível vêm antes: com eles a trava dos repos
// só leitura fica desligada (repos.soLeitura vazio), e isso é segurança.
const CONSEQUENCIA = {
  repos: "a trava dos repos só leitura está desligada",
  esteira: "as regras da esteira (o que vai direto na main, o que nunca vai, o que trava no QA) voltaram ao padrão",
  modulos: "as peças com erro ficaram desligadas",
  terminal: "o terminal do dono voltou ao padrão (ligado)",
};
export const campoDeSeguranca = (campo) => campo === "arquivo" || campo === "repos";
export function avisoDoCliente(campo) {
  if (campo === "arquivo") return "A config do cliente (config/cliente.json) não abre: tudo voltou ao padrão e a trava dos repos só leitura está desligada.";
  return `A config do cliente (config/cliente.json) tem um erro no campo ${campo}: ${CONSEQUENCIA[campo] ?? "ele voltou ao padrão"}.`;
}

function analisarCliente(raiz) {
  const problemas = [];
  const avisar = (campo, frase) => { if (!problemas.some((p) => p.campo === campo && p.frase === frase)) problemas.push({ campo, frase }); };
  let dado = {};
  try {
    dado = JSON.parse(readFileSync(join(raiz, "config", "cliente.json"), "utf8"));
  } catch (e) {
    if (e.code !== "ENOENT") avisar("arquivo", `config/cliente.json não é JSON válido: ${e.message}`);
    return { cliente: { ...PADRAO_CLIENTE }, problemas };
  }
  if (!dado || typeof dado !== "object" || Array.isArray(dado)) {
    avisar("arquivo", "config/cliente.json não é um objeto");
    return { cliente: { ...PADRAO_CLIENTE }, problemas };
  }
  const cliente = { ...PADRAO_CLIENTE };
  for (const [campo, valido] of Object.entries(REGRAS)) {
    if (!(campo in dado)) continue;
    if (valido(dado[campo])) cliente[campo] = campo === "esteira" ? copiarEsteira(dado[campo]) : campo === "repos" ? copiarRepos(dado[campo]) : dado[campo];
    else avisar(campo, `config/cliente.json: ${campo} inválido (${JSON.stringify(dado[campo])}); vale ${JSON.stringify(PADRAO_CLIENTE[campo])}`);
  }
  cliente.modulos = lerModulos(dado.modulos, (frase) => avisar("modulos", frase));
  return { cliente, problemas };
}

function lerModulos(bruto, avisar) {
  if (bruto === undefined) return {};
  if (!bruto || typeof bruto !== "object" || Array.isArray(bruto)) {
    avisar(`config/cliente.json: modulos inválido (${JSON.stringify(bruto)}); vale tudo desligado`);
    return {};
  }
  const ligados = {};
  for (const [nome, valor] of Object.entries(bruto)) {
    if (!MODULOS.includes(nome)) avisar(`config/cliente.json: módulo desconhecido (${JSON.stringify(nome)}); ignorado`);
    else if (typeof valor !== "boolean") avisar(`config/cliente.json: modulos.${nome} não é true nem false (${JSON.stringify(valor)}); fica desligado`);
    else if (valor) ligados[nome] = true;
  }
  return ligados;
}

// O Chat tem Claude Code: com shell (terminal) ou no modo sem shell do app de desktop.
export const claudeNoChat = (c) => c.terminal === true || c.claudeSemTerminal === true;

export const moduloLigado = (nome, raiz = raizDoWorkspace()) => lerCliente(raiz).modulos[nome] === true;

export const containerDoBanco = (c) => `${c.projetoBanco}-banco-1`;
export const pastaNavegador = (c, casa) => posix.join(casa, c.pastaDados, "navegador");
// Pasta de trabalho do agente de Prospecção: busca, prints e prévias, fora do git.
export const pastaDaProspeccao = (c, casa, agente) => posix.join(casa, c.pastaDados, "prospeccao", agente);
export const pastaNavegadorClaudeCode = (c, casa) => posix.join(casa, c.pastaDados, "navegador-claude-code");

// Perfil do OpenClaw desta instalação: BRAIN_PERFIL, senão o do cliente.json, senão vazio (perfil padrão).
export function perfilDoOpenClaw({ env = process.env, raiz } = {}) {
  return env.BRAIN_PERFIL || lerCliente(raiz ?? raizDoWorkspace({ env })).perfil || "";
}
