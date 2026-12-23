// Etapa de um card do chat antes de o dono aprovar o plano: sem terminal, e só grava dentro da pasta do card. A regra mora aqui e vale em
// dois lugares: no hook (so-na-pasta-hook.mjs, que pega os ajudantes) e na resposta do painel ao pedido de permissão (execucao.mjs).
import { lstatSync, realpathSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, sep } from "node:path";

const GRAVA = ["Write", "Edit"];
const LE = ["Read", "Glob", "Grep", "Skill", "ToolSearch", "Agent", "Task"];
// O plugin que o motor carrega na etapa: quem o reescreve muda as instruções da próxima.
const DO_MOTOR = /^(?:skills-do-motor|\..*)$/i;

/** O arquivo fica na pasta do card, de verdade (atalho não vale), e não é do motor nem oculto? */
export function podeGravar(pasta, caminho) {
  if (typeof pasta !== "string" || !isAbsolute(pasta) || typeof caminho !== "string" || !isAbsolute(caminho) || /\p{Cc}/u.test(caminho)) return false;
  // Windows: "arquivo:fluxo" é outro arquivo, escondido no primeiro.
  if (caminho.replace(/^(?:\\\\\?\\)?[A-Za-z]:/, "").includes(":")) return false;
  try {
    const base = realpathSync.native(pasta), faltam = [];
    let existe = caminho;
    // Sobe até o que já existe; o que falta criar vem depois. lstat: atalho quebrado também existe.
    for (;;) {
      try { lstatSync(existe); break; } catch (e) { if (e.code !== "ENOENT") return false; }
      if (dirname(existe) === existe) return false;
      faltam.unshift(basename(existe));
      existe = dirname(existe);
    }
    const rel = relative(base, join(realpathSync.native(existe), ...faltam)), partes = rel.split(sep);
    return rel !== "" && !isAbsolute(rel) && partes[0] !== ".." && !partes.some((p) => DO_MOTOR.test(p));
  } catch { return false; }
}

/** Por que esta ferramenta não pode rodar, ou null. */
export function porQueNao(pasta, ferramenta, entrada) {
  if (GRAVA.includes(ferramenta)) return podeGravar(pasta, entrada?.file_path) ? null : `Antes de o dono aprovar o plano, só se grava dentro de ${pasta}.`;
  return LE.includes(ferramenta) ? null : "Antes de o dono aprovar o plano, esta etapa não tem terminal nem rede.";
}
