// Claude Code no Chat: o que o painel chama em /api/claude-code/*. Junta o login (ops/claude-code/login.mjs), o repo citado,
// a worktree da conversa (ciclo.mjs), as permissões (permissoes.mjs) e a execução do `claude` oficial (execucao.mjs).
// Os passos vão para o mesmo arquivo que o agente usa (ops/agente/passos.mjs), então o painel os mostra ao vivo sem tela nova.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { rm } from 'node:fs/promises';
import { homedir, tmpdir, userInfo } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { registrarPasso } from '../../ops/agente/passos.mjs';
import { criarTurnoDoClaude, custoDoGasto, refDoPreco } from '../../ops/observabilidade/turnos-do-claude.mjs';
import { mascarar, segredosPadrao } from '../../ops/comum/mascara.mjs';
import { lerCliente, moduloLigado } from '../../ops/comum/cliente.mjs';
import { estadoDoClaude, executarSimples, BINARIO, DICA_LOGIN_APP } from '../../ops/claude-code/login.mjs';
import { lerContas, pastaDaConta, prepararPasta, prepararPastaDoOpencode } from '../../ops/claude-code/contas.mjs';
import { PASTA_SUPERPOWERS } from '../../ops/claude-code/superpowers.mjs';
import { gravarLimites, lerLimites } from '../../ops/claude-code/limites.mjs';
import { acharRepo, atualizarSoLeitura, ehBaseDeRotina, garantirClone, listarLocais, pastaDeRepos, pastaDoRepo } from '../../ops/claude-code/repos.mjs';
import { listaSoLeitura, nomeDaPasta, remotoSoLeitura, slugSoLeitura } from '../../ops/claude-code/so-leitura.mjs';
import { acharPR, conferirPR } from '../../ops/claude-code/pr-existente.mjs';
import { remotoDe } from '../../ops/claude-code/trava.mjs';
import { nodeDaHome, temSandbox } from '../../ops/claude-code/sandbox.mjs';
import { ehCloneDoBrain, recorteDe, tirarLinksParaFora } from '../../ops/claude-code/recorte.mjs';
import { REGRA_DO_CHAT, chatLigado } from '../../ops/esteira/tarefas-tools.mjs';
import { configuracaoDaConferencia, configuracaoDaRotina, configuracaoDaSessao, configuracaoDoAgenteProspeccao, configuracaoDoChatDeTarefas, configuracaoDoPlano, configuracaoDoRestrito, configuracaoRestrita, semReescreverOAgente, soLeituraEm } from '../../ops/claude-code/permissoes.mjs';
import { contaSemOModelo, fraseDaFalhaDefinitiva, nomeDoModelo } from './falha-do-modelo.mjs';
import { skillsForaDoAgente } from '../../ops/skills/quem-usa.mjs';
import { PEDIDO_DE_RESUMO, conferirResumo, notaDaSkill, notaDoProjeto, notaDoResumo, pastasDoContexto, projetoDaConversa, resumoDaResposta } from './contexto-da-conversa.mjs';
import { NAVEGADORES, SOB_DEMANDA, configMcp, configMcpDoQa, disponiveis as disponiveisPadrao, navegadoresDoLugar } from '../../ops/claude-code/navegadores.mjs';
import { configMcpProspeccao } from '../../ops/claude-code/prospeccao-mcp.mjs';
import { configMcpMemoria } from '../../ops/claude-code/memoria-mcp.mjs';
import { configMcpRotina } from '../../ops/claude-code/rotina-mcp.mjs';
import { configMcpEquipe } from '../../ops/claude-code/equipe-mcp.mjs';
import { configMcpPesquisa } from '../../ops/claude-code/pesquisa-mcp.mjs';
import { idiomaDaPessoa, regraDeIdioma } from '../../ops/agente/idioma.mjs';
import { fraseEm, motivoEm } from '../../ops/comum/texto.mjs';
import { notaDoNome } from '../../ops/agente/nome-do-agente.mjs';
import { contextoParaClaudeCode, quemAprende } from '../../ops/empresa/preferencias.mjs';
import { mcpDaEntrada } from '../../ops/claude-code/conexoes-mcp.mjs';
import { idDaEntrada, lerAgentes, REVY, tipoDoAgente } from '../../ops/agente/agentes.mjs';
import { abrirExecucao, fecharExecucao } from '../../ops/prospeccao/rodadas.mjs';
import { configMcp as configMcpDoAgenteDeProspeccao } from '../../ops/prospeccao/mcp.mjs';
import { promptDoAgente } from '../../ops/prospeccao/prompt.mjs';
import { semAprovacaoNaFala } from '../../ops/prospeccao/fala.mjs';
import { notaDasDecisoes } from '../../ops/prospeccao/pendencias.mjs';
import { agentesDaPessoa, lerPessoas, pastaDaEntrada, pastaDoAgente } from '../../ops/pessoas/pessoa.mjs';
import { ehDono } from '../../ops/empresa/brain.mjs';
import { criarCiclo } from '../../ops/claude-code/ciclo.mjs';
import { resumoDoTurno, separarResumo } from '../../ops/claude-code/commit.mjs';
import { partesDoTurno, semRespostaAoParar } from '../publico/partes-do-turno.mjs';
import { criarMeioDoTurno, CONTINUE_O_TRABALHO, CUTUCADA, MAX_CONTINUACOES, OUVIU_NO_MEIO, paraContinuar, RESPONDA_O_MEIO, soNadaAFazer } from './meio-do-turno.mjs';
import { ondeEstaASessao, rodar as rodarPadrao, SEM_CHAVE, TOOLS_CONFERENCIA, TOOLS_DO_PLANO, TOOLS_LEITURA, TOOLS_ROTINA, toolsDoChat } from '../../ops/claude-code/execucao.mjs';
import { ambienteDoFilho, somarConfigGit } from '../../ops/claude-code/ambiente.mjs';
import { TEMPO_MAX_CLAUDE_MS } from '../../ops/rotinas/constantes.mjs';
import { TOKEN_GH } from '../../ops/rotinas/github.mjs';
import { raizDoMotor } from '../../ops/comum/raizes.mjs';
import { fraseDoLimite, criarFluxo } from '../../ops/claude-code/fluxo.mjs';
import { criarVagas } from '../../ops/claude-code/vagas.mjs';
import { criarFalhas } from './falhas.mjs';
import { criarUsoRecente } from './leitura-do-uso.mjs';
import { executar } from '../../ops/claude-code/proc.mjs';
import { CLAUDE_CODE, CLAUDE_CODE_DEEPSEEK, PROVEDORES_CLAUDE_CODE, SEM_CHAVE_DO_DEEPSEEK, ehClaudeCode, ehClaudeCodeOpencode, versaoDoClaude } from '../../ops/agente/modelo.mjs';
import { erro, validarTexto } from './skills.mjs';
import { preferenciasDe } from './perfil.mjs';
import { MAX_ANEXOS, NOME_GERADO, levarFotosAoAgente } from './anexos.mjs';
import { localizarArquivo } from './arquivos.mjs';
import { exigirSemResumo } from '../../ops/empresa/projeto-perdido.mjs';
import { TICKETS_JUNTOS_MAX, aliasAntigo, ehOBrain, repoValido } from '../../ops/esteira/config.mjs';
import { DA_REVISAO, semRelatorio } from '../../ops/esteira/etapas.mjs';
import { pastaDeTrabalho } from '../../ops/esteira/pasta.mjs';
import { PASTA_DOS_ANEXOS } from '../../ops/esteira/plano.mjs';
import { pastaEsteira } from '../../ops/comum/caminhos.mjs';
import { LIMITE as LIMITE_DE_AJUDANTES, orientacao } from '../../ops/agente/ajudantes.mjs';
import { esquecerAjudantes, pastaDosAjudantes } from '../../ops/claude-code/ajudantes-pasta.mjs';
import { semFormatoDoPainel } from '../publico/formato-do-painel.mjs';
import { AVISO_RETOMOU, lerNotaDoHistorico } from './historico-da-conversa.mjs';
import { criarVisto, ehTrabalho, trocaDe } from './visto-por-motor.mjs';

// `alvo` fica abaixo de `base` (não é a própria base nem sai dela por ..).
const dentroDe = (base, alvo) => { const r = relative(resolve(base), resolve(alvo)); return r !== '' && r !== '..' && !r.startsWith(`..${sep}`) && !isAbsolute(r); };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LIMITE_TEXTO = 4000;
const CACHE_LOGIN_MS = 30_000;
const HOOK = fileURLToPath(new URL('../../ops/claude-code/trava-hook.mjs', import.meta.url));
// Chat do agente de Prospecção: sem Bash (execucao.mjs TOOLS_ROTINA é a mesma forma de lista). A web entra com o deny de segredos.
// `webNativa: false`: com outro modelo por trás, o WebSearch do Claude Code volta "ok" sem nenhum link; fica só a do MCP `pesquisa`.
const toolsDaProspeccao = ({ webNativa }) => `Read,Edit,Write,Glob,Grep,Skill,ToolSearch${webNativa ? ',WebFetch,WebSearch' : ''}`;
const SEM_VAGA_DO_CLAUDE = 'O servidor está ocupado com outros processos do Claude. Tente em instantes.';
const HOOK_APROVACAO = fileURLToPath(new URL('../../ops/claude-code/aprovacao-hook.mjs', import.meta.url));
// Vai no sistema das etapas de antes do plano aprovado. As instruções do repo não entram sozinhas: as settings dele não são lidas.
const SEM_PLANO_AINDA = (pasta) => `O dono ainda não aprovou o plano deste card. Nesta etapa não há terminal, rede nem conexões: leia o repo com Read, Glob e Grep (comece pelo CLAUDE.md e pelo AGENTS.md dele, se houver) e grave só dentro de ${pasta}. Se uma skill pedir comando, siga sem ele. O que só um comando responderia vai para o plano, como coisa que o Dev confere.`;
const HOOK_SO_NA_PASTA = fileURLToPath(new URL('../../ops/claude-code/so-na-pasta-hook.mjs', import.meta.url));
const HOOK_AJUDANTES = fileURLToPath(new URL('../../ops/claude-code/ajudantes-hook.mjs', import.meta.url));
// Teto de ajudantes da etapa do card (a esteira sempre tem `Agent`): o do chat, ou mais se o Dev pode fazer mais tickets numa
// volta. O lote pede um subagente por ticket, todos ao mesmo tempo, e `freios.ticketsJuntos` vai até TICKETS_JUNTOS_MAX.
export const LIMITE_DE_AJUDANTES_DO_CARD = Math.max(LIMITE_DE_AJUDANTES, TICKETS_JUNTOS_MAX);
// O hook do Bash da rotina (2.3): quem monta as settings (configuracaoDaRotina) usa este caminho, e rodarRotina confere.
export const HOOK_ROTINA = fileURLToPath(new URL('../../ops/claude-code/rotina-hook.mjs', import.meta.url));
const OCUPADA = 'Esta conversa ainda está respondendo. Aguarde ou abra outra.';
// Conversa de card: só a esteira fala nela. Uma mensagem comum rodaria o `fechar` com a escrita que a etapa liberou e
// empurraria na branch padrão sem PR nem confirmação.
export const DO_CARD = 'Essa conversa é de um card da esteira; fale pelo card.';
// Login vencido, na frase do seletor do painel (site/publico/claude-code.mjs): quem lê está no painel, não no terminal.
const SEM_LOGIN = 'O Claude ainda não está ligado. Entre na sua conta em Configuração, passo Claude.';
const LOGIN_EXPIROU = 'O login do Claude expirou. Entre de novo em Ajustes, Modelos.';
const CHAVE_RECUSADA = 'O OpenCode recusou a chave (OPENCODE_API_KEY). Confira a assinatura do OpenCode Go e a chave no .env da VPS.';
// Erro com frase de produto (falhaDoClaude, a falta da chave, o login): `paraODono` diz que a frase pode ir ao aviso mesmo
// sendo 5xx; o 503 dela (`fixo`) não passa sozinho (sem chave, sem login, login expirado, chave recusada). A retomada do chat
// (retomar-chat.mjs) não repete esses e mostra o motivo; os 503 sem `fixo` (conversa ocupada, sem vaga) seguem passageiros.
export const doProduto = (status, frase) => Object.assign(erro(status, frase), { paraODono: true, ...(status === 503 && { fixo: true }) });
// `livre`: conversa da Revy (repo só leitura incluso), sem sandbox, com shell livre na VPS (permissoes.mjs, ambiente.mjs).
// `brain`: a conversa é do próprio brain (sem repo citado). A nota vai na primeira mensagem e de novo quando o modo muda
// (conversa antiga que rodava só leitura ganha a nota uma vez).
const DEPOIS_DO_COMMIT = (brain) => brain
  ? " No brain, o painel roda lint, skills:teste e npm test e só junta na main se passarem; depois de juntar, o deploy automático sobe em até 1 min. Não diga que está pronto ou no ar: se algo não entrar, o painel avisa na resposta."
  : " O servidor envia para a main do repo (ou abre um PR rascunho se não der). Não diga que está pronto ou no ar: o painel acrescenta à resposta o que aconteceu.";
// --resume de uma sessão que o Claude Code não acha (histórico apagado, pasta de conta sem o link `projects`): a mensagem
// roda de novo como conversa nova, com a nota da primeira mensagem, e o dono é avisado.
const SEM_CONVERSA = /No conversation found with session ID/i;
// O teste da esteira para a mesma falha (ops/esteira/esteira.mjs), mais largo: a etapa não troca a frase de um erro que a
// esteira vai tratar como sessão sumida (o id da sessão pode ter "401" ou "403", que a leitura da chave recusada pegaria).
const SEM_CONVERSA_NA_ESTEIRA = /No conversation found/i;
const NOTA_RECOMECO = '[Painel: a sessão anterior desta conversa não abriu no Claude Code; esta é uma conversa nova, sem o histórico dela. Se precisar de algo de antes, pergunte.]';
// "Rodar agora" (ou Esc) sem texto novo: o passo em curso é cortado e o turno novo precisa de uma `user` para começar. As mensagens
// do dono que ainda esperavam entram junto, antes desta.
export const PAROU_PARA_OUVIR = '[Painel: o dono cortou o passo em curso para você ler já as mensagens dele acima. Responda a elas antes de usar qualquer ferramenta; depois siga o trabalho, se o pedido dele não mudar isso.]';
// Ele leu a mensagem do meio e seguiu calado: o pensamento curto vira a resposta, senão vai o lembrete (CUTUCADA) e, no fim, o turno
// curto (RESPONDA_O_MEIO). A regra é a mesma do chat e da etapa do card: meio-do-turno.mjs.
// O recado que vai junto de cada mensagem do meio (OUVIU_NO_MEIO) também mora lá: o gateway (agente.mjs) manda o mesmo.
export { CUTUCADA, OUVIU_NO_MEIO, RESPONDA_O_MEIO };
const NOTA_PARADO ='[Painel: o turno anterior foi parado pelo dono no meio. O que estava mexido está no commit "Save work in progress" da branch da conversa. Este aviso é só contexto: faça o que a mensagem abaixo pede. Só volte ao que parou se ela pedir.]';
// Caminho absoluto: a worktree da conversa não é a pasta privado/ do dono, e o Read do Claude Code abre imagem e PDF.
// As skills do superpowers mandam criar worktree, fazer merge e abrir PR (using-git-worktrees e
// finishing-a-development-branch, que ficaram fora da cópia): aqui quem faz isso é o painel.
const NOTA_SUPERPOWERS = " As skills do superpowers valem, menos os passos de criar worktree, juntar branch ou abrir PR: isso é do painel.";
export const notaDeAnexosDoClaude = (caminhos) => `[Painel: o dono anexou ${caminhos.length === 1 ? 'um arquivo' : `${caminhos.length} arquivos`} a esta mensagem. Abra com Read antes de responder:\n${caminhos.map((c) => `- ${c}`).join('\n')}]`;
const LUGAR_DO_SHELL = (container) => container
  ? `shell livre dentro do container da Revy como o usuário ${userInfo().username}, sem sandbox: logs em .git/brain-servico-*.log do workspace, .env, qualquer pasta pelo Bash (Read/Edit/Write só na worktree, na sua pasta e na home). Não há systemd: reinicie um serviço com node ${join(raizDoMotor(), 'ops/operacao/servico.mjs')} reiniciar <nome>. O que se instala fora da home some quando o container é recriado.`
  : `shell livre na VPS como o usuário ${userInfo().username}, sem sandbox: systemctl --user, logs, .env, qualquer pasta pelo Bash (Read/Edit/Write só na worktree, na sua pasta e na home).`;
