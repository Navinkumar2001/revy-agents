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

// Troca um bilhete pelos cookies de uma sessão. O hash dele chega ao painel por outro caminho e pode atrasar: tenta por uns segundos.
// `cookie`: a sessão que sai no lugar da nova.
export async function entrarComBilhete(origem, bilhete, { cookie = "", buscar = fetch, vezes = 20, pausaMs = 250 } = {}) {
  for (let vez = 1; ; vez++) {
    const r = await buscar(`${origem}/entrar/bilhete`, {
      method: "POST", redirect: "manual", signal: AbortSignal.timeout(10_000),
      headers: { origin: origem, "content-type": "application/x-www-form-urlencoded", ...(cookie && { cookie }) }, body: new URLSearchParams({ bilhete }).toString(),
    });
    const cookies = cookiesDoLogin(r.headers.getSetCookie(), origem);
    if (r.status === 303 && cookies.some((c) => c.name === "painel_sessao")) return cookies;
    if (vez >= vezes) throw new Error(`o painel respondeu ${r.status}`);
    await new Promise((ok) => setTimeout(ok, pausaMs));
  }
}
