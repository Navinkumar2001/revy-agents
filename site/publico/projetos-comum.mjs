// O que a página Projetos, a conversa e as janelas de acesso repetem: a cara do projeto (cor e desenho) e o pedido ao
// servidor com prazo.
import { tx } from './idioma.mjs';
import { lerJson } from './resposta.mjs';
import { escapar as esc } from './personagens.mjs';
export { ocupar } from './espera.mjs';

export const svg = (d, classe = '') => `<svg viewBox="0 0 24 24" aria-hidden="true"${classe ? ` class="${classe}"` : ''}>${d}</svg>`;
export const I = {
  terminal: '<rect x="3" y="4.500" width="18" height="15" rx="3"/><path d="m7 9.500 3 2.500-3 2.500M13 15h4"/>',
  volta: '<path d="m15 5-7 7 7 7"/>', seta: '<path d="m9 5 7 7-7 7"/>', x: '<path d="m6 6 12 12M18 6 6 18"/>', mais: '<path d="M12 5v14M5 12h14"/>', certo: '<path d="m6 12.5 4 4 8-9"/>',
  lixo: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>', lapis: '<path d="m4 20 1-4.5L16 4.500l3.500 3.500L8.500 19ZM13.500 7l3.500 3.500"/>', troca: '<path d="M4 9a8 8 0 0 1 14-3l2 2M20 4v4h-4M20 15a8 8 0 0 1-14 3l-2-2M4 20v-4h4"/>',
  cadeado: '<rect x="5" y="11" width="14" height="9" rx="2.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>', brilho: '<path d="m12 3 2 6 7 3-7 2-2 7-3-7-6-2 6-3Z"/>', olho: '<path d="M2.5 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12Z"/><circle cx="12" cy="12" r="3"/>',
  conversa: '<path d="M4 5h16a1.5 1.5 0 0 1 1.5 1.5v9A1.5 1.5 0 0 1 20 17h-8l-5 4v-4H4a1.5 1.5 0 0 1-1.5-1.5v-9A1.5 1.5 0 0 1 4 5Z"/>', regra: '<path d="M6 3h11a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6ZM6 3v18M10 8h5M10 12h5"/>', soltar: '<path d="M12 15V4m-4 4 4-4 4 4M4 15v3.500A1.500 1.500 0 0 0 5.500 20h13a1.500 1.500 0 0 0 1.500-1.500V15"/>',
  fato: '<path d="M7 3.500h10a1 1 0 0 1 1 1V20l-6-4-6 4V4.500a1 1 0 0 1 1-1Z"/>', adiar: '<circle cx="12" cy="12" r="8.500"/><path d="M12 8v4l3 2"/>', baixar: '<path d="M12 4v11m-4-4 4 4 4-4M5 20h14"/>',
  calendario: '<rect x="3.500" y="5" width="17" height="15" rx="3"/><path d="M3.500 10h17M8 3v4m8-4v4"/>', foto: '<rect x="3" y="6" width="18" height="14" rx="3"/><circle cx="12" cy="13" r="3.500"/><path d="M8.500 6 10 3.500h4L15.500 6"/>',
};

