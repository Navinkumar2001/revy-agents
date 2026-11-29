# Produto
<!-- impeccable:product-schema 1 -->
## Platform
web
## Stack
Node ESM, HTML, CSS e canvas 2D no mapa (SVG só em ícones e marcas); zero dependências no navegador.
## Users
Gustavo, único dono, no Mac onde o agente roda e em outros aparelhos da rede de casa.
## Product Purpose
Ver e conduzir o gustavo-brain: conversar com o agente, aprovar o que ele propõe (anotações, skills, rotinas, edições), explorar skills, rotinas, projetos e conexões, e conferir a saúde do Telegram, do gateway e do consumo.
## Capabilities and Constraints
Autenticação obrigatória em todas as rotas (sessão de 7 dias, 5 tentativas por minuto), POST protegido por CSRF e checagem de origem. O servidor escuta em loopback; `PAINEL_HOST` abre para a rede de casa, sem HTTPS (cookie sem `Secure`; push PWA limitado). Escrita no brain só pela fila de aprovação, com diff e expiração em 72 horas; o editor de skills grava só ao salvar, com revisão SHA-256, conflito explícito e limite de 32 KiB por Markdown. A conversa fica salva no banco local. Chaves ficam no servidor; texto com segredo detectado é recusado. Não há leitura automática de `.env`. Configurado não significa acesso verificado nem serviço saudável. Português brasileiro; teclado, celular e movimento reduzido.
