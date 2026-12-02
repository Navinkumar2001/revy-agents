// Cliente do servidor da prospecção da Lacerda (Baileys na VPS, 127.0.0.1:4777).
// Só conversa com o serviço local. O token nunca é registrado nem devolvido.
const PORTA_PADRAO = 4777;

export function criarProspeccao({ env = process.env, buscar = fetch, tempoMs = 5000 } = {}) {
  const token = env.PROSPECCAO_TOKEN || "";
  const base = `http://127.0.0.1:${Number(env.PROSPECCAO_PORTA) || PORTA_PADRAO}`;

  // TODA falha vira erro normalizado: rede/tempo/corpo estranho = "fora", 401 = "token-invalido".
  async function chamar(caminho, opcoes = {}) {
    try {
      const resposta = await buscar(`${base}${caminho}`, {
        ...opcoes,
        headers: { Authorization: `Bearer ${token}`, ...(opcoes.headers ?? {}) },
        signal: AbortSignal.timeout(tempoMs),
      });
      if (resposta.status === 401) return { erro: "token-invalido" };
      if (!resposta.ok) return { erro: "fora" };
      const corpo = JSON.parse(await resposta.text());
      return corpo !== null && typeof corpo === "object" ? { corpo } : { erro: "fora" };
    } catch {
      return { erro: "fora" };
    }
  }

  return {
    // O /status não exige token no servidor, mas o cliente só fala com o token configurado.
    // O /pedido é tentativa extra: falhar nele não derruba o estado que o /status já deu, e `pedido`
    // fica ausente (quem lê sabe que não deu para ler). Só o 401 nele derruba: com tokens diferentes
    // o /status ainda responde, e a página mostraria "Leia o QR" com um QR que o token não abre.
    async estado() {
      if (!token) return { whatsapp: "fora", erro: "sem-token" };
      const status = await chamar("/status");
      if (status.erro) return { whatsapp: "fora", ...(status.erro === "token-invalido" ? { erro: "token-invalido" } : {}) };
      if (typeof status.corpo?.whatsapp !== "string") return { whatsapp: "fora" };
      const resultado = { whatsapp: status.corpo.whatsapp };
      if (status.corpo.painel !== undefined) resultado.painel = status.corpo.painel;
      const respostas = status.corpo.respostas;
      if (respostas && typeof respostas === "object") {
        resultado.respostas = { ligado: respostas.ligado === true, esperando: Number(respostas.esperando) || 0 };
        if (typeof respostas.modelo === "string") resultado.respostas.modelo = respostas.modelo;
      }
      const pedido = await chamar("/pedido");
      if (pedido.erro === "token-invalido") return { whatsapp: "fora", erro: "token-invalido" };
      if (!pedido.erro) resultado.pedido = { atual: pedido.corpo?.atual, ultimo: pedido.corpo?.ultimo };
      return resultado;
    },

    async qr() {
      if (!token) return null;
      const r = await chamar("/qr");
      return !r.erro && typeof r.corpo?.qr === "string" ? r.corpo.qr : null;
    },

    async pedir(texto, modelo) {
      if (!token) return { erro: "sem-token" };
      const r = await chamar("/pedido", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(modelo ? { texto, modelo } : { texto }),
      });
      return r.erro ? { erro: r.erro } : r.corpo;
    },

    async respostas(ligar, modelo) {
      if (!token) return { erro: "sem-token" };
      const r = await chamar("/respostas", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(modelo ? { ligar: Boolean(ligar), modelo } : { ligar: Boolean(ligar) }),
      });
      return r.erro ? { erro: r.erro } : r.corpo;
    },

    async parar() {
      if (!token) return { erro: "sem-token" };
      const r = await chamar("/parar", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      });
      return r.erro ? { erro: r.erro } : r.corpo;
    },

    async pedido() {
      if (!token) return { erro: "sem-token" };
      const r = await chamar("/pedido");
      return r.erro ? { erro: r.erro } : { atual: r.corpo?.atual, ultimo: r.corpo?.ultimo };
    },
  };
}
