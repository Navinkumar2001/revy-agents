import { tx } from './idioma.mjs';
import { escapar as esc } from './personagens.mjs';
// Espera do painel. Ação demorada de agente (criar, salvar, apagar): o anel girando e o texto da etapa que o servidor está
// rodando, lido de GET /api/agentes/andamento. Tela carregando: o esqueleto (.osso-tela) dentro das regiões .carrega
// com aria-busy=true (casca.css) até os dados chegarem.

// Decorativo: quem informa é o texto ao lado. Parado (movimento reduzido), continua um arco com o ponto na ponta.
export const anelHtml = (tamanho = 26) => `<svg class="anel" width="${tamanho}" height="${tamanho}" viewBox="0 0 40 40" aria-hidden="true"><circle class="anel-trilha" cx="20" cy="20" r="16"/><g class="anel-gira"><circle class="anel-arco" cx="20" cy="20" r="16" pathLength="100" stroke-dasharray="30 70" transform="rotate(-90 20 20)"/><circle class="anel-ponto" cx="20" cy="4" r="2.8" transform="rotate(108 20 20)"/></g></svg>`;

// Trava o botão na hora (clique duplo não manda duas vezes) e só mostra o anel depois de 150 ms, para não piscar.
export async function ocupar(botao, frase, fazer) {
  if (botao.getAttribute('aria-busy') === 'true') return;
  const antes = botao.innerHTML, largura = botao.offsetWidth, estava = botao.disabled;
  botao.disabled = true; botao.setAttribute('aria-busy', 'true');
  const mostra = setTimeout(() => { botao.style.minWidth = `${largura}px`; botao.innerHTML = `${anelHtml(18)}${frase ? `<span>${esc(frase)}</span>` : ''}`; if (!frase) botao.setAttribute('aria-label', botao.getAttribute('aria-label') ?? tx('Carregando')); }, 150);
  try { return await fazer(); }
  finally {
    clearTimeout(mostra);
    if (botao.isConnected) { botao.removeAttribute('aria-busy'); botao.disabled = estava; botao.innerHTML = antes; botao.style.minWidth = ''; }
  }
}

const APOIO = { validar: tx('O gateway confere a config inteira antes de ligar o agente.') };
// getRandomValues funciona fora de https (randomUUID não); 32 hex cabe no formato que o servidor aceita.
const novoPedido = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');

// Mostra em `regiao` (role=status) o anel e `primeira` na hora; chama `enviar(pedido)` e, enquanto ele não volta, lê a
// etapa a cada 500 ms. Ao terminar (certo ou errado) esvazia a região e devolve ou relança o resultado do `enviar`.
// `manter: true` deixa o anel quando dá certo, para quem troca de página em seguida.
// `anel: false` deixa só o texto (o Novo agente põe o anel em volta do retrato).
export async function acaoComEtapas(regiao, enviar, { primeira, anel = true, manter = false }) {
  const pedido = novoPedido();
  let chave = null, fim = false;
  const mostrar = (k, texto) => {
    chave = k;
    regiao.innerHTML = `${anel ? anelHtml() : ''}<span class="aguarde-txt"><span class="aguarde-etapa">${esc(texto)}</span>${APOIO[k] ? `<span class="aguarde-apoio">${APOIO[k]}</span>` : ''}</span>`;
  };
  mostrar(null, primeira);
  (async () => {
    for (;;) {
      await new Promise((r) => setTimeout(r, 500));
      if (fim) return;
      try {
        const { etapa } = await (await fetch(`/api/agentes/andamento?pedido=${pedido}`, { cache: 'no-store' })).json();
        if (!fim && etapa && etapa.chave !== chave) mostrar(etapa.chave, etapa.texto);
      } catch { /* a leitura falhou: o último texto fica */ }
    }
  })();
  let certo = false;
  try { const r = await enviar(pedido); certo = true; return r; } finally { fim = true; if (!certo || !manter) regiao.replaceChildren(); }
}

// Tira o aria-busy das regiões .carrega quando `ler()` termina, certo ou errado: o esqueleto dá lugar ao conteúdo ou
// ao erro que a tela já mostra do jeito dela.
export async function esperarTela(ler) {
  try { return await ler(); } finally { document.querySelectorAll('.carrega[aria-busy=true]').forEach((r) => r.removeAttribute('aria-busy')); }
}
