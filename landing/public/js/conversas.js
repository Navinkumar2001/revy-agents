// O roteiro da demo. Cada agente tem conversas prontas: `pede` é a sugestão, `chaves` acham a conversa quando a pessoa
// escreve do jeito dela, e `faz` são os passos: passo (trabalho), diz (resposta), pedido (espera o "sim") e aviso (outro
// agente chama). Tudo inventado.
export const AGENTES = {
  revy: { nome: "Revy", papel: "Agente principal", oi: "Oi! Eu cuido do seu dia e chamo os outros quando precisa. O que você quer resolver?", conversas: [
    { pede: "O que eu tenho hoje?", chaves: /hoje|dia|agenda|tenho/i, faz: [
      { passo: "Leu a sua agenda" }, { passo: "Leu 14 emails novos" },
      { diz: "Hoje está tranquilo:<ul><li><b>10h30</b> Reunião com a Marina</li><li><b>15h</b> Dentista, na Rua Augusta</li><li>A <b>conta de luz</b> vence amanhã</li></ul>" },
      { aviso: "financas", texto: "A conta de luz está pronta para agendar." }] },
    { pede: "Responde a Marina que eu vou", chaves: /marina|respond|email|vou/i, faz: [
      { passo: "Achou a sua conversa com a Marina" }, { passo: "Escreveu do seu jeito" },
      { passo: "Enviou o email" }, { diz: "Pronto, a Marina já sabe: <b>10h30</b>. Avisei que você leva os números do mês." }] }] },
  financas: { nome: "Vic", papel: "Finanças", oi: "Oi, eu sou a Vic. Olho as contas e aviso antes de vencer.", conversas: [
    { pede: "Onde foi o meu dinheiro?", chaves: /dinheiro|gast|m[eê]s|onde/i, faz: [
      { passo: "Leu 63 lançamentos" }, { passo: "Separou por assunto" },
      { diz: "Em dezembro você gastou <b>R$ 3.240</b>:<div class=\"barras\"><span>Mercado <i data-l=\"100\"></i><b>R$ 1.120</b></span><span>Casa <i data-l=\"83\"></i><b>R$ 930</b></span><span>Transporte <i data-l=\"61\"></i><b>R$ 680</b></span><span>Lazer <i data-l=\"46\"></i><b>R$ 510</b></span></div>" }] },
    { pede: "Manda o resumo para o contador", chaves: /contador|resumo|manda/i, faz: [
      { passo: "Montou o resumo do mês" },
      { pedido: "Enviar o resumo ao contador?", dados: [["Para", "contador@exemplo.com"], ["Anexo", "resumo-dezembro.pdf"]], sim: "Resumo enviado", depois: "Enviado. Quer que eu faça isso todo dia 5?", nao: "Certo, fica guardado aqui." },
      { aviso: "agenda", texto: "Seu dentista é às 15h. Saia às 14h30." }] }] },
  agenda: { nome: "Ana", papel: "Agenda", oi: "Oi, aqui é a Ana. Eu acho o horário e já marco.", conversas: [
    { pede: "Marca um café com o Léo na quinta", chaves: /caf[eé]|l[eé]o|quinta|marca/i, faz: [
      { passo: "Olhou a sua quinta-feira" }, { passo: "Perguntou para a Revy onde vocês costumam ir" },
      { passo: "Criou o evento" }, { diz: "Marcado: <b>quinta, das 16h às 17h</b>, no Café da Praça. O Léo já recebeu o convite." }] },
    { pede: "Tenho uma tarde livre?", chaves: /livre|tarde|folga/i, faz: [
      { passo: "Olhou a semana inteira" }, { diz: "Tem: <b>quarta, a partir das 14h</b>. Se quiser, eu bloqueio para ninguém marcar nada." }] }] },
  trabalho: { nome: "Dev", papel: "Desenvolvedor", oi: "Manda o pedido. Eu planejo, escrevo, testo e entrego a PR.", conversas: [
    { pede: "O botão de entrar não funciona no celular", chaves: /bot[aã]o|entrar|celular|bug|corrig|arrum/i, faz: [
      { passo: "Repetiu o erro numa tela de 390 px" }, { passo: "Mudou 2 arquivos" }, { passo: "Rodou 148 testes, todos passaram" },
      { diz: "Achei. Uma camada invisível ficava <b>por cima do botão</b> em tela estreita. Já corrigi e pus um teste para não voltar." },
      { passo: "Abriu a PR 43" }, { diz: "A <b>PR 43</b> está aberta, com 18 linhas a mais e 4 a menos." }] },
    { pede: "Revisa a PR 42", chaves: /revis|pr\b|42/i, faz: [
      { passo: "Leu 9 arquivos" }, { diz: "Está boa. Só um ponto: em <b>pedido.js</b> o desconto é aplicado duas vezes quando o cupom repete. Quer que eu comente lá?" }] }] },
  prospeccao: { nome: "Nina", papel: "Prospecção", oi: "Eu acho empresas que combinam com o que você vende e faço o primeiro contato.", conversas: [
    { pede: "Ache cafeterias sem site em Porto Alegre", chaves: /caf|site|ach|porto|empresa/i, faz: [
      { passo: "Procurou no mapa" }, { passo: "Abriu 27 páginas" },
      { diz: "Separei as três melhores:<table><tr><td><b>Café Aurora</b></td><td>4,8 estrelas</td></tr><tr><td><b>Grão da Esquina</b></td><td>4,7 estrelas</td></tr><tr><td><b>Casa Moka</b></td><td>4,6 estrelas</td></tr></table>" },
      { passo: "Mandou a primeira mensagem" }, { diz: "Já escrevi para as três. Se responderem, eu te chamo." }] }] },
  atendimento: { nome: "Bia", papel: "Atendimento", oi: "Oi! Eu leio o que os clientes mandam e respondo por você.", conversas: [
    { pede: "Tem cliente esperando?", chaves: /cliente|esper|mensag|respost/i, faz: [
      { passo: "Leu 8 emails" }, { diz: "Tem um: a <b>Carla</b>, que eu já atendi na semana passada, quer trocar um tênis que ficou apertado. Ela comprou há 5 dias, então está no prazo." },
      { passo: "Respondeu a Carla" }, { diz: "Já respondi que pode trocar e perguntei o número. A etiqueta da troca está pronta." }] }] },
};
export const ROTINAS = [ // [dia 0-4, hora, nome, agente]
  [0, "08:00", "Resumo do dia", "revy"], [0, "09:00", "Buscar empresas", "prospeccao"], [0, "18:00", "Clientes sem resposta", "atendimento"],
  [1, "08:00", "Resumo do dia", "revy"], [1, "10:00", "Revisar PRs", "trabalho"],
  [2, "08:00", "Resumo do dia", "revy"], [2, "09:00", "Buscar empresas", "prospeccao"], [2, "12:00", "Contas da semana", "financas"],
  [3, "08:00", "Resumo do dia", "revy"], [3, "10:00", "Revisar PRs", "trabalho"], [3, "17:00", "Planejar amanhã", "agenda"],
  [4, "08:00", "Resumo do dia", "revy"], [4, "16:00", "Fechar a semana", "financas"], [4, "18:00", "Clientes sem resposta", "atendimento"],
];
// O comparar. Só entra o que está escrito na página ou no repositório do próprio produto; conferido em 23/12/2026.
export const RIVAIS = {
  openbot: { nome: "OpenBot", fontes: [["Repositório do OpenBot", "https://github.com/openbot-hub/openbot"], ["Agentes", "https://github.com/openbot-hub/openbot/blob/main/docs/architecture/agents.md"], ["Site", "https://openbot.run"]], linhas: [
    ["Licença", "MIT: grátis para você e para a empresa", "PolyForm Noncommercial: a empresa precisa comprar licença"],
    ["Equipe", "Cada pessoa tem o seu assistente, e ninguém mais vê a conversa no painel", "Quem hospeda vê as conversas principais de todos"],
    ["Acesso", "Contas liberadas por agente e por pessoa, com limite de gasto por dia", "Dono e admins escolhem quais agentes a equipe vê"],
    ["Autonomia", "Você liga por agente: ele envia, cria e edita sozinho. Dinheiro, exclusão e acesso passam por você", "Acesso total ao computador, sem confirmar cada ação"],
    ["Software", "Um time com PM, designer, dev, testes e revisão até a PR", "Agentes de código de vários fornecedores, como Codex e Cursor"]],
    nos: "Você quer um time para a empresa inteira, cada pessoa no seu canto, sem comprar licença.", eles: "Você usa sozinho e quer muitos modelos, Linux e um aplicativo no celular." },
  openclaw: { nome: "OpenClaw", fontes: [["Repositório do OpenClaw", "https://github.com/openclaw/openclaw"], ["Segurança", "https://docs.openclaw.ai/gateway/security"], ["Aprovações de comandos", "https://docs.openclaw.ai/tools/exec-approvals"]], linhas: [
    ["O que é", "Um time com painel, personagens e rotinas. Usa o OpenClaw por baixo", "O motor: um assistente que você configura"],
    ["Equipe", "Conversas, memória e contas separadas por pessoa", "Um Gateway para você ou para um time que confia entre si"],
    ["Autonomia", "Você liga por agente: ele envia, cria e edita sozinho. Dinheiro, exclusão e acesso passam por você", "Aprovação de comandos do terminal, por regras que você define"],
    ["Licença", "MIT", "MIT"]],
    nos: "Você quer abrir, criar um agente e usar, sem mexer em configuração.", eles: "Você gosta de montar tudo do seu jeito e precisa de muitos canais." },
  hermes: { nome: "Hermes Agent", fontes: [["Repositório do Hermes Agent", "https://github.com/NousResearch/hermes-agent"], ["Segurança", "https://hermesagent.com/docs/user-guide/security"]], linhas: [
    ["Ideia principal", "Vários agentes, cada um com trabalho, contas e memória", "Um agente que aprende e cria as próprias habilidades"],
    ["Equipe", "Cada pessoa usa só os agentes e as contas que o dono liberou", "Lista de quem pode falar com o agente, com admins"],
    ["Autonomia", "Você liga por agente: ele envia, cria e edita sozinho. Dinheiro, exclusão e acesso passam por você", "Pede aprovação para comandos perigosos do terminal"],
    ["Licença", "MIT", "MIT"]],
    nos: "Você quer um time para o dia a dia, com cada um no seu canto.", eles: "Você quer um agente só, que melhora com o uso, e vive no terminal." },
};
// O bloco de empresas: o que cada pessoa alcança. As regras são as do motor (docs/arquitetura.md, "Modelo de permissões").
export const PESSOAS = [
  { nome: "Paula", papel: "Dona", agentes: ["revy", "financas", "agenda", "trabalho", "prospeccao", "atendimento"], regras: [["Contas", "Todas, também o email pessoal dela"], ["Autonomia", "As rotinas e os agentes que ela liberou agem sozinhos"], ["Limite por dia", "US$ 5"]] },
  { nome: "Rafa", papel: "Vendas", agentes: ["revy", "agenda", "prospeccao", "atendimento"], regras: [["Contas", "Email da loja e agenda da equipe"], ["Autonomia", "O que sai da empresa passa pela Paula"], ["Limite por dia", "US$ 1"]] },
  { nome: "Carol", papel: "Financeiro", agentes: ["revy", "financas", "agenda"], regras: [["Contas", "Planilha de contas e agenda da equipe"], ["Autonomia", "Decide sem esperar a Paula"], ["Limite por dia", "US$ 2"]] },
];
// A fábrica de software: as etapas do Desenvolvedor (ops/esteira/config.mjs), com quem faz e o que sai de cada uma.
export const FABRICA = [
  { quem: 'carreira', papel: 'PM', faz: 'Entende e planeja', titulo: 'O plano sai antes do código', texto: 'Ele pergunta o que falta e escreve o que vai mudar.', peca: `<ul class=p-lista><li>Botão “Entrar com Google” na loja</li><li>Quem já tem conta continua na mesma</li><li>Email e senha seguem funcionando</li></ul>` },
  { quem: 'designer', papel: 'Designer', faz: 'Desenha a tela', titulo: 'Você vê a tela antes de existir', texto: 'O desenho sai com os dados do seu projeto.', peca: `<div class=p-tela><b>Entrar</b><i></i><i></i><u>Entrar</u><s>Entrar com Google</s></div>` },
  { quem: 'trabalho', papel: 'Dev', faz: 'Programa', titulo: 'Trabalha no seu repositório', texto: 'Abre uma branch e segue o jeito do projeto.', peca: `<pre class=p-codigo><em>+ export async function signInWithGoogle(token) {</em>
<em>+   const user = await findByEmail(token.email);</em>
<em>+   return startSession(user);</em>
<em>+ }</em>
<q>- // TODO: social login</q></pre>` },
  { quem: 'prospeccao', papel: 'Reviewer', faz: 'Confere', titulo: 'Outro par de olhos no código', texto: 'Ele procura erro e falha de segurança. O que acha volta para o Dev.', peca: `<ul class="p-lista ok"><li>Faltava validar o token: corrigido</li><li>Nenhuma falha de segurança</li></ul>` },
  { quem: 'vendas', papel: 'QA', faz: 'Testa', titulo: 'Usa o que fez, como uma pessoa usaria', texto: 'Roda os testes e abre a tela no computador e no celular.', peca: `<ul class="p-lista ok"><li>148 testes passaram</li><li>Tela conferida em 1440 px</li><li>Tela conferida em 390 px</li></ul>` },
  { quem: 'revy', papel: 'PR', faz: 'Entrega', titulo: 'A PR chega pronta', texto: 'Com o que mudou, as fotos da tela e os testes.', peca: `<div class=p-pr><b>Sign in with Google</b><span>PR 44, 6 arquivos, 148 testes passaram</span><u>Pronta para revisar</u></div>` },
];
// O quadro da fábrica: uma tarefa em cada mão, como no quadro do Desenvolvedor.
export const QUADRO = [
  { quem: 'carreira', papel: 'PM', tarefa: 'Entrar com o Google', onde: 'Lendo o código', feito: 1 },
  { quem: 'trabalho', papel: 'Dev', tarefa: 'Frete por CEP', onde: 'Escrevendo o código, parte 3 de 4', feito: 4 },
  { quem: 'prospeccao', papel: 'Reviewer', tarefa: 'Limitar tentativas de senha', onde: 'Revisando código e segurança', feito: 7 },
  { quem: 'revy', papel: 'Com você', tarefa: 'Guardar o carrinho', onde: 'Plano para aprovar', botao: 'Ver o plano' },
];
