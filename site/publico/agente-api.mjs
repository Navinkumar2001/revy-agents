// Chamadas das telas Novo agente e Configurar. `erro.status` leva o código; a mensagem é a do servidor.
async function ler(r) {
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(d.erro || 'Não foi possível concluir.'), { status: r.status });
  return d;
}
export const pegar = (url) => fetch(url, { cache: 'no-store' }).then(ler, () => { throw Object.assign(new Error('O painel não respondeu.'), { status: 0 }); });
export const enviar = (url, csrf, corpo) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Painel-CSRF': csrf }, body: JSON.stringify(corpo) })
  .then(ler, () => { throw Object.assign(new Error('O painel não respondeu.'), { status: 0 }); });
