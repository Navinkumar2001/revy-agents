// The English version of conversas.js: same shape, same agent ids. Everything here is made up.
export const AGENTES = {
  revy: { nome: "Revy", papel: "Main agent", oi: "Hi! I look after your day and bring in the others when needed. What do you want to get done?", conversas: [
    { pede: "What's on today?", chaves: /today|day|calendar|what/i, faz: [
      { passo: "Read your calendar" }, { passo: "Read 14 new emails" },
      { diz: "A quiet day:<ul><li><b>10:30</b> Meeting with Megan</li><li><b>3 PM</b> Dentist, on Maple Street</li><li>The <b>electric bill</b> is due tomorrow</li></ul>" },
      { aviso: "financas", texto: "The electric bill is ready to be scheduled." }] },
    { pede: "Tell Megan I'll be there", chaves: /megan|reply|email|there|tell/i, faz: [
      { passo: "Found your thread with Megan" }, { passo: "Wrote it the way you would" },
      { passo: "Sent the email" }, { diz: "Done, Megan knows: <b>10:30</b>. I told her you'll bring this month's numbers." }] }] },
  financas: { nome: "Vic", papel: "Finance", oi: "Hi, I'm Vic. I watch the bills and warn you before they're due.", conversas: [
    { pede: "Where did my money go?", chaves: /money|spen[dt]|month|where/i, faz: [
      { passo: "Read 63 transactions" }, { passo: "Sorted them by category" },
      { diz: "In December you spent <b>$3,240</b>:<div class=\"barras\"><span>Groceries <i data-l=\"100\"></i><b>$1,120</b></span><span>Home <i data-l=\"83\"></i><b>$930</b></span><span>Transport <i data-l=\"61\"></i><b>$680</b></span><span>Fun <i data-l=\"46\"></i><b>$510</b></span></div>" }] },
    { pede: "Send my accountant the summary", chaves: /accountant|summary|send/i, faz: [
      { passo: "Put together the monthly summary" },
      { pedido: "Send it to your accountant?", dados: [["To", "accountant@example.com"], ["File", "december-summary.pdf"]], sim: "Summary sent", depois: "Sent. Want me to do this on the 5th of every month?", nao: "Okay, I'll keep it here." },
      { aviso: "agenda", texto: "Your dentist is at 3 PM. Leave by 2:30." }] }] },
  agenda: { nome: "Ana", papel: "Calendar", oi: "Hi, Ana here. I find the time and book it.", conversas: [
    { pede: "Set up coffee with Leo on Thursday", chaves: /coffee|leo|thursday|set/i, faz: [
      { passo: "Checked your Thursday" }, { passo: "Asked Revy where you two usually go" },
      { passo: "Created the event" }, { diz: "Booked: <b>Thursday, 4 to 5 PM</b>, at Park Street Café. Leo got the invite." }] },
    { pede: "Do I have a free afternoon?", chaves: /free|afternoon|off/i, faz: [
      { passo: "Checked the whole week" }, { diz: "Yes: <b>Wednesday, from 2 PM</b>. I can block it so nobody books it." }] }] },
  trabalho: { nome: "Dev", papel: "Developer", oi: "Send me the task. I plan, write, test and hand you the PR.", conversas: [
    { pede: "The sign-in button is broken on phones", chaves: /button|sign|phone|mobile|bug|fix|broken/i, faz: [
      { passo: "Reproduced it on a 390 px screen" }, { passo: "Changed 2 files" }, { passo: "Ran 148 tests, all passed" },
      { diz: "Found it. An invisible layer was sitting <b>on top of the button</b> on narrow screens. I fixed it and added a test so it stays fixed." },
      { passo: "Opened PR 43" }, { diz: "<b>PR 43</b> is open, 18 lines added and 4 removed." }] },
    { pede: "Review PR 42", chaves: /review|pr\b|42/i, faz: [
      { passo: "Read 9 files" }, { diz: "Looks good. One thing: <b>order.js</b> applies the discount twice when a coupon repeats. Want me to comment there?" }] }] },
  prospeccao: { nome: "Nina", papel: "Prospecting", oi: "I find businesses that fit what you sell and write to them.", conversas: [
    { pede: "Find coffee shops with no website in Austin", chaves: /coffee|site|find|austin|business/i, faz: [
      { passo: "Searched the map" }, { passo: "Opened 27 pages" },
      { diz: "Here are the best three:<table><tr><td><b>Aurora Coffee</b></td><td>4.8 stars</td></tr><tr><td><b>Corner Bean</b></td><td>4.7 stars</td></tr><tr><td><b>Moka House</b></td><td>4.6 stars</td></tr></table>" },
      { passo: "Sent the first message" }, { diz: "I wrote to all three. If they reply, I'll let you know." }] }] },
  atendimento: { nome: "Bia", papel: "Support", oi: "Hi! I read what customers send and reply for you.", conversas: [
    { pede: "Is any customer waiting?", chaves: /customer|wait|message|repl/i, faz: [
      { passo: "Read 8 emails" }, { diz: "One: <b>Carla</b>, who I helped last week, wants to exchange sneakers that run tight. She bought them 5 days ago, so she's still in time." },
      { passo: "Replied to Carla" }, { diz: "I told her she can exchange them and asked for the size. The return label is ready." }] }] },
};
export const ROTINAS = [ // [day 0-4, time, name, agent]
  [0, "8:00", "Daily brief", "revy"], [0, "9:00", "Find businesses", "prospeccao"], [0, "18:00", "Unanswered customers", "atendimento"],
  [1, "8:00", "Daily brief", "revy"], [1, "10:00", "Review PRs", "trabalho"],
  [2, "8:00", "Daily brief", "revy"], [2, "9:00", "Find businesses", "prospeccao"], [2, "12:00", "This week's bills", "financas"],
  [3, "8:00", "Daily brief", "revy"], [3, "10:00", "Review PRs", "trabalho"], [3, "17:00", "Plan tomorrow", "agenda"],
  [4, "8:00", "Daily brief", "revy"], [4, "16:00", "Wrap up the week", "financas"], [4, "18:00", "Unanswered customers", "atendimento"],
].map(([dia, hora, nome, id]) => { const h = parseInt(hora, 10); return [dia, `${h % 12 || 12} ${h < 12 ? "AM" : "PM"}`, nome, id]; });
// Same claims and sources as the Portuguese comparison, checked on 2026-12-23.
export const RIVAIS = {
  openbot: { nome: "OpenBot", fontes: [["OpenBot repository", "https://github.com/openbot-hub/openbot"], ["Agents", "https://github.com/openbot-hub/openbot/blob/main/docs/architecture/agents.md"], ["Website", "https://openbot.run"]], linhas: [
    ["License", "MIT: free for you and your company", "PolyForm Noncommercial: a company has to buy a license"],
    ["Team", "Everyone has their own assistant, and no one else sees the chat in the dashboard", "The host sees everyone’s main chats"],
    ["Access", "Accounts allowed per agent and per person, with a daily spending limit", "Owner and admins choose which agents the team sees"],
    ["Autonomy", "You turn it on per agent: it sends, creates and edits on its own. Money, deletions and access go through you", "Full access to the computer, without confirming each action"],
    ["Software", "A team with PM, designer, dev, testing and review, up to the PR", "Coding agents from several vendors, like Codex and Cursor"]],
    nos: "You want a team for the whole company, each person in their own space, with no license to buy.", eles: "You use it on your own and want many models, Linux and an app on your phone." },
  openclaw: { nome: "OpenClaw", fontes: [["OpenClaw repository", "https://github.com/openclaw/openclaw"], ["Security", "https://docs.openclaw.ai/gateway/security"], ["Command approvals", "https://docs.openclaw.ai/tools/exec-approvals"]], linhas: [
    ["What it is", "A team with a dashboard, characters and routines. Runs on OpenClaw underneath", "The engine: an assistant you configure"],
    ["Team", "Chats, memory and accounts separated by person", "One Gateway for you or for a team whose members trust each other"],
    ["Autonomy", "You turn it on per agent: it sends, creates and edits on its own. Money, deletions and access go through you", "Approves terminal commands, by rules you set"],
    ["License", "MIT", "MIT"]],
    nos: "You want to open it, create an agent and use it, without touching settings.", eles: "You like to set everything up your way and need lots of channels." },
  hermes: { nome: "Hermes Agent", fontes: [["Hermes Agent repository", "https://github.com/NousResearch/hermes-agent"], ["Security", "https://hermesagent.com/docs/user-guide/security"]], linhas: [
    ["Main idea", "Several agents, each with its own job, accounts and memory", "One agent that learns and creates its own skills"],
    ["Team", "Each person uses only the agents and accounts the owner allowed", "A list of who can talk to the agent, with admins"],
    ["Autonomy", "You turn it on per agent: it sends, creates and edits on its own. Money, deletions and access go through you", "Asks for approval on dangerous terminal commands"],
    ["License", "MIT", "MIT"]],
    nos: "You want a team for everyday work, each agent in its own lane.", eles: "You want a single agent that gets better with use and lives in the terminal." },
};
// The business block: what each person can reach.
export const PESSOAS = [
  { nome: "Paige", papel: "Owner", agentes: ["revy", "financas", "agenda", "trabalho", "prospeccao", "atendimento"], regras: [["Accounts", "All of them, including her personal email"], ["Autonomy", "Her routines and the agents she cleared act on their own"], ["Daily limit", "$5"]] },
  { nome: "Marcus", papel: "Sales", agentes: ["revy", "agenda", "prospeccao", "atendimento"], regras: [["Accounts", "Store email and team calendar"], ["Autonomy", "What leaves the company goes through Paige"], ["Daily limit", "$1"]] },
  { nome: "Carol", papel: "Finance", agentes: ["revy", "financas", "agenda"], regras: [["Accounts", "Bills spreadsheet and team calendar"], ["Autonomy", "Decides without waiting for Paige"], ["Daily limit", "$2"]] },
];
// The software factory: the Developer pipeline, who does each step and what comes out of it.
export const FABRICA = [
  { quem: 'carreira', papel: 'PM', faz: 'Plans it', titulo: 'The plan comes before the code', texto: 'It asks what’s missing and writes down what will change.', peca: `<ul class=p-lista><li>“Sign in with Google” button in the store</li><li>Existing customers keep the same account</li><li>Email and password still work</li></ul>` },
  { quem: 'designer', papel: 'Designer', faz: 'Designs the screen', titulo: 'You see the screen before it exists', texto: 'The mockup uses your project’s own data.', peca: `<div class=p-tela><b>Sign in</b><i></i><i></i><u>Sign in</u><s>Sign in with Google</s></div>` },
  { quem: 'trabalho', papel: 'Dev', faz: 'Writes the code', titulo: 'Works in your repository', texto: 'It opens a branch and follows the project’s style.', peca: `<pre class=p-codigo><em>+ export async function signInWithGoogle(token) {</em>
<em>+   const user = await findByEmail(token.email);</em>
<em>+   return startSession(user);</em>
<em>+ }</em>
<q>- // TODO: social login</q></pre>` },
  { quem: 'prospeccao', papel: 'Reviewer', faz: 'Reviews it', titulo: 'A second pair of eyes on the code', texto: 'It looks for bugs and security holes. What it finds goes back to the Dev.', peca: `<ul class="p-lista ok"><li>Token wasn’t validated: fixed</li><li>No security holes</li></ul>` },
  { quem: 'vendas', papel: 'QA', faz: 'Tests it', titulo: 'Uses it the way a person would', texto: 'It runs the tests and opens the screen on desktop and phone.', peca: `<ul class="p-lista ok"><li>148 tests passed</li><li>Screen checked at 1440 px</li><li>Screen checked at 390 px</li></ul>` },
  { quem: 'revy', papel: 'PR', faz: 'Delivers', titulo: 'The PR arrives finished', texto: 'With what changed, screenshots and test results.', peca: `<div class=p-pr><b>Sign in with Google</b><span>PR 44, 6 files, 148 tests passed</span><u>Ready for review</u></div>` },
];
// The factory's board: one task in each pair of hands, like the Developer's board.
export const QUADRO = [
  { quem: 'carreira', papel: 'PM', tarefa: 'Sign in with Google', onde: 'Reading the code', feito: 1 },
  { quem: 'trabalho', papel: 'Dev', tarefa: 'Shipping by ZIP code', onde: 'Writing the code, part 3 of 4', feito: 4 },
  { quem: 'prospeccao', papel: 'Reviewer', tarefa: 'Limit password attempts', onde: 'Reviewing code and security', feito: 7 },
  { quem: 'revy', papel: 'With you', tarefa: 'Keep the cart', onde: 'Plan to approve', botao: 'See the plan' },
];
