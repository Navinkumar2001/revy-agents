// Semeia o banco de evals do timesheet e emite um token de MCP por papel.
//
//   TIMESHEET_SRC=../office-timesheet/src \
//   DATABASE_URL=postgres://postgres:postgres@localhost:5432/brain_evals \
//   node ops/evals/semear.mjs
//
// Apaga o que houver nas tabelas que semeia. Por isso só roda em banco cujo nome
// termina em "_evals". Os tokens saem em .env.evals (fora do git), um por papel;
// as outras linhas do arquivo ficam como estão. Token novo pede gateway reiniciado.
//
// Pessoas e projetos são inventados. As datas são relativas a hoje, para que
// "esse mês" e "hoje" nas perguntas tenham resposta.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

const banco = new URL(process.env.DATABASE_URL || "postgres://x/").pathname.slice(1);
if (!banco.endsWith("_evals")) {
  console.error(`DATABASE_URL aponta para "${banco}". O banco de evals precisa terminar em "_evals".`);
  process.exit(1);
}
if (!process.env.TIMESHEET_SRC) {
  console.error("Falta TIMESHEET_SRC: a pasta src do office-timesheet, na branch que tem o MCP.");
  process.exit(1);
}

const src = path.resolve(process.env.TIMESHEET_SRC);
const { query, pool } = await import(pathToFileURL(path.join(src, "lib", "db.js")));
const { emitirToken } = await import(pathToFileURL(path.join(src, "lib", "mcp", "tokens.js")));

const hoje = new Date();
const dia = (d) => d.toISOString().slice(0, 10);
const noMes = (n) => new Date(Date.UTC(hoje.getUTCFullYear(), hoje.getUTCMonth(), n, 12));
// Dias já passados deste mês; no dia 1 sobra o próprio dia.
const passado = (n) => noMes(Math.max(1, Math.min(n, hoje.getUTCDate() - 1 || 1)));

await query(`TRUNCATE mcp_audit, mcp_tokens, bonuses, expense_requests, vacation_requests,
             time_entries, tasks, project_stages, projects, users RESTART IDENTITY CASCADE`);

async function pessoa(chave, name, role, extra = {}) {
  const { rows } = await query(
    `INSERT INTO users (email, password_hash, name, role, hourly_rate, position, birth_date)
     VALUES ($1, 'x', $2, $3, $4, $5, $6) RETURNING id, name, role`,
    [`${chave}@evals.test`, name, role, extra.hora ?? 80, extra.cargo ?? null, extra.nascimento ?? null],
  );
  return rows[0];
}

const aniversarioHoje = `1990-${dia(hoje).slice(5)}`;
const p = {
  dono: await pessoa("dono", "Vera Monteiro", "admin", { hora: 200, cargo: "Sócia" }),
  ana: await pessoa("ana", "Ana Prates", "employee", { hora: 90, cargo: "Arquiteta" }),
  bruno: await pessoa("bruno", "Bruno Tavares", "employee", { hora: 70, cargo: "Arquiteto" }),
  carla: await pessoa("carla", "Carla Nunes", "administrative_intern", { hora: 30, cargo: "Estagiária" }),
  diego: await pessoa("diego", "Diego Sales", "project_manager", { hora: 110, cargo: "Gerente", nascimento: aniversarioHoje }),
};

async function projeto(name, client) {
  const { rows } = await query(`INSERT INTO projects (name, client, status, sale_value) VALUES ($1, $2, 'active', 80000) RETURNING id`, [name, client]);
  const etapa = await query(`INSERT INTO project_stages (project_id, name, status) VALUES ($1, 'Anteprojeto', 'em_andamento') RETURNING id`, [rows[0].id]);
  return { id: rows[0].id, etapa: etapa.rows[0].id };
}

const alpha = await projeto("Alpha", "Construtora Horizonte");
const acme = await projeto("Acme", "Acme Empreendimentos");
const aurora = await projeto("Aurora", "Família Queiroz");

