# Revy Agents · site

Página de apresentação do Revy Agents, em português (`/`) e inglês (`/en/`). HTML, CSS e JS puros, sem build.

- `public/index.html` e `public/en/index.html`: a página em cada língua.
- `public/js/conversas.js` e `conversas.en.js`: a demo, a comparação, o bloco de empresas e a fábrica de software.
- `public/js/textos.js`: os textos curtos que o `site.js` usa.

Rodar aqui: `npx serve public -l 5174`.

## Publicar

De dentro desta pasta: `npx wrangler pages deploy public --project-name revyapp --branch main`. Só `public/` vai para o ar.

Endereço: https://revyapp.com.br

- `public/_redirects`: as páginas legais do produto que morava neste domínio continuam abrindo.
- O endereço antigo (`revy-agents.g-cherubini.workers.dev`) só leva para o novo: `npx wrangler deploy`, que publica `endereco-antigo/`.
- Voltar atrás: no painel da Cloudflare, Pages, `revyapp`, Deployments, Rollback.