export const DESENHOS = {
  codigo: '<path d="m8 7-5 5 5 5m8-10 5 5-5 5M14 4l-4 16"/>', rede: '<circle cx="12" cy="12" r="2.8"/><circle cx="5" cy="5.500" r="2"/><circle cx="19" cy="5.500" r="2"/><circle cx="5" cy="18.500" r="2"/><circle cx="19" cy="18.500" r="2"/><path d="m6.500 7 3.300 3M17.500 7l-3.300 3M6.500 17l3.300-3M17.500 17l-3.300-3"/>',
  maleta: '<rect x="3" y="7.500" width="18" height="12.500" rx="2.500"/><path d="M8.500 7.500V6a1.800 1.800 0 0 1 1.800-1.800h3.400A1.800 1.800 0 0 1 15.500 6v1.500M3 13h18M12 12v2"/>', capelo: '<path d="M12 4.500 2 9l10 4.500L22 9Z"/><path d="M6 11v5c1.700 1.700 3.700 2.500 6 2.500s4.300-.8 6-2.500v-5M22 9v5.500"/>',
  coracao: '<path d="M12 20S3.500 15.200 3.500 9.300A4.500 4.500 0 0 1 12 7.200a4.500 4.500 0 0 1 8.500 2.100C20.500 15.200 12 20 12 20Z"/>', casa: '<path d="m3.500 11 8.500-7 8.500 7M5.500 9.500V20h13V9.500M10 20v-5h4v5"/>', lampada: '<path d="M9.500 17.500h5M10 20.500h4M8.700 14.300a6 6 0 1 1 6.600 0c-.6.600-.8 1.3-.8 2.2h-5c0-.9-.2-1.6-.8-2.2Z"/>',
  globo: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.500 2.500 3.800 5.500 3.800 9s-1.3 6.500-3.800 9c-2.500-2.500-3.800-5.500-3.800-9S9.500 5.500 12 3Z"/>', grafico: '<path d="M4 4v16h16M8.500 16v-4M13 16V8M17.500 16v-6"/>', loja: '<path d="M4 9.500V20h16V9.500M3 9l2-5h14l2 5a3 3 0 0 1-6 0 3 3 0 0 1-6 0 3 3 0 0 1-6 0Z"/>',
  livro: '<path d="M12 6.500C10 5 7 4.500 3.500 4.500V18c3.500 0 6.500.5 8.500 2 2-1.500 5-2 8.500-2V4.500C17 4.500 14 5 12 6.500ZM12 6.500V20"/>', foguete: '<path d="M12 2.800c3.300 2.300 4.800 5.700 4.8 9.200l2.200 3.500-3.5.5h-7L5 15.500 7.200 12c0-3.500 1.500-6.900 4.8-9.2ZM10 19l2 2.500 2-2.5"/><circle cx="12" cy="9.800" r="1.8"/>',
  hora: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>', foto: I.foto, caixa: '<path d="m12 3 8.5 4.500v9L12 21l-8.500-4.500v-9ZM3.500 7.500 12 12l8.500-4.500M12 12v9"/>', pasta: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/>',
};
const PALAVRAS = [['codigo', /app|api|c[oó]digo|open|script|software|sistema/], ['globo', /site|web|p[aá]gina|dom[ií]nio/], ['capelo', /faculdade|curso|escola|prova|estud|aula/], ['maleta', /consult|cliente|empresa|trabalho|neg[oó]cio|contrato/], ['coracao', /sa[uú]de|dieta|treino|academia|m[eé]dico/], ['casa', /casa|apart|reforma|mudan/], ['grafico', /finan|dinheiro|gasto|vendas|relat|imposto/], ['loja', /loja|produto|mercado|pedido/], ['livro', /livro|texto|blog|artigo|anota/], ['foguete', /lan[cç]a|startup|campanha/], ['foto', /foto|v[ií]deo|filme|canal|viagem/], ['hora', /hora|agenda|evento|festa/], ['lampada', /ideia|vaga|novo|teste/]];
// Marcas, com a caixa própria de cada uma (o svg() de cima é só para os desenhos de linha).
const marca = (vb, dentro) => `<svg class="logo" viewBox="${vb}" aria-hidden="true">${dentro}</svg>`;
export const LOGOS = {
  revy: marca('-80 -630 670 670', '<path d="M60 -60V-330A190 190 0 0 1 250 -520" fill="none" stroke="currentColor" stroke-width="120" stroke-linecap="round"/><circle class="cheia" cx="440" cy="-520" r="70"/>'),
  github: marca('0 0 24 24', '<path class="cheia" d="M12 .297c-6.630 0-12 5.373-12 12 0 5.303 3.438 9.800 8.205 11.385.6.113.82-.258.82-.577 0-.285-.010-1.040-.015-2.040-3.338.724-4.042-1.610-4.042-1.610C4.422 18.070 3.633 17.700 3.633 17.700c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.070 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.760-1.605-2.665-.3-5.466-1.332-5.466-5.930 0-1.310.465-2.380 1.235-3.220-.135-.303-.540-1.523.105-3.176 0 0 1.005-.322 3.300 1.230.960-.267 1.980-.399 3-.405 1.020.006 2.040.138 3 .405 2.280-1.552 3.285-1.230 3.285-1.230.645 1.653.240 2.873.120 3.176.765.840 1.230 1.910 1.230 3.220 0 4.610-2.805 5.625-5.475 5.920.420.360.810 1.096.810 2.220 0 1.606-.015 2.896-.015 3.286 0 .315.210.690.825.570C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12"/>'),
};
export const figura = (nome) => LOGOS[nome] ?? (Object.hasOwn(DESENHOS, nome ?? '') ? svg(DESENHOS[nome]) : null);
export const desenhoDoNome = (nome) => PALAVRAS.find(([, r]) => r.test(String(nome ?? '').toLowerCase()))?.[0] ?? 'pasta';

