# Política de privacidade

Atualizada em 24 de dezembro de 2026. [In English](PRIVACY.md).

O Revy Agents é um programa livre que roda no seu computador ou no seu servidor. Não existe conta com a gente, nem
telemetria, nem análise de uso, nem anúncio. Não conseguimos ver suas conversas, arquivos ou chaves. O único endereço nosso que ele
usa é o que completa o "Continuar com Google", explicado abaixo, e só se você escolher entrar assim.

## O que fica com você

As conversas, a memória, os arquivos, as rotinas, as tarefas, o banco de dados, os backups e as chaves do `.env` ficam na máquina
onde você instalou o Revy Agents. Se você escolher guardar o workspace num repositório Git, ele vai para o repositório que você indicou.

## O que sai da sua máquina, e quando

Os agentes precisam de serviços de fora para trabalhar. O programa só manda informação para os serviços abaixo quando você os
conecta ou quando a função que precisa deles é usada:

| Serviço | O que vai | Quando |
| --- | --- | --- |
| O provedor do seu modelo de IA (Anthropic, DeepSeek ou outro pelo OpenCode) | A sua mensagem, a conversa e o que o agente precisa da memória, dos arquivos e das ferramentas para responder | Toda vez que um agente trabalha |
| Os apps que você conecta (como Gmail, Agenda, Drive, GitHub, Telegram, WhatsApp ou um servidor MCP) | O que o agente lê, envia ou muda naquele app | Quando você conecta o app e um agente o usa |
| Composio, se você conectar apps por ela | Os pedidos a esses apps e as respostas | Quando um agente usa um app conectado por ela |
| Pesquisa na internet (Parallel por padrão, ou Brave com a sua chave) e as páginas abertas | O que foi pesquisado e o endereço da página | Quando um agente pesquisa ou abre uma página |
| Groq, com a sua chave | O áudio que você grava ou recebe | Quando o áudio vira texto |
| Google Gemini, com a sua chave | O áudio e o texto da chamada | Quando você usa a conversa por voz |
| Google e `entrar.revyapp.com.br`, o nosso endereço | O email e o número da sua conta Google, e o endereço do seu painel | Quando você usa o "Continuar com Google" |
| O serviço de notificação do seu navegador | A notificação, cifrada | Quando você liga as notificações |
| GitHub | O seu endereço IP e a versão do app | O app de computador procura atualização 30 segundos depois de abrir e a cada 4 horas; instalar e atualizar também baixam arquivos |

O Google só devolve a pessoa para um endereço cadastrado antes, por isso o "Continuar com Google" passa por `entrar.revyapp.com.br`, que
entrega a resposta ao seu painel. Esse endereço não guarda nada e não tem registro. Ele deixa um cookie no seu navegador, com um
resumo dos painéis que você já confirmou. Ele roda na Cloudflare. Você pode entrar com senha, ou
[usar um endereço seu](entrar/README.md).

Algumas partes opcionais procuram outros serviços públicos só quando você as usa: o agente de vendas busca fotos no Unsplash e no
Pexels, e a tela de conexões pesquisa o registro público de MCP e carrega os logos dos apps. A instalação também baixa pacotes do
npm e, no Docker, imagens dos registros delas.

O Revy Agents roda outros programas, principalmente o Claude Code (da Anthropic) e o OpenClaw. Eles seguem as configurações e as políticas
de quem os faz, inclusive quanto aos dados de uso que eles mesmos coletem.

Cada serviço tem a própria política, e você escolhe quais usar. Antes de conectar um modelo ou um app, leia o que ele faz com os
dados. Nos modelos de IA, confira na sua conta se as suas conversas podem ser usadas para treino.

## Dados de outras pessoas

Você decide o que os agentes leem, então responde pelos dados de clientes, colegas e contatos que colocar no Revy Agents. Numa empresa,
avise as pessoas que você usa agentes de IA e siga a lei que vale para você, como a LGPD ou o GDPR.

## Ver e apagar os seus dados

Tudo está na sua máquina, então você pode ler, copiar ou apagar a qualquer hora. Para apagar tudo:

- **Docker:** `docker compose down -v` na pasta da Revy.
- **Instalada no computador:** `node ops/operacao/instalar.mjs --desinstalar --apagar-dados`.
- **App de computador:** desinstale nas configurações do sistema e depois apague a pasta do workspace que você escolheu e a pasta de
  dados do app (`%APPDATA%\Revy` no Windows, `~/Library/Application Support/Revy` no Mac).

O que você já mandou para um serviço de fora precisa ser apagado lá.

## O site

O [site](https://revy-agents.g-cherubini.workers.dev) não grava cookies e não tem análise de uso. Ele fica na Cloudflare, e os
downloads no GitHub; os dois processam o seu endereço IP para entregar a página ou o arquivo.

## Mudanças e dúvidas

As mudanças desta página ficam no [histórico](https://github.com/gacherubini/revy-agents/commits/main/PRIVACY.pt.md). Pergunte nas
[Discussões](https://github.com/gacherubini/revy-agents/discussions). Para assunto privado ou vulnerabilidade, siga o
[SECURITY.md](SECURITY.md).