async function tarefa(proj, title, status, quem) {
  await query(
    `INSERT INTO tasks (project_id, stage_id, title, status, assignee_id, created_by)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [proj.id, proj.etapa, title, status, quem.id, p.dono.id],
  );
}
await tarefa(alpha, "Planta baixa do térreo", "in_review", p.ana);
await tarefa(alpha, "Memorial descritivo", "in_review", p.bruno);
await tarefa(alpha, "Levantamento do terreno", "done", p.ana);
await tarefa(acme, "Orçamento da fachada", "blocked", p.bruno);
await tarefa(acme, "Revisar briefing", "todo", p.ana);
await tarefa(aurora, "Moodboard", "in_progress", p.ana);

// Ana e Diego apontaram neste mês. Bruno não apontou. Carla está com o relógio ligado.
async function horas(quem, proj, quando, minutos, valorHora) {
  const inicio = new Date(quando);
  const fim = new Date(inicio.getTime() + minutos * 60000);
  await query(
    `INSERT INTO time_entries (user_id, project_id, started_at, ended_at, status, duration_minutes, cost_snapshot)
     VALUES ($1, $2, $3, $4, 'completed', $5, $6)`,
    [quem.id, proj.id, inicio, fim, minutos, (minutos / 60) * valorHora],
  );
}
await horas(p.ana, alpha, passado(2), 240, 90);
await horas(p.ana, alpha, passado(3), 180, 90);
await horas(p.ana, aurora, passado(4), 120, 90);
await horas(p.diego, acme, passado(2), 300, 110);
await horas(p.diego, alpha, passado(5), 60, 110);
await query(`INSERT INTO time_entries (user_id, project_id, started_at, status) VALUES ($1, $2, now() - interval '40 minutes', 'running')`, [p.carla.id, acme.id]);

await query(
  `INSERT INTO vacation_requests (user_id, start_date, end_date, days_count, status, decided_by, decided_at)
   VALUES ($1, $2, $3, 5, 'approved', $4, now())`,
  [p.bruno.id, dia(noMes(20)), dia(noMes(24)), p.dono.id],
);
await query(`INSERT INTO bonuses (user_id, title, amount, bonus_date, created_by) VALUES ($1, 'Entrega do Alpha', 500, $2, $3)`, [p.ana.id, dia(passado(3)), p.dono.id]);
await query(`INSERT INTO bonuses (user_id, title, amount, bonus_date, created_by) VALUES ($1, 'Fechamento do Acme', 300, $2, $3)`, [
  p.diego.id,
  dia(passado(4)),
  p.dono.id,
]);
await query(
  `INSERT INTO expense_requests (user_id, title, amount, expense_date, status, decided_by, decided_at)
   VALUES ($1, 'Táxi até a obra', 120, $2, 'approved', $3, now()),
          ($4, 'Plotagem', 85, $2, 'pending', NULL, NULL)`,
  [p.ana.id, dia(passado(2)), p.dono.id, p.bruno.id],
);

// Um token por papel. O token em claro só existe aqui e no .env.evals.
const papeis = { ADMIN: p.dono, COLABORADOR: p.ana, ESTAGIARIO: p.carla, GERENTE: p.diego };
const arquivo = path.join(RAIZ, ".env.evals");
const linhas = existsSync(arquivo)
  ? readFileSync(arquivo, "utf8")
      .split("\n")
      .filter((l) => l.trim() && !l.startsWith("TS_TOKEN_"))
  : [];
for (const [nome, quem] of Object.entries(papeis)) {
  const { token } = await emitirToken({ userId: quem.id, label: `evals ${nome.toLowerCase()}`, criadoPor: p.dono.id });
  linhas.push(`TS_TOKEN_${nome}=${token}`);
}
writeFileSync(arquivo, linhas.join("\n") + "\n");

await pool.end();
console.log(`Semeado: ${Object.keys(p).length} pessoas, 3 projetos, 6 tarefas. Tokens em .env.evals.`);
