// Pedaços do modo B que o main.mjs usa e que dá para testar sem o Electron.

// Set-Cookie do POST /entrar do painel → cookies para session.cookies.set (só nome=valor, Path, HttpOnly, SameSite e Max-Age).
export function cookiesDoLogin(cabecalhos, origem, { agora = Date.now() } = {}) {
  return cabecalhos.map((linha) => {
    const [par, ...atributos] = String(linha).split(";").map((p) => p.trim());
    const i = par.indexOf("=");
    const cookie = { url: origem, name: par.slice(0, i), value: par.slice(i + 1), path: "/", httpOnly: false, sameSite: "lax" };
    for (const a of atributos) {
      const [nome, valor] = a.split("=");
      if (/^httponly$/i.test(nome)) cookie.httpOnly = true;
      if (/^max-age$/i.test(nome)) cookie.expirationDate = Math.floor(agora / 1000) + Number(valor);
      if (/^path$/i.test(nome)) cookie.path = valor;
    }
    return cookie;
  }).filter((c) => c.name);
}

// A chave que a pessoa cola na primeira abertura é dela: OpenCode Go (DeepSeek) ou a da DeepSeek direto.
const PELA_TELA = ["opencode-go", "deepseek"];
export function provedorDeChave(provedor) {
  if (!PELA_TELA.includes(provedor)) throw new Error("Escolha OpenCode Go ou DeepSeek.");
  return provedor;
}