const NOTA = (cwd, branch, livre, brain, container) => livre
    ? `[Painel: conversa do Claude Code. Você trabalha numa worktree própria${branch ? ` (branch ${branch})` : ""} e tem ${LUGAR_DO_SHELL(container)} O servidor commita ao fim da mensagem; se mudou arquivo, a última linha da resposta é Commit: <resumo em inglês, imperativo, até 72 caracteres>.${DEPOIS_DO_COMMIT(brain)}${NOTA_SUPERPOWERS}]`
    : `[Painel: conversa do Claude Code. Você trabalha numa worktree própria${branch ? ` (branch ${branch})` : ""}. Não commite: o servidor commita ao fim da mensagem. Se mudou arquivo, a última linha da resposta é Commit: <resumo em inglês, imperativo, até 72 caracteres> (vira a mensagem do commit e o dono não a vê). Não rode git push nem gh pr: o servidor commita e envia para a main do repo (ou abre um PR rascunho se não der). O que não estiver nas permissões é negado: diga o que precisaria.${NOTA_SUPERPOWERS}]`;

// Sem shell (app de desktop sem Acesso completo): escreve só na worktree e na pasta dele, sem Bash; o servidor commita como no modo comum.
const NOTA_SEM_SHELL = (branch) => `[Painel: conversa do Claude Code SEM TERMINAL. Você trabalha numa worktree própria${branch ? ` (branch ${branch})` : ""} e só tem Read, Edit, Write, Glob e Grep nela e na sua pasta, mais as conexões; não há Bash nem comandos. Se a tarefa precisar rodar algo neste computador, diga que isso pede o Acesso completo (menu da Revy perto do relógio). O servidor commita ao fim da mensagem; se mudou arquivo, a última linha da resposta é Commit: <resumo em inglês, imperativo, até 72 caracteres>.${NOTA_SUPERPOWERS}]`;

// Agente que não vê todos os projetos: a worktree dele só tem o que ele vê, e o terminal roda na caixa (ou não existe). A nota não
// diz o que ficou de fora.
const SEM_O_BRAIN = 'Este agente não vê todos os projetos, então não abre o repositório do brain.';
const NOTA_DO_RESTRITO = (branch, { caixa, brain }) => `[Painel: conversa do Claude Code. Você trabalha numa worktree própria${branch ? ` (branch ${branch})` : ""}${brain ? " com a parte do brain que é sua" : ""}. ${caixa
  ? "O Bash roda numa caixa: lê e grava só na worktree, na sua pasta e em $TMPDIR (o que gravar em outro lugar some quando o comando acaba), e a internet passa por um proxy; os serviços deste computador (localhost) não respondem ali."
  : "Aqui não há Bash nem comandos: use Read, Edit, Write, Glob e Grep na worktree e na sua pasta, mais as conexões."} ${brain
  ? "O git daqui é um repositório vazio, sem o histórico do brain: quem commita é o servidor, ao fim da mensagem, e só o que estiver em Projects/<projeto>/, Resources/ e Spaces/. Memória, skill, rotina e o resto do brain vão pelas tools do brain."
  : "Não commite nem rode git push: o servidor commita ao fim da mensagem e envia para a main do repo (ou abre um PR rascunho se não der)."} Se mudou arquivo, a última linha da resposta é Commit: <resumo em inglês, imperativo, até 72 caracteres>.${NOTA_SUPERPOWERS}]`;

// A pasta da entrada é a mesma no OpenClaw (o workspace dela), no Claude Code e nas rotinas: sem isto o agente guardava na
// worktree, o commit levava para a raiz do brain e o outro motor não achava. Vai no sistema de todo turno, para qualquer agente.
export const notaDaPasta = (pasta) => `## Sua pasta

${pasta}

É a mesma em qualquer modelo e nas suas rotinas. O que você guarda para as próximas vezes (diário, perfil, listas, medidas, anotações) fica nela, sempre pelo caminho absoluto; caminho relativo a "sua pasta" nas suas instruções quer dizer esta. Antes de dizer que não tem um registro, procure nela. Nunca guarde isso na worktree da conversa: a worktree é só para mudar arquivos do repositório que o dono pediu. O que muda nesta pasta não entra no commit da conversa, então não gera a linha Commit.`;

// O AGENTE.md que a sincronização grava em privado/<dono>/agentes/<id>/; se ainda não existe, o mesmo texto do registro.
function instrucoesDoAgente(raiz, pessoa, id) {
  try { return readFileSync(join(pastaDoAgente(raiz, pessoa, id), 'AGENTE.md'), 'utf8'); } catch { /* ainda não sincronizado */ }
  const a = lerAgentes(raiz)[id];
  return a ? `# ${a.nome}

${a.faz}

## Instruções

${a.instrucoes}
` : null;
}

// ---------- rotina por evento: o que rodarRotina confere antes de rodar ----------
// O claude da rotina roda sem ninguém olhando, lendo texto de terceiro, com o GH_TOKEN no ambiente. As settings não vêm de
// fora: rodarRotina monta as dela com configuracaoDaRotina (nenhum comando de hook de quem chama para conferir). De quem chama
// vêm só os `hookArgs` abaixo; raiz, cwd e cabeça do hook são os da execução, já conferidos.
const HOOK_ARGS_DA_ROTINA = ['entrada', 'sessao', 'cron', 'repo', 'pr'];
const CAMPOS_DA_ROTINA = ['conta', 'cwd', 'texto', 'sistema', 'hookArgs', 'extraDirs', 'ghToken', 'sinal', 'quem'];
function conferirHookArgs(h) {
  if (!h || typeof h !== 'object' || Array.isArray(h)) throw new Error('rodarRotina: hookArgs precisa ser um objeto');
  const fora = Object.keys(h).find((k) => !HOOK_ARGS_DA_ROTINA.includes(k));
  if (fora) throw new Error(`rodarRotina: hookArgs não aceita ${fora}`);
  if (['entrada', 'sessao', 'cron'].some((k) => typeof h[k] !== 'string') || ['repo', 'pr'].some((k) => h[k] != null && typeof h[k] !== 'string')) throw new Error('rodarRotina: hookArgs com valor que não é texto');
}
// Pastas da rotina por lista de permitidos (Read/Glob/Grep valem nelas inteiras): o cwd é filho direto de
// <repos>/.worktrees/rotinas (a base de prepararBase) e a cabeça (extraDirs, no máximo uma: o hook conhece uma só) é
// exatamente <raiz>/estado/rotinas/<uuid>/cabeca. Devolvem o caminho resolvido: é ele que vai ao rodar e ao hook.
// As duas precisam existir e o caminho real tem de ser o esperado a partir do real da âncora: um link (symlink ou junction)
// em qualquer ponto abaixo da âncora recusa. Segunda checagem: não ser nem conter o motor, o workspace ou a home.
const realDe = (p) => { try { return realpathSync.native(p); } catch { return null; } };
const formasDe = (p) => { const r = resolve(p); const real = realDe(r); return real && real !== r ? [r, real] : [r]; };
const cobre = (pasta, alvo) => { const r = relative(pasta, alvo); return r === '' || (r !== '..' && !r.startsWith(`..${sep}`) && !isAbsolute(r)); };
const ehCaminho = (p) => typeof p === 'string' && p !== '' && !/\p{Cc}/u.test(p) && isAbsolute(p);
function conferirPastaDaRotina(p, nome, proibidas) {
  if (formasDe(p).some((a) => proibidas.some((b) => cobre(a, b)))) throw new Error(`rodarRotina: ${nome} não pode ser nem conter o motor, o workspace ou a home (${p})`);
}
function conferirBaseDaRotina(cwd, reposDir, proibidas) {
  if (!ehCaminho(cwd) || !ehBaseDeRotina(reposDir, cwd)) throw new Error('rodarRotina: cwd precisa ser uma base em .worktrees/rotinas');
  const ancora = realDe(resolve(reposDir));
  if (!ancora || realDe(resolve(cwd)) !== join(ancora, '.worktrees', 'rotinas', basename(resolve(cwd)))) throw new Error('rodarRotina: cwd não existe ou passa por um link');
  conferirPastaDaRotina(cwd, 'cwd', proibidas);
  return resolve(cwd);
}
function conferirCabecaDaRotina(d, raiz, proibidas) {
  const r = ehCaminho(d) ? resolve(d) : null;
  const id = r ? basename(dirname(r)) : '';
  if (!r || basename(r) !== 'cabeca' || !UUID.test(id) || dirname(dirname(r)) !== resolve(raiz, 'estado', 'rotinas')) throw new Error('rodarRotina: extraDirs só aceita <raiz>/estado/rotinas/<id>/cabeca');
  const ancora = realDe(resolve(raiz));
  if (!ancora || realDe(r) !== join(ancora, 'estado', 'rotinas', id, 'cabeca')) throw new Error('rodarRotina: extraDirs não existe ou passa por um link');
  conferirPastaDaRotina(r, 'extraDirs', proibidas);
  return r;
}
// Só o que é seguro levar de um erro do rodar: a mensagem passa pela máscara e a pilha nasce aqui (a antiga leva a mensagem crua).
const CAMPOS_DO_ERRO = ['cancelado', 'limite', 'janelas', 'gasto'];

