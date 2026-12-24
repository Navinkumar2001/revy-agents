#!/usr/bin/env node
// Sonda do --resume do chat: abre o `claude` DE VERDADE (gasta um pouco da assinatura, modelo haiku) duas vezes na mesma sessão,
// com os argumentos e o ambiente que o painel usa (execucao.mjs, rodar), em cada combinação de:
//   - livre (Acesso completo: ambiente inteiro e a home como --add-dir) ou sem terminal (o padrão do app de desktop: ambiente
//     por allowlist, sem Bash, sem a home);
//   - entrada aberta (stream-json no stdin, o chat desde 20 dez 2026) ou prompt pelo stdin fechado.
// Para cada uma diz se o segundo turno (--resume) achou a sessão do primeiro (--session-id) e onde o transcript ficou.
// Foi escrita para achar por que, no app de desktop no Windows, todo turno dizia "O Claude não achou a conversa anterior".
//
// Uso (na pasta do motor):
//   node ops/claude-code/teste/sonda-retomar.mjs
//   CLAUDE_BIN="%APPDATA%\Revy\claude-code\node_modules\@anthropic-ai\claude-code\bin\claude.exe" node ops/claude-code/teste/sonda-retomar.mjs
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { ondeEstaASessao, rodar, toolsDoChat } from "../execucao.mjs";

const bin = process.env.CLAUDE_BIN || "claude";
const configDir = process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude");
const pasta = mkdtempSync(join(tmpdir(), "sonda-retomar-"));
const casos = [
  { nome: "sem terminal, entrada aberta (o app de desktop)", livre: false, entradaAberta: true },
  { nome: "sem terminal, stdin fechado", livre: false, entradaAberta: false },
  { nome: "livre, entrada aberta (a VPS)", livre: true, entradaAberta: true },
  { nome: "livre, stdin fechado", livre: true, entradaAberta: false },
];

const turno = (caso, sessao, primeira, texto) => rodar({
  bin, cwd: pasta, texto, sessao, primeira, settings: { permissions: { allow: [] } }, livre: caso.livre, leitura: false, mcpConfig: null,
  modelo: "haiku", parciais: true, temSystemdRun: false, entradaAberta: caso.entradaAberta, aoControle: () => {}, aoLida: () => {},
  ...(!caso.livre && { ferramentas: toolsDoChat({ semShell: true }) }),
}).catch((e) => ({ erro: e?.message ?? String(e) }));

try {
  for (const caso of casos) {
    const sessao = randomUUID();
    const a = await turno(caso, sessao, true, "Responda só com a palavra: um");
    const depoisDoPrimeiro = ondeEstaASessao({ configDir, cwd: pasta, sessao });
    const b = await turno(caso, sessao, false, "Responda só com a palavra que você disse antes");
    const achou = !b.erro;
    console.log(`\n# ${caso.nome}`);
    console.log(`  1º turno (--session-id): ${a.erro ? `erro: ${a.erro}` : `ok: ${String(a.texto).trim().slice(0, 40)}`}`);
    console.log(`  depois do 1º: ${depoisDoPrimeiro}`);
    console.log(`  2º turno (--resume): ${achou ? `ok: ${String(b.texto).trim().slice(0, 40)}` : `erro: ${b.erro}`}`);
    console.log(`  => ${achou ? "o --resume achou a sessão" : "O --RESUME NÃO ACHOU A SESSÃO"}`);
  }
} finally {
  rmSync(pasta, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 });
}