export const CORES = ['#7c5cff', '#3b82f6', '#0f9f95', '#2da44e', '#f2c14e', '#e8862e', '#e4572e', '#d6336c'];
export const corDe = (p) => (/^#[0-9A-Fa-f]{6}$/.test(p?.cor ?? '') ? p.cor : '#737373');
export const clara = (cor) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(cor.slice(i, i + 2), 16)); return r * 0.299 + g * 0.587 + b * 0.114 > 165; };

export const urlImagem = (p) => (p?.imagem && p.slug ? `/api/projetos/${encodeURIComponent(p.slug)}/imagem?v=${p.imagem.versao}` : null);
// O que vai dentro do emblema: a imagem, o desenho escolhido, o emoji ou letra de antes, ou o desenho que o nome pede.
export function miolo(p, imagem = urlImagem(p)) {
  if (imagem) return `<img src="${esc(imagem)}" alt="">`;
  if (figura(p?.icone)) return figura(p.icone);
  if (p?.icone) return `<b>${esc(p.icone)}</b>`;
  return svg(DESENHOS[desenhoDoNome(p?.nome)]);
}
// A CSP do painel barra style="": a cor vai em data-cor e `pintarCores` a aplica pelo CSSOM depois do innerHTML.
export const emblema = (p, classe = '', imagem) => `<span class="emb ${classe}${imagem || urlImagem(p) ? ' com-imagem' : ''}" data-cor="${corDe(p)}" aria-hidden="true">${miolo(p, imagem)}</span>`;
export function pintarCores(raiz) {
  for (const e of raiz.querySelectorAll('[data-cor]')) {
    const cor = e.dataset.cor, c = clara(cor);
    for (const [k, v] of [['--p', cor], ['--pt', c ? '#0a0a0a' : '#fff'], ['--fc', c ? cor : `color-mix(in srgb,${cor} 80%,#000)`], ['--ft', c ? '#0a0a0a' : '#fff']]) e.style.setProperty(k, v);
    if (e.classList.contains('cena')) e.classList.toggle('clara', c);
  }
}

export const semResposta = () => tx('O servidor não respondeu. Tente de novo.');
// Todo pedido tem prazo: sem resposta, a tela diz e deixa tentar de novo, em vez de girar para sempre.
export async function pedir(rota, { corpo, csrf, ms = corpo ? 30000 : 15000, keepalive = false } = {}) {
  const corta = new AbortController(), prazo = setTimeout(() => corta.abort(), ms);
  let r, d, falha;
  try {
    r = await fetch(rota, corpo ? { method: 'POST', headers: { 'content-type': 'application/json', 'x-painel-csrf': csrf }, body: JSON.stringify(corpo), signal: corta.signal, keepalive } : { cache: 'no-store', signal: corta.signal });
    d = await lerJson(r).catch((e) => { if (corta.signal.aborted) throw e; falha = e; });
  } catch {
    throw new Error(semResposta());
  } finally { clearTimeout(prazo); }
  if (r.status === 401) { location.href = '/entrar'; throw new Error(tx('Entre novamente.')); }
  if (falha) throw falha;
  if (!r.ok) throw Object.assign(new Error(d.erro || tx('Não foi possível concluir. Tente de novo.')), { status: r.status });
  return d;
}