// `historico(pessoa, conversa, { limite })`: as últimas mensagens da conversa no banco do painel (conversas.historico), para a
// sessão que recomeça sem a de antes (historico-da-conversa.mjs). Sem ele, o recomeço segue sem histórico, como antes.
export function criarClaudeCode({ raiz, env = process.env, estadoPassos, agora = () => Date.now(), login = estadoDoClaude, rodar: rodarDeFora = rodarPadrao, ciclo, clonar = garantirClone, atualizar = atualizarSoLeitura, conferir = conferirPR, reposDir = pastaDeRepos(env), sandbox: temCaixa = temSandbox, binario, binArgs = [], home = homedir(), disponiveis = disponiveisPadrao, segredos = segredosPadrao, contas = lerContas, limites = { gravar: gravarLimites, ler: lerLimites }, executarLimites = executarSimples, vagas = criarVagas({ maximo: Infinity }), prospeccao: prospeccaoDoPainel = null, historico = null }) {
  const bin = binario ?? BINARIO(env);
  // Todo `claude` daqui (chat, resumo, etapa de card, rotina) conta como uso das contas; a leitura dos limites, não (leitura-do-uso.mjs).
  const usoRecente = criarUsoRecente({ agora }), rodar = (pedido) => usoRecente.durante(() => rodarDeFora(pedido));
  ciclo ??= criarCiclo({ raiz, reposDir, agora, env });
  const visto = criarVisto({ raiz });
  const ocupados = new Map();
  // Cada turno solta só a trava que ele mesmo pegou (a entrada é o token): o finally de um não apaga a de outro.
  const soltarTrava = (trava, dono) => { if (ocupados.get(trava) === dono) ocupados.delete(trava); };
  // Etapas da esteira rodando agora (só para o andamento e o emUso). Um card pode ter duas: o Review e a Segurança.
  const etapas = new Set();
  const naEtapa = (id) => [...etapas].some((t) => t.conversa === id);
  // repo -> o preparo em curso (clone, fetch, worktree): dois cards do mesmo repo, ou os dois processos de um card, nunca o fazem ao
  // mesmo tempo (o git trava as referências do clone, e o ciclo lê e grava o estado da conversa).
  const preparando = new Map();
  function umPreparoPorVez(repo, preparar) {
    const p = (preparando.get(repo) ?? Promise.resolve()).catch(() => {}).then(preparar);
    preparando.set(repo, p);
    p.catch(() => {}).finally(() => { if (preparando.get(repo) === p) preparando.delete(repo); });
    return p;
  }
  // Rotinas por evento rodando agora (só para o emUso da conta: não são conversa e não entram no andamento).
  const rotinas = new Set();
  const falhas = criarFalhas({ agora });
  const caches = new Map(), renovando = new Map();
  // A pasta da conta só vale com o módulo ligado e fora da pessoal; desligado, tudo roda como antes.
  const ligado = () => moduloLigado('contasClaude', raiz);
  const ambienteDaConta = (conta) => (ligado() && conta !== 'pessoal' ? { CLAUDE_CONFIG_DIR: pastaDaConta(conta, home) } : null);
  // Antes de rodar numa conta: a pasta e o link `projects` para o histórico da pessoal. A pasta pode faltar mesmo com a
  // conta no registro (VPS nova, backup restaurado, login por SSH); sem o link o --resume não acharia a conversa.
  const prepararConta = (conta) => { if (ligado() && conta !== 'pessoal') prepararPasta(conta, home); };
  // A pasta de config do `claude` de um turno (onde ficam os transcripts): a da conta, a do ambiente do painel ou a ~/.claude.
  const pastaDeConfig = (envConta) => envConta?.CLAUDE_CONFIG_DIR || env.CLAUDE_CONFIG_DIR || join(home, '.claude');
  // A dica de login de uma conta que não é a pessoal: rodar /login na VPS relogaria o ~/.claude, a conta errada.
  const comDica = (conta, valor) => (ligado() && conta !== 'pessoal' && valor?.estado === 'expirou'
    ? { ...valor, dica: `Entre de novo na conta ${conta} em Ajustes › Modelos.` } : valor);

  // `rapido`: quem só pinta a bolinha (abrir o Chat) recebe o último valor na hora, mesmo velho, e a renovação corre em segundo plano.
  async function estado({ forcar = false, rapido = false, conta = 'pessoal' } = {}) {
    const cache = caches.get(conta) ?? { quando: -Infinity, valor: null };
    const fresco = agora() - cache.quando < CACHE_LOGIN_MS;
    if (!forcar && cache.valor && (fresco || rapido)) {
      if (!fresco && !renovando.has(conta)) {
        const envConta = ambienteDaConta(conta);
        renovando.set(conta, login({ bin, ...(envConta && { env: envConta }) }).then((v) => { caches.set(conta, { quando: agora(), valor: comDica(conta, v) }); }, () => {}).finally(() => { renovando.delete(conta); }));
      }
      return cache.valor;
    }
    const envConta = ambienteDaConta(conta);
    const valor = comDica(conta, await login({ bin, ...(envConta && { env: envConta }) }));
    caches.set(conta, { quando: agora(), valor });
    return valor;
  }
  // Estado de todas as contas, para o seletor: o login de cada uma e o último uso guardado (ou null).
  async function listarContas() {
    const guardados = limites.ler(raiz);
    return Promise.all(contas(raiz).contas.map(async ({ nome }) => ({ nome, ...(await estado({ rapido: true, conta: nome })), limites: guardados[nome] ?? null })));
  }
  // Claude Code (DeepSeek): a chave do OpenCode, e o provedor que o `rodar` usa no lugar da conta.
  const chaveDoOpencode = () => env[PROVEDORES_CLAUDE_CODE[CLAUDE_CODE_DEEPSEEK.ref].chave]?.trim() || null;
  const provedorDoOpencode = (chave, ref) => ({ ...PROVEDORES_CLAUDE_CODE[ref], chave });
  // O custo estimado de cada turno na chave do OpenCode (na assinatura não há: ela não cobra por resposta) vai a quem o painel
  // pôs em `contarGasto`, para o Consumo. Chat, retomada, rotina e Telegram passam todos por aqui.
  let aoGastar = null;
  const contarGasto = (fn) => { aoGastar = fn; };
  // Soma os processos de um turno (`contar`) e grava uma linha no fim (`gravar`). Sem preço na tabela, não grava.
  function gastoDoTurno({ pessoa, conversa, modelo, turno = null }) {
    let custo = 0;
    return {
      contar(r) { custo += custoDoGasto(modelo, r?.gasto) ?? 0; turno?.gastou(r); return r; },
      async gravar() { if (custo > 0 && aoGastar) { try { await aoGastar({ pessoa, conversa, modelo: refDoPreco(modelo), custo }); } catch { /* sem banco: o turno já foi */ } } },
    };
  }
  // Uma linha por resposta na tabela `turnos`, para a tela Monitor (ops/observabilidade/turnos-do-claude.mjs): `fn` roda o turno e
  // vai contando a ele o que aconteceu; a linha é gravada quando `fn` volta, sem ninguém esperar por ela.
  async function comTurno(base, fn) {
    const turno = criarTurnoDoClaude({ raiz, agora, base: { ...base, agente: base.agente || REVY } });
    try { const r = await fn(turno); turno.acabou(r); return r; }
    catch (e) { turno.falhou(e); throw e; }
    finally { turno.gravar(); }
  }
  // Conta e provedor de um turno (chat, resumo e etapa do card). Não lança nem mexe em disco: sem a chave do OpenCode volta
  // `{ semChave: true }` e quem chama decide o erro (o 503 do chat, o Error da etapa). DeepSeek e Ember rodam sem conta
  // (`conta: null`), sem login nem limite da assinatura. `preparar()` cria a pasta da conta (ou a do OpenCode) e devolve o
  // ambiente e o provedor do `rodar`: o chat só a chama depois de conferir o login e a conta de novo.
  // `versao`: a do Claude da assinatura que o ref pede (vai ao `--model`), ou null (o `rodar` usa a de fábrica).
  function motorDoTurno({ modelo, conta }) {
    const deepseek = ehClaudeCodeOpencode(modelo);
    const chave = deepseek ? chaveDoOpencode() : null;
    if (deepseek && !chave) return { semChave: true };
    const daConta = deepseek ? null : conta;
    return {
      deepseek, conta: daConta, versao: versaoDoClaude(modelo)?.versao ?? null,
      preparar: () => {
        if (daConta) prepararConta(daConta);
        return { envConta: deepseek ? { CLAUDE_CONFIG_DIR: prepararPastaDoOpencode(home) } : ambienteDaConta(daConta), provedor: deepseek ? provedorDoOpencode(chave, modelo) : null };
      },
      // O uso das janelas só fica guardado com as contas ligadas: desligado, nada de arquivo novo.
      guardarUso: (janelas) => { if (janelas && ligado() && daConta) limites.gravar(raiz, daConta, janelas, agora()); },
      fraseDaConta: (limite) => fraseDoLimite(ligado() && daConta ? { ...limite, conta: daConta } : limite),
    };
  }

  // Instruções, memória e MCP de uma entrada (chat ou etapa do card). `perfil` diz o que entra:
  // - `navegador`: 'conversa' (o escolhido na conversa, com sonda; fora do ar, volta o nome em `semNavegador`), 'nenhum' ou
  //   `{ saida, perfil }` (o Chromium próprio da etapa: quem chama confere as pastas, e aqui elas são criadas);
  // - `prospeccaoDoDono`: o MCP da prospecção do dono (a Revy do dono, no chat);
  // - `doAgente`: async () => ({ prefixo, servidores }), o que é só do agente de Prospecção no chat, chamado no ponto de sempre;
  // - `memoriaSoComAprende`: a etapa só leva as anotações com o Aprende ligado; o chat as leva sempre;
  // - `orientacao`: 'assinatura', 'provedor' ou null (a orientação dos ajudantes do chat);
  // - `rotina` e `conexoes`: se a entrada pode ganhar o MCP rotina e as conexões dela;
  // - `equipe`: se a entrada pode perguntar a outro agente (MCP equipe, só no chat; vai quando a pessoa tem agente). O agente de
  //   Prospecção não pergunta: no gateway ele não tem tool nenhuma (ops/agente/config.mjs), e os dois motores dão o mesmo;
  // - `pesquisa`: a pesquisa na internet (MCP pesquisa). Só o chat, para todo agente e todo modelo; a etapa do card não a leva;
  // - `composioPorBusca`: a Composio no modo busca (duas tools no lugar de uma por ação dos apps; ops/conexoes/composio-busca.mjs).
  // Ordem das chaves do MCP (o teste de paridade confere): conexões, prospecção do dono, navegador, o do agente de
  // Prospecção, memória, rotina, equipe, pesquisa. Em nome repetido ganham os fixos: o navegador ganha da prospecção e todos ganham das conexões.
  // Sistema: instruções do agente (com o prompt da Prospecção antes), memória, orientação.
  // - `travado`: a entrada só lê (o chat das tarefas): fica sem o `aprender`, que escreve no pedido das outras entradas.
  async function extrasDaEntrada({ pessoa, agente, id, perfil }) {
    const m = mcpDaEntrada({ raiz, pessoa, agente: agente || REVY, env, busca: perfil.composioPorBusca === true });
    let mcpConfig = null, semNavegador = null;
    if (perfil.navegador === 'conversa') {
      const escolhido = ciclo.navegador(id);
      if (escolhido !== 'nenhum' && m.navegador) {
        const nome = NAVEGADORES.find((n) => n.id === escolhido)?.nome ?? escolhido;
        // O do app abre sob demanda: sem sonda. O perfil fora do lugar (configMcp lança) conta como fora do ar.
        let vivo = escolhido === SOB_DEMANDA;
        if (!vivo) try { vivo = (await disponiveis({ env })).find((n) => n.id === escolhido)?.ok === true; } catch { /* sonda falhou: tratado como fora do ar */ }
        if (vivo) try { mcpConfig = configMcp(escolhido, { env, home, raiz }); } catch (e) { vivo = false; console.error(`Painel: navegador ${escolhido}: ${e?.message ?? e}`); }
        if (!vivo) semNavegador = nome;
      }
    } else if (perfil.navegador?.saida && perfil.navegador?.perfil) {
      for (const pasta of [perfil.navegador.saida, perfil.navegador.perfil]) mkdirSync(pasta, { recursive: true });
      mcpConfig = configMcpDoQa({ saida: perfil.navegador.saida, perfil: perfil.navegador.perfil, env });
    }
    const prospeccao = perfil.prospeccaoDoDono === true;
    if (prospeccao) mcpConfig = { mcpServers: { ...configMcpProspeccao({ raiz, pessoa, env }), ...mcpConfig?.mcpServers } };
    let sistema = agente && agente !== REVY ? instrucoesDoAgente(raiz, pessoa, agente) : null;
    if (perfil.doAgente) {
      const { prefixo = null, servidores = null } = await perfil.doAgente();
      sistema = [prefixo, sistema].filter(Boolean).join('\n\n');
      if (servidores) mcpConfig = { mcpServers: { ...mcpConfig?.mcpServers, ...servidores } };
    }
    // "Aprende com você": as duas memórias vão no prompt (a worktree não é a pasta privada) e, com a chave ligada, a tool `aprender`.
    const aprende = !quemAprende(raiz, pessoa, idDaEntrada(pessoa, agente || REVY)).erro;
    if (aprende || !perfil.memoriaSoComAprende) {
      const memoria = contextoParaClaudeCode(raiz, pessoa, agente || REVY);
      if (memoria) sistema = [sistema, memoria].filter(Boolean).join('\n\n');
    }
    // Quem usa cada skill (Ajustes): o que não é deste agente vai dito no prompt e barrado em settingsDaEntrada.
    const fora = skillsForaDoAgente(raiz, agente || REVY);
    if (fora.length) sistema = [sistema, `Estas skills não são suas, não as leia nem siga: ${fora.join(', ')}.`].filter(Boolean).join('\n\n');
    const nome = notaDoNome(raiz, agente);
    if (nome) sistema = [sistema, nome].filter(Boolean).join('\n\n');
    const noIdioma = regraDeIdioma(raiz, pessoa);
    if (noIdioma) sistema = [sistema, noIdioma].filter(Boolean).join('\n\n');
    if (perfil.orientacao) sistema = [sistema, orientacao(perfil.orientacao)].filter(Boolean).join('\n\n');
    const anota = aprende && perfil.travado !== true;
    if (anota) mcpConfig = { mcpServers: { ...mcpConfig?.mcpServers, ...configMcpMemoria({ raiz, pessoa, agente: agente || REVY }) } };
    const rotina = perfil.rotina === true && moduloLigado('rotinas', raiz) && Boolean(agente) && agente !== REVY;
    if (rotina) mcpConfig = { mcpServers: { ...mcpConfig?.mcpServers, ...configMcpRotina({ raiz, pessoa, agente }) } };
    // Perguntar a outro agente: a Revy e os agentes que a pessoa usa (agentesDaPessoa). Sem nenhum agente, a Revy fica sem.
    let equipe = false;
    if (perfil.equipe === true) { try { equipe = agentesDaPessoa(lerPessoas(raiz)[pessoa], lerAgentes(raiz)).length > 0; } catch { equipe = false; } }
    if (equipe) mcpConfig = { mcpServers: { ...mcpConfig?.mcpServers, ...configMcpEquipe({ raiz, pessoa, agente: agente || REVY, conversa: id }) } };
    const pesquisa = perfil.pesquisa === true;
    if (pesquisa) mcpConfig = { mcpServers: { ...mcpConfig?.mcpServers, ...configMcpPesquisa({ raiz }) } };
    // As conexões ficam por baixo: os servidores fixos (navegador, prospecção, memória, rotina) ganham em nome repetido.
    const conexoes = perfil.conexoes ? Object.keys(m.servidores) : [];
    if (conexoes.length) mcpConfig = { mcpServers: { ...m.servidores, ...mcpConfig?.mcpServers } };
    return { mcpConfig, sistema, aprende: anota, prospeccao, rotina, equipe, pesquisa, conexoes, semNavegador };
  }

  // As settings de uma entrada (chat ou etapa do card), a partir do que extrasDaEntrada montou: as permissões das conexões,
  // do navegador, da prospecção, da memória e da rotina, o hook de aprovação (com a entrada e a sessão da conversa) e o dos
  // ajudantes (`ajudantes`: `{ script, pasta, limite? }` ou null). Toda entrada escreve; o agente de Prospecção do chat tem a
  // configuração dele (`prospeccaoDoAgente`: `{ pastaDoAgente, raiz, mcp, webNativa }`), sem terminal.
  function settingsDaEntrada({ p, soLeitura, pessoa, agente, id, extras, ajudantes, prospeccaoDoAgente = null, rotina = null, vigiaNavegador = false }) {
    // Turno de rotina: o hook confere a ação contra o que a pessoa aprovou nela. Id ou versão fora do formato: segue pedindo o "sim".
    const daRotina = /^[a-z0-9-]{1,80}$/i.test(rotina?.id ?? '') && /^[0-9a-f]{1,64}$/.test(rotina?.versao ?? '') ? ['--rotina', rotina.id, '--rotina-versao', rotina.versao] : [];
    const sessao = { repoTravado: p.ub, soLeitura, navegador: Boolean(extras.mcpConfig?.mcpServers.navegador), vigiaNavegador, prospeccao: extras.prospeccao, aprende: extras.aprende, rotina: extras.rotina, equipe: extras.equipe, pesquisa: extras.pesquisa, conexoes: extras.conexoes, aprovacao: { script: HOOK_APROVACAO, args: ['--raiz', raiz, '--estado', estadoPassos(), '--entrada', idDaEntrada(pessoa, agente || REVY), '--sessao', id, ...(extras.travado ? ['--so-le'] : []), ...daRotina] }, ajudantes, node: process.execPath, script: HOOK, reposDir };
    const feitas = extras.travado ? configuracaoDoChatDeTarefas({ ...sessao, raiz }) : prospeccaoDoAgente ? configuracaoDoAgenteProspeccao({ ...sessao, ...prospeccaoDoAgente }) : configuracaoDaSessao({ ...sessao, escrita: true });
    return semAsSkillsDeFora(feitas, skillsForaDoAgente(raiz, agente || REVY));
  }

  // A skill que não é do agente: nem pela leitura nem pelo terminal (o `deny` vale também nos ajudantes).
  const semAsSkillsDeFora = (s, fora) => (fora.length ? { ...s, permissions: { ...s.permissions, deny: [...(s.permissions?.deny ?? []), ...fora.flatMap((x) => [`Read(//**/Skills/${x}/**)`, `Edit(//**/Skills/${x}/**)`, `Bash(*Skills/${x}*)`])] } } : s);

  // Falha de um turno do Claude Code, lida do mesmo jeito no chat e na etapa do card (o limite fica com quem chama: 429 no
  // chat, volta à fila no card). `lancou`: o `rodar` lançou (`falha` é o erro) ou voltou com `erro` (`falha` é o resultado);
  // os textos que contam como login diferem entre os dois. Volta `{ tipo: 'chave' | 'login' | 'outro', frase }`. O login que
  // falhou no resultado confere o estado da conta de novo, para a dica certa; `dica()` é a do login quando o rodar lançou.
  // O login que venceu: a conta com nome leva a dica dela; no app, a dica do app; no resto, a frase do seletor.
  const fraseDoLogin = (conta, dica, nunca = false) => (nunca && conta === 'pessoal' && dica !== DICA_LOGIN_APP ? SEM_LOGIN : ligado() && conta !== 'pessoal' ? `O login da conta ${conta} expirou. ${dica}` : dica === DICA_LOGIN_APP ? `O login do Claude expirou. ${dica}` : LOGIN_EXPIROU);
  // `modelo`: o ref do turno; a frase diz o nome dele como o seletor mostra (o Ember que falhou não vira "o Claude"). O 4xx
  // definitivo do provedor (o modelo saiu do ar, o pedido não passa) é `tipo: 'modelo'`: repetir não resolve, a frase manda trocar.
  async function falhaDoClaude(falha, { lancou, deepseek, conta, dica, modelo }) {
    const nome = nomeDoModelo(modelo, env);
    // Antes do login: o texto do CLI para a conta sem esse modelo também fala em /login.
    const cru = (lancou ? falha?.message : falha?.erro) ?? '';
    if (!deepseek && contaSemOModelo(cru)) return { tipo: 'modelo', frase: fraseDaFalhaDefinitiva(cru, modelo, env) };
    if (lancou) {
      const texto = falha?.message ?? '';
      if (deepseek && /api key|auth|401|403/i.test(texto)) return { tipo: 'chave', frase: CHAVE_RECUSADA };
      if (!deepseek && /login|auth|credential/i.test(texto)) return { tipo: 'login', frase: fraseDoLogin(conta, await dica()) };
      const definitiva = fraseDaFalhaDefinitiva(texto, modelo, env);
      if (definitiva) return { tipo: 'modelo', frase: definitiva };
      return { tipo: 'outro', frase: `O ${nome} não conseguiu responder. Tente novamente.` };
    }
    const texto = falha?.erro ?? '';
    if (deepseek && /api key|auth|401|403/i.test(texto)) return { tipo: 'chave', frase: CHAVE_RECUSADA };
    if (/login|api key|auth/i.test(texto)) {
      const e2 = await estado({ forcar: true, conta });
      return { tipo: 'login', frase: fraseDoLogin(conta, e2.dica) };
    }
    // O texto cru do CLI fica no log do painel; na tela, só o que fazer.
    console.error(`Painel: o Claude Code terminou com erro (${nome}): ${texto}`);
    const definitiva = fraseDaFalhaDefinitiva(texto, modelo, env);
    if (definitiva) return { tipo: 'modelo', frase: definitiva };
    return { tipo: 'outro', frase: `O ${nome} não conseguiu terminar. Tente de novo.` };
  }

  // Os passos da conversa (o arquivo que a tela lê ao vivo, ops/agente/passos.mjs). `passo(e)` grava um evento e `aoEvento` é o
  // que vai ao `rodar`; o `inicio` e o `fim` ficam com quem chama (no chat o `fim` vem depois do `fechar`). No chat todo evento
  // vai aos passos. Na etapa (`etapa: true`, com `daEsteira`, o aoEvento do orquestrador), o texto ao vivo (`parcial`) vai só
  // aos passos; o `turno` limpa o parcial na tela, porque a fala já entrou na conversa, e segue para a esteira com o resto.
  function passosDoTurno(id, { etapa = false, daEsteira = null, turno = null } = {}) {
    const passo = (e) => { const t = agora(); turno?.evento(e, t); registrarPasso(estadoPassos(), id, e, { agora: t, segredos: segredos() }); };
    const aoEvento = etapa
      ? (e) => { if (e.tipo === 'parcial') return passo(e); passo(e.tipo === 'turno' ? { tipo: 'parcial', texto: '' } : e); daEsteira?.(e); }
      : passo;
    return { passo, aoEvento };
  }
  const apelidos = () => { try { return JSON.parse(readFileSync(join(raiz, 'config', 'claude-repos.json'), 'utf8')); } catch { return {}; } };

  // O repo que a mensagem cita e que não é o da conversa, clonado para ler: { nome, slug, pasta }. Sem clone, sem `pasta`. Nunca lança.
  async function outroRepo(texto, repo, { soLeitura, donos }) {
    try {
      const achado = acharRepo(texto, { local: listarLocais(reposDir), apelidos: apelidos(), soLeitura, donos });
      if (!achado || achado.nome === repo?.nome) return null;
      const pasta = join(reposDir, achado.nome);
      try { await clonar({ nome: achado.nome, repo: achado.repo, reposDir, executar, donos, soLeitura }); } catch { return { nome: achado.nome, slug: achado.repo ?? null, pasta: null }; }
      return { nome: achado.nome, slug: achado.repo ?? repoValido(/github\.com[/:]([^/\s]+\/[^/\s]+?)(?:\.git)?\/?$/.exec(remotoDe(pasta))?.[1]), pasta };
    } catch { return null; }
  }

  // `modelo`: 'claude-code' ou 'claude-code:<versão>' (assinatura, pela conta), ou 'claude-code-deepseek' (OpenCode Go, sem conta nem login).
  // `skill` (com `chamada`), `projeto` e `resumo`: as mesmas notas e conferências do chat no gateway (contexto-da-conversa.mjs),
  // com caminho absoluto; as pastas delas entram como --add-dir só de leitura.
  // Anexos: os mesmos do chat do agente (salvos por /api/arquivos/enviar). O Claude Code recebe o caminho absoluto e abre com Read.
  // Vale para o envio e para a mensagem do meio do turno: o mesmo formato, as mesmas recusas.
  function conferirMensagem({ texto, anexos, pessoa }) {
    let arquivos = [];
    if (anexos !== undefined && anexos !== null) {
      if (!Array.isArray(anexos) || anexos.length > MAX_ANEXOS || anexos.some((n) => typeof n !== 'string' || !NOME_GERADO.test(n))) throw erro(400, 'Anexos inválidos.');
      arquivos = [...new Set(anexos)].map((n) => localizarArquivo(raiz, pessoa, n));
      if (arquivos.some((a) => !a)) throw erro(400, 'Anexos inválidos.');
    }
    if (arquivos.length && typeof texto === 'string' && !texto.trim()) texto = arquivos.length === 1 ? 'Veja o anexo.' : 'Veja os anexos.';
    if (typeof texto !== 'string' || !texto.trim() || semFormatoDoPainel(texto).length > LIMITE_TEXTO) throw erro(400, 'Texto inválido.'); // o limite é do que o dono escreveu
    try { validarTexto(texto); } catch (e) { throw erro(400, e.message); }
    return { texto, arquivos };
  }

  // O anexo é salvo na pasta da pessoa, e o --restricted prende o Read às pastas de trabalho: vai para a pasta da entrada.
  function anexosDaEntrada(pessoa, agente, arquivos) {
    const id = agente || REVY;
    levarFotosAoAgente(raiz, pessoa, idDaEntrada(pessoa, id), arquivos.map((a) => a.nome), { tudo: true });
    return id === REVY ? arquivos.map((a) => a.caminho) : arquivos.map((a) => join(pastaDaEntrada(raiz, pessoa, id), 'arquivos', a.nome));
  }

  // `ouvirNoMeio` (o chat do painel; a rotina no chat não): o processo roda com a entrada aberta e a mensagem que o dono escreve com o
  // turno em curso entra na próxima pausa entre passos (mensagemNoMeio). A volta leva `noMeio` (as que o Claude leu, na ordem, para
  // a conversa gravar entre a pergunta e a resposta) e `naoLidas` (as que ele não chegou a ler: o painel as manda como o próximo turno).
  // Retomada depois de o painel reiniciar (retomar-chat.mjs): `nota` vai antes do pedido (o andamento segue com o texto do dono);
  // `meioAntes` são as do meio do turno cortado, que entram na conversa antes da resposta, como lidas; `aoMeio(lista)` recebe as
  // do meio a cada mudança (chegou, foi lida), para o painel guardar o turno em curso em disco.
  // `tarefas` (tarefas-do-chat.mjs, paraOTurno): a conversa cuida das tarefas da equipe. Ela só lê, e as mudanças vão pelas tools tarefa_*,
  // que valem enquanto este turno roda. Quem o passa é a rota da mensagem do dono e a retomada dela; nenhum outro turno tem as tools.
  // `canal`: por onde o pedido chegou, para a tela Monitor (null: não conta).
  const enviar = async (pedido) => comTurno({ pessoa: pedido?.pessoa, agente: pedido?.agente, modelo: pedido?.modelo ?? CLAUDE_CODE.ref, sessao: String(pedido?.conversa).toLowerCase(), conversa: pedido?.conversa, canal: pedido?.canal === undefined ? (pedido?.rotina ? 'rotina' : 'painel') : pedido.canal, rotina: pedido?.rotina?.id }, (turno) => rodarTurno(pedido, turno));
  async function rodarTurno({ texto, conversa, esforco, pessoa, conta = 'pessoal', anexos, modelo = CLAUDE_CODE.ref, agente = null, skill = null, chamada = false, projeto = null, resumo = null, ouvirNoMeio = false, nota: notaDeFora = null, meioAntes = [], aoMeio = null, aoProcesso = null, rotina = null, tarefas = null }, turno) {
    let arquivos;
    ({ texto, arquivos } = conferirMensagem({ texto, anexos, pessoa }));
    if (typeof conversa !== 'string' || !UUID.test(conversa)) throw erro(400, 'Conversa inválida.');
    if (esforco !== undefined && esforco !== null && !CLAUDE_CODE.esforcos.includes(esforco)) throw erro(400, 'Esforço indisponível para o Claude.');
    if (!ehClaudeCode(modelo)) throw erro(400, 'Modelo indisponível para o Claude.');
    // Projeto fechado para a pessoa, skill ou projeto que não existem e resumo torto: recusa antes de rodar, como no gateway.
    if (resumo !== null && resumo !== undefined) conferirResumo(resumo);
    exigirSemResumo(raiz, agente, resumo);
    const doProjeto = projeto !== null && projeto !== undefined ? projetoDaConversa(raiz, projeto, pessoa, agente) : null;
    const notasDoContexto = [
      ...(doProjeto ? [notaDoProjeto(doProjeto, { base: raiz })] : []),
      ...(resumo ? [notaDoResumo(resumo)] : []),
      ...(skill !== null && skill !== undefined ? [notaDaSkill(raiz, skill, { chamada, base: raiz, agente: agente || REVY })] : []),
    ];
    const pastasLidas = pastasDoContexto(raiz, { skill, projeto: doProjeto });
    // DeepSeek: a chave do OpenCode no lugar do login; sem conta, sem limite de assinatura e com pasta própria (contas.mjs).
    const motor = motorDoTurno({ modelo, conta });
    if (motor.semChave) throw doProduto(503, SEM_CHAVE_DO_DEEPSEEK);
    const { deepseek, versao, guardarUso, fraseDaConta } = motor;
    conta = motor.conta;
    if (!deepseek && !contas(raiz).contas.some((c) => c.nome === conta)) throw erro(400, 'Conta do Claude desconhecida.');
    const id = conversa.toLowerCase(), trava = `${pessoa}:${id}`;
    if (ocupados.has(trava)) throw erro(503, OCUPADA);
    // Conversa de card (marcada pelo rodarEtapa no estado do ciclo), com ou sem etapa rodando: nunca pela rota comum.
    if (naEtapa(id) || ciclo.estadoDe(id)?.card != null) throw erro(409, DO_CARD);
    const login = deepseek ? { estado: 'logado', dica: '' } : await estado({ forcar: true, conta });
    if (login.estado !== 'logado') throw doProduto(503, login.estado === 'ausente' ? login.dica : fraseDoLogin(conta, login.dica, login.nunca));
    // A conferência do login leva segundos: a conta pode ter sido removida nesse meio tempo, e prepararConta recriaria a
    // pasta. Daqui até o ocupados.set não há await, então remover depois disso já cai no 409 do emUso.
    if (!deepseek && !contas(raiz).contas.some((c) => c.nome === conta)) throw erro(400, 'Conta do Claude desconhecida.');
    // Outro envio na mesma conversa pode ter passado pela primeira conferência e pegado a trava durante o login (como no resumir):
    // sem conferir de novo, os dois subiam um `claude --resume` na mesma sessão.
    if (ocupados.has(trava)) throw erro(503, OCUPADA);
    if (naEtapa(id) || ciclo.estadoDe(id)?.card != null) throw erro(409, DO_CARD);
    const { envConta, provedor } = motor.preparar();

    const parar = new AbortController();
    // fase: 'rodando' (o Claude trabalha; parar corta) ou 'fechando' (portão e junção; parar não tem o que cortar).
    // O que o dono escreveu, sem a instrução do painel (comFormatoDoPainel): é o que o andamento mostra como fala dele e o que
    // escolhe repo, PR e título. O pedido inteiro vai só ao Claude.
    const doDono = semFormatoDoPainel(texto);
    const entrada = { dono: pessoa, conversa: id, texto: doDono, desde: agora(), parar, fase: 'rodando', conta, esforco: esforco ?? null, modelo, agente: agente && agente !== REVY ? agente : null };
    // Mensagens do meio do turno. `ouvindo`: do começo até o último `claude` deste turno sair. `controle`: o do processo vivo (null
    // enquanto ele não abriu, ou entre o que não achou a sessão e o que recomeça). `espera`: chegaram sem processo aberto; entram
    // quando ele abrir. `meio`: todas, na ordem, com `entregue` (está no stdin dele) e `lida` (ele leu: o eco voltou).
    Object.assign(entrada, { ouvindo: ouvirNoMeio, controle: null, espera: [], meio: [] });
    for (const m of Array.isArray(meioAntes) ? meioAntes : []) {
      if (typeof m?.id === 'string' && typeof m.texto === 'string') entrada.meio.push({ id: m.id, texto: m.texto, anexos: Array.isArray(m.anexos) ? m.anexos.filter((a) => typeof a === 'string') : [], quando: Number.isFinite(m.quando) ? m.quando : agora(), entregue: true, lida: true });
    }
    entrada.mudouMeio = typeof aoMeio === 'function'
      ? () => { try { aoMeio(entrada.meio.map(({ id: idm, texto: t, anexos: a, quando, lida }) => ({ id: idm, texto: t, anexos: a, quando, lida }))); } catch { /* guardar em disco nunca derruba o turno */ } }
      : () => {};
    const lerNoMeio = (c) => {
      entrada.controle = c;
      for (const m of entrada.espera.splice(0)) m.entregue = c.enviar(m.pedido, m.id) === true;
    };
    // O turno em linha (meio-do-turno.mjs): onde cada mensagem do meio foi lida, o pensamento que vira resposta e o lembrete. É o
    // que a conversa gravada usa para ficar na ordem do tempo; a tela corta igual, com os passos (passos.mjs, juntar).
    const meio = criarMeioDoTurno({ mensagens: () => entrada.meio, controle: () => (entrada.ouvindo ? entrada.controle : null), pode: () => entrada.fase === 'rodando' && !parar.signal.aborted });
    const leu = (idm) => {
      if (!meio.leu(idm)) return;
      escrevendo = false;
      // O que ele tinha acabado de dizer, inteiro: a tela só tem o pedaço que chegou ao vivo.
      const dito = separarResumo(meio.cortesValidos().at(-1).parcial).resposta.trim();
      passo({ tipo: 'lida', id: idm, ...(dito && !soNadaAFazer(dito) && { texto: dito }) });
      entrada.mudouMeio();
    };
    const doMeio = (lidas) => entrada.meio.filter((m) => m.lida === lidas).map(({ id: idm, texto: t, anexos: a, quando }) => ({ id: idm, texto: t, ...(a.length && { anexos: a }), quando }));
    const cortesValidos = meio.cortesValidos;
    // `partes`: a troca na ordem do tempo, [{ fala } | { meio: id }], só quando alguma lida cortou o turno (server.mjs grava assim).
    // O Claude chegou a trabalhar neste turno? Então leu a nota do outro motor, mesmo que o turno falhe ou pare depois.
    let trabalhou = false;
    let escrevendo = false; // texto saindo depois da última mensagem lida
    const comMeio = (r) => {
      if (r.parado) { const voltam = semRespostaAoParar(cortesValidos(), escrevendo); for (const m of entrada.meio) if (voltam.has(m.id)) m.lida = false; }
      const noMeio = doMeio(true), naoLidas = doMeio(false);
      const partes = noMeio.length ? partesDoTurno(cortesValidos(), r.mensagem ?? '').map((x) => (x.tipo === 'meio' ? { meio: x.id } : { fala: mascarar(separarResumo(x.texto).resposta, segredos()) })) : [];
      if (partes.length) partes[partes.findLastIndex((x) => 'fala' in x)].fala = r.mensagem ?? '';
      const saida = { ...r, ...(noMeio.length && { noMeio }), ...(naoLidas.length && { naoLidas }), ...(partes.length > 1 && { partes }) };
      // O que sai do turno passa a faltar ao gateway (visto-por-motor.mjs).
      visto.respondeu('claude', id, trocaDe(doDono, saida), segredos(), { emDia: !saida.parado || trabalhou });
      return saida;
    };
    // A vaga global do processo `claude` sai logo antes do ocupados.set: daqui ao try não há throw, e o finally a solta.
    const soltarVaga = vagas.tentar();
    if (!soltarVaga) throw erro(503, SEM_VAGA_DO_CLAUDE);
    ocupados.set(trava, entrada);
    turno.abrir(entrada.desde);
    falhas.limpar(pessoa, id);
    const { passo, aoEvento: gravarEvento } = passosDoTurno(id, { turno });
    const aoEvento = (e) => { trabalhou ||= ehTrabalho(e); if ((e?.tipo === 'parcial' || e?.tipo === 'texto') && String(e.texto ?? '').trim()) escrevendo = true; const antes = meio.evento(e); if (antes) gravarEvento(antes); gravarEvento(e); };
    // Execução do agente de Prospecção (token do MCP): fecha logo que o claude acaba e, sem falta, no finally.
    let execProsp = null, notaDoCartao = null, doTurno = null, tmpDaCaixa = null, pastaDoRestrito = null;
    const gasto = gastoDoTurno({ pessoa, conversa: id, modelo, turno });
    const soltarExecucao = async (estado) => { if (execProsp) { const e = execProsp; execProsp = null; try { await fecharExecucao(prospeccaoDoPainel.banco, e.id, estado); } catch (err) { console.error(`Painel: não fechei a execução da prospecção: ${err?.message ?? err}`); } } };
    try {
      // Repo: o da conversa (fixo desde a primeira mensagem) ou o que a mensagem cita; sem nenhum, o brain.
      const salvo = ciclo.estadoDe(id);
      let repo = null, semClone = null;
      // Estado só com a liberação (Liberar antes da primeira mensagem) ainda não tem repo: segue para achar (revisão final, I1).
      // Repos do cliente (config/cliente.json): os só leitura e as contas que a conversa comum aceita.
      const { soLeitura: listaSL = [], donos = [] } = lerCliente(raiz).repos ?? {};
      const soLeitura = listaSoLeitura(listaSL);
      const porPasta = (nome) => soLeitura.find((s) => nomeDaPasta(s).toLowerCase() === String(nome).toLowerCase()) ?? null;
      if (salvo && salvo.nome !== undefined) repo = salvo.nome === null ? null : { nome: salvo.nome, repoTravado: salvo.repoTravado, slug: salvo.slug ?? null };
      else {
        let achado = acharRepo(doDono, { local: listarLocais(reposDir), apelidos: apelidos(), soLeitura, donos });
        // No chat das tarefas o repo citado pode ainda nem existir: sem o clone a conversa segue, e a tarefa resolve o repo dela.
        if (achado && tarefas) {
          try { await clonar({ nome: achado.nome, repo: achado.repo, reposDir, executar, donos, soLeitura }); }
          catch (e) { console.error(`Painel: não clonei ${achado.nome} para ler: ${e.message}`); semClone = achado.nome; achado = null; }
        }
        if (achado) {
          try { await clonar({ nome: achado.nome, repo: achado.repo, reposDir, executar, donos, soLeitura }); }
          catch (e) { throw erro(400, `Não consegui preparar o repo ${achado.nome}: ${e.message}`); }
          // Repo só leitura também é reconhecido pelo remoto: um clone com outro nome ganha a mesma trava de push.
          let ub = slugSoLeitura(achado.repo, soLeitura) ?? porPasta(achado.nome);
          if (!ub) {
            ub = remotoSoLeitura(remotoDe(join(reposDir, achado.nome)), soLeitura);
            if (ub) { try { await clonar({ nome: achado.nome, repo: achado.repo, reposDir, executar, repoTravado: true, donos, soLeitura }); } catch (e) { throw erro(400, `Não consegui travar o repo ${achado.nome}: ${e.message}`); } }
          }
          repo = { nome: achado.nome, repoTravado: Boolean(ub), slug: ub ?? achado.repo ?? null };
        }
      }
      // O repo só leitura é buscado pelo servidor a cada mensagem (só fetch); o Claude só lê. Falhar não impede a conversa.
      const slugUB = repo?.repoTravado ? (slugSoLeitura(repo.slug, soLeitura) ?? porPasta(repo.nome)) : null;
      let semPull = null;
      if (repo?.repoTravado) {
        const a = slugUB ? await atualizar({ pasta: join(reposDir, repo.nome), slug: slugUB, executar }) : { ok: false, motivo: 'o repo saiu de repos.soLeitura' };
        if (!a.ok) semPull = a.motivo || 'motivo desconhecido';
      }
      // PR existente (revisão final, I4): só a primeira mensagem liberada escolhe a PR, num repo com slug conhecido; a PR
      // rascunho da própria conversa não conta. Conferida aqui (dele, aberta, não de fork, head não protegida). Recusada vira
      // aviso e a mensagem roda na branch da conversa. Outra PR depois de fixada é ignorada com aviso.
      let pr = null, avisoPR = null;
      const est = ciclo.estadoDe(id);
      const slug = repo ? (repo.repoTravado ? slugUB : (repo.slug ?? est?.slug ?? null)) : null;
      // Acesso completo sempre (19 dez 2026): a primeira mensagem (ou a primeira de uma conversa que era só leitura) escolhe a PR.
      const primeiraLiberada = est?.modoVisto !== 'escrita';
      let citada = !tarefas && slug && (primeiraLiberada || est?.pr) ? acharPR(doDono, slug) : null;
      if (citada && est?.prAberta && String(est.prAberta).endsWith(`/pull/${citada}`)) citada = null;
      if (citada && est.pr && citada !== est.pr.numero) avisoPR = `Esta conversa já trabalha na PR #${est.pr.numero}; para a PR #${citada}, abra uma conversa nova.`;
      else if (citada && !est.pr) {
        const c = await conferir({ slug, numero: citada, executar });
        if (c.ok) pr = c; else avisoPR = `Não vou trabalhar na PR #${citada}: ${c.motivo}. Segui na branch da conversa.`;
      }
      // A conversa das tarefas pode falar de outro repo: ele entra só para leitura, e a tarefa pedida nesta mensagem é nele.
      const outro = tarefas && !semClone ? await outroRepo(doDono, repo, { soLeitura, donos }) : null;
      if (outro?.pasta) pastasLidas.push(outro.pasta);
      const titulo = doDono.split('\n')[0];
      // Quem não vê todos os projetos: lido com a trava da conversa já posta, então uma mudança daqui em diante para o turno
      // (pararQuemPerdeu). O clone do brain tem todos.
      const restrito = recorteDe(raiz, { pessoa, agente: agente || REVY });
      if (restrito && repo && ehCloneDoBrain(raiz, join(reposDir, repo.nome), repo.slug)) throw erro(403, SEM_O_BRAIN);
      let p;
      try { p = await ciclo.preparar({ conversa: id, repo, titulo, pr, restrito }); }
      catch (e) {
        if (!pr) throw e;
        avisoPR = `Não vou trabalhar na PR #${pr.numero}: ${e.message} Segui na branch da conversa.`;
        pr = null;
        p = await ciclo.preparar({ conversa: id, repo, titulo, pr: null, restrito });
      }
      passo({ tipo: 'inicio' });
      // Toda conversa escreve (acesso completo, decisão do dono de 19 dez 2026). A Revy tem shell livre, sem sandbox
      // (pedido de 01 dez 2026; repo só leitura também). Agente que não é a Revy escreve, mas nunca em modo livre (ambiente
      // inteiro do painel, com as chaves da Composio).
      const ehAgente = Boolean(agente && agente !== REVY);
      // App de desktop sem Acesso completo (`terminal: false`): Claude Code sem Bash e nunca livre (claudeNoChat).
      const semShell = lerCliente(raiz).terminal !== true;
      // Com o chat das tarefas ligado, todo turno deste agente só lê, também o que não é fala do dono (rotina, apresentação): senão
      // uma rotina criada na conversa rodaria com o terminal que a conversa não tem. `soLe`: a rotina que nasceu nele, mesmo depois de desligado.
      const travado = Boolean(tarefas) || chatLigado(raiz, agente) || rotina?.soLe === true;
      const livre = !ehAgente && !semShell && !travado;
      // Desligado o chat, o agente que esta rotina chamasse não teria como saber que o pedido veio dele (delegacao.mjs, vemDoChat): ela não chama.
      const soLeSemChat = rotina?.soLe === true && !chatLigado(raiz, agente);
      // Agente de Prospecção: perfil sem terminal (settings e tools próprias); o MCP dele só com o módulo ligado e o banco à mão.
      const ehProspeccao = ehAgente && tipoDoAgente(lerAgentes(raiz)[agente]) === 'prospeccao';
      const pastaPropria = pastaDaEntrada(raiz, pessoa, agente || REVY);
      mkdirSync(pastaPropria, { recursive: true });
      const pastaProspeccao = ehProspeccao ? pastaPropria : null;
      const caixa = Boolean(restrito) && !semShell && !travado && !ehProspeccao && temCaixa();
      if (restrito) pastaDoRestrito = pastaPropria;
      // Na caixa as temporárias do servidor somem: esta é a do turno, e sai com ele.
      if (caixa) tmpDaCaixa = mkdtempSync(join(tmpdir(), 'revy-caixa-'));
      const envDaCaixa = caixa ? { TMPDIR: tmpDaCaixa, CLAUDE_CODE_TMPDIR: tmpDaCaixa, npm_config_cache: join(tmpDaCaixa, 'npm'), NODE_USE_ENV_PROXY: '1' } : null;
      // Módulo `subagentes`: o chat abre ajudantes (Agent), com a escolha de modelo da assinatura ou o mesmo do provedor.
      const ajudantes = moduloLigado('subagentes', raiz);
      // Navegador escolhido na conversa: fora do ar, a mensagem roda sem ele, e o Claude e o dono são avisados. As conexões
      // (Composio, logins diretos, navegador) são as que a regra única dá a esta entrada, a Revy inclusive. A prospecção do dono
      // vai sempre, com ou sem navegador (o disparo sai com Claude como modelo padrão). Agente que não é a Revy: as instruções
      // dele (AGENTE.md) e só as contas que o dono deu a ele. Módulo `rotinas`: só conversa de agente que não é a Revy ganha o
      // propor_cron (a Revy cria rotina pelo gateway; rotina da Revy roda com shell e a do dono agendada vai salva sem "sim").
      // A Composio vai no modo busca: dois nomes no lugar de um por ação dos apps (eram 426 na Revy, 20 dez 2026).
      const extras = await extrasDaEntrada({ pessoa, agente, id, perfil: {
        navegador: 'conversa', prospeccaoDoDono: !ehAgente && ehDono(raiz, pessoa), memoriaSoComAprende: false,
        orientacao: ajudantes ? (provedor ? 'provedor' : 'assinatura') : null, rotina: true, equipe: !ehProspeccao && !soLeSemChat, pesquisa: true, conexoes: true, composioPorBusca: true, travado,
        doAgente: ehProspeccao ? async () => {
          mkdirSync(pastaProspeccao, { recursive: true });
          const prefixo = promptDoAgente({ nome: lerAgentes(raiz)[agente].nome });
          if (!(prospeccaoDoPainel?.banco && moduloLigado('prospeccao', raiz))) return { prefixo };
          // Lida antes de abrir a rodada nova: o que o dono decidiu no cartão desde a última resposta vai no começo do pedido.
          try { notaDoCartao = await notaDasDecisoes(prospeccaoDoPainel.banco, { agente, conversa: id }); } catch { /* sem nota: o turno segue */ }
          // O segundo pedido do mesmo agente dá 409 aqui (o índice único do banco), igual a qualquer 409 da rota.
          execProsp = await abrirExecucao(prospeccaoDoPainel.banco, { agente, conversa: id, pessoa });
          // O token vai só no --mcp-config, que o rodar grava num arquivo 0600; nunca no argv nem em log.
          return { prefixo, servidores: configMcpDoAgenteDeProspeccao({ execucao: execProsp.id, token: execProsp.token, porta: prospeccaoDoPainel.porta, perfil: 'dono' }) };
        } : null,
      } });
      const { semNavegador } = extras;
      extras.travado = travado;
      if (tarefas) {
        doTurno = tarefas.abrir({ falas: () => [doDono, ...entrada.meio.map((m) => semFormatoDoPainel(m.texto))], anexos: arquivos.length, repo: () => outro?.slug ?? slug ?? ciclo.estadoDe(id)?.slug ?? null });
      }
      const mcpConfig = doTurno ? { mcpServers: { ...extras.mcpConfig?.mcpServers, ...doTurno.servidores } } : extras.mcpConfig;
      const sistema = [extras.sistema, ...(tarefas ? [REGRA_DO_CHAT] : []), notaDaPasta(pastaPropria)].filter(Boolean).join('\n\n');
      const settingsDoTurno = soLeituraEm(settingsDaEntrada({ p, soLeitura, pessoa, agente, id, extras, rotina, vigiaNavegador: true,
        ajudantes: ajudantes ? { script: HOOK_AJUDANTES, pasta: pastaDosAjudantes(raiz) } : null,
        prospeccaoDoAgente: ehProspeccao ? { pastaDoAgente: pastaProspeccao, raiz, mcp: execProsp !== null, webNativa: !provedor } : null }), pastasLidas);
      const doAgente = ehAgente ? semReescreverOAgente(settingsDoTurno, pastaPropria) : settingsDoTurno;
      const settings = !restrito ? doAgente : configuracaoDoRestrito(doAgente, { cwd: p.cwd, pasta: pastaPropria, tmp: tmpDaCaixa, raiz, reposDir, caixa, lidas: pastasLidas, gitDoClone: repo ? join(reposDir, repo.nome, '.git') : null, extras: [nodeDaHome()] });
      // O agente de Prospecção não tem a nota de commit: escreve na pasta dele e o commit não é dele.
      const nota = ehProspeccao || travado ? null : restrito ? NOTA_DO_RESTRITO(p.branch, { caixa, brain: !repo }) : semShell ? NOTA_SEM_SHELL(p.branch) : NOTA(p.cwd, p.branch, livre, !repo, env.BRAIN_SUPERVISOR === 'docker');
      const avisos = [...((p.nota ?? p.primeira) && nota ? [nota] : []), ...(p.aviso ? [`[Painel: ${p.aviso}]`] : []), ...(semNavegador ? [`[Painel: o navegador ${semNavegador} não respondeu; esta mensagem rodou sem navegador.]`] : [])];
      if (ciclo.consumirParado(id)) avisos.unshift(NOTA_PARADO);
      if (typeof notaDeFora === 'string' && notaDeFora) avisos.unshift(notaDeFora);
      if (arquivos.length) avisos.push(notaDeAnexosDoClaude(anexosDaEntrada(pessoa, agente, arquivos)));
      if (notaDoCartao) avisos.push(notaDoCartao);
      if (semClone) avisos.push(`[Painel: não consegui baixar o repo ${semClone} para você ler.]`);
      if (outro?.pasta) avisos.push(`[Painel: o repo ${outro.nome}, só para leitura, está em ${outro.pasta}.]`);
      const dasTarefas = tarefas ? await tarefas.nota() : '';
      if (dasTarefas) avisos.push(dasTarefas);
      avisos.push(...notasDoContexto);
      // Sessão nova numa conversa que já tem mensagens no banco (trocou de motor no seletor): as últimas vão antes de tudo, só
      // o texto e só desta conversa da pessoa (historico-da-conversa.mjs). Conversa nova não tem o que contar e segue igual.
      const doBanco = p.primeira ? await lerNotaDoHistorico(historico, { pessoa, conversa: id, atual: doDono, segredos: segredos() }) : null;
      if (doBanco) avisos.unshift(doBanco.nota);
      // Sessão que existe: só o que foi dito no gateway desde a última resposta daqui.
      const doOutro = doBanco ? null : visto.nota('claude', id, segredos());
      if (doOutro) avisos.unshift(doOutro);
      const pedidoAoClaude = avisos.length ? `${avisos.join('\n')}\n\n${texto}` : texto;
      // O turno anterior desta conversa já fechou (Parar, painel reiniciado): os ajudantes dele que o hook ainda conta não existem.
      esquecerAjudantes(raiz, id);
      let r, recomecou = false, retomou = Boolean(doBanco), semResposta = [];
      const rodarCom = (primeira, pedido, troca = {}) => rodar({ bin, binArgs, cwd: p.cwd, texto: pedido, sessao: id, primeira, settings, livre, esforco: esforco ?? undefined, leitura: false, mcpConfig, sistema, ajudantes, ...(travado && { ferramentas: `${TOOLS_LEITURA}${ajudantes ? ',Agent' : ''}` }), ...(!ehProspeccao && !travado && (semShell || (restrito && !caixa)) && { ferramentas: toolsDoChat({ semShell: true, leitura: false, ajudantes }) }), ...(ehProspeccao && { ferramentas: `${toolsDaProspeccao({ webNativa: !provedor })}${ajudantes ? ',Agent' : ''}` }), extraDirs: [pastaPropria, ...(caixa ? [tmpDaCaixa] : []), ...pastasLidas], pluginDirs: tarefas ? [] : [PASTA_SUPERPOWERS], ...(versao && { modelo: versao }), provedor, parciais: true, sinal: parar.signal, aoEvento, ...((envConta || envDaCaixa) && { env: { ...envConta, ...envDaCaixa } }),
        ...(ouvirNoMeio && { entradaAberta: true, aoControle: lerNoMeio, aoLida: leu }),
        ...(typeof aoProcesso === 'function' && { aoProcesso }),
        // A sessão existe desde o primeiro evento com session_id: cancelar ou cair depois disso não pode repetir --session-id.
        aoSessao: () => ciclo.iniciou(id), ...troca }).then(gasto.contar, (e) => { gasto.contar(e); throw e; });
      // Mensagem do meio lida e sem resposta (semRespostaNoMeio): mais um turno na mesma sessão, só para responder a ela. Os passos
      // dele entram no bloco ao vivo; o texto não (o parcial tomaria o lugar da resposta final na tela): ele volta em
      // `respostaAoMeio` e entra na conversa logo depois da final (troca-do-turno.mjs, conversa.js concluir). Falhar aqui não
      // derruba a resposta do turno.
      let respostaAoMeio = null;
      const responderOMeio = async () => {
        if (!r || r.erro || parar.signal.aborted) return null;
        const caladas = meio.caladas();
        if (!caladas.length) return null;
        try {
          const so = (e) => { if (e?.tipo === 'pensamento' || e?.tipo === 'passo') gravarEvento(e); };
          const r2 = await rodarCom(false, RESPONDA_O_MEIO(caladas.map((m) => m.texto.trim())), { aoEvento: so, entradaAberta: false, aoControle: undefined, aoLida: undefined });
          if (r2?.erro) { console.error(`Painel: o turno que respondia à mensagem do meio falhou: ${String(r2.erro).slice(0, 200)}`); return null; }
          const texto = resumoDoTurno(r2.textos?.length ? r2.textos : [r2.texto]).resposta.trim();
          return texto ? { texto: mascarar(texto, segredos()), ids: caladas.map((m) => m.id) } : null;
        } catch (e) {
          if (!e?.cancelado) console.error(`Painel: o turno que respondia à mensagem do meio falhou: ${e?.message ?? e}`);
          return null;
        }
      };
      try {
        try { r = await rodarCom(p.primeira, pedidoAoClaude); } finally { entrada.controle = null; }
        if (!p.primeira && SEM_CONVERSA.test(r?.erro ?? '')) {
          recomecou = true;
          console.error(`Painel: o Claude Code não achou a sessão da conversa ${id} no --resume; ${ondeEstaASessao({ configDir: pastaDeConfig(envConta), cwd: p.cwd, sessao: id })}.`);
          // O processo que não abriu não leu nada: o que ele tinha recebido vai de novo para o que recomeça.
          for (const m of entrada.meio) if (!m.lida && m.entregue) { m.entregue = false; entrada.espera.push(m); }
          // A sessão nova começa com as últimas mensagens da conversa, lidas do banco; sem elas (banco fora, conversa sem
          // mensagens gravadas), com a nota de antes.
          const h = await lerNotaDoHistorico(historico, { pessoa, conversa: id, atual: doDono, segredos: segredos() });
          retomou = Boolean(h);
          try { r = await rodarCom(true, `${[h?.nota ?? NOTA_RECOMECO, ...(nota && !avisos.includes(nota) ? [nota] : []), ...(h ? avisos.filter((a) => a !== doOutro) : avisos)].join('\n')}\n\n${texto}`); } finally { entrada.controle = null; }
          // Se o claude não gravou a sessão nem agora, o próximo --resume falha de novo: o log diz onde ela devia estar.
          if (!r?.erro) console.error(`Painel: depois do recomeço da conversa ${id}, ${ondeEstaASessao({ configDir: pastaDeConfig(envConta), cwd: p.cwd, sessao: id })}.`);
        }
        // Ele respondeu à mensagem do meio e o turno acabou ali (nenhuma ferramenta depois da leitura): mais um turno na mesma
        // sessão, ainda ouvindo, para seguir o trabalho (CONTINUE_O_TRABALHO, meio-do-turno.mjs). A resposta dele à mensagem
        // vira texto entre passos, à vista logo depois dela; o turno novo é a continuação do mesmo bloco. Só NADA_A_FAZER, ou
        // falha: vale a resposta de antes.
        const continuadas = new Set();
        for (let k = 0; k < MAX_CONTINUACOES && r && !r.erro && !parar.signal.aborted; k++) {
          const ids = paraContinuar(cortesValidos(), continuadas);
          if (!ids.length) break;
          for (const x of ids) continuadas.add(x);
          const dita = separarResumo(r.falas?.at(-1) ?? resumoDoTurno(r.textos?.length ? r.textos : [r.texto]).resposta).resposta.trim();
          if (dita) aoEvento({ tipo: 'texto', texto: dita });
          const anterior = r;
          try { r = await rodarCom(false, CONTINUE_O_TRABALHO); } finally { entrada.controle = null; }
          const seguiu = r?.erro ? '' : resumoDoTurno(r.textos?.length ? r.textos : [r.texto]).resposta;
          if (r?.erro) console.error(`Painel: a continuação depois da mensagem do meio falhou: ${String(r.erro).slice(0, 200)}`);
          if (r?.erro || soNadaAFazer(seguiu)) { r = anterior; break; }
        }
        entrada.ouvindo = false;
        // O processo morreu no turno que uma mensagem do meio abriu, antes do `result` dela (execucao.mjs semResposta): ela não
        // foi respondida e volta como não lida (naoLidas), nunca como lida numa resposta que não fala dela.
        semResposta = entrada.meio.filter((m) => m.lida && (r?.semResposta ?? []).includes(m.id));
        if (semResposta.length) { for (const m of semResposta) m.lida = false; entrada.mudouMeio(); }
        respostaAoMeio = await responderOMeio();
      } catch (e) {
        entrada.ouvindo = false;
        await soltarExecucao('interrompida');
        // Parado pelo botão: não é erro. O que já estava mexido vira commit na branch da conversa e a resposta diz isso;
        // a pergunta e os passos ficam na conversa (antes sumiam, e o texto voltava ao campo).
        if (e?.cancelado) {
          ciclo.parou(id);
          const g = await ciclo.guardar({ conversa: id });
          if (entrada.perdeu) return comMeio({ mensagem: fraseEm(idiomaDaPessoa(raiz, pessoa), g.guardou ? `_Os projetos deste agente mudaram, então parei aqui. O que já estava feito ficou salvo num commit na branch \`${g.branch}\`._` : '_Os projetos deste agente mudaram, então parei aqui._'), parado: true, custo: null, modelo, ...(conta && { conta }), ...(p.branch && { branch: p.branch }) });
          const nota = g.guardou
            ? `_Parado a pedido. O que já estava feito ficou salvo num commit na branch \`${g.branch}\`; a próxima mensagem continua dali e junta tudo._`
            : g.erro ? `_Parado a pedido. Não consegui salvar o que já estava feito (${g.erro}); os arquivos seguem na worktree ${p.cwd}._`
            : '_Parado a pedido._';
          return comMeio({ mensagem: nota, parado: true, custo: null, modelo, ...(conta && { conta }), ...(p.branch && { branch: p.branch }) });
        }
        console.error(`Painel: o Claude Code falhou: ${e?.message ?? e}`);
        if (e?.limite) {
          guardarUso(e.janelas);
          throw erro(429, fraseDaConta(e.limite));
        }
        const f = await falhaDoClaude(e, { lancou: true, deepseek, conta, modelo, dica: () => login.dica });
        turno.porque(f, e?.message);
        throw doProduto(502, f.frase);
      }
      entrada.fase = 'fechando';
      // O Parar com o turno fechando corta o portão do brain (lint e testes, minutos); o push e a PR terminam (ciclo.fechar).
      entrada.pararFecho = new AbortController();
      await soltarExecucao(r.erro ? 'interrompida' : 'pronta');
      ciclo.iniciou(id);
      if (r.erro) {
        if (r.limite) {
          guardarUso(r.janelas);
          throw erro(429, fraseDaConta(r.limite));
        }
        const f = await falhaDoClaude(r, { lancou: false, deepseek, conta, modelo });
        turno.porque(f, r.erro);
        throw doProduto(f.tipo === 'outro' || f.tipo === 'modelo' ? 502 : 503, f.frase);
      }
      guardarUso(r.janelas);
      // A última linha "Commit: ..." é o resumo para a mensagem do commit; não vai ao dono.
      const { resposta, resumo } = resumoDoTurno(r.textos?.length ? r.textos : [r.texto]);
      const f = await ciclo.fechar({ conversa: id, resumo, sinal: entrada.pararFecho.signal });
      if (f.parado) {
        ciclo.parou(id);
        const nota = `_Parado a pedido nos testes do brain. O que já estava feito ficou salvo num commit na branch \`${f.branch ?? p.branch}\`; nada foi juntado na main. A próxima mensagem continua dali._`;
        return comMeio({ mensagem: mascarar(`${resposta ? `${resposta}\n\n` : ''}${nota}`, segredos()), parado: true, custo: null, modelo, uso: r.uso, ...(conta && { conta }), ...(p.branch && { branch: p.branch }) });
      }
      // Mensagem que chegou com o turno fechando abre outro turno no mesmo processo: cada um responde, e as falas vão juntas.
      // A fala de um turno que fechava quando a mensagem do meio chegou já fica no bloco de antes dela (partes-do-turno.mjs): não repete.
      const ditas = new Set(cortesValidos().filter((i) => i.tipo === 'lida' && i.parcial.trim()).map((i) => separarResumo(i.parcial).resposta.trim()));
      const falas = (r.falas ?? []).map((t) => separarResumo(t).resposta).filter((t) => t.trim() && !ditas.has(t.trim()));
      // Turno cortado sem `result` (semResposta): a fala dele ficou pela metade e não entra; valem as dos turnos que fecharam.
      let mensagem = (falas.length > 1 || (semResposta.length && falas.length) ? falas.join('\n\n') : resposta) || '(sem texto)';
      // Prospecção: proposta só se aprova no cartão; opção de "aprovar" na fala sai e uma linha aponta o cartão.
      if (ehProspeccao) mensagem = semAprovacaoNaFala(mensagem).texto;
      if (retomou) mensagem = `${AVISO_RETOMOU}\n\n${mensagem}`;
      else if (recomecou) mensagem = `_O Claude não achou a conversa anterior; comecei uma nova, sem o histórico dela._\n\n${mensagem}`;
      // As notas do painel no fim da resposta saem na língua da pessoa.
      const lingua = idiomaDaPessoa(raiz, pessoa), notaNossa = (texto) => { mensagem += `\n\n${fraseEm(lingua, texto)}`; }, notaPronta = (texto) => { mensagem += `\n\n_${texto}_`; };
      if (semResposta.length) notaNossa(`_O Claude parou antes de responder ${semResposta.length === 1 ? 'à sua última mensagem; ela não entrou' : `às suas ${semResposta.length} últimas mensagens; elas não entraram`} nesta resposta._`);
      if (semNavegador) notaNossa(`_O navegador ${semNavegador} não respondeu; esta mensagem rodou sem navegador._`);
      if (avisoPR) notaPronta(motivoEm(lingua, avisoPR));
      if (semPull) notaNossa(`_Não consegui atualizar o repo só leitura (${semPull}): li o que já estava no disco._`);
      if (f.foraDoCommit?.length) notaNossa(`_Imagens novas ficaram fora do commit (navegador ligado): ${f.foraDoCommit.slice(0, 5).join(', ')}${f.foraDoCommit.length > 5 ? (lingua === 'en' ? ` and ${f.foraDoCommit.length - 5} more` : ` e mais ${f.foraDoCommit.length - 5}`) : ''}. Estão na worktree ${p.cwd}; peça para commitar se forem de propósito._`);
      if (f.recusados?.length) notaNossa(`_Ficou fora do commit o que este agente não pode gravar: ${f.recusados.slice(0, 5).join(', ')}${f.recusados.length > 5 ? (lingua === 'en' ? ` and ${f.recusados.length - 5} more` : ` e mais ${f.recusados.length - 5}`) : ''}._`);
      if (f.mudou) {
        // Deu certo no brain: nada a dizer. A linha técnica é de quem ligou os detalhes técnicos em Ajustes.
        let tecnico = false;
        try { tecnico = preferenciasDe(raiz, pessoa).tecnico; } catch { /* sem perfil: vale o de fábrica, desligado */ }
        if (f.juntou && tecnico) notaNossa(f.deploy ? `_Juntado em \`${f.em}\`: lint e testes passaram. Sobe na VPS em até 1 min._` : `_Juntado em \`${f.em}\`: lint e testes passaram._`);
        if (f.main) notaNossa(`_Enviado para \`${f.main}\` (${f.commit})._`);
        if (f.aviso) notaPronta(motivoEm(lingua, f.aviso));
        if (f.pr) notaNossa(`_PR rascunho: ${f.pr}_`);
        // Só o motivo, numa linha: o relatório do lint ou dos testes não é resposta ao que o dono pediu e fica no log do painel.
        if (f.erro) notaPronta(motivoEm(lingua, f.erro));
        if (f.tecnico && tecnico) notaPronta(motivoEm(lingua, f.tecnico));
        if (f.detalhe) console.error(`Painel: a conversa ${id} não entrou no brain: ${mascarar(f.detalhe, segredos())}`);
      }
      // A resposta final também passa pela máscara: nem o banco, nem a resposta, nem o push levam segredo.
      mensagem = mascarar(mensagem, segredos());
      return comMeio({ mensagem, custo: null, modelo, uso: r.uso, ...(conta && { conta }), ...(p.branch && { branch: p.branch }), ...(respostaAoMeio && { respostaAoMeio }) });
    } catch (e) {
      falhas.anotar(pessoa, id, e?.message ?? String(e));
      if (trabalhou) visto.leu('claude', id);
      throw e;
    } finally {
      if (tmpDaCaixa) try { rmSync(tmpDaCaixa, { recursive: true, force: true }); } catch { /* fica na temporária */ }
      if (pastaDoRestrito) try { tirarLinksParaFora(pastaDoRestrito); } catch (e) { console.error(`Painel: não conferi os links da pasta do agente: ${e?.message ?? e}`); }
      doTurno?.fechar(); entrada.ouvindo = false; passo({ tipo: 'fim' }); soltarTrava(trava, entrada); soltarVaga(); await soltarExecucao('interrompida').catch(() => {}); await gasto.gravar(); }
  }

  // Mensagem do dono com o turno do Claude Code em curso nesta conversa: vai ao stdin do processo e entra na próxima pausa entre
  // passos, sem parar o trabalho. `agora` ("Rodar agora", Esc): corta o passo em curso e a mensagem abre o turno seguinte. Sem
  // turno que ouça (nenhum, fechando, resumo, rotina, processo morto), volta `{ entregue: false }` e o painel a manda como o
  // próximo turno. Com o processo ainda abrindo, ela espera e entra quando ele abrir. Não pega a trava: é do turno em curso.
  function mensagemNoMeio({ conversa, pessoa, texto, anexos, agora: jaNaHora = false }) {
    if (typeof conversa !== 'string' || !UUID.test(conversa)) throw erro(400, 'Conversa inválida.');
    const id = conversa.toLowerCase();
    if (naEtapa(id) || ciclo.estadoDe(id)?.card != null) throw erro(409, DO_CARD);
    const conferida = conferirMensagem({ texto, anexos, pessoa });
    const t = ocupados.get(`${pessoa}:${id}`);
    if (!t?.ouvindo || t.fase !== 'rodando' || t.parar.signal.aborted) return { entregue: false };
    const m = {
      id: randomUUID(), texto: semFormatoDoPainel(conferida.texto), anexos: conferida.arquivos.map((a) => a.nome), quando: agora(), entregue: false, lida: false,
      pedido: `${conferida.arquivos.length ? `${notaDeAnexosDoClaude(anexosDaEntrada(pessoa, t.agente, conferida.arquivos))}\n\n` : ''}${conferida.texto}\n\n${OUVIU_NO_MEIO}`,
    };
    if (!t.controle) { t.espera.push(m); t.meio.push(m); t.mudouMeio?.(); return { entregue: true, id: m.id }; }
    // Sem await entre interromper e enviar: o turno cortado já tem a mensagem que abre o próximo.
    if (jaNaHora) t.controle.interromper();
    if (t.controle.enviar(m.pedido, m.id) !== true) return { entregue: false };
    m.entregue = true;
    t.meio.push(m);
    t.mudouMeio?.();
    return { entregue: true, id: m.id };
  }

  // "Rodar agora" (ou Esc) com mensagens já entregues e ainda não lidas: corta o passo em curso para o Claude lê-las já.
  function naFrente({ conversa, pessoa }) {
    if (typeof conversa !== 'string' || !UUID.test(conversa)) throw erro(400, 'Conversa inválida.');
    const t = ocupados.get(`${pessoa}:${conversa.toLowerCase()}`);
    if (!t?.ouvindo || !t.controle || t.fase !== 'rodando' || !t.meio.some((m) => m.entregue && !m.lida)) return { entregue: false };
    t.controle.interromper();
    return { entregue: t.controle.enviar(PAROU_PARA_OUVIR) === true };
  }

  // "Resumir e continuar em conversa nova" numa conversa do Claude Code: o mesmo pedido do gateway (PEDIDO_DE_RESUMO), na sessão
  // da conversa (--resume, na worktree dela e na mesma conta), sem nenhuma tool nem MCP. Divide a trava com o envio. O texto
  // volta para o painel abrir a conversa nova, que tem outro id e por isso começa outra sessão; nada é gravado aqui.
  const resumir = async (pedido) => comTurno({ pessoa: pedido?.pessoa, agente: pedido?.agente, modelo: pedido?.modelo ?? CLAUDE_CODE.ref, sessao: String(pedido?.conversa).toLowerCase(), conversa: pedido?.conversa, canal: 'sistema' }, (turno) => rodarResumo(pedido, turno));
  async function rodarResumo({ conversa, pessoa, conta = 'pessoal', modelo = CLAUDE_CODE.ref, sinal } = {}, turno) {
    if (typeof conversa !== 'string' || !UUID.test(conversa)) throw erro(400, 'Conversa inválida.');
    if (!ehClaudeCode(modelo)) throw erro(400, 'Modelo indisponível para o Claude.');
    const motor = motorDoTurno({ modelo, conta });
    if (motor.semChave) throw erro(503, SEM_CHAVE_DO_DEEPSEEK);
    const { deepseek, versao, fraseDaConta } = motor;
    conta = motor.conta;
    if (!deepseek && !contas(raiz).contas.some((c) => c.nome === conta)) throw erro(400, 'Conta do Claude desconhecida.');
    const id = conversa.toLowerCase(), trava = `${pessoa}:${id}`;
    if (ocupados.has(trava)) throw erro(503, OCUPADA);
    const salvo = ciclo.estadoDe(id);
    if (naEtapa(id) || salvo?.card != null) throw erro(409, DO_CARD);
    if (!salvo?.iniciada || typeof salvo.cwd !== 'string' || !existsSync(salvo.cwd)) throw erro(409, 'Esta conversa ainda não tem o que resumir.');
    const login = deepseek ? { estado: 'logado', dica: '' } : await estado({ forcar: true, conta });
    if (login.estado !== 'logado') throw erro(503, login.estado === 'ausente' ? login.dica : fraseDoLogin(conta, login.dica, login.nunca));
    if (ocupados.has(trava)) throw erro(503, OCUPADA);
    const { envConta, provedor } = motor.preparar();
    const soltarVaga = vagas.tentar();
    if (!soltarVaga) throw erro(503, SEM_VAGA_DO_CLAUDE);
    const parar = new AbortController();
    if (sinal) { if (sinal.aborted) parar.abort(); else sinal.addEventListener('abort', () => parar.abort(), { once: true }); }
    const doResumo = { dono: pessoa, conversa: id, texto: '', resumo: true, desde: agora(), parar, fase: 'rodando', conta, esforco: null, modelo, agente: null };
    ocupados.set(trava, doResumo);
    turno.abrir(doResumo.desde);
    let r;
    const gasto = gastoDoTurno({ pessoa, conversa: id, modelo, turno });
    try {
      r = await rodar({ bin, binArgs, cwd: salvo.cwd, texto: PEDIDO_DE_RESUMO, sessao: id, primeira: false, settings: configuracaoRestrita([]), ferramentas: '', livre: false, leitura: true, mcpConfig: null, sistema: null, ...(versao && { modelo: versao }), provedor, sinal: parar.signal, ...(envConta && { env: envConta }) });
    } catch (e) {
      if (e?.cancelado || parar.signal.aborted) throw erro(499, 'Pedido cancelado.');
      if (e?.limite) throw erro(429, fraseDaConta(e.limite));
      console.error(`Painel: o resumo do Claude Code falhou: ${e?.message ?? e}`);
      turno.porque({ tipo: 'outro', frase: null }, e?.message);
      throw erro(502, 'O agente não conseguiu resumir. Tente de novo.');
    } finally { soltarTrava(trava, doResumo); soltarVaga(); gasto.contar(r); await gasto.gravar(); }
    if (r?.erro) {
      if (r.limite) throw erro(429, fraseDaConta(r.limite));
      if (SEM_CONVERSA.test(r.erro)) throw erro(409, 'O Claude não achou a sessão desta conversa. Resuma à mão ou continue nela.');
      turno.porque({ tipo: 'outro', frase: null }, r.erro);
      throw erro(502, 'O agente não conseguiu resumir. Tente de novo.');
    }
    const texto = typeof r?.texto === 'string' && r.texto.trim() ? r.texto : (r?.textos ?? []).filter((t) => typeof t === 'string').join('\n\n');
    if (!texto.trim()) throw erro(502, 'O agente não conseguiu resumir. Tente de novo.');
    return { resumo: resumoDaResposta(mascarar(texto, segredos())), custo: null, modelo, uso: r.uso ?? null, ...(conta && { conta }) };
  }

  // Etapa da esteira (Desenvolvedor): o mesmo preparo do `enviar` (conta, worktree do card, navegador, instruções e Composio
  // do agente), com stdin aberto e sem --restricted (decisão 7: a única exceção ao modo da conversa comum). Sem `ocupados`
  // nem o 503: a vez do card é do orquestrador (ops/esteira/esteira.mjs), que também segura o deploy com `durante`.
  // `navegador: { saida, perfil }` (no qa e no dev, quando a esteira pede): Chromium próprio da etapa (configMcpDoQa), sem a conta
  // `navegador` nem o Chromium compartilhado; o perfil some no fim, os prints ficam. A etapa qa nunca usa o compartilhado.
  // `pluginDirs`: o plugin com as skills que só o motor tem (ops/esteira/skills-do-motor.mjs), além do superpowers; só vale
  // dentro de estado/esteira/.
  // O Review e a Segurança só leem (TOOLS_CONFERENCIA e configuracaoDaConferencia): sem terminal, sem gravar arquivo, sem navegador,
  // conexões nem a tool `aprender`. O relatório é a última fala, que a esteira grava.
  // Card do chat (`exigePlano: true`): até o dono aprovar o plano, nenhuma etapa tem terminal, rede, conexão ou navegador, e só se grava na
  // pasta do card (configuracaoDoPlano). O pedido dele pode ter saído de um texto que o chat leu, e uma rotina o cria sem ninguém olhando.
  const rodarEtapa = async (pedido) => comTurno({ pessoa: pedido.card.pessoa, agente: pedido.card.agente, modelo: pedido.card.modelo ?? CLAUDE_CODE.ref, sessao: String(pedido.card.conversa).toLowerCase(), conversa: pedido.card.conversa, canal: 'fabrica', card: pedido.card.numero, etapa: pedido.etapa }, (turno) => rodarEtapaDoCard(pedido, turno));
  async function rodarEtapaDoCard({ card, etapa, texto, sessao, primeira, extraDirs = [], pluginDirs = [], aoPergunta, aoControle, aoEvento = null, aoProcesso, sinal, navegador = null }, turno) {
    const id = String(card.conversa).toLowerCase();
    turno.abrir();
    // Card sem repo espera a resposta do dono (a etapa nem começa); slug torto nunca chega ao gh nem ao git.
    if (!repoValido(card.repo)) throw new Error('O card não tem um repo válido: escolha o repo antes de rodar a etapa.');
    // Card no DeepSeek: a chave do OpenCode e a pasta dele, como no `enviar`, sem conta nem limite da assinatura. Sem a
    // chave a etapa falha (o card trava com a frase) antes de tocar em qualquer coisa: nunca cai na conta do Claude.
    const motor = motorDoTurno({ modelo: card.modelo, conta: card.conta ?? 'pessoal' });
    if (motor.semChave) { turno.porque({ tipo: 'chave', frase: SEM_CHAVE_DO_DEEPSEEK }); throw new Error(SEM_CHAVE_DO_DEEPSEEK); }
    const { deepseek, conta, versao, guardarUso } = motor;
    const { envConta, provedor } = motor.preparar();
    // O card do brain segue o fluxo de brain do ciclo (repo null), sem clonar o brain em reposDir; o slug vai à parte, para
    // o push do card conferir o remoto do brain contra ele. Os outros: pasta por dono (pastaDoRepo) e clone conferido.
    let repo = null;
    const cliente = lerCliente(raiz);
    const soLeitura = listaSoLeitura(cliente.repos?.soLeitura);
    if (!ehOBrain(card.repo)) {
      const nome = pastaDoRepo(card.repo, { donos: cliente.esteira.donosMain, soLeitura });
      const repoTravado = Boolean(slugSoLeitura(card.repo, soLeitura));
      repo = { nome, repoTravado, slug: card.repo };
    }
    const p = await umPreparoPorVez(card.repo.toLowerCase(), async () => {
      if (repo) await clonar({ nome: repo.nome, repo: card.repo, reposDir, executar, repoTravado: repo.repoTravado, card: true, soLeitura });
      return ciclo.preparar({ conversa: id, repo, titulo: card.titulo ?? '', card: card.numero, ...(etapa !== 'resposta' && { etapa }), ...(repo === null && { slug: card.repo }) });
    });
    const agente = card.agente;
    const proprio = (etapa === 'qa' || etapa === 'dev') && navegador?.saida && navegador?.perfil ? navegador : null;
    // O perfil é apagado no fim: só vale dentro de estado/esteira/ da raiz, nunca um caminho qualquer.
    if (proprio && ![proprio.saida, proprio.perfil].every((p) => dentroDe(pastaEsteira(raiz), p))) throw new Error('Pastas do navegador da etapa fora de estado/esteira.');
    // Navegador: o próprio da etapa (qa e dev), ou o da conversa (sem aviso quando está fora do ar); o qa nunca usa o compartilhado.
    // "Aprende com você" (decisão do dono de 19 dez 2026): com a chave ligada no agente, as anotações da pessoa e a tool
    // `aprender` vão a toda etapa, como no chat. Desligada (o padrão de quem já existia), a etapa fica como era.
    // O QA não recebe conta nenhuma (só o navegador do teste): as conexões entram nas outras etapas. A Composio da etapa segue
    // com uma tool por ação, como sempre (sem `composioPorBusca`): o card do Desenvolvedor não muda.
    const soConfere = DA_REVISAO.includes(etapa), semPlano = card.exigePlano === true && !soConfere, pastaDoCard = semPlano ? pastaDeTrabalho(raiz, card.numero) : null;
    const extras = await extrasDaEntrada({ pessoa: card.pessoa, agente, id, perfil: {
      navegador: semPlano ? 'nenhum' : proprio ?? (etapa !== 'qa' && !soConfere ? 'conversa' : 'nenhum'), prospeccaoDoDono: false, memoriaSoComAprende: true,
      orientacao: null, rotina: false, conexoes: etapa !== 'qa' && !soConfere && !semPlano, doAgente: null,
    } });
    const sistema = semPlano ? [extras.sistema, SEM_PLANO_AINDA(pastaDoCard)].filter(Boolean).join('\n\n') : extras.sistema, mcpConfig = soConfere || semPlano ? null : extras.mcpConfig;
    const ajudantes = { script: HOOK_AJUDANTES, pasta: pastaDosAjudantes(raiz), limite: LIMITE_DE_AJUDANTES_DO_CARD };
    // O Chromium próprio da etapa é limpo, sem login de ninguém: nunca pergunta. O da conversa segue a regra do chat.
    const settings = semPlano ? configuracaoDoPlano({ ajudantes, node: process.execPath, hook: HOOK_SO_NA_PASTA, pasta: pastaDoCard, raiz })
      : soConfere ? configuracaoDaConferencia({ ajudantes, node: process.execPath })
        // No card do chat, anexos/ é do dono em toda etapa: só o motor grava lá.
        : soLeituraEm(settingsDaEntrada({ p, soLeitura, pessoa: card.pessoa, agente, id, extras, ajudantes, vigiaNavegador: !proprio }), card.exigePlano != null ? [join(pastaDeTrabalho(raiz, card.numero), PASTA_DOS_ANEXOS)] : []);
    const { passo, aoEvento: aoEventoDoTurno } = passosDoTurno(id, { etapa: true, daEsteira: aoEvento, turno });
    // A mensagem que o dono escreve no card com a etapa rodando (esteira.mjs, mandar: `enviar(texto, id, doDono)`) segue a regra do
    // chat (meio-do-turno.mjs): o eco da leitura grava o passo `lida` (a tela fecha ali o bloco do que ele fez e põe a mensagem
    // embaixo), o pensamento curto antes da próxima ferramenta vira a resposta (um `texto`, que a esteira grava como a fala que
    // responde), a calada ganha o lembrete e, no fim, o turno curto (respostaAoMeio).
    const doMeio = [];
    let controleVivo = null;
    const meio = criarMeioDoTurno({ mensagens: () => doMeio, controle: () => controleVivo, pode: () => !sinal?.aborted });
    const aoControleDaEtapa = (c) => {
      controleVivo = c;
      aoControle?.({
        enviar: (t, idm = null, doDono = null) => {
          const ok = c.enviar(t, idm);
          if (ok === true && typeof idm === 'string' && !doMeio.some((m) => m.id === idm)) doMeio.push({ id: idm, texto: String(doDono ?? t), lida: false });
          return ok;
        },
        interromper: () => c.interromper(),
      });
    };
    const aoLida = (idm) => { if (meio.leu(idm)) passo({ tipo: 'lida', id: idm }); };
    // O relatório de quem revisa não aparece ao vivo como fala (a tela o mostra no bloco dele). Com os dois lados rodando, só o que
    // começou primeiro escreve o texto ao vivo: ele tem um lugar só na tela.
    const paraATela = (e) => {
      if (!soConfere || (e.tipo !== 'parcial' && e.tipo !== 'texto')) return e;
      if (e.tipo === 'parcial' && [...etapas].find((t) => t.conversa === id) !== registro) return null;
      const t = semRelatorio(e.texto);
      return t === e.texto ? e : t || e.tipo === 'parcial' ? { ...e, texto: t } : null;
    };
    const aoEventoComMeio = (e) => { const antes = meio.evento(e); if (antes) aoEventoDoTurno(antes); const visto = paraATela(e); if (visto) aoEventoDoTurno(visto); };
    // Com o outro lado da revisão já rodando, a tela segue no mesmo bloco: um começo e um fim só.
    if (!naEtapa(id)) passo({ tipo: 'inicio' });
    passo({ tipo: 'etapa', etapa });
    // Modelo e esforço vêm do banco e vão ao argv: só o que a lista conhece passa. O Claude Code roda sem --model (como no
    // chat) e o DeepSeek com o modelo do provedor; só a versão escolhida no pedido (claude-code:haiku) e o alias
    // solto (card antigo, e o `sonnet` do modeloDaEtapa) vão em --model.
    const modeloClaude = versao ?? (aliasAntigo(card.modelo) ? card.modelo : null);
    const esforco = CLAUDE_CODE.esforcos.includes(card.esforco) ? card.esforco : null;
    const registro = { dono: card.pessoa, conversa: id, texto, desde: agora(), conta, modelo: deepseek || versao ? card.modelo : CLAUDE_CODE.ref, modeloClaude, esforco, agente: agente && agente !== REVY ? agente : null, card: card.numero, etapa };
    etapas.add(registro);
    // Login expirado, chave recusada ou modelo fora do ar (4xx definitivo): o motivo do card leva a mesma frase do chat, no lugar
    // do texto cru do CLI. O resto (silêncio, tempo, limite, cancelamento, sessão sumida e qualquer outro erro) segue como era,
    // no nome do modelo do card. Falhar ao ler não troca nada.
    const fraseDaFalha = async (falha, lancou) => {
      const cru = (lancou ? falha?.message : falha?.erro) ?? '';
      if (SEM_CONVERSA_NA_ESTEIRA.test(cru)) turno.esquecer(); // a esteira recomeça em sessão nova: ainda não houve resposta
      if (falha?.cancelado || falha?.limite || SEM_CONVERSA_NA_ESTEIRA.test(cru)) return null;
      try {
        const f = await falhaDoClaude(falha, { lancou, deepseek, conta, modelo: card.modelo, dica: async () => (await estado({ forcar: true, conta })).dica });
        turno.porque(f, cru);
        // `semLogin`: a esteira segura os outros cards desta conta. O DeepSeek não usa conta.
        if (f.tipo === 'login' && !deepseek) falha.semLogin = true;
        if (f.tipo !== 'outro') return f.frase;
        // O resto segue com o texto do CLI, mas no nome do modelo do card: a esteira só põe "O Claude terminou com erro:" na
        // frente do que vem sem `fraseDoPainel`, e o card no DeepSeek ou no Ember não é o Claude.
        return lancou || !deepseek ? null : `O ${nomeDoModelo(card.modelo, env)} terminou com erro: ${falha?.erro ?? ''}`;
      } catch { return null; }
    };
    // Um processo da etapa por vez: o de antes nesta sessão (parado, no limite, ou o painel que reiniciou) já fechou, e os ajudantes
    // que o hook ainda conta dele não existem.
    esquecerAjudantes(raiz, sessao);
    try {
      // Texto ao vivo (`parciais`), como no chat: só vai aos passos da conversa do card (passosDoTurno), nunca à esteira.
      let r = await rodar({ bin, binArgs, cwd: p.cwd, texto, sessao, primeira, settings, esteira: true, livre: !semPlano, leitura: false, mcpConfig, sistema, pluginDirs: [PASTA_SUPERPOWERS, ...pluginDirs.filter((d) => dentroDe(pastaEsteira(raiz), d))], extraDirs, modelo: modeloClaude, provedor, esforco: esforco ?? undefined, parciais: true, sinal,
        ...(semPlano && { ferramentas: TOOLS_DO_PLANO, soNaPasta: pastaDoCard }),
        // A resposta a card parado só lê: não edita, não roda comando, não chama ajudante.
        ...(etapa === 'resposta' && { ferramentas: TOOLS_LEITURA }), ...(soConfere && { ferramentas: TOOLS_CONFERENCIA }),
        aoEvento: aoEventoComMeio, aoPergunta, aoControle: aoControleDaEtapa, aoLida, ...(aoProcesso && { aoProcesso }), ...(envConta && { env: envConta }),
        aoSessao: () => ciclo.iniciou(id) });
      ciclo.iniciou(id);
      turno.gastou(r);
      guardarUso(r?.janelas);
      controleVivo = null;
      // Mensagem lida e ainda sem resposta no fim do processo (nem texto, nem pensamento curto, nem depois do lembrete): mais um
      // turno na mesma sessão, só de leitura, para responder a ela. A resposta vai à esteira como `texto` com `respostaAoMeio` e
      // os ids, e entra na conversa do card logo depois da fala final. Falhar aqui não derruba a etapa.
      const caladas = !r?.erro && !sinal?.aborted ? meio.caladas() : [];
      if (caladas.length) {
        try {
          const so = (e) => { if (e?.tipo === 'pensamento' || e?.tipo === 'passo') passo(e); };
          const r2 = await rodar({ bin, binArgs, cwd: p.cwd, texto: RESPONDA_O_MEIO(caladas.map((m) => m.texto.trim())), sessao, primeira: false, settings, esteira: true, livre: !semPlano, leitura: false, mcpConfig, sistema, pluginDirs: [PASTA_SUPERPOWERS], extraDirs, modelo: modeloClaude, provedor, esforco: esforco ?? undefined, sinal, ferramentas: TOOLS_LEITURA, ...(semPlano && { soNaPasta: pastaDoCard }), aoEvento: so, ...(envConta && { env: envConta }) });
          turno.gastou(r2);
          guardarUso(r2?.janelas);
          const resposta = r2?.erro ? '' : resumoDoTurno(r2?.textos?.length ? r2.textos : [r2?.texto ?? '']).resposta.trim();
          if (resposta) aoEvento?.({ tipo: 'texto', texto: resposta, respostaAoMeio: true, ids: caladas.map((m) => m.id) });
          else if (r2?.erro) console.error(`Painel: o turno que respondia à mensagem do meio do card falhou: ${String(r2.erro).slice(0, 200)}`);
        } catch (e) {
          if (!e?.cancelado) console.error(`Painel: o turno que respondia à mensagem do meio do card falhou: ${e?.message ?? e}`);
        }
      }
      // `fraseDoPainel`: a esteira usa o `erro` como motivo do card, sem o "O Claude terminou com erro:" na frente.
      const frase = r?.erro ? await fraseDaFalha(r, false) : null;
      if (frase) r = { ...r, erro: frase, fraseDoPainel: true };
      return r;
    } catch (e) {
      turno.gastou(e);
      if (e?.limite) guardarUso(e.janelas);
      const frase = e instanceof Error ? await fraseDaFalha(e, true) : null;
      if (frase) e.message = frase;
      throw e;
    } finally {
      etapas.delete(registro);
      if (!naEtapa(id)) passo({ tipo: 'fim' });
      // O `rodar` só volta com o scope da etapa parado: o Chromium já saiu e o perfil pode sumir.
      if (proprio) await rm(proprio.perfil, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => { /* o recuperar apaga o que sobrar */ });
    }
  }

  // Rotina por evento (Task 2.5): o `claude` de uma rotina, sem ninguém olhando, com o token do `gh` do servidor. O token vai
  // só ao `env` do filho: nunca ao argv, ao log, ao erro nem ao resultado (os dois passam pela máscara com ele). Sem passos de
  // conversa, sessão nova por execução, nunca livre nem esteira: --restricted, --strict-mcp-config sem MCP, dontAsk e
  // --tools TOOLS_ROTINA (execucao.mjs). Read/Glob/Grep ficam presos ao cwd e aos extraDirs pelo --restricted; o Bash, ao hook
  // da rotina nas settings. `safe.bareRepository=explicit` pelo ambiente: um repositório plantado pela PR não roda a config dele.
  // `core.symlinks=false` também: o link que a PR traz vira arquivo de texto no checkout, no merge e no clone (a worktree já nasce
  // assim, repos.mjs), e ler por ele não chega a arquivo de fora. O ambiente ganha da config do repositório; `git -c` pede.
  // `quem`: { pessoa, agente, rotina }, para a linha da tela Monitor.
  const rodarRotina = async (pedido = {}) => { const sessao = randomUUID(); return comTurno({ ...pedido.quem, modelo: CLAUDE_CODE.ref, sessao, canal: 'rotina' }, (turno) => rodarRotinaDeEvento(pedido, sessao, turno)); };
  async function rodarRotinaDeEvento(pedido, sessao, turno) {
    const fora = Object.keys(pedido).find((k) => !CAMPOS_DA_ROTINA.includes(k));
    if (fora) throw new Error(`rodarRotina: campo desconhecido ${fora}`);
    const { conta = 'pessoal', cwd, texto, sistema = null, hookArgs, extraDirs = [], ghToken, sinal } = pedido;
    if (typeof ghToken !== 'string' || !TOKEN_GH.test(ghToken)) throw new Error('rodarRotina: token do gh ausente ou inválido');
    if (typeof texto !== 'string' || !texto.trim()) throw new Error('rodarRotina: pedido vazio');
    if (sistema !== null && typeof sistema !== 'string') throw new Error('rodarRotina: sistema precisa ser texto');
    if (typeof conta !== 'string' || !contas(raiz).contas.some((c) => c.nome === conta)) throw new Error('Conta do Claude desconhecida.');
    conferirHookArgs(hookArgs);
    if (!Array.isArray(extraDirs) || extraDirs.length > 1) throw new Error('rodarRotina: extraDirs é uma lista com no máximo a cabeça');
    const proibidas = [raizDoMotor(), raiz, home, homedir()].flatMap(formasDe);
    const base = conferirBaseDaRotina(cwd, reposDir, proibidas);
    const cabecas = extraDirs.map((d) => conferirCabecaDaRotina(d, raiz, proibidas));
    const settings = configuracaoDaRotina({ node: process.execPath, hook: HOOK_ROTINA, args: { raiz, ...hookArgs, cwd: base, ...(cabecas.length && { cabeca: cabecas[0] }) } });
    prepararConta(conta);
    const envConta = ambienteDaConta(conta);
    const guardarUso = (janelas) => { if (janelas && ligado()) limites.gravar(raiz, conta, janelas, agora()); };
    const lista = [ghToken, ...segredos()];
    const limpar = (t) => (typeof t === 'string' ? mascarar(t, lista) : t);
    const registro = { conta };
    rotinas.add(registro);
    turno.abrir();
    try {
      const r = await rodar({ bin, binArgs, cwd: base, texto, sessao, aoEvento: turno.evento, primeira: true, settings, leitura: false, livre: false, esteira: false, ferramentas: TOOLS_ROTINA, sistema,
        mcpConfig: null, provedor: null, modelo: null, ajudantes: false, pluginDirs: [PASTA_SUPERPOWERS], extraDirs: cabecas, tempoMax: TEMPO_MAX_CLAUDE_MS, sinal,
        env: somarConfigGit({ ...envConta, GH_TOKEN: ghToken }, [['safe.bareRepository', 'explicit'], ['core.symlinks', 'false']]) });
      turno.gastou(r);
      guardarUso(r?.janelas);
      if (!r || typeof r !== 'object') return r;
      return { ...r, texto: limpar(r.texto), erro: limpar(r.erro), ...(Array.isArray(r.textos) && { textos: r.textos.map(limpar) }) };
    } catch (e) {
      turno.gastou(e);
      if (e?.limite) guardarUso(e.janelas);
      const limpo = new Error(limpar(String(e?.message ?? e)));
      for (const k of CAMPOS_DO_ERRO) if (e?.[k] !== undefined) limpo[k] = e[k];
      throw limpo;
    } finally { rotinas.delete(registro); }
  }

  function cancelar({ conversa, pessoa }) {
    const t = ocupados.get(`${pessoa}:${String(conversa).toLowerCase()}`);
    if (!t) return false;
    // Depois que o Claude terminou, o que resta é lint, teste e junção. O lint e os testes param (o commit fica na branch e nada
    // é juntado); a junção e o push, um passo só, terminam. Sem o controle (ainda abrindo o fechamento), o de antes.
    if (t.fase === 'fechando') {
      if (!t.pararFecho) return { fechando: true };
      t.pararFecho.abort();
      return true;
    }
    t.parar.abort();
    return true;
  }
  // Agentes que perderam um projeto (server.mjs): o turno deles para, porque a worktree em que trabalham tem o que não é mais deles.
  // O que já está fechando termina: o commit relê a regra (recorte.mjs).
  function pararQuemPerdeu(ids) {
    for (const t of ocupados.values()) if (ids.includes(t.agente) && t.fase === 'rodando') { t.perdeu = true; t.parar.abort(); }
  }
  // Com modelo, esforço e conta: a página recarregada no meio do turno reabre a conversa como estava.
  // As etapas da esteira entram com o card e a etapa: a conversa do card adota o turno como qualquer outro.
  // `meio`: as mensagens do meio do turno, para a página que abre com ele rodando (F5) pô-las no lugar em que ele as leu.
  const andamento = (pessoa) => [...ocupados.values(), ...[...etapas].filter((t, i, todas) => todas.findIndex((x) => x.conversa === t.conversa) === i)].filter((t) => t.dono === pessoa && !t.resumo).map(({ conversa, texto, desde, esforco, conta, modelo, modeloClaude, agente, card, etapa, meio }) => ({ conversa, texto, desde, modelo, ...(card !== undefined && { modeloClaude: modeloClaude ?? null }), ...(agente && { agente }), ...(esforco && { esforco }), ...(conta && { conta }), ...(card !== undefined && { card, etapa }), ...(Array.isArray(meio) && meio.length && { meio: meio.map(({ id: idm, texto: t, anexos: a, quando, lida }) => ({ id: idm, texto: t, anexos: a, quando, lida })) }) }));


  const navegador = (conversa) => (typeof conversa === 'string' && UUID.test(conversa) ? ciclo.navegador(conversa.toLowerCase()) : 'nenhum');
  function escolherNavegador({ conversa, id }) {
    if (typeof conversa !== 'string' || !UUID.test(conversa)) throw erro(400, 'Conversa inválida.');
    if (!navegadoresDoLugar(env).some((n) => n.id === id)) throw erro(400, 'Navegador desconhecido.');
    return ciclo.escolherNavegador({ conversa: conversa.toLowerCase(), id });
  }

  const listarNavegadores = () => disponiveis({ env });

  // Pede ao CLI (prompt mínimo, modelo barato) o uso corrente das janelas da conta. Uma por conta de cada vez.
  const atualizando = new Map();
  // A conta tem algo rodando agora (um turno ou a leitura do uso)? Renomear ou remover espera acabar.
  const emUso = (conta) => atualizando.has(conta) || [...ocupados.values(), ...etapas, ...rotinas].some((t) => t.conta === conta);
  function atualizarLimites(conta) {
    if (atualizando.has(conta)) return atualizando.get(conta);
    const envConta = ambienteDaConta(conta);
    const promessa = (async () => {
      // Gasta modelo: ambiente pela lista de permitidas (nada do .env, sem chave de API) e fora do workspace, para não ler CLAUDE.md nem settings do projeto.
      const ambiente = { ...ambienteDoFilho(process.env), ...(envConta ?? {}) };
      for (const k of SEM_CHAVE) delete ambiente[k];
      prepararConta(conta);
      // --restricted: sem settings nem hooks do usuário da conta, como no rodar.
      const r = await executarLimites(bin, ['-p', 'ok', '--model', 'haiku', '--output-format', 'stream-json', '--verbose', '--restricted', '--strict-mcp-config', '--tools', ''], { tempo: 60000, cwd: tmpdir(), ambiente });
      const fluxo = criarFluxo();
      for (const linha of String(r?.stdout ?? '').split('\n')) fluxo.linha(linha);
      const janelas = fluxo.resultado().janelas ?? null;
      if (!janelas) throw erro(502, r?.timeout ? 'O Claude demorou para responder. Tente de novo.' : 'Não consegui ler o uso dessa conta agora. Tente de novo.');
      limites.gravar(raiz, conta, janelas, agora());
      return janelas;
    })().finally(() => { atualizando.delete(conta); });
    atualizando.set(conta, promessa);
    return promessa;
  }

  return { ciclo, vagas, contarGasto, estado, enviar, mensagemNoMeio, naFrente, resumir, rodarEtapa, rodarRotina, cancelar, pararQuemPerdeu, andamento, falhas: (pessoa) => falhas.de(pessoa), navegador, escolherNavegador, listarNavegadores, contas: listarContas, atualizarLimites, emUso, usoRecente, limpar: () => ciclo.limparParadas() };
}
