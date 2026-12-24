# site

O painel web: `site/servidor/` (Node, sem framework) serve `site/publico/` (HTML, CSS e JS puros).

## Entradas

- `servidor/server.mjs`: `criarServidor(...)`, as rotas e o `listen`; em produção roda como `brain-painel` (`npm run painel`, porta 8787 local).
- Um módulo por área em `servidor/` (`agente.mjs`, `claude-code.mjs`, `esteira.mjs`, `telegram.mjs`, `skills.mjs`...); o `server.mjs` só liga.
- `publico/`: uma tela = `<tela>.html` + `<tela>.js` + `<tela>.css`; a casca comum é `casca.css`, os tokens da marca `revy-tokens.css`.
- Design: `DESIGN.md` (fonte da verdade visual). Produto e restrições: `PRODUCT.md`.

## Invariantes

- Toda rota exige sessão; POST leva CSRF e checagem de origem. Rota nova segue o padrão das vizinhas no `server.mjs`.
- CSP estrita (`script-src 'self'`): nada de script inline nem CDN. Fontes e bibliotecas ficam locais.
- Tela escondida por `ocultar` ou módulo desligado responde 404 (`ops/comum/cliente.mjs`).
- `publico/` é lido do disco a cada pedido: mudar só ali não reinicia o painel (`planejar` em `ops/operacao/deploy.mjs`).
- Cache do navegador: JS, CSS e imagem citados saem com `?v=` por arquivo (`servidor/versao-estatica.mjs`) e ficam guardados; o service worker (`publico/sw.js` + `sw-cache.js`) abre a página do guardado e atualiza por trás, mas só enquanto a versão dela (`data-versao`) é a que o servidor confirmou há pouco (a barra pergunta a cada 10 s e avisa o worker); depois de um deploy ele busca por trás as telas da barra, para o clique abrir uma vez só (`uma-carga-layout.test.mjs`). Leitura de `/api` só abre do guardado se estiver em `LEITURAS` (`publico/pegar-rapido.mjs`), e o guardado nunca leva o `csrf`. Página nova em `PAGINAS` entra também na lista do `sw-cache.js` (o teste confere).
- Primeira abertura: `servidor/pagina-adiantada.mjs` põe no `<head>` o `modulepreload` de todos os módulos da página (o grafo sai do `versao-estatica.mjs`, nada escrito à mão) e o `preload` das leituras de `/api` em `LEITURAS_CEDO`. Entra ali só o que a página lê SEMPRE ao abrir, com o mesmo endereço, letra por letra; `pagina-adiantada-layout.test.mjs` abre cada página e falha se um link sobra ou um módulo falta.
- Texto de tela em português; monocromático, cor só para estado; nunca mostrar configuração como se fosse acesso verificado.
- Nada do nome do dono em tela ou rota (`ops/comum/sem-gustavo.test.mjs`).

## Testar

`node --test site/servidor/agente.test.mjs` e `node --test site/publico/cartao.test.mjs`. Os `*-layout.test.mjs` abrem o Chrome local
(Playwright) e pulam sem ele; rode-os no PC, nunca na VPS. Regras gerais: `AGENTS.md` da raiz.
