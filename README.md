# Revy · site

Landing page da Revy: agentes de IA sob medida, pessoais e para empresas.
"Seu agente, no seu servidor, com o seu sim."

HTML, CSS e JS puros, sem build. GSAP + ScrollTrigger e Lenis ficam em `assets/vendor/` (sem CDN).

## Rodar localmente

Qualquer servidor estático serve:

```sh
npx serve public -l 5174
# ou
npx http-server public -p 5173
```

Abra http://localhost:5174.

## Estrutura

```
public/                 tudo o que vai para o ar (e só isso)
  index.html            página única
  favicon.svg             símbolo "r" (segue o tema do sistema)
  css/
    revy-tokens.css       tokens da marca (cópia: não edite aqui, atualize a cópia)
    main.css              layout, componentes e animações em CSS
  js/
    main.js               tema, loader, constelação, scroll, seções animadas
    widgets.js            banner de cookies (LGPD) e chat do site
  assets/
    fonts/                Sora, Manrope e JetBrains Mono (woff2, subset latin, OFL)
    img/                  fotos e telas do produto em AVIF + WebP, em 2 a 3 tamanhos
    logo/                 logo branca (tema escuro) e preta (tema claro)
    video/                vídeo da Revy: 16x9 (desktop) e 9x16 (celular), MP4 + WebM + poster
    vendor/               gsap.min.js, ScrollTrigger.min.js, lenis.min.js
    og.png                imagem de compartilhamento (1200x630)
```

Os arquivos originais (manual de marca, logos em alta, vídeos-fonte, fotos e prints) ficam fora deste repositório, em `../materiais/`.

## Publicar

O site roda num Worker do Cloudflare com arquivos estáticos (`wrangler.jsonc`), servindo só a pasta `public/`:

```sh
npx wrangler deploy
```

Endereço atual: https://revy-site.elio-ferrari-sd.workers.dev

## Trocar o vídeo

Gere os arquivos a partir do MP4 original (o ffmpeg está no PATH):

```sh
ffmpeg -i original-16x9.mp4 -an -vf scale=1280:-2 -c:v libx264 -crf 25 -pix_fmt yuv420p -movflags +faststart public/assets/video/revy-16x9.mp4
ffmpeg -i original-16x9.mp4 -an -vf scale=1280:-2 -c:v libvpx-vp9 -crf 37 -b:v 0 public/assets/video/revy-16x9.webm
ffmpeg -ss 2 -i original-16x9.mp4 -frames:v 1 -vf scale=1280:-2 public/assets/video/revy-16x9-poster.webp
```

Os arquivos vão em `public/assets/video/`. Repita com o 9x16 (largura 720). Os nomes são lidos de `data-wide` e `data-tall` no `<video>` do `index.html`.

## Decisões

- Tema claro é o padrão; o botão do header troca para o escuro (fica salvo em `localStorage`).
- A seção Segurança é sempre o tema oposto ao da página (a inversão do scroll).
- Animações só em `transform` e `opacity`. Revelações usam um único `IntersectionObserver`; o ScrollTrigger fica para pin e scrub.
- `prefers-reduced-motion`: sem pin, scrub, parallax ou Lenis, só fades; o vídeo não toca sozinho.
- O chat do site responde por palavra-chave, sem servidor, e leva ao WhatsApp ou e-mail.
- O banner de cookies só registra a escolha (`localStorage: revy-cookies`) e dispara o evento `revy:consent`. Scripts de análise devem carregar só depois dele.

## Pendências

- Contatos são exemplos: `exemplo@email.com` e `(00) 00000-0000` (`wa.me/5500000000000`).
- Preços: todos `R$ XXX` até a definição.
- Página de privacidade: os links apontam para `#privacidade`, que ainda não existe.
- Logo do Itaú não entrou (não existe no Simple Icons).
