// O que o GitHub Actions diz dos testes de um commit da main. Quem usa: o deploy com `esperarTestes` (deploy.mjs) e a suíte
// noturna (suite-noturna.mjs), para não confundir teste que falhou com teste que nem rodou (cota, pagamento, runner).
export const WORKFLOW_DOS_TESTES = "testes.yml";
// Sem ver execução nenhuma do commit por esse tempo (o GitHub não abriu, ou o gh não responde), os testes contam como não rodados.
const SEM_VER_MS = 30 * 60 * 1000;
// Vermelho de verdade. `cancelled` (alguém parou à mão) e `skipped` não são.
const VERMELHAS = new Set(["failure", "timed_out", "startup_failure"]);
export const vermelha = (x) => VERMELHAS.has(String(x?.conclusion ?? ""));

// Os jobs vermelhos de um run (`gh run view --json jobs`). `rodou`: algum deles executou pelo menos um passo; job vermelho sem
// passo nenhum é o GitHub que o recusou.
export function falhasDosJobs(jobs) {
  const falhos = (Array.isArray(jobs) ? jobs : []).filter(vermelha);
  return { nomes: falhos.map((j) => String(j.name)), rodou: falhos.some((j) => j.steps?.length > 0) };
}

// { estado: "verde" | "rodando" | "falhou" | "nao-rodou", ... }. `gh(args)` devolve o JSON lido, ou null se falhou. `antes`: o que a
// rodada anterior devolveu para este sha (poupa a consulta dos jobs); `desde`: quando ele começou a esperar.
export function testesDoCommit({ sha, slug, antes = null, desde, agora, gh }) {
  const semVer = () => {
    if (antes && antes.estado !== "rodando") return antes;
    const visto = antes?.visto ?? desde;
    return agora - Date.parse(visto) >= SEM_VER_MS ? { estado: "nao-rodou" } : { estado: "rodando", visto };
  };
  if (!/^[0-9a-f]{40}$/.test(sha) || !/^\w[\w.-]*\/[\w.-]+$/.test(slug ?? "")) return semVer();
  // Só `push`: a execução de uma PR de fora não vale como teste da main.
  const lista = gh(["run", "list", "--repo", slug, "--workflow", WORKFLOW_DOS_TESTES, "--commit", sha, "--event", "push", "--limit", "5", "--json", "databaseId,attempt,status,conclusion,headSha,createdAt,url"]);
  const run = (Array.isArray(lista) ? lista : []).filter((r) => r?.headSha === sha).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))[0];
  if (!run) return semVer();
  if (run.status !== "completed") return { estado: "rodando", visto: new Date(agora).toISOString() };
  if (run.conclusion === "success") return { estado: "verde" };
  const id = `${run.databaseId}:${run.attempt ?? 1}`;
  if (antes?.run === id) return antes;
  const jobs = vermelha(run) ? gh(["run", "view", String(run.databaseId), "--repo", slug, "--json", "jobs"])?.jobs : [];
  if (!jobs) return semVer();
  const { nomes, rodou } = falhasDosJobs(jobs);
  return { estado: rodou ? "falhou" : "nao-rodou", run: id, link: run.url, ...(rodou && { jobs: nomes }) };
}
