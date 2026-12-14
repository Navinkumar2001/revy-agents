# Produto
<!-- impeccable:product-schema 1 -->
## Platform
web
## Stack
Node ESM, HTML, CSS e canvas 2D no mapa (SVG só em ícones e marcas); zero dependências no navegador.
## Users
Pessoas da equipe de uma instalação, cada uma com seu login (dono ou colaborador), no navegador e no celular.
## Product Purpose
Ver e conduzir o brain da instalação: conversar com o agente ou com o Claude Code, escrever direto no brain, aprovar ação externa, ver a tela da VPS, explorar skills, rotinas, projetos e conexões, e conferir a saúde do Telegram, do gateway e do consumo.
## Capabilities and Constraints
Autenticação obrigatória em todas as rotas (sessão de 90 dias, 5 tentativas por minuto), POST protegido por CSRF e checagem de origem. O servidor escuta em loopback. Escrita no brain é direta e commita como o dono; ação externa mostra o cartão e espera o sim. O editor de skills grava só ao salvar, com revisão SHA-256, conflito explícito e limite de 32 KiB por Markdown. A conversa fica salva no banco local. Chaves ficam no servidor; texto com segredo detectado é recusado. Não há leitura automática de `.env`. Configurado não significa acesso verificado nem serviço saudável. Português brasileiro; teclado, celular e movimento reduzido.
