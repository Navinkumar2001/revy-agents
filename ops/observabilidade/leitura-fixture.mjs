// Linhas falsas da tabela `turnos` e um workspace com fuso escolhido, para os testes da tela Monitor.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const COLUNAS = ["quando", "pessoa", "agente", "canal", "motor", "modelo", "sessao", "conversa", "rotina", "card", "etapa", "duracao_ms", "primeira_ms", "entrada", "saida", "cache_lido", "cache_escrito", "custo", "ferramentas", "resultado", "motivo", "erro"];
let n = 0;
/** Grava as linhas (só o que muda do padrão) e devolve os ids, na ordem dada. */
export async function gravarTurnos(banco, linhas) {
  const todas = linhas.map((l) => ({ pessoa: "ana", agente: "revy", canal: "painel", motor: "openclaw", sessao: `s${++n}`, duracao_ms: 1000, resultado: "ok", ferramentas: [], ...l }));
  const { rows } = await banco.consultar(`insert into turnos (${COLUNAS}) select ${COLUNAS} from jsonb_populate_recordset(null::turnos, $1::jsonb) returning id`, [JSON.stringify(todas)]);
  return rows.map((r) => Number(r.id));
}
export async function gravarConversa(banco, { id, pessoa = "ana", titulo = "Conversa", oculta = false }) {
  await banco.consultar("insert into conversas (id, pessoa, titulo, oculta) values ($1, $2, $3, $4)", [id, pessoa, titulo, oculta]);
  return id;
}

/** O relógio da casa neste fuso, até o fim do teste (ops/comum/fuso.mjs lê o config/cliente.json de BRAIN_RAIZ). */
export function noFusoDe(t, fuso) {
  const raiz = mkdtempSync(join(tmpdir(), "monitor-fuso-")), antes = process.env.BRAIN_RAIZ;
  mkdirSync(join(raiz, "config"));
  writeFileSync(join(raiz, "config", "cliente.json"), JSON.stringify({ fuso }));
  process.env.BRAIN_RAIZ = raiz;
  t.after(() => {
    if (antes === undefined) delete process.env.BRAIN_RAIZ; else process.env.BRAIN_RAIZ = antes;
    rmSync(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 });
  });
  return raiz;
}
