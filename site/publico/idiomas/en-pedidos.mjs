// Inglês dos pedidos de aprovação (ops/aprovacao/aprovacao.mjs): o título, o rótulo e o lugar. O pedido é gravado em
// português, que é o que o servidor compara; aqui só se traduz na hora de mostrar (txDado no painel, txFrase no Telegram).
const VERBOS = {
  enviar: 'send', responder: 'reply to', encaminhar: 'forward', 'criar um rascunho': 'create a draft of', criar: 'create', adicionar: 'add', inserir: 'insert',
  atualizar: 'update', editar: 'edit', alterar: 'change', apagar: 'delete', remover: 'remove', 'mandar para a lixeira': 'trash', mover: 'move',
  compartilhar: 'share', 'enviar um arquivo': 'upload', publicar: 'publish', copiar: 'copy', renomear: 'rename', arquivar: 'archive',
  'lançar': 'record', registrar: 'record', excluir: 'delete',
};
const TIMESHEET = {
  'iniciar o relógio': 'start the clock', 'parar o relógio': 'stop the clock', 'criar uma tarefa': 'create a task', 'editar a tarefa': 'edit the task',
  'mover a tarefa': 'move the task', 'comentar na tarefa': 'comment on the task', 'pedir férias': 'request vacation', 'aprovar as férias': 'approve the vacation',
  'rejeitar as férias': 'reject the vacation', 'lançar uma despesa': 'record an expense', 'aprovar a despesa': 'approve the expense',
  'rejeitar a despesa': 'reject the expense', 'lançar um bônus': 'record a bonus', 'editar o bônus': 'edit the bonus', 'apagar o bônus': 'delete the bonus',
};
// O que vem depois de "Você quer": cada um vale na pergunta inteira e solto ("não pôde mandar um e-mail").
const ACOES = {
  'responder o e-mail': 'reply to the email', 'encaminhar o e-mail': 'forward the email', 'mandar um e-mail': 'send an email', 'criar um rascunho de e-mail': 'create an email draft',
  'responder o e-mail para {0}': 'reply to the email to {0}', 'encaminhar o e-mail para {0}': 'forward the email to {0}', 'mandar um e-mail para {0}': 'send an email to {0}',
  'criar um rascunho de e-mail para {0}': 'create an email draft to {0}',
  'criar o evento na agenda': 'create the event in the calendar', 'criar o evento "{0}" na agenda': 'create the event "{0}" in the calendar',
  'compartilhar o arquivo': 'share the file', 'compartilhar o arquivo com {0}': 'share the file with {0}', 'publicar no LinkedIn': 'post on LinkedIn',
  'mandar esta mensagem no WhatsApp': 'send this WhatsApp message', 'fazer isto no {0}: {1}': 'do this in {0}: {1}', 'fazer isto: {0} no timesheet': 'do this in the timesheet: {0}',
  ...Object.fromEntries(Object.entries(VERBOS).map(([pt, en]) => [`${pt} "{0}" no {1}`, `${en} "{0}" in {1}`])),
  ...Object.fromEntries(Object.entries(TIMESHEET).map(([pt, en]) => [`${pt} no timesheet`, `${en} in the timesheet`])),
};
export default {
  ...Object.fromEntries(Object.entries(ACOES).flatMap(([pt, en]) => [[`Você quer ${pt}?`, `Do you want to ${en}?`], [pt, en]])),
  // O nome da ação sem os dados dela, como a rotina a descreve (fraseDaTool).
  ...Object.fromEntries(['responder o e-mail', 'encaminhar o e-mail', 'mandar um e-mail', 'criar um rascunho de e-mail', 'compartilhar o arquivo'].map((pt) => [`${pt} pelo {0}`, `${ACOES[pt]} through {0}`])),
  ...Object.fromEntries(Object.entries(VERBOS).map(([pt, en]) => [`${pt} no {0}`, `${en.replace(/ (to|of)$/, '')} in {0}`])),
  'Usar o navegador: {0}': 'Use the browser: {0}', 'Clicar em "{0}"': 'Click "{0}"', 'Rodar código na página': 'Run code on the page', 'Enviar arquivo pela página': 'Upload a file through the page',
  'Confirmar a caixa de diálogo da página': "Confirm the page's dialog box", 'Preencher formulário': 'Fill in a form',
  'fazer uma ação automática na página que abri': 'run an automatic action on the page I opened', 'clicar em {0}': 'click {0}', 'enviar um arquivo pelo site': 'upload a file through the site',
  'confirmar um aviso do site': 'confirm a notice on the site', 'preencher um formulário do site': 'fill in a form on the site',
  'Enviar o review da #{0}': 'Send the review of #{0}', 'Liberar a rotina "{0}" para {1}': 'Allow the routine "{0}" to {1}',
  'Rodar a rotina "{0}" nos {1} itens que já esperavam': 'Run the routine "{0}" on the {1} items that were already waiting',
  // Onde e rótulos dos detalhes.
  'Google Agenda': 'Google Calendar', 'Navegador · seu Chrome': 'Browser · your Chrome', 'Seu WhatsApp': 'Your WhatsApp', 'Script de skill (roda na máquina)': 'Skill script (runs on the machine)',
  Rotina: 'Routine', Para: 'To', Convidados: 'Guests', 'Cópia': 'Cc', 'Permissão': 'Permission', Assunto: 'Subject', 'Título': 'Title', Nome: 'Name', Arquivo: 'File', Arquivos: 'Files',
  'Início': 'Start', Fim: 'End', Data: 'Date', Valor: 'Amount', Horas: 'Hours', Obra: 'Site', 'Conteúdo': 'Content', Conta: 'Account', Projeto: 'Project', Tarefa: 'Task', Texto: 'Text',
  Pessoa: 'Person', 'Vai para': 'Moves to', 'A anterior vai para': 'The previous one moves to', Etapa: 'Stage', Prioridade: 'Priority', Prazo: 'Deadline', 'Responsáveis': 'Owners',
  Adicionar: 'Add', Tirar: 'Remove', Motivo: 'Reason', 'Descrição': 'Description', Nota: 'Note', Item: 'Item', Elemento: 'Element', 'Código': 'Code', Comando: 'Command',
  'Comentários': 'Comments', Dispara: 'Triggers', Mensagem: 'Message', 'Ação que ficou de fora': 'Action left out', 'Itens que já esperavam': 'Items already waiting',
  'Por que perguntou': 'Why it asked', 'É a primeira vez que ele manda para este destino.': 'It is the first time it sends to this recipient.', 'Não deu para saber para onde vai.': 'Could not tell where it goes.',
  'Este pedido leva uma opção que eu não deixo passar sozinha.': 'This request has an option I never let through on its own.', 'Este tipo de ação sempre pede o seu sim.': 'This kind of action always asks you first.',
  'Não deu para saber de qual conta sai.': 'Could not tell which account it uses.',
  // Para onde a ação vai (ops/aprovacao/destinos-do-cartao.mjs).
  'Vai chegar a': 'Will reach', 'Cópia oculta': 'Bcc', Canal: 'Channel', 'Repositório': 'Repository', Agenda: 'Calendar', Pasta: 'Folder', 'Página': 'Page', 'Quem pode ver': 'Who can see it',
  'No Linear': 'In Linear', 'No Todoist': 'In Todoist', 'No Trello': 'In Trello', 'No Asana': 'In Asana', 'No ClickUp': 'In ClickUp',
  'público': 'public', 'só quem tem acesso': 'only people with access', 'não consegui ler': 'could not read it',
};

// "qui 18/12 às 10h30" -> "Thu 12/18 at 10:30".
const DIAS = { dom: 'Sun', seg: 'Mon', ter: 'Tue', qua: 'Wed', qui: 'Thu', sex: 'Fri', 'sáb': 'Sat' };
export function dataDoPedido(v) {
  const m = /^(dom|seg|ter|qua|qui|sex|sáb) (\d{2})\/(\d{2})(\/\d{4})?(?: às (\d{1,2})h(\d{2})?)?$/.exec(v);
  return m ? `${DIAS[m[1]]} ${m[3]}/${m[2]}${m[4] ?? ''}${m[5] ? ` at ${m[5]}:${m[6] ?? '00'}` : ''}` : v;
}
