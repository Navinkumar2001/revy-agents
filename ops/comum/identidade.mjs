// Identidade do git do Gustavo: todo commit que o servidor faz (Claude Code no Chat e o git-sync do brain: Telegram, painel, timer) sai
// como ele, sem marca de Claude nem de agente (spec de 30 nov 2026). Por repo, porque na Acme ele commita com outro e-mail.
// config/identidade-git.json: { padrao: { nome, email }, repos: { "<dono>/<nome>": { nome, email } } }.
import { readFileSync } from "node:fs";
import { join } from "node:path";

const valida = (i) => i && typeof i.nome === "string" && i.nome.trim() && typeof i.email === "string" && /^[^\s@]+@[^\s@]+$/.test(i.email);

export function identidadeDe(raiz, slug) {
  let config;
  try { config = JSON.parse(readFileSync(join(raiz, "config", "identidade-git.json"), "utf8")); } catch { config = null; }
  if (!valida(config?.padrao)) throw new Error("identidade do git não configurada (config/identidade-git.json)");
  const alvo = String(slug ?? "").toLowerCase();
  const doRepo = Object.entries(config.repos ?? {}).find(([k]) => k.toLowerCase() === alvo)?.[1];
  const i = slug && valida(doRepo) ? doRepo : config.padrao;
  return { nome: i.nome.trim(), email: i.email.trim() };
}

export const ambienteDeAutor = ({ nome, email }) => ({ GIT_AUTHOR_NAME: nome, GIT_AUTHOR_EMAIL: email, GIT_COMMITTER_NAME: nome, GIT_COMMITTER_EMAIL: email });
