#!/usr/bin/env node
// Triagem da fase 2: lista os arquivos do workspace do cliente (vanusa-brain) e do motor e classifica
// cada um: igual, só no cliente, só no motor, diferente só no nome do dono/cliente ou diferente de fato.
// Serve para o plano da fase 2 separar o trabalho por peça: cada peça recebe o que vem do cliente
// (so-vanusa), o que o motor já tem (so-motor) e o que difere só no nome (so-nome).
//
// Uso:
//   node ops/operacao/triagem.mjs <workspace-do-cliente> <workspace-do-motor>   imprime o markdown da triagem
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { MODULOS } from "../comum/cliente.mjs";

// Prefixos de caminho por peça (tabela "Peças" da spec da fase 2). Prefixo mais longo vence; o que
// não casa com nenhum é "sem-peca", e "fora" é o que não vem para o motor (vira tarefa do workspace).
export const PECAS = Object.freeze({
  pessoas: ["ops/pessoas/", "site/servidor/pessoas.mjs", "site/publico/pessoas", "ops/conexoes/composio-donas.mjs", "site/servidor/contas-composio.mjs", "site/publico/contas-app.mjs"],
  fila: ["ops/aprovacao/"],
  whatsapp: ["ops/whatsapp/", "site/servidor/whatsapp.mjs"],
  memoriaProjetos: ["ops/empresa/fatos.mjs", "ops/empresa/memoria.mjs", "ops/empresa/projetos.mjs", "site/servidor/projetos.mjs", "site/publico/fato-texto.mjs"],
  coletaFontes: ["ops/empresa/extrator.mjs", "ops/empresa/coleta-fontes.mjs", "ops/conexoes/fontes-coleta.mjs"],
  pedidos: ["site/publico/pedidos."],
  entrevista: ["ops/skills/"],
  voz: ["ops/voz/", "site/servidor/voz", "site/publico/voz"],
  observabilidade: ["ops/observabilidade/", "site/servidor/grafana.mjs"],
  fora: ["ops/evals/resultados/", "site/.impeccable/", "site/publico/marcas/", "ops/empresa/coleta.mjs", "ops/skills/skills-timesheet-falso.mjs"],
});

// O motor usa nomes genéricos brain-*; o workspace do cliente, gustavo-brain-* ou vanusa-brain-*.
// Normaliza nesta ordem: o prefixo com brain vira só brain-, e o nome solto vira um marcador.
const MARCADOR_DONO = "dono";
const NOME = /(gustavo|vanusa)-brain-/gi;
const NOME_SO = /gustavo|vanusa/gi;

export function classificar(textoVanusa, textoMotor) {
  const vanusa = textoVanusa === null ? null : textoVanusa.replace(/\r\n/g, "\n");
  const motor = textoMotor === null ? null : textoMotor.replace(/\r\n/g, "\n");
  if (vanusa === null && motor === null) return "igual";
  if (vanusa === null) return "so-motor";
  if (motor === null) return "so-vanusa";
  if (vanusa === motor) return "igual";
  const vanusaNormal = vanusa.replace(NOME, "brain-").replace(NOME_SO, MARCADOR_DONO);
  const motorNormal = motor.replace(NOME, "brain-").replace(NOME_SO, MARCADOR_DONO);
  return vanusaNormal === motorNormal ? "so-nome" : "diferente";
}

export function pecaDe(caminho) {
  let peca = "sem-peca";
  let comprimento = 0;
  for (const [nome, prefixos] of Object.entries(PECAS)) {
    for (const prefixo of prefixos) {
      if (caminho.startsWith(prefixo) && prefixo.length > comprimento) {
        peca = nome;
        comprimento = prefixo.length;
      }
    }
  }
  return peca;
}

// Arquivos do git (não do disco): o ls-files lista o índice e o filtro fica em ops/ e site/.
const arquivosNoGit = (raiz) =>
  execFileSync("git", ["ls-files", "-z"], { cwd: raiz, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 64 * 1024 * 1024 })
    .split("\0")
    .filter((c) => c.startsWith("ops/") || c.startsWith("site/"));

// O conteúdo no índice (o mesmo que o ls-files lista); sem o arquivo nele, null.
const textoNoGit = (raiz, caminho) => {
  try {
    return execFileSync("git", ["show", `:${caminho}`], { cwd: raiz, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 64 * 1024 * 1024 });
  } catch {
    return null;
  }
};

export function triar(vanusa, motor) {
  const doVanusa = arquivosNoGit(vanusa);
  const doMotor = arquivosNoGit(motor);
  const temVanusa = new Set(doVanusa);
  const temMotor = new Set(doMotor);
  const caminhos = [...new Set([...doVanusa, ...doMotor])];
  return caminhos.map((caminho) => ({
    caminho,
    classe: classificar(temVanusa.has(caminho) ? textoNoGit(vanusa, caminho) : null, temMotor.has(caminho) ? textoNoGit(motor, caminho) : null),
    peca: pecaDe(caminho),
  }));
}

const CLASSES = ["igual", "so-vanusa", "so-motor", "so-nome", "diferente"];

export function montarMarkdown(linhas) {
  const contagem = Object.fromEntries(CLASSES.map((c) => [c, 0]));
  for (const { classe } of linhas) contagem[classe] += 1;
  const saida = [
    "# Triagem fase 2: vanusa-brain contra o motor",
    "",
    `contagem: ${CLASSES.map((c) => `${c} ${contagem[c]}`).join(" · ")}`,
    "",
  ];
  for (const peca of [...MODULOS.filter((m) => m in PECAS), "sem-peca", "fora"]) {
    saida.push(`## ${peca}`, "", "| caminho | classe |", "| --- | --- |");
    for (const { caminho, classe } of linhas) {
      if (classe !== "igual" && pecaDe(caminho) === peca) saida.push(`| ${caminho} | ${classe} |`);
    }
    saida.push("");
  }
  return saida.join("\n");
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [vanusa, motor] = process.argv.slice(2);
  if (!vanusa || !motor) {
    console.error("uso: node ops/operacao/triagem.mjs <workspace-do-cliente> <workspace-do-motor>");
    process.exit(1);
  }
  console.log(montarMarkdown(triar(vanusa, motor)));
}
