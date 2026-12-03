// O modelo do gateway às vezes chama as tools do brain com o nome do argumento em inglês ou trocado
// (log da VPS, 03/12/2026: `ler` com `path`, `buscar` com `consulta`). Em vez de falhar, o nome conhecido
// vira o certo: só quando o certo é obrigatório e faltou, o apelido veio, e a tool não declara o apelido.
const APELIDOS = {
  caminho: ["path", "file_path", "filepath", "file", "arquivo"],
  texto: ["consulta", "query", "q", "text", "busca", "termo"],
};

export function ajustarArgumentos(args, schema) {
  const props = schema?.properties ?? {};
  const saida = { ...(args ?? {}) };
  for (const certo of schema?.required ?? []) {
    if (saida[certo] !== undefined) continue;
    const apelido = (APELIDOS[certo] ?? []).find((a) => saida[a] !== undefined && !(a in props));
    if (!apelido) continue;
    saida[certo] = saida[apelido];
    delete saida[apelido];
  }
  return saida;
}
