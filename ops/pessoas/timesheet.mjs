// Cliente do timesheet para quem administra o brain: acha o usuário, emite e
// revoga o token de MCP dele, e confere de quem é um token. Usado por
// ops/pessoas/pessoa.mjs. Só HTTP; o fetch entra de fora para os testes não chamarem rede.
//
// O login de admin é feito uma vez, na primeira chamada que precisa dele, e o
// token de acesso fica só em memória. Nenhuma mensagem de erro leva senha nem token.

async function corpoDe(resp) {
  try {
    return await resp.json();
  } catch {
    return {};
  }
}

// Erro de resposta HTTP: o status e o campo `error` do corpo, nada mais.
async function erroHttp(resp) {
  const corpo = await corpoDe(resp);
  const motivo = typeof corpo?.error === "string" ? corpo.error : resp.statusText;
  return Object.assign(new Error(`timesheet respondeu ${resp.status}${motivo ? `: ${motivo}` : ""}`), { status: resp.status });
}

export function clienteTimesheet({ apiUrl, mcpUrl, email, senha, fetch = globalThis.fetch }) {
  const api = apiUrl.replace(/\/+$/, "");
  let acesso;

  async function entrar() {
    if (acesso) return acesso;
    const resp = await fetch(`${api}/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password: senha }),
    });
    if (!resp.ok) throw await erroHttp(resp);
    acesso = (await resp.json()).access_token;
    return acesso;
  }

  async function admin(metodo, caminho, corpo) {
    const resp = await fetch(`${api}${caminho}`, {
      method: metodo,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${await entrar()}` },
      ...(corpo === undefined ? {} : { body: JSON.stringify(corpo) }),
    });
    if (!resp.ok) throw await erroHttp(resp);
    return resp.json();
  }

  // Uma chamada JSON-RPC ao endpoint MCP, com o token da pessoa.
  async function rpc(token, id, method, params) {
    const resp = await fetch(mcpUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
    });
    if (resp.status === 401) throw new Error("token recusado pelo timesheet");
    if (!resp.ok) throw await erroHttp(resp);
    return (await corpoDe(resp)).result ?? {};
  }

  return {
    async acharUsuario(emailUsuario) {
      const alvo = emailUsuario.trim().toLowerCase();
      const usuarios = await admin("GET", "/admin/users");
      const achado = usuarios.find((u) => u.is_active && typeof u.email === "string" && u.email.toLowerCase() === alvo);
      if (!achado) throw new Error(`usuário não encontrado no timesheet: ${emailUsuario}`);
      return { id: achado.id, name: achado.name, email: achado.email, role: achado.role };
    },

    async emitirToken(userId, label) {
      const { id, token } = await admin("POST", "/admin/mcp-tokens", { user_id: userId, label });
      return { id, token };
    },

    async revogarToken(id) {
      await admin("DELETE", `/admin/mcp-tokens/${encodeURIComponent(id)}`);
    },

    // O endpoint é sem sessão; o initialize vai antes só por segurança.
    async quemSouEu(token) {
      await rpc(token, 1, "initialize", { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "brain-ops", version: "1.0.0" } });
      const resultado = await rpc(token, 2, "tools/call", { name: "quem_sou_eu", arguments: {} });
      const texto = resultado.content?.[0]?.text;
      if (resultado.isError || typeof texto !== "string") throw new Error("a tool quem_sou_eu do timesheet não respondeu com a identidade");
      return JSON.parse(texto);
    },
  };
}
