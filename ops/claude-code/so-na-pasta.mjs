// Etapa de um card do chat antes de o dono aprovar o plano: sem terminal, e só grava dentro da pasta do card. A regra mora aqui e vale em
// dois lugares: no hook (so-na-pasta-hook.mjs, que pega os ajudantes) e na resposta do painel ao pedido de permissão (execucao.mjs).
import { lstatSync, realpathSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, sep } from "node:path";
import { PASTA_DOS_ANEXOS } from "../esteira/plano.mjs";

const GRAVA = ["Write", "Edit"];
const LE = ["Read", "Glob", "Grep", "Skill", "ToolSearch", "Agent", "Task"];
// O plugin que o motor carrega na etapa: quem o reescreve muda as instruções da próxima.
const DO_MOTOR = /^(?:skills-do-motor|\..*)$/iu;
// O pedido do Dev chama de "Anexos do dono" o que está ali: a etapa que gravasse nessa pasta falaria por ele. `u`: disco sem caixa junta ſ e s.
const ANEXOS = new RegExp(`^${PASTA_DOS_ANEXOS}$`, "iu");

/** O arquivo fica na pasta do card, de verdade (atalho não vale), e não é do motor nem oculto? */
export function podeGravar(pasta, caminho) {
  if (typeof pasta !== "string" || !isAbsolute(pasta) || typeof caminho !== "string" || !isAbsolute(caminho) || /\p{Cc}/u.test(caminho)) return false;
  // Windows: "arquivo:fluxo" é outro arquivo, escondido no primeiro, e "nome." ou "nome " é o "nome".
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
    return rel !== "" && !isAbsolute(rel) && partes[0] !== ".." && !ANEXOS.test(partes[0]) && !partes.some((p) => DO_MOTOR.test(p) || /[. ]$/.test(p));
  } catch { return false; }
}

/** Por que esta ferramenta não pode rodar, ou null. */
export function porQueNao(pasta, ferramenta, entrada) {
  if (GRAVA.includes(ferramenta)) return podeGravar(pasta, entrada?.file_path) ? null : `Antes de o dono aprovar o plano, só se grava dentro de ${pasta}, menos em ${PASTA_DOS_ANEXOS}/, que é do dono.`;
  return LE.includes(ferramenta) ? null : "Antes de o dono aprovar o plano, esta etapa não tem terminal nem rede.";
}
