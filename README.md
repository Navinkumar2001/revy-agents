# brain-motor (motor da Revy)

O motor da Revy: um agente de IA que conhece o dono, lê os sistemas dele e pede um "sim" antes de agir fora.
O mesmo código serve todo cliente; cada cliente tem um repo de **workspace** (pessoas, skills, projetos, `.env`).
Junta o que antes eram três repos: este, o `elio/revy-motor` (painel Revy) e o `elio/revy-site` (landing).

**Quem mexe no código, humano ou agente, começa pelo [`AGENTS.md`](AGENTS.md):** mapa de pastas, fluxo da mensagem,
como testar, convenções e regras de deploy.

**Para instalar o brain no computador de alguém**, um agente de código segue o [`INSTALAR.md`](INSTALAR.md).

## Rodar

```sh
npm ci
export BRAIN_WORKSPACE=/caminho/absoluto/do/workspace
node --env-file="$BRAIN_WORKSPACE/.env" site/servidor/server.mjs     # painel em 127.0.0.1:8787
bash ops/agente/gateway.sh config validate                           # gera e valida a config do gateway
node ops/operacao/servico.mjs units                                  # units do systemd em <workspace>/estado/systemd
```

## Mais

- `landing/`: a landing da Revy, estática, em https://revy-ai.pages.dev (`landing/README.md`).
- `docs/docker.md`: a Revy inteira com `docker compose up -d`.
- `docs/demo.md`: uma instalação com dados fictícios, para gravar vídeo e mostrar o produto.
- `docs/arquitetura.md`, `docs/glossario.md`: fluxo, permissões e vocabulário.
- `docs/negocio/`, `docs/produto/`: plano 2027 e propostas de produto.
- `docs/motor/painel-revy-dez-2026.md`: notas do painel Revy e dos campos `ocultar` e `terminal`.
- Deploy: a VPS segue o canal de `config/cliente.json` (`canalMotor`); no canal `main`, commit novo espera 10 min
  ou, com `esperarTestes: true`, o `testes.yml` verde no GitHub (`ops/operacao/deploy.mjs`). A VPS do primeiro cliente roda este repo em `~/motor` desde 03/12/2026.
