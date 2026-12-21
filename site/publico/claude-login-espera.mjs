// Login do Claude que termina sozinho: no PC da pessoa (app de desktop, instalação local) o navegador alcança o
// localhost do CLI e o login acaba sem código. Depois do link, a tela pergunta a /api/claude-contas/esperar até o
// login terminar. Na VPS o CLI espera o código colado: a espera segue em paralelo e vê o fim do mesmo jeito.
// `pedir(rota, corpo)`: o POST com CSRF da tela. `vivo()`: false para parar (a pessoa cancelou ou abriu outro login).
// Devolve o estado da conta ({ estado: 'logado' | … }) quando o login termina, ou null se parou antes.
export async function esperarLoginDoClaude({ pedir, nome, vivo = () => true }) {
  while (vivo()) {
    let r;
    // Login fechado (409), sessão caída ou rede: a espera para; o campo do código continua na tela.
    try { r = await pedir('/api/claude-contas/esperar', { nome }); } catch { return null; }
    if (!vivo()) return null;
    if (r?.fim) return r.estado ?? {};
  }
  return null;
}
