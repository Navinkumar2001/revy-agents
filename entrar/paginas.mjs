// As três páginas do endereço, com a cara da tela de entrar do painel: o CSS, as fontes e o desenho são os de site/publico (montar.mjs os
// copia). Sem script nenhum.
const FRASES = {
  pt: { lang: 'pt-BR', titulo: 'Entrar · Revy Agents', frase: 'Seu time já está trabalhando.', entrarEm: 'Entrar em', continuar: 'Continuar', indo: 'Entrando…', erro: 'Volte ao Revy Agents e clique no botão do Google de novo.' },
  en: { lang: 'en', titulo: 'Sign in · Revy Agents', frase: 'Your team is already at work.', entrarEm: 'Sign in to', continuar: 'Continue', indo: 'Signing in…', erro: 'Go back to Revy Agents and click the Google button again.' },
};
// O mesmo logotipo de site/publico/entrar.html.
export const MARCA = '<div class="marca"><svg class="logotipo" viewBox="0 0 165 60" role="img" aria-label="Revy"><g transform="translate(0 43.2) scale(.072)"><path d="M60 -60V-330A190 190 0 0 1 250 -520" fill="none" stroke="currentColor" stroke-width="120" stroke-linecap="round"/><circle cx="440" cy="-520" r="70" fill="currentColor"/><path transform="translate(530 0)" fill="currentColor" d="M324 19Q254 19 200.5 -5.0Q147 -29 111.5 -69.5Q76 -110 57.5 -160.5Q39 -211 39 -264V-284Q39 -339 57.5 -389.5Q76 -440 111.0 -480.0Q146 -520 198.5 -543.5Q251 -567 318 -567Q406 -567 466.5 -527.5Q527 -488 559.0 -424.5Q591 -361 591 -286V-232H106V-323H494L442 -281Q442 -330 428.0 -365.0Q414 -400 386.5 -418.5Q359 -437 318 -437Q276 -437 247.0 -418.0Q218 -399 203.0 -362.5Q188 -326 188 -273Q188 -224 202.0 -187.5Q216 -151 246.0 -131.0Q276 -111 324 -111Q368 -111 396.0 -128.0Q424 -145 434 -170H581Q569 -115 534.0 -72.0Q499 -29 446.0 -5.0Q393 19 324 19Z M773.0 0 609.0 -548H774.0L928.0 0ZM823.0 0V-133H984.0V0ZM882.0 0 1015.0 -548H1169.0L1027.0 0Z M1228.0 217V81H1342.0Q1368.0 81 1386.0 74.5Q1404.0 68 1415.0 53.0Q1426.0 38 1433.0 12L1568.0 -548H1720.0L1567.0 44Q1551.0 108 1522.5 146.0Q1494.0 184 1446.5 200.5Q1399.0 217 1326.0 217ZM1400.0 -12V-137H1516.0V-12ZM1334.0 -12 1166.0 -548H1327.0L1486.0 -12Z"/></g></svg><b>agents</b></div>';
const seguro = (texto) => String(texto).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const moldura = (f, passo, cabeca = '') => `<!doctype html>
<html lang="${f.lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="dark">
<meta name="robots" content="noindex">
<title>${f.titulo}</title>
${cabeca}<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<meta name="theme-color" content="#0A0A0A">
<link rel="stylesheet" href="/entrar.css">
</head>
<body>
<section class="cena">
${MARCA}
<p class="frase">${f.frase}</p>
<span class="sol"></span><img src="/personagens/ideias.png" alt="" width="512" height="512">
</section>
<main class="lado">
<div class="passo">
${passo}
</div>
</main>
</body>
</html>
`;

/** Um painel que este navegador ainda não viu: a pessoa diz se é mesmo ali que quer entrar. */
export function paginaDoPainel(idioma, { url, volta, estado, desafio }) {
  const f = FRASES[idioma], campos = Object.entries({ volta, estado, desafio, idioma }).map(([n, v]) => `<input type="hidden" name="${n}" value="${seguro(v)}">`).join('');
  return moldura(f, `<h1>${f.entrarEm} <span class="painel">${seguro(url.host)}</span></h1>
<form method="post" action="/google">${campos}<button type="submit" class="google">${f.continuar}</button></form>`);
}
/** Leva ao Google. */
export const paginaDeIda = (idioma, endereco) => moldura(FRASES[idioma], `<h1>${FRASES[idioma].indo}</h1>`, `<meta http-equiv="refresh" content="0;url=${seguro(endereco)}">\n`);
export const paginaDeErro = (idioma) => moldura(FRASES[idioma], `<h1>${FRASES[idioma].erro}</h1>`);
