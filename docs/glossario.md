# Glossário

*[In English](en/glossario.md)*

Palavras em português que o código e os commits usam. Uma linha cada; o detalhe está no arquivo indicado.

| Termo | Significa | Onde |
|---|---|---|
| **motor** | Este repo: o código igual para todo cliente. | `AGENTS.md` |
| **workspace** | O repo de dados de um cliente (config, pessoas, skills, projetos, `.env`). | `ops/comum/raizes.mjs` |
| **Revy Agents** | O produto. "Revy" é a forma curta. | `README.md` |
| **Revy** | O agente padrão de cada pessoa; sempre existe. | `ops/agente/agentes.mjs` |
| **dono** | A pessoa com `dono: true` no registro. Um só por instalação. Aprova ações. | `ops/pessoas/pessoa.mjs` |
| **colaborador** | Pessoa do registro que não é o dono. | `ops/pessoas/pessoa.mjs` |
| **agente** | Persona de uma pessoa, com trabalho e contas próprios (`financas`, `vendas`...). | `config/agentes.json` |
| **dona** (da conta) | De quem é uma conta da Composio: `"empresa"` ("Da equipe" na tela, pode chegar a colaboradores pelos agentes) ou o dono ("Só minha", nunca sai dele). | `ops/conexoes/composio-donas.mjs` |
| **entrada** | O id que o gateway usa para um agente: `pessoa` (Revy) ou `pessoa--agente`. | `ops/agente/agentes.mjs` |
| **brain** | A pasta de conhecimento do cliente que o agente lê e propõe mudanças. Nome antigo do motor também. | `ops/empresa/brain.mjs` |
| **proposta** | Mudança no brain sugerida pelo agente; só entra depois do "sim". | `ops/empresa/fila.mjs` |
| **"sim"** | A aprovação do dono antes de ação com efeito fora da conversa. | `ops/aprovacao/aprovacao.mjs` |
| **rotina** | Tarefa agendada que o agente roda no horário. | `ops/aprovacao/rotinas.mjs` |
| **módulo** | Peça ligável em `modulos` de `config/cliente.json`; desligado por padrão. | `ops/comum/cliente.mjs` |
| **esteira** | A linha pedido -> PR do agente Desenvolvedor. | `ops/esteira/` |
| **card** | Um pedido dentro da esteira, com número, estado e diário de eventos. | `ops/esteira/cards.mjs` |
| **origem** | A conversa do chat em que o dono pediu o card; vazia no card aberto pela tela. | `ops/esteira/cards.mjs` |
| **confirmação** | Ação que o chat das tarefas propôs, gravada no servidor; só o clique do dono a cumpre. | `ops/esteira/confirmacoes.mjs` |
| **repo do card** | O `dono/nome` do GitHub em que o card trabalha: vem do pedido ou da pergunta do repo, nunca de uma lista; fixo depois de escolhido. | `ops/esteira/esteira.mjs` |
| **etapa** | Passo do card: `grill`, `produto`, `design`, `dev`, `qa`, `review`, `seguranca`. | `ops/esteira/config.mjs` |
| **rodada** | Uma execução de etapa (um `claude`); só a rodada dona do `despacho` do card grava. | `ops/esteira/esteira.mjs` |
| **volta** | Um ciclo Dev + checagem (ou QA, review) dentro do card. | `ops/esteira/freios.mjs` |
| **freios** | Limites que travam o card: voltas, sem progresso, mesma falha. | `ops/esteira/freios.mjs` |
| **tique** | O despachante periódico da esteira. | `ops/esteira/esteira.mjs` |
| **abrir o app** | Ligar o que entrou na main e mostrá-lo no navegador, pelo cartão verde do chat. Um por instalação. | `ops/esteira/abrir-app.mjs` |
| **receita do app** | Como o app se prepara e liga (`app.json`): o QA escreve, o merge guarda por repo. | `ops/esteira/app-receita.mjs` |
| **porta dos apps** | O endereço separado do painel em que o app abre; só entra quem o abriu pelo painel. | `site/servidor/porta-dos-apps.mjs` |
| **delegação** | A Revy passa um pedido a outro agente da mesma pessoa. | `ops/agente/delegacao.mjs` |
| **ajudante** (subagente) | Cópia do mesmo agente que ele abre no meio do turno para fazer uma parte do pedido, com as permissões dele; só no painel, até 4 por conversa, não abre outro (módulo `subagentes`). | `ops/agente/ajudantes.mjs` |
| **bot do agente** | Bot próprio de um agente no Telegram, ligado pelo token no Configurar (módulo `telegramAgentes`); a Revy segue no bot principal. | `ops/agente/agentes.mjs` |
| **canal** | Telegram, WhatsApp ou painel; por onde a pessoa fala. | `ops/canal/` |
| **aprende com você** | Chave do agente (`aprende`): ele anota sozinho preferências da pessoa, com a linha "Anotei: ..." na conversa. | `ops/empresa/preferencias.mjs` |
