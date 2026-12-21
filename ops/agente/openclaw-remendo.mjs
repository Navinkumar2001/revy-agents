// Remendos no dist do OpenClaw instalado, reaplicados a cada subida do gateway. Reinstalar o OpenClaw desfaz os
// remendos; por isso o gateway.sh chama este script. Trecho que não existe mais (versão nova) só gera aviso.
//
// deepseek-v4.1-flash: o OpenClaw só devolve o reasoning_content do DeepSeek ao opencode-go quando o id é
// exatamente deepseek-v4-flash ou deepseek-v4-pro. O nosso deepseek-v4.1-flash fica de
// fora e a API responde 400 "reasoning_content ... must be passed back" no pedido
// seguinte a uma tool (medido em 22 out 2026, igual até a 2026.10.10-beta.3).
//
// texto ao vivo: no openai-completions (DeepSeek, Ember), depois do raciocínio o @openclaw/ai segura todo o texto até o fim da
// mensagem (o partitioner das tags de raciocínio entra em modo estrito) e o OpenClaw também (`isReasoningCompletionsText`):
// o evento `assistant` sai uma vez só, com tudo (OpenClaw 2026.9.6, medido em 20 dez 2026 num gateway descartável com um
// modelo falso que pensa e depois escreve). Dois remendos, sem mudar o que o OpenClaw entrega a canal nenhum nem como ele
// lê o texto: o wrapper do streamFn da tentativa põe `brainRunId` nas opções do modelo, o transporte do completions o leva
// adiante (ele refaz as opções com uma lista fixa), e o stream passa cada pedaço de texto cru, com esse runId, às funções
// que o plugin do brain põe em globalThis[Symbol.for("brain.texto-cru")] (ops/agente/plugin/index.js). Faltando um dos
// três, nada muda.
//
// 410 definitivo: o OpenClaw lê o HTTP 410 como "timeout" e repete o mesmo modelo até 8 vezes (~75 s) dizendo "This is
// usually temporary". O 410 do provedor é o modelo que saiu do ar (20 dez 2026, 2026.9.6): passa a valer como o 404
// (model_not_found), que não repete. 429 e 5xx seguem repetindo.
//
//   node ops/agente/openclaw-remendo.mjs <pasta do binário openclaw>
import { existsSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const REMENDOS = Object.freeze([
  {
    nome: "deepseek-v4.1-flash",
    pacote: "openclaw",
    original: 'model.provider === "opencode-go" && model.id === "deepseek-v4-flash"',
    remendado: 'model.provider === "opencode-go" && (model.id === "deepseek-v4-flash" || model.id === "deepseek-v4.1-flash")',
    aviso: "trecho do opencode-go não encontrado no OpenClaw, remendo do deepseek-v4.1-flash não aplicado (versão nova? ver Resources/opencode-go-limites.md)",
  },
  {
    nome: "runId nas opções do modelo",
    pacote: "openclaw",
    original: "onFirstEventTimeout: optionsWithFirstEvent?.onFirstEventTimeout ?? callbacks.onIdleTimeout\n",
    remendado: "onFirstEventTimeout: optionsWithFirstEvent?.onFirstEventTimeout ?? callbacks.onIdleTimeout,\n\t\t\t\tbrainRunId: attempt.runId\n",
    aviso: "trecho do streamFn da tentativa não encontrado no OpenClaw: no DeepSeek e no Ember o painel mostra o raciocínio ao vivo e a resposta só no fim",
  },
  {
    nome: "runId no stream do completions",
    pacote: "@openclaw/ai",
    original: "\t\t\t\t\tsawStreamDONE: doneDetector.sawDone\n",
    remendado: "\t\t\t\t\tsawStreamDONE: doneDetector.sawDone,\n\t\t\t\t\tbrainRunId: options?.brainRunId\n",
    aviso: "trecho do transporte do completions não encontrado no @openclaw/ai: no DeepSeek e no Ember o painel mostra o raciocínio ao vivo e a resposta só no fim",
  },
  {
    nome: "texto cru ao vivo",
    pacote: "@openclaw/ai",
    original: "const routedDeltas = hasReasoningThinking ? reasoningTagTextPartitioner.push(contentDelta.text)",
    remendado: 'const routedDeltas = ((() => { try { if (options?.brainRunId) for (const f of globalThis[Symbol.for("brain.texto-cru")] ?? []) f(options.brainRunId, contentDelta.text); } catch {} })(), hasReasoningThinking) ? reasoningTagTextPartitioner.push(contentDelta.text)',
    aviso: "trecho do stream do completions não encontrado no @openclaw/ai: no DeepSeek e no Ember o painel mostra o raciocínio ao vivo e a resposta só no fim",
  },
  {
    nome: "410 definitivo",
    pacote: "openclaw",
    original: 'if (status === 410) {\n\t\tif (messageReason === "session_expired" || messageReason === "billing" || messageReason === "auth_permanent" || messageReason === "auth") return messageClassification;\n\t\treturn toReasonClassification("timeout");',
    remendado: 'if (status === 410) {\n\t\tif (messageReason === "session_expired" || messageReason === "billing" || messageReason === "auth_permanent" || messageReason === "auth") return messageClassification;\n\t\treturn toReasonClassification("model_not_found");',
    aviso: "trecho do 410 não encontrado no OpenClaw: modelo que saiu do ar volta a ser repetido até 8 vezes",
  },
]);

// npm com --prefix põe o binário ao lado de node_modules; o runtime do perfil, em node_modules/.bin.
export function pastaDist(pastaBin) {
  const candidatos = [join(pastaBin, "node_modules/openclaw/dist"), join(pastaBin, "../openclaw/dist")];
  try { candidatos.push(join(dirname(realpathSync(join(pastaBin, "openclaw"))), "dist")); } catch { /* sem o binário aqui */ }
  for (const p of candidatos) {
    if (existsSync(p)) return p;
  }
  return null;
}

// O dist de cada pacote remendado: o do openclaw e o do @openclaw/ai, que fica dentro dele (npm -g) ou ao lado (runtime).
export function pastasDosPacotes(distOpenclaw) {
  const pacote = dirname(distOpenclaw);
  const ai = [join(pacote, "node_modules/@openclaw/ai/dist"), join(pacote, "../@openclaw/ai/dist")].find((p) => existsSync(p)) ?? null;
  return { openclaw: distOpenclaw, "@openclaw/ai": ai };
}

// { <nome>: { aplicado, jaEstava } }: arquivos remendados agora e arquivos que já estavam, por remendo. `dist`: a pasta dist do
// openclaw (os remendos do @openclaw/ai vão no dele, ao lado) ou { <pacote>: pasta }.
export function remendar(dist, remendos = REMENDOS) {
  const pastas = typeof dist === "string" ? pastasDosPacotes(dist) : dist;
  const contas = Object.fromEntries(remendos.map((r) => [r.nome, { aplicado: 0, jaEstava: 0 }]));
  for (const [pacote, pasta] of Object.entries(pastas)) {
    const daqui = remendos.filter((r) => (r.pacote ?? "openclaw") === pacote);
    if (!pasta || !daqui.length) continue;
    for (const nome of readdirSync(pasta)) {
      if (!nome.endsWith(".mjs")) continue;
      const arq = join(pasta, nome);
      let texto = readFileSync(arq, "utf8");
      let mudou = false;
      for (const r of daqui) {
        if (texto.includes(r.remendado)) contas[r.nome].jaEstava++;
        if (!texto.includes(r.original)) continue;
        texto = texto.replaceAll(r.original, r.remendado);
        contas[r.nome].aplicado++;
        mudou = true;
      }
      if (mudou) writeFileSync(arq, texto);
    }
  }
  return contas;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dist = pastaDist(process.argv[2] ?? dirname(process.execPath));
  if (!dist) {
    console.error("aviso: dist do OpenClaw não encontrado, remendos não aplicados");
  } else {
    const contas = remendar(dist);
    for (const r of REMENDOS) {
      const { aplicado, jaEstava } = contas[r.nome];
      if (aplicado) console.error(`remendo do ${r.nome} aplicado em ${aplicado} arquivo(s) de ${dist}`);
      else if (!jaEstava) console.error(`aviso: ${r.aviso}`);
    }
  }
}
