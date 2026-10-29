# Produto
<!-- impeccable:product-schema 1 -->
## Platform
web
## Stack
Node ESM, HTML, CSS e canvas 2D no mapa (SVG só em ícones e marcas); zero dependências. Definido no brief autorizado.
## Users
Dono e Gustavo, durante a preparação e a operação local do agente de escritório.
## Product Purpose
Explorar os perfis cadastrados, seus metadados de atividade, tarefas agendadas, skills e conexões locais sem abrir conversas privadas; revisar e editar os Markdown de skills compartilhadas existentes com salvamento explícito.
## Capabilities and Constraints
O atlas operacional permanece somente leitura. A exceção é o editor de Markdown de skills compartilhadas indexadas: abre na mesma aba, com link de volta ao painel, permite edição manual e propostas por chat com DeepSeek ou OpenCode Go, mostra inclusões e remoções e grava apenas ao acionar Salvar alterações. Não cria skills nem arquivos novos. Autenticação obrigatória em todas as rotas, servidor em loopback, POST protegido por CSRF e checagem de origem quando presente. Salvamento com revisão SHA-256, conflito explícito e troca atômica do arquivo; limite de 32 KiB por Markdown. Rascunhos ficam na memória da aba. A conversa da página Conversa fica salva no navegador, por perfil do dono (até 20 conversas); Nova conversa arquiva a atual no histórico local, e nada disso sobe ao servidor nem entra na pasta da empresa. A IA recebe somente o MD selecionado e sua conversa; sem chave no ambiente do servidor, o chat fica desativado e a edição manual continua disponível. Não há leitura automática de .env, sessões ou conversas privadas. Chaves ficam no servidor; texto com segredos detectados é recusado. Configurado não significa acesso verificado nem serviço saudável. Atividade observada não mede presença online. Português brasileiro; teclado, celular e movimento reduzido.
