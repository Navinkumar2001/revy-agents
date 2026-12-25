import { createServer } from 'node:http';
import { isIP } from 'node:net';
import { timingSafeEqual, createHash, randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { existsSync, realpathSync } from 'node:fs';
import { dirname, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { listarSkill, caminhoDaSkill, removerSkill, resumirSkills, salvarSkill, trocarContaDaSkill, erro, tituloDaSkill } from './skills.mjs';
import { estadoDosScripts, revogarScript } from '../../ops/skills/scripts.mjs';
import { abortarTurnoNoGateway, criarAgente } from './agente.mjs';
import { exemplosDaPessoa } from './exemplos.mjs';
import { contextoDaTela } from './tela.mjs';
import { criarTelegram } from './telegram.mjs';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { executorDe } from '../../ops/rotinas/evento.mjs';
import { filaDe, pendentes, aprovar, recusar, mensagemDaProposta, linhasDoEvento, ler as lerDaEmpresa } from '../../ops/empresa/brain.mjs';
import { detalheDaRotina, liberarAcao, liberarArriscada } from '../../ops/aprovacao/rotinas.mjs';
import { descreverHorario, HORARIO_PERSONALIZADO, lerCrons, pastaDeEstado, removerCron } from '../../ops/aprovacao/crons.mjs';
import { agentesDaPessoa, donoDe, lerPessoas } from '../../ops/pessoas/pessoa.mjs';
import { aCadaLinha } from '../../ops/comum/linhas.mjs';
import { agentesDoRegistro, dadosDosAjustes, gravarLimite, gravarQuemUsa, limitesDosAgentes } from './ajustes.mjs';
import { definirQuemUsa, lerQuemUsa } from '../../ops/skills/quem-usa.mjs';
import { gravarSilencio } from '../../ops/operacao/silencio.mjs';
import { listarCards } from '../../ops/esteira/cards.mjs';
import { snapshot } from './estado.mjs';
import { acaoRotina, canalDaRotina, estadoEventos, estadoRotinas, rotinasLigado } from './rotinas-tela.mjs';
import { monitor } from './monitor.mjs';
import { ehDeEvento } from '../../ops/rotinas/evento.mjs';
import { pastaMarcas, salvarContas, baixarMarcas } from '../../ops/conexoes/composio.mjs';
import { lerApps, appDoCatalogo } from '../../ops/conexoes/composio-apps.mjs';
import { ligarComposio } from './composio-ligar.mjs';
import { ligarChaveDeModelo } from './chave-modelo.mjs';
import { criarLoginGithub } from './github-login.mjs';
import { lerIntegracoes } from '../../ops/conexoes/integracoes.mjs';
import { MARCA } from '../../ops/conexoes/navegador-trava.mjs';
import { criarContasComposio, visiveisPara } from './contas-composio.mjs';
import { paginaDePrints, CSP_DOS_PRINTS } from './prints-do-card.mjs';
import { claudeNoChat, lerCliente, moduloLigado } from '../../ops/comum/cliente.mjs';
import { filaMultipessoa } from '../../ops/empresa/fila-multipessoa.mjs';
import { whatsappAtivo, whatsappDoAgente, whatsappLigado } from '../../ops/canal/whatsapp.mjs';
import { chamarGateway, criarCanalWhatsapp, TEXTOS as TEXTOS_ZAP } from './canal-whatsapp.mjs';
import { estadoDoOpenClaw } from '../../ops/operacao/consumo.mjs';
import { lerPassos, lerTurnoAtual, lerTurnos, registrarPasso as gravarPasso } from '../../ops/agente/passos.mjs';
import { fimDaSaida } from '../publico/passos.mjs';
import { mascarar, segredosPadrao } from '../../ops/comum/mascara.mjs';
import { criarRetomada, criarTurnosEmCurso, matarClaudeOrfao, notaDoContinuar, PASTA_DOS_TURNOS } from './retomar-chat.mjs';
import { comHora, trocaDoTurno } from './troca-do-turno.mjs';
import { gastoNoGateway, turnoNoGateway } from '../../ops/agente/turno-no-gateway.mjs';
import { criarEsteira } from '../../ops/esteira/esteira.mjs';
import { criarExecutorDeRotinas } from '../../ops/rotinas/executor-claude.mjs';
import { filaNoBanco } from '../../ops/rotinas/fila.mjs';
import { criarGitHub } from '../../ops/rotinas/github.mjs';
import { criarAvisos } from '../../ops/esteira/avisos.mjs';
import { caminhoDaTarefa } from '../../ops/esteira/caminho.mjs';
import { criarLeitorDoDeploy } from '../../ops/operacao/estado-do-deploy.mjs';
import { criarLeitorGitHub } from '../../ops/esteira/vigia.mjs';
import { enviosDoMotor } from '../../ops/aprovacao/envios-do-motor.mjs';
import { ligarApps } from './apps-da-esteira.mjs';
import { criarRotasEsteira, ligarEsteira, ROTAS_POST_ESTEIRA } from './esteira.mjs';
import { CSP_DA_TELA } from '../../ops/esteira/ver-tela.mjs';
import { criarTarefasDoChat } from './tarefas-do-chat.mjs';
import { tx } from '../../ops/comum/texto.mjs';
import { LIMITE_TAREFAS, ROTA_TAREFAS, chatLigado } from '../../ops/esteira/tarefas-tools.mjs';
import { criarBuscas } from '../../ops/prospeccao/busca.mjs';
import { chegouPorIp, ehDesteComputador, ehLoopbackDireto, ehNomeDaInstalacao } from './loopback.mjs';
import { LIMITE_TOOL, ROTA_TOOL, bancoDaProspeccao, criarRotasProspeccao, ehRotaPostProspeccao } from './prospeccao.mjs';
import { retomarNoCanal } from './retomar.mjs';
import { retomarPedido } from '../../ops/aprovacao/retomar-pedido.mjs';
import { caminhoDaDecisao, confirmadosSemDono, daConversaDoZap, daSessao, decidir, fraseDaTool, lerAprovacao, pendentesDaPessoa, publica, publicaComReview, registroNoBanco, todasDoAgente } from '../../ops/aprovacao/aprovacao.mjs';
import { criarFontes } from './fontes.mjs';
import { pastaFontes } from '../../ops/conexoes/fontes-busca.mjs';
import { definirSenha, lerSenhas, MIN_SENHA, quemEntra } from '../../ops/pessoas/senha.mjs';
import { editarMemoria, ensinarMemoria, esquecerMemoria, listarMemoria } from './memoria-dono.mjs';
import { fusoDe, gravarFuso, semFusoEscolhido } from '../../ops/comum/fuso.mjs';
import { cookieDoIdioma, idiomaDoPedido, idiomaValido, traduzirFrase, traduzirHtml, traduzirResposta } from './idioma.mjs';
import { statusNaCloudflare } from './status-na-cloudflare.mjs';
import { definirFoto, fotoDe, idiomaEscolhido, LIMITE_FOTO, lerPerfil, MAX_FOTO, nomeDe, preferenciasDe, removerFoto, salvarNome, salvarPreferencias } from './perfil.mjs';
import { base64 } from '../../ops/empresa/projetos.mjs';
import { FORMATOS, INLINE, localizarArquivo } from './arquivos.mjs';
import { MAX_ANEXO, salvarAnexo } from './anexos.mjs';
import { estadoDoAcesso, mudarAcesso } from './projetos-acesso.mjs';
import { anotarPerdas, exigirConversa, turnoTerminou } from '../../ops/empresa/projeto-perdido.mjs';
import { ARQUIVO_PROJETOS_AGENTES, agenteVe } from '../../ops/empresa/projetos-do-agente.mjs';
import { acaoProjeto, arquivoDeConhecimento, colheitaDe, estadoProjetos, hojeEmSaoPaulo, imagemDoProjeto, LIMITE_ARQUIVO_PROJETO, LIMITE_IMAGEM_PROJETO, memoriaDe, projetoDe, rotinasDe } from './projetos.mjs';
import { memoriaProjetosLigada, coletaFontesLigada } from '../../ops/empresa/memoria-projetos.mjs';
import { FONTES as FONTES_COLETA, coletaDisponivel, contaDaColeta, gravarChave, lerChaves } from '../../ops/conexoes/fontes-coleta.mjs';
import { MAX_AUDIO_BYTES, audioLigado, transcrever } from './transcricao.mjs';
import { bancoPreguicoso, estadoDoBanco } from '../../ops/comum/banco.mjs';
import { quandoForOPainel } from '../../ops/comum/painel-unico.mjs';
import { avisarNoTelegram } from '../../ops/prospeccao/aviso-telegram.mjs';
import { recuperarExecucoes } from '../../ops/prospeccao/rodadas.mjs';
import { criarExecutor as criarExecutorDeRespostas } from '../../ops/prospeccao/executor.mjs';
import { rodar as rodarDoClaude } from '../../ops/claude-code/execucao.mjs';
import { importarPassos } from '../../ops/observabilidade/importar-passos.mjs';
import { BINARIO } from '../../ops/claude-code/login.mjs';
import { criarConversas } from '../../ops/empresa/conversas.mjs';
import { criarPush } from '../../ops/operacao/push.mjs';
import { lerAvisos, marcarLidos } from '../../ops/operacao/avisos.mjs';
import { dispensadosNoBanco, lerChaves as lerChavesDoSino, lerItens as lerItensDoSino } from '../../ops/operacao/sino-dispensados.mjs';
import { criarGastos, usoNoBanco } from '../../ops/operacao/uso.mjs';
import { detectorDeReformulacao, sinaisNoBanco } from '../../ops/empresa/sinais.mjs';
import { colherTudo, formatar } from '../../ops/empresa/colheita.mjs';
import { criarClaudeCode, DO_CARD } from './claude-code.mjs';
import { criarVagas, maximoDeProcessos } from '../../ops/claude-code/vagas.mjs';
import { pararEscoposOrfaos } from '../../ops/claude-code/escopos.mjs';
import { adicionarConta, contaEfetiva, lerContas, prepararPasta, removerConta, renomearConta } from '../../ops/claude-code/contas.mjs';
import { moverLimites } from '../../ops/claude-code/limites.mjs';
import { criarLimitesProvedores, gravarContaDoMenu } from './limites-provedores.mjs';
import { criarLeituraDoUso, criarUsoRecente } from './leitura-do-uso.mjs';
import { trocarReferencias } from './contas-referencias.mjs';
import { criarLoginClaude } from './claude-login.mjs';
import { homedir } from 'node:os';
import { criarTela } from './tela-vps.mjs';
import { criarProspeccao } from '../../ops/conexoes/prospeccao.mjs';
import QRCode from 'qrcode';
import { criarWhatsappPessoal, ROTAS_POST_WHATSAPP_PESSOAL } from './whatsapp-pessoal.mjs';
import { CLAUDE_CODE, MODELOS, avisoDeModelo, conecteUmModelo, conectado as provedorConectado, provedoresConectados, provedorDe, padraoDaConversa, ehClaude, ehClaudeCode, ehClaudeCodeOpencode, escolhaDaConversa, opcoesDaConversa, seletoresDosTipos, TIPOS_SO_CLAUDE_CODE, temClaudeCodeDeepseek, versaoDoClaude } from '../../ops/agente/modelo.mjs';
import { PRECOS, lerTetos, liberarMais, tetoDe, validarTetos } from '../../ops/operacao/consumo.mjs';
import { criarVisto, trocaDe } from './visto-por-motor.mjs';
import { estadoAgentes, comUltimas, opcoesDoAgente, baixarMarcasDosModelos, aplicarAgente, etapaDoPedido, proporRotinaDoModelo, naFila } from './agentes.mjs';
import { botDaRevy, botDaTela, conectarTelegram, desconectarTelegram, estadoTelegram } from './agentes-telegram.mjs';
import { cancelarPareamento, esperarPareamento, iniciarPareamento, linkDoPareamento } from './pareamento-telegram.mjs';
import { agenteDoZap, criarLigacaoWhatsapp, numeroDoDono } from './ligar-whatsapp.mjs';
import { motorDoAgente, mesmoAgente } from './conversa-agente.mjs';
import { criarAvisoDeAgente, preferenciasNoBanco, NIVEIS as NIVEIS_DE_AVISO, RESPONDEU, INTERROMPIDA, avisoDaVoz } from '../../ops/operacao/aviso-de-agente.mjs';
import { nomeDaAcao } from '../../ops/aprovacao/autonomia.mjs';
import { comAutonomia, liberarSempre, mudarAutonomia, naTabela, tirarSempre } from '../../ops/aprovacao/autonomia-banco.mjs';
import { definirCor, idDaEntrada, idValido, lerAgentes, REVY, reivindicarApresentacao, devolverApresentacao, concluirApresentacao } from '../../ops/agente/agentes.mjs';
import { pedidoDeApresentacao, comFormatoDoPainel, proporRotinaDaFala, rotinasDoAgente } from './apresentacao.mjs';
import { cuidarDasSessoesPeloGateway, entregaDoAmbiente, gerarConfigPeloGatewayAssincrono } from '../../ops/operacao/timer.mjs';
import { criarValidador } from '../../ops/operacao/validador.mjs';
import { criarRotinasNoChat } from '../../ops/rotinas/no-chat.mjs';
import { adicionarPessoa, definirTelegramPelaTela, definirTimesheet, estadoPessoas, pessoaValida, salvarAgentesDaPessoa, salvarPessoa } from './pessoas.mjs';
import { contaDaEntrada, telegramMultipessoaLigado } from '../../ops/canal/telegram-pessoas.mjs';
import { LIMITE_CANAL, ROTA_CANAL_TELEGRAM, abrirCanalInterno } from '../../ops/canal/telegram-painel.mjs';
import { cardLigado, desligarCard, ligarCard, marcarFoco } from '../../ops/canal/telegram-cards.mjs';
import { cardDe, criarTelegramNoPainel } from './telegram-painel.mjs';
import { listarPendencias } from '../../ops/prospeccao/pendencias.mjs';
import { idDaConversa } from '../../ops/canal/historico.mjs';
import { arquivoConexao, arquivoPessoas, relativo } from "../../ops/comum/caminhos.mjs";
import { reiniciar as reiniciarServicos } from '../../ops/operacao/servico.mjs';
import { criarSessoes } from './sessoes.mjs';
import { COMECAR, comecarALigar, cookieDoDestino, criarEntrada, pedidoDoApp } from './entrada.mjs';
import { criarBilhetes, criarCodigos, lerInicial, RECENTE_MS } from './bilhete.mjs';
import { COMANDO as COMANDO_ENTRAR, PASTA_DO_ROOT } from '../../ops/docker/entrar.mjs';
import { criarSenha, emailDoGoogle, ficouParaDepois, semConta as instalacaoSemConta, tirarGoogle, usuarioDaPessoa } from '../../ops/pessoas/conta.mjs';
import { configDoGoogle, criarGoogleLogin } from './google-login.mjs';
import { criarAparelhos, criarLimites } from './limite-entrada.mjs';
import { senhaDaTela } from './tela-vps.mjs';
import { arquivoDoMarcador, criarOcupacao } from '../../ops/operacao/ocupado.mjs';
import { criarVoz, opcoesDaVoz, normalizarVoz, validarVoz, AJUSTES_PADRAO } from './voz.mjs';
import { lerVozDoCliente, gravarVozNoCliente } from './voz-ajustes.mjs';
import { fontesDaPessoa, iniciarPanorama } from './voz-panorama.mjs';
import { raizDoMotor, raizDoWorkspace } from "../../ops/comum/raizes.mjs";
import { gravarAtomico } from '../../ops/comum/util.mjs';
import { criarVersaoEstatica, GUARDAR } from './versao-estatica.mjs';
import { adiantar } from './pagina-adiantada.mjs';
import { comprimivel, criarCompressao, formaAceita } from './compressao.mjs';

const PASTA = dirname(fileURLToPath(import.meta.url));
const PUBLICA = resolve(PASTA, '../publico');
const COMUM = resolve(PASTA, '../../ops/comum');
// Páginas html: rota -> arquivo em site/publico/. Passam por pagina(), que encaixa o trilho.
export const PAGINAS = {
  '/': 'equipe.html', '/mapa': 'index.html', '/conexoes': 'conexoes.html', '/configuracoes': 'configuracoes.html', '/ajustes': 'ajustes.html', '/perfil': 'perfil.html', '/memoria': 'memoria.html', '/projetos': 'projetos.html', '/pessoas': 'pessoas.html',
  '/skill': 'skill.html', '/conversa': 'conversa.html', '/vps': 'vps.html', '/whatsapp': 'whatsapp.html',
  // Tela de rotinas (peça 11): só com o módulo rotinas, lido a cada pedido, e só o dono.
  '/rotinas': 'rotinas.html',
  // Monitor: o que os agentes responderam, falharam e gastaram. Só o dono; o item fica no menu da pessoa.
  '/monitor': 'monitor.html',
  // Quadro do Desenvolvedor (entrega 1): só com o módulo desenvolvedor, lido a cada pedido, e só o dono.
  '/quadro': 'quadro.html',
  // Quadro de leads do agente de Prospecção: só com o módulo prospeccao, lido a cada pedido, e só o dono.
  '/prospeccao': 'quadro-leads.html',
  // Criar e configurar agente: só o dono (a API recusa os outros); o trilho acende a Equipe.
  '/agentes/novo': 'agente-novo.html', '/agente': 'agente.html',
};
// Os dois módulos de navegador que ficam em ops/comum porque o backend também os importa.
const COMUNS = { '/diff.mjs': 'diff.mjs', '/fila-modelo.mjs': 'fila-modelo.mjs' };
// `?v=` nos endereços do painel, para o navegador guardar JS, CSS e fonte entre páginas (site/servidor/versao-estatica.mjs).
const VERSAO = criarVersaoEstatica({ pastas: [PUBLICA], arquivos: Object.fromEntries(Object.entries(COMUNS).map(([e, n]) => [e, resolve(COMUM, n)])) });
// O quadro por agente, no lugar do de três raias, para o Desenvolvedor com o chat das tarefas ligado (esteira.chat).
const QUADRO_POR_AGENTE = 'quadro-agentes.html';
const comprimir = criarCompressao();
// Todo o resto de site/publico/ sai por extensão, com sessão. Html só pela tabela PAGINAS.
const TIPOS = {
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.ttf': 'font/ttf', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
};
// Imagem do painel montada no JS (personagem, ícone) não leva `?v=`: em vez de `no-store`, fica um dia guardada e mais uma
// semana servindo enquanto o navegador confere por trás, com ETag para a conferência voltar 304 sem corpo.
const IMAGEM_GUARDADA = 'private, max-age=86400, stale-while-revalidate=604800';
// Caminho de um arquivo estático em site/publico/, ou null. Barra `..`, nomes que começam com _ ou .,
// testes e qualquer coisa que saia da pasta.
// O caminho como o arquivoPublico o resolve (decodificado, caixa baixa); se não decodifica, vale o bruto.
function caminhoDecodificado(caminho) {
  try { return decodeURIComponent(caminho).toLowerCase(); } catch { return caminho; }
}
function arquivoPublico(caminho) {
  let decodificado;
  try { decodificado = decodeURIComponent(caminho); } catch { return null; }
  if (decodificado.includes('\0') || decodificado.includes('\\')) return null;
  const partes = decodificado.split('/').slice(1);
  if (!partes.length || partes.some(p => !p || p.startsWith('.') || p.startsWith('_'))) return null;
  const nome = partes.at(-1), ponto = nome.lastIndexOf('.');
  const tipo = ponto > 0 ? TIPOS[nome.slice(ponto).toLowerCase()] : undefined;
  if (!tipo || nome.includes('.test.')) return null;
  const arquivo = resolve(PUBLICA, ...partes);
  if (!arquivo.startsWith(PUBLICA + sep)) return null;
  return { arquivo, tipo };
}
// Pré-carregamento (Speculation Rules): passar o mouse num link do painel já monta a página ao fundo, e o clique troca
// na hora. A Tela fica fora (abriria a conexão do noVNC à toa), assim como o login, as APIs e o noVNC. O `/mapa?fila` também: abre a gaveta e marca os avisos como lidos. Página
// pré-carregada fica oculta, então o ping de presença do push não roda; os POSTs do painel só saem com clique.
const ESPECULACAO = JSON.stringify({
  prerender: [{
    where: { and: [{ href_matches: '/*' }, { not: { href_matches: ['/whatsapp', '/whatsapp\\?*', '/canal-whatsapp', '/canal-whatsapp\\?*', '/vps', '/vps\\?*', '/mapa\\?fila*', '/entrar', '/entrar\\?*', '/entrar/*', '/api/*', '/tela/*'] } }] },
    eagerness: 'moderate',
  }],
});
// A barra lateral (trilho.html) é uma só: cada página traz a marca <!--trilho--> e o servidor a encaixa,
// acendendo o item da página pedida. O item Tela já sai pronto daqui: visível para o dono, fora do HTML
// para os outros. Decidir no navegador fazia o trilho pular a cada página e sumir com o item quando a checagem demorava.
const TRILHO_ATIVO = { '/': 'equipe', '/mapa': 'mapa', '/conexoes': 'conexoes', '/configuracoes': 'configuracoes', '/ajustes': 'ajustes', '/skill': 'skills', '/projetos': 'projetos', '/pessoas': 'pessoas', '/perfil': 'perfil', '/memoria': 'memoria', '/vps': 'tela', '/whatsapp': 'whatsapp', '/rotinas': 'rotinas', '/monitor': 'monitor', '/quadro': 'equipe', '/prospeccao': 'equipe', '/agentes/novo': 'equipe', '/agente': 'equipe' };
async function pagina(arquivo, caminho, dono = false, fila = false, rotinas = false, ocultar = [], idioma = 'pt', raiz = null, { consulta = '', navegador = '' } = {}) {
  // O fuso vai no <html>, como o idioma; `data-fuso-vazio` pede à página o do aparelho (instalação nova, só com o dono).
  const html = (await readFile(resolve(PUBLICA, arquivo), 'utf8')).replace('<html lang="pt-BR"', `$& data-fuso="${fusoDe(raiz)}"${dono && semFusoEscolhido(raiz) ? ' data-fuso-vazio' : ''}`);
  if (!html.includes('<!--trilho-->')) return traduzirHtml(idioma, html);
  let trilho = await readFile(resolve(PUBLICA, 'trilho.html'), 'utf8');
  // Itens só do dono (Tela, WhatsApp) levam data-dono; o de Propostas leva data-fila e só aparece com a fila de várias pessoas (ops/empresa/fila-multipessoa.mjs).
  trilho = dono ? trilho.replace(/(<a [^>]*) data-dono hidden>/g, '$1>') : trilho.replace(/^<a [^>]*data-dono.*\r?\n/gm, '');
  trilho = fila ? trilho.replace(/(<a [^>]*) data-fila hidden>/g, '$1 data-fila>') : trilho.replace(/^<a [^>]*data-fila.*\r?\n/gm, '');
  // Rotinas fica no trilho principal, só para o dono (data-dono) e com a tela ligada; desligada, o item sai inteiro.
  if (!rotinas) trilho = trilho.replace(/^<a [^>]*data-rotinas.*\r?\n/gm, '');
  // Telas que o workspace tirou do painel (config/cliente.json > ocultar) saem do menu inteiras.
  for (const s of ocultar) trilho = trilho.replace(new RegExp(`^<a [^>]*data-s="${s}".*\r?\n`, 'm'), '');
  // A versão do painel com que esta página saiu: a pílula "Nova versão do painel" compara com /api/versao-painel.
  trilho = trilho.replace('data-versao=""', `data-versao="${VERSAO.geral()}"`);
  // O quadro por agente é do agente: acende o rosto dele na lista (trilho.js), e não a Equipe.
  const doAgente = arquivo === QUADRO_POR_AGENTE ? new URLSearchParams(consulta).get('agente') : null, ativo = TRILHO_ATIVO[caminho];
  const aceso = /^[\w-]+$/.test(doAgente ?? '') ? trilho.replace('id="sb-lista"', `id="sb-lista" data-atual="${doAgente}"`) : trilho.replace(`data-s="${ativo}"`, `data-s="${ativo}" aria-current="page"`);
  const pronta = traduzirHtml(idioma, html.replace('<!--trilho-->', () => aceso));
  // Módulos e leituras da página pedidos já no <head>, em vez de em cascata.
  return adiantar(pronta, { caminho, consulta, idioma, versao: VERSAO, navegador });
}
// O manifest e os ícones são buscados sem cookie pelo navegador, e a página de entrar usa a fonte e a malha; o service worker precisa da raiz
// para valer no painel todo. Nada aqui tem dado.
const PUBLICOS = {
  '/entrar.css': ['entrar.css', 'text/css; charset=utf-8'],
  '/entrar.js': ['entrar.js', 'text/javascript; charset=utf-8'],
  '/google-no-app.mjs': ['google-no-app.mjs', 'text/javascript; charset=utf-8'],
  '/personagens/ideias.png': ['personagens/ideias.png', 'image/png'],
  '/fundo.svg': ['fundo.svg', 'image/svg+xml'],
  '/revy-tokens.css': ['revy-tokens.css', 'text/css; charset=utf-8'],
  '/tema.js': ['tema.js', 'text/javascript; charset=utf-8'],
  '/fonts/manrope.ttf': ['fonts/manrope.ttf', 'font/ttf'],
  '/fonts/sora.ttf': ['fonts/sora.ttf', 'font/ttf'],
  '/fonts/jetbrains-mono.ttf': ['fonts/jetbrains-mono.ttf', 'font/ttf'],
  '/favicon.svg': ['favicon.svg', 'image/svg+xml'],
  '/manifest.webmanifest': ['manifest.webmanifest', 'application/manifest+json'],
  '/sw.js': ['sw.js', 'text/javascript; charset=utf-8'],
  '/sw-cache.js': ['sw-cache.js', 'text/javascript; charset=utf-8'],
  '/icone-192.png': ['icone-192.png', 'image/png'],
  '/icone-512.png': ['icone-512.png', 'image/png'],
  '/icone-mascara.png': ['icone-mascara.png', 'image/png'],
  '/icone-apple.png': ['icone-apple.png', 'image/png'],
};
// Base64 ocupa 4/3 do áudio, mais a moldura do JSON.
const LIMITE_CORPO_AUDIO = Math.ceil(MAX_AUDIO_BYTES * 4 / 3) + 1024;
// Uma conversa inteira vai a cada gravação: 100 mensagens com passos passam de 256 KB.
const LIMITE_CONVERSA = 2 * 1048576;
const CSP = "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' blob:; form-action 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'";
// O noVNC pinta os retângulos JPEG/PNG do servidor carregando-os como <img src="data:...">; sem data: a fila de
// desenho trava e a tela fica cinza. Só /vps abre essa exceção.
const CSP_VPS = CSP.replace("img-src 'self' blob:", "img-src 'self' blob: data:");
// Voz: o navegador fala direto com o Google por WebSocket. Só a /conversa do dono, com o módulo voz ligado; desligado, vale a CSP de sempre.
const CSP_VOZ = CSP.replace("connect-src 'self'", "connect-src 'self' wss://generativelanguage.googleapis.com");
const ROTA_VOZ_PERFIL = '/api/perfil/voz';
const ROTAS_VOZ = ['/api/agente/voz/iniciar', '/api/agente/voz/contexto', '/api/agente/voz/ferramenta', '/api/agente/voz/fala', '/api/agente/voz/encerrar'];
// Por https a sessão anda no nome __Host-, que o navegador só aceita do próprio host: um app aberto num subdomínio (porta-dos-apps.mjs)
// punha outro painel_sessao por cima e derrubava o login. Em http, onde esse nome não existe, é o de sempre.
const COOKIE = 'painel_sessao', COOKIE_HTTPS = `__Host-${COOKIE}`;
const SESSAO_MS = 90 * 24 * 3600000;
// Quanto uma chamada de /api/claude-contas/esperar segura o pedido: abaixo do minuto de proxies e navegadores.
const ESPERA_DO_LOGIN_MS = 50_000;
// Erros do ops/empresa/brain.mjs são frases curtas sem status: o painel dá o status pela frase.
function erroDaFila(falha) {
  if (falha.status) return falha;
  if (/o arquivo mudou desde a proposta/.test(falha.message)) return erro(409, 'O arquivo mudou desde a proposta. Recuse e peça de novo.');
  if (/não está pendente/.test(falha.message)) return erro(404, 'Essa proposta não está mais pendente.');
  return erro(400, falha.message);
}
const sha = valor => createHash('sha256').update(valor).digest('hex');
const digest = valor => createHash('sha256').update(valor).digest();

function cookieSessao(cabecalho, procurado = COOKIE) {
  for (const parte of typeof cabecalho === 'string' ? cabecalho.split(';') : []) {
    const [nome, valor] = parte.trim().split('=');
    if (nome === procurado) return valor || '';
  }
  return '';
}
// Quem entrou antes do nome novo ainda traz o antigo: ele vale até a pessoa entrar de novo ou sair. Em http o novo é ignorado: ali
// quem o tivesse posto seria outro programa em localhost.
const tokenDaSessao = (cabecalho, https) => (https && cookieSessao(cabecalho, COOKIE_HTTPS)) || cookieSessao(cabecalho);
const semSessao = (nome, https) => `${nome}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${https ? '; Secure' : ''}`;
// Marca da sessão que o JS da página lê (pegar-rapido.mjs): os dados que o navegador guarda ficam num cache com ela no
// nome, então outra sessão (outra pessoa no mesmo navegador) nunca abre o guardado da anterior. Não dá acesso a nada:
// o servidor não a lê, e ela é um hash do token, não o token.
const COOKIE_VISTA = 'painel_vista';
const vistaDe = token => sha(`painel-vista\0${token}`).slice(0, 24);

// `dominio` é o endereço público do túnel (PAINEL_DOMINIO): atrás do Cloudflare o Origin é ele, por https.
function origemPermitida(pedido, dominio = null) {
  if (!pedido.headers.origin) return true;
  // Com Referrer-Policy no-referrer o navegador envia Origin: null nos formulários da própria página.
  if (pedido.headers.origin === 'null') return pedido.headers['sec-fetch-site'] === 'same-origin';
  let origem;
  try { origem = new URL(pedido.headers.origin); } catch { return false; }
  if (dominio && origem.protocol === 'https:' && origem.host === dominio) return true;
  return ['http:','https:'].includes(origem.protocol) && origem.host === pedido.headers.host;
}

async function corpo(pedido, limite) {
  let tamanho=0; const partes=[];
  for await (const parte of pedido.iterator({destroyOnReturn:false})) { tamanho+=parte.length; if(tamanho>limite) {pedido.resume();throw erro(413,'Pedido acima do limite.');} partes.push(parte); }
  return Buffer.concat(partes).toString('utf8');
}

function proteger(resposta) {
  resposta.setHeader('Content-Type', 'text/plain; charset=utf-8');
  resposta.setHeader('Cache-Control', 'no-store');
  resposta.setHeader('X-Content-Type-Options', 'nosniff');
  resposta.setHeader('Referrer-Policy', 'no-referrer');
  resposta.setHeader('Content-Security-Policy', CSP);
  // Os logins abrem outra aba e o painel precisa seguir com ela na mão: daí o allow-popups.
  resposta.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  resposta.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  // Por esta marca o navegador dos agentes reconhece o painel em qualquer endereço e sai dele (ops/conexoes/navegador-trava.mjs).
  resposta.setHeader('Server-Timing', MARCA);
}

// O git pode levar segundos (push sem rede, rebase): roda o git-sync num processo à parte para o painel seguir respondendo.
// Sem `mensagem` o commit diz o que mudou ("Update MEMORY.md"); o autor é sempre o dono (config/identidade-git.json).
export function sincronizarEmFilho({ raiz, mensagem, apenas }) {
  return new Promise((ok, falha) => execFile(process.execPath, [resolve(PASTA, '../../ops/empresa/git-sync.mjs'), '--raiz', raiz, ...(mensagem ? ['--mensagem', mensagem] : []), '--apenas', apenas.join(',')], { timeout: 150000 }, (problema, saida) => {
    // O script sai com 2 quando há alerta, mas o resultado continua na saída.
    try { ok(JSON.parse(saida)); } catch { falha(problema ?? new Error('git-sync sem resultado')); }
  }));
}

// Para onde o login OAuth de uma fonte volta. Local: http no próprio host. Pela VPS (PAINEL_DOMINIO), só o pedido que
// chegou pelo túnel com o host do domínio volta, e por https: é o endereço que o app de fora (Linear etc.) alcança.
export function enderecoDeRetorno(pedido) {
  const origem = origemDoPainel(pedido);
  return origem && `${origem}/api/fontes/retorno`;
}
// `portas`: só estas valem no próprio host. Sem elas um programa desta máquina pediria a volta para a porta dele.
export function origemDoPainel({ host, dominio, doTunel, portas = null }) {
  const h = String(host ?? '').trim().toLowerCase(), local = /^(?:localhost|127\.0\.0\.1):(\d+)$/.exec(h);
  if (local) return !portas || portas.includes(Number(local[1])) ? `http://${h}` : null;
  if (dominio && doTunel && h === dominio) return `https://${dominio}`;
  return null;
}

// `doRoot`: onde o terminal do dono deixa o bilhete e o código no container, e de quem tem de ser o arquivo (bilhete.mjs).
export function criarServidor({ raiz, senha, doRoot = { pasta: PASTA_DO_ROOT, uid: 0 }, buscarGoogle = (...a) => fetch(...a), autonomia: autonomiaDada = null, telaVps = criarTela(), agora = () => Date.now(), env, prospeccao = criarProspeccao({ env: env ?? process.env }), canalWhatsapp = criarCanalWhatsapp({ raiz, agora }), agente = criarAgente({ raiz, env }), sincronizar = sincronizarEmFilho, reiniciar = reiniciarServicos, regenerarConfig = null, validador = null, comandoGateway = undefined, esperaPareamentoMs = undefined, buscarMcp = fetch, buscarProvedor = fetch, loginGithub = criarLoginGithub({ env: env ?? process.env }), pausaSync = 1000, periodoVarredura = 60000, buscar, buscarTelegram, telegram = criarTelegram({ raiz, ambiente: env ?? process.env, buscar: buscarTelegram, agora }), audio = { ligado: () => audioLigado(env ?? process.env), transcrever: (dados) => transcrever(dados, { ambiente: env ?? process.env }) }, conferirTelegram = false, conferirWhatsapp = false, retomar = (r, decisao) => retomarNoCanal(raiz, r, decisao), retomarColaborador = (r, decisao) => retomarPedido({ raiz, aprovacao: r, decisao }), estadoOpenClaw, buscarContas, buscarMarcas, buscarFontes, buscarApps = fetch, banco = bancoPreguicoso({ raiz, env: env ?? process.env }), fila = filaNoBanco(typeof banco === 'function' ? banco : async () => banco), conversas = criarConversas(banco), aprovacoes = registroNoBanco(banco), push = criarPush({ raiz, abrirBanco: banco, env: env ?? process.env }), gastos = criarGastos(banco), claudeCode = criarClaudeCode({ raiz, env: env ?? process.env, estadoPassos: () => estadoOpenClaw ?? estadoDoOpenClaw() }), limitesProvedores = criarLimitesProvedores({ raiz, env: env ?? process.env, agora }), sinais = sinaisNoBanco(banco), uso = usoNoBanco(banco), sino = dispensadosNoBanco(typeof banco === 'function' ? banco : async () => banco), ocupacao = null, fontes = criarFontes({ raiz, env: env ?? process.env, buscar: buscarFontes, buscarMarcas: buscarFontes, pausa: buscarFontes ? async () => {} : undefined }),
  conectarVoz, voz = criarVoz({ env: env ?? process.env, agora, conectar: conectarVoz, ajustes: () => lerVozDoCliente(raiz), panorama: ({ pessoa, camadas }) => iniciarPanorama({ fontes: fontesDaPessoa({ raiz, pessoa, dono: true, env: env ?? process.env }).filter((f) => f.id === 'pessoa' || camadas?.[f.id] !== false) }) }), casaClaude = homedir(), deploy = criarLeitorDoDeploy({ motor: raizDoMotor() }), loginClaude = criarLoginClaude({ home: casaClaude, env: env ?? process.env }), esteira: esteiraInjetada, preferenciasDeAviso: preferenciasInjetadas = null, recomecarSessoes = null, buscasDaProspeccao: buscasInjetadas, conexaoDaProspeccao: conexaoInjetada, acordarDaProspeccao: acordarInjetado, printsDaProspeccao: printsInjetados, turnosDoChat = criarTurnosEmCurso({ pasta: PASTA_DOS_TURNOS(raiz) }), lerGateway = null, pararUnidade = pararScopeDoChat, abortarNoGateway = (t) => abortarTurnoNoGateway({ raiz, entrada: t.entrada ?? t.dono, conversa: t.conversa.toLowerCase(), env: env ?? process.env }), matarOrfao = (t) => matarClaudeOrfao({ pid: t.processo.pid, marca: t.conversa }), esperasDaRetomada = {} }) {
  // Estado do Telegram para o bloco Saúde. Perguntar ao bot custa uma ida à rede, então fica
  // guardado por um minuto e é renovado em segundo plano: a leitura do painel nunca espera por ele.
  const logosFalhas = new Map(); // logo de app do catálogo que não veio: slug -> hora da tentativa
  const canal = { estado: undefined, quando: -Infinity, lendo: false };
  // Conversa em andamento segura o deploy automático (ops/operacao/ocupado.mjs); sem `ocupacao` (testes) não marca nada.
  const durante = (fn, opcoes) => (ocupacao ? ocupacao.durante(fn, opcoes) : fn());
  // Quem está usando o Claude ou o OpenCode agora: o que roda no Claude Code conta sozinho; no gateway, só o modelo do OpenCode.
  const usoRecente = claudeCode.usoRecente ?? criarUsoRecente({ agora });
  const noGateway = (escolha, fn) => (provedorDe(escolha?.modelo) === 'opencode-go' ? usoRecente.durante(fn) : fn());
  // Config nova do gateway, gerada e validada antes de valer (ops/operacao/timer.mjs); com `validador`, sem subir o CLI a cada vez.
  const regenerar = regenerarConfig ?? gerarConfigPeloGatewayAssincrono(raiz, { validador });
  // Retomar depois de reiniciar (retomar-chat.mjs): os turnos que o painel anterior deixou no meio. A rota de cada motor grava o
  // turno em curso (turnosDoChat.abrir) e o apaga quando a troca já está no banco; o que sobrou é retomado na subida
  // (servidor.retomarChat, chamado por iniciar()). Aqui fica o que a rota faz depois da resposta: banco, gasto, rotina e push.
  const estadoDosPassos = () => estadoOpenClaw ?? estadoDoOpenClaw();
  // As do meio que o agente não chegou a ler (`naoLidas` do claude-code.mjs): ficam na conversa depois da resposta, como perguntas
  // pendentes (`naoLida`), para não sumirem se a página recarregar antes da resposta HTTP. A página viva as põe de volta na fila
  // dela e o próximo salvar regrava a conversa sem elas; a que abre depois as mostra com o botão Mandar (conversa.js).
  const pendentesDoMeio = (r) => (Array.isArray(r?.naoLidas) ? r.naoLidas : []).filter(m => typeof m?.texto === 'string' && m.texto.trim()).map(m => ({ role: 'user', texto: m.texto, naoLida: true, ...(Number.isFinite(m.quando) && { quando: m.quando }), ...(m.anexos?.length && { anexos: m.anexos.map(nome => ({ nome })) }) }));
  const horaDaTroca = (agente, falas, desde) => (agente && esteiraLigada() && chatLigado(raiz, agente) ? comHora(falas, desde, agora()) : falas);
  const gravarRetomado = async (t, r) => {
    const anexos = Array.isArray(t.anexos) && t.anexos.length ? t.anexos.map(nome => ({ nome })) : null;
    const pergunta = { role: 'user', texto: t.texto ?? '', ...(typeof t.skill === 'string' && { skill: t.skill }), ...(anexos && { anexos }), ...(t.sobre && { tarefa: t.sobre.numero }) };
    const texto = mascarar(String(r.mensagem ?? ''), segredosPadrao()) || '(sem texto)';
    const modelo = r.modelo ?? t.modelo ?? t.escolha?.modelo ?? null;
    const fala = { role: 'assistant', texto, ...(modelo && { modelo }), ...(Number.isFinite(r.custo) && { custo: r.custo }), ...(r.uso && { uso: r.uso }), ...(r.interrompido && { interrompido: true, continuar: r.continuar }), retomada: true };
    const comConta = t.motor === 'claude-code' && typeof t.conta === 'string' && contasClaudeLigado();
    try {
      await conversas.registrar(t.dono, { id: t.conversa, projeto: typeof t.projeto === 'string' ? t.projeto : null, modelo: t.motor === 'claude-code' ? (t.modelo ?? null) : (t.escolha?.modelo ?? null), esforco: (t.motor === 'claude-code' ? t.esforco : t.escolha?.esforco) ?? null, ...(t.agente && { agente: t.agente }), ...(comConta && { contaClaude: t.conta }), mensagens: [...horaDaTroca(t.agente, trocaDoTurno(pergunta, r, fala), t.comecou ?? t.desde), ...pendentesDoMeio(r)] });
    } catch (e) { if (!e?.status) console.error(`Painel: a conversa retomada não foi gravada: ${e?.message ?? e}`); }
    if (t.agente) turnoTerminou(raiz, t.agente, t.conversa.toLowerCase(), t.comecou ?? t.desde, agora());
    // Resposta copiada do gateway: o turno não passou pelo agente.enviar, que diria ao outro motor o que ele perdeu.
    if (r.recuperada) criarVisto({ raiz }).respondeu('gateway', t.conversa, trocaDe(t.texto, r), segredosPadrao());
    if (t.motor === 'openclaw') {
      // Copiada do gateway ou interrompida: ninguém mediu o turno, e o gasto sai da transcrição.
      const custo = Number.isFinite(r.custo) ? r.custo : await gastoNoGateway({ estado: estadoDosPassos(), entrada: t.entrada ?? t.dono, conversa: t.conversa, desde: t.comecou ?? t.desde });
      if (Number.isFinite(custo)) { try { await gastos.registrar({ pessoa: t.dono, conversa: t.conversa, modelo, custo }); } catch { /* sem banco */ } }
    }
    if (!r.interrompido && !r.parado && t.podePropor) { try { await proporRotinaDaFala(raiz, t.dono, t.agente ?? REVY, texto, agora()); } catch { /* a fala já foi */ } }
    // O aviso de agente de sempre: "Respondeu" só no Tudo do Me avisar; a resposta cortada pelo reinício pede o dono. Nunca lança.
    await avisoDeAgente.avisar({ pessoa: t.dono, agente: t.agente ?? null, evento: r.interrompido ? 'interrompida' : 'resposta', titulo: r.interrompido ? INTERROMPIDA : RESPONDEU, conversa: t.conversa });
  };
  // A linha da conversa no banco: null se ela não existe, undefined se o banco não respondeu.
  const gravadaDe = async (conversa, pessoa) => { try { return typeof conversa === 'string' ? await conversas.daPessoa?.(conversa.toLowerCase(), pessoa) ?? null : null; } catch { return undefined; } };
  // Agente que perdeu um projeto: o turno dele no Claude Code para (a pasta em que ele trabalha tem o projeto) e as conversas no
  // Telegram e no WhatsApp recomeçam. O gateway demora e pode estar fora: não segura a resposta, e o timer passa de novo.
  const quemPerdeuProjeto = (desde) => {
    let perderam = [];
    try { perderam = Object.entries(anotarPerdas(raiz, desde)).filter(([, quando]) => quando >= desde).map(([id]) => id); } catch { /* regra ilegível: cada uso já fecha */ }
    if (!perderam.length) return;
    claudeCode?.pararQuemPerdeu?.(perderam);
    Promise.resolve().then(() => recomecarSessoes?.()).catch((e) => console.error(`Painel: as conversas de ${perderam.join(', ')} no Telegram e no WhatsApp não recomeçaram; o timer tenta de novo: ${e?.message ?? e}`));
  };
  // A conversa segue com este agente? Não, se ele perdeu um projeto depois de ela começar (ops/empresa/projeto-perdido.mjs).
  const exigirQueContinue = (agenteId, conversa, gravada, comecou = agora()) => exigirConversa(raiz, agenteId, { conversa, projeto: gravada?.projeto ?? null, desde: gravada === undefined ? undefined : gravada ? new Date(gravada.criada).getTime() : comecou, agora: agora() });
  // O envio de novo, pelo mesmo motor e com o mesmo pedido da rota. Agente apagado: 404, e a conversa fica com Continuar.
  const rodarRetomado = async (t, { nota, meioAntes, unidade, aoMeio, aoProcesso }) => {
    const motor = t.agente ? motorDoAgente(raiz, t.dono, t.agente) : null;
    if (motor) exigirQueContinue(motor.agente, t.conversa.toLowerCase(), await gravadaDe(t.conversa, t.dono), t.comecou ?? t.desde);
    const texto = typeof t.texto === 'string' && t.texto.trim() ? comFormatoDoPainel(t.texto) : t.texto;
    if (t.motor === 'claude-code') {
      return claudeCode.enviar({ texto, conversa: t.conversa, esforco: t.esforco ?? undefined, pessoa: t.dono, conta: t.conta ?? undefined, anexos: t.anexos?.length ? t.anexos : undefined, modelo: t.modelo ?? undefined,
        ...(typeof t.skill === 'string' && { skill: t.skill, chamada: t.chamada === true }), ...(t.projeto && { projeto: t.projeto }), ...(t.resumo && { resumo: t.resumo }), ...(motor && { agente: motor.agente }),
        ouvirNoMeio: true, nota, meioAntes, aoMeio, aoProcesso,
        ...comTarefas({ pessoa: t.dono, agente: motor?.agente, conversa: t.conversa, escolha: { modelo: t.modelo ?? null, conta: t.conta ?? null, esforco: t.esforco ?? null }, desde: t.comecou ?? t.desde, refeito: true, sobre: t.sobre ?? null }) });
    }
    if (motor?.soClaudeCode) throw erro(409, 'Este agente não roda nesse modelo. Escolha outro no seletor.');
    return noGateway(t.escolha, () => agente.enviar({ texto, conversa: t.conversa, ...(typeof t.skill === 'string' && { skill: t.skill, chamada: t.chamada === true }), ...(t.anexos?.length && { anexos: t.anexos }), ...(t.projeto && { projeto: t.projeto }), ...(t.navegador && { navegador: t.navegador }),
      ...(t.tela && { tela: t.tela }), ...(t.criar && { criar: t.criar }), ...(t.resumo && { resumo: t.resumo }), escolha: t.escolha ?? {}, pessoa: t.sessao ?? undefined, ...(motor && { entrada: motor.entrada, agente: motor.agente }), nota, unidade,
      ouvirNoMeio: true, meioAntes, aoMeio, gastoDesde: t.comecou ?? t.desde }));
  };
  // A linha "o painel reiniciou" nos passos ao vivo; as do meio que entram pela nota contam como lidas (a tela as sobe).
  const marcarRetomada = (t, modo, lidas = []) => {
    for (const id of lidas) gravarPasso(estadoDosPassos(), t.conversa.toLowerCase(), { tipo: 'lida', id }, { agora: agora(), segredos: segredosPadrao() });
    gravarPasso(estadoDosPassos(), t.conversa.toLowerCase(), { tipo: 'retomada', modo }, { agora: agora(), segredos: segredosPadrao() });
  };
  const retomada = criarRetomada({
    turnos: turnosDoChat, agora, durante, rodar: rodarRetomado, gravar: gravarRetomado, marcar: marcarRetomada, pararUnidade, abortarNoGateway, matarOrfao,
    lerGateway: lerGateway ?? ((t) => turnoNoGateway({ estado: estadoDosPassos(), entrada: t.entrada ?? t.dono, conversa: t.conversa.toLowerCase(), desde: t.desde })),
    ...esperasDaRetomada,
  });
  // O Claude Code nasce antes do servidor (iniciar): o gasto dele na chave do OpenCode entra no Consumo por aqui.
  claudeCode?.contarGasto?.((g) => gastos.registrar(g));
  // Uma conversa responde num motor por vez: a trava de cada motor só vê o próprio, e a pessoa pode trocar de modelo com um turno
  // no meio. Vale da entrada na rota até a resposta estar gravada, e guarda o agente do turno. Em memória: o reinício a solta, e o
  // turno que ele cortou fica com a retomada. A mensagem no meio do turno entra por outra rota (no-meio) e não passa aqui.
  const conversasEmCurso = new Map();
  const ocuparConversa = (quem, conversa, agente = null) => {
    if (typeof conversa !== 'string') return () => {};
    const chave = `${quem}:${conversa.toLowerCase()}`, turno = { agente };
    if (conversasEmCurso.has(chave)) throw erro(503, OCUPADA);
    conversasEmCurso.set(chave, turno);
    return () => { if (conversasEmCurso.get(chave) === turno) conversasEmCurso.delete(chave); };
  };
  // O que um agente tem no meio, para o apagar esperar: um card aberto dele ou um turno (chat, retomada, rotina, Telegram).
  const trabalhoDoAgente = async (id) => {
    const card = esteiraLigada() ? (await listarCards(bancoEsteira, { agente: id })).find((c) => c.estado !== 'feito' && c.estado !== 'cancelado') : null;
    if (card) return { card: card.numero };
    const dele = (t) => t.agente === id;
    const respondendo = [...conversasEmCurso.values()].some(dele) || Object.keys(lerPessoas(raiz)).some((p) => [claudeCode, agente, retomada].some((m) => (m?.andamento?.(p) ?? []).some(dele)));
    return respondendo ? { respondendo } : null;
  };
  // Esteira do Desenvolvedor (entrega 1): só existe com o módulo ligado na subida. Desligado, nada muda no painel.
  // Em produção `banco` é a função preguiçosa (ops/comum/banco.mjs); a esteira e as rotas dela esperam o objeto com `consultar`.
  // WhatsApp pessoal da tela Conexões (whatsapp-pessoal.mjs): o da própria pessoa, não o canal WhatsApp da Revy.
  const autonomia = autonomiaDada ?? naTabela(typeof banco === 'function' ? banco : async () => banco);
  const whatsappPessoal = criarWhatsappPessoal({ raiz, abrirBanco: typeof banco === 'function' ? banco : async () => banco, paraSvg: (t) => QRCode.toString(t, { type: 'svg', margin: 1 }), agora });
  const bancoEsteira = typeof banco === 'function' ? { consultar: async (...a) => (await banco()).consultar(...a) } : banco;
  // O bot de um agente, no privado do dono (enviarPeloBotDoAgente: só ao id cadastrado, com o token do agente). false sem bot.
  const peloBotDoAgente = async (pessoa, agente, texto, mais) => {
    const entrada = idDaEntrada(pessoa, agente);
    if (agente === REVY || !contaDaEntrada(raiz, entrada)) return false;
    await enviosDoMotor(raiz, { ambiente: env ?? process.env }).enviarPeloBot({ entrada, chat: lerPessoas(raiz)[pessoa]?.telegram?.id }, texto, mais);
    return true;
  };
  // Os avisos do card saem pelo bot do agente do card, se ele tem um (o dono responde ao card por lá); senão pelo principal.
  // Avisos de agente (ops/operacao/aviso-de-agente.mjs): o mesmo push, sino e Telegram para todo agente, com o nome e o rosto dele
  // e o "Me avisar" de cada pessoa (a gaveta de ajustes, /api/avisos/me-avisar).
  // O "Me avisar" de cada pessoa por agente; os testes sem banco injetam um nível fixo.
  const preferenciasDeAviso = preferenciasInjetadas ?? preferenciasNoBanco(typeof banco === 'function' ? banco : async () => banco);
  const avisoDeAgente = criarAvisoDeAgente({ raiz, push, preferencias: preferenciasDeAviso, agora });
  const avisosDaEsteira = () => criarAvisos({
    enviarAoDono: enviosDoMotor(raiz, { ambiente: env ?? process.env }).enviarAoDono, env: env ?? process.env,
    // Só o aviso de plano, pergunta, PR pronta ou travou muda o foco do Telegram (`foco`); a fala do card não.
    enviarPeloAgente: async (card, texto, { foco = false } = {}) => { const foi = await peloBotDoAgente(card.pessoa, card.agente, texto); if (foi && foco) marcarFoco(raiz, card.agente, card.numero, agora()); return foi; },
    cardDe: cardDe(bancoEsteira), ligado: (numero) => cardLigado(raiz, numero),
    // Os eventos do card vão também ao push e ao sino, como os de qualquer agente.
    avisarAgente: avisoDeAgente.avisar, caminhoDe: (card) => caminhoDaTarefa({ raiz, banco: bancoEsteira }, card),
  });
  const esteira = moduloLigado('desenvolvedor', raiz)
    ? (esteiraInjetada ?? criarEsteira({
        raiz, banco: bancoEsteira, claudeCode, ciclo: claudeCode.ciclo, sincronizar, conversas, agora, durante, env: env ?? process.env, home: casaClaude, vagas: claudeCode.vagas ?? null, matarOrfao: matarClaudeOrfao,
        avisos: avisosDaEsteira(),
        // O vigia das PRs prontas lê CI e comentários com o gh do servidor (ops/esteira/vigia.mjs).
        github: criarLeitorGitHub(),
        // Onde o commit de cada card está a caminho da produção: "Está no ar" sai quando o deploy dele termina.
        deploy,
        // Os passos da etapa vão para o mesmo registro das conversas comuns (/api/agente/passos).
        registrarPasso: (conversa, evento) => gravarPasso(estadoOpenClaw ?? estadoDoOpenClaw(), conversa, evento, { agora: agora(), segredos: segredosPadrao() }),
      }))
    : null;
  // O "Abrir o app" do card na main: roda o app e o mostra por outra porta, com outra origem (porta-dos-apps.mjs).
  const appsDoPainel = esteira ? ligarApps({ raiz, banco: bancoEsteira, env: env ?? process.env, agora, estadoDe: (c) => claudeCode.ciclo?.estadoDe?.(c), portaDoPainel: () => servidor.address()?.port }) : null;
  const rotasEsteira = esteira ? criarRotasEsteira({ raiz, banco: bancoEsteira, esteira, claudeCode, deploy, env: env ?? process.env, apps: appsDoPainel.apps }) : null;
  const esteiraLigada = () => rotasEsteira !== null && moduloLigado('desenvolvedor', raiz);
  // O chat do Desenvolvedor que cria e acompanha as tarefas (esteira.chat na config do agente, desligado por padrão).
  const tarefasDoChat = rotasEsteira ? criarTarefasDoChat({
    raiz, banco: bancoEsteira, rotas: rotasEsteira, agora, env: env ?? process.env, historico: async (pessoa, conversa) => (await conversas.historico?.(pessoa, conversa)) ?? [],
    // As respostas da tarefa vão para onde o dono falou dela: o Telegram, ou só o painel.
    aoTocar: (turno, numero) => { try { if (turno.telegram) { marcarFoco(raiz, turno.agente, numero, agora()); ligarCard(raiz, numero, agora()); } else desligarCard(raiz, numero); } catch { /* sem a marca, nada muda */ } },
    // A confirmação vai crua: o texto é do modelo, e nada nele vira link nem negrito.
    mandarNoTelegram: async (pessoa, agente, partes, codigo, botoes) => peloBotDoAgente(pessoa, agente, [...partes, codigo && tx`Sem os botões, escreva: confirmar ${codigo}`].filter(Boolean).join('\n\n'), { cru: true, botoes }),
  }) : null;
  // `agente`: o da conversa, já conferido. Sem ele, com o chat desligado ou fora da esteira: nada, e o turno é o de sempre.
  const comTarefas = (t) => { const tarefas = tarefasDoChat?.paraOTurno({ ...t, porta: () => servidor.address()?.port }); return tarefas ? { tarefas } : {}; };
  // Agente de Prospecção: como a esteira, só existe com o módulo ligado na subida. Um criarBuscas por processo (a fila
  // de containers mora nele); quem recupera as buscas interrompidas é a subida do painel, em iniciar().
  const bancoProspeccao = bancoDaProspeccao(banco);
  const buscasDaProspeccao = moduloLigado('prospeccao', raiz) ? (buscasInjetadas ?? criarBuscas({ banco: bancoProspeccao, raiz, home: casaClaude, agora })) : null;
  // A passagem ao dono (tool passar_ao_dono): push e Telegram, pelo aviso de agente. O sino é o aviso `esperando` do lead
  // (prospeccao_avisos, em "Precisa de você"), que a tool abre; o push diz o agente e "Lead N quer fechar", sem o motivo.
  const avisarDaProspeccao = async ({ agente, dono, titulo, texto }) => {
    await avisoDeAgente.avisar({ pessoa: dono ?? null, agente, evento: 'lead', titulo, texto, link: `/prospeccao?agente=${encodeURIComponent(agente)}`,
      // Telegram: pelo bot do agente, se ele tem um (a função já não faz nada sem bot e nunca lança).
      // Link absoluto quando há domínio (o Telegram só torna clicável com https://); sem domínio, o relativo.
      telegram: dono ? () => avisarNoTelegram({ raiz, agente, dono, link: `${dominio ? `https://${dominio}` : ''}/prospeccao?agente=${encodeURIComponent(agente)}` }) : null });
  };
  const rotasProspeccao = buscasDaProspeccao ? criarRotasProspeccao({ raiz, banco: bancoProspeccao, buscas: buscasDaProspeccao, agora, avisar: avisarDaProspeccao, sincronizar, pausaSync, paraSvg: (qr) => QRCode.toString(qr, { type: 'svg' }), ...(conexaoInjetada && { conexao: conexaoInjetada }), ...(acordarInjetado && { acordar: acordarInjetado }), ...(printsInjetados && { prints: printsInjetados }) }) : null;
  const prospeccaoLigada = () => rotasProspeccao !== null && moduloLigado('prospeccao', raiz);
  // O dono escreve ao bot do Desenvolvedor ou da Prospecção: o gancho do gateway entrega aqui (ops/canal/telegram-painel.mjs).
  const tokenDoCanal = randomBytes(32).toString('base64url');
  const telegramNoPainel = criarTelegramNoPainel({
    raiz, banco: bancoEsteira, rotasEsteira, claudeCode, conversas, agora, durante, env: env ?? process.env, tarefas: tarefasDoChat,
    enviarPeloAgente: async (agente, texto) => {
      const dono = Object.entries(lerPessoas(raiz)).find(([, p]) => p?.dono === true)?.[0];
      if (!dono || !(await peloBotDoAgente(dono, agente, texto))) throw new Error('bot do agente desligado');
    },
    proporDaFala: (pessoa, agente, fala) => proporRotinaDaFala(raiz, pessoa, agente, fala, agora()),
    pendencias: async (agente, conversa) => (rotasProspeccao ? (await listarPendencias(bancoProspeccao)).filter((p) => p.agente === agente && p.conversa === conversa && ['texto', 'nicho', 'molde'].includes(p.tipo)).length : 0),
  });
  const renovarCanal = () => {
    if (!conferirTelegram || canal.lendo || agora() - canal.quando < 60_000) return;
    canal.lendo = true;
    telegram.estado().then(r => { canal.estado = r; }, () => { canal.estado = undefined; }).finally(() => { canal.quando = agora(); canal.lendo = false; });
  };
  // Estado do canal WhatsApp para a Saúde: a mesma guarda de um minuto, e só com o canal ativo (lido a cada pedido).
  // Sem o canal ativo o gateway não é consultado.
  const zap = { estado: undefined, quando: -Infinity, lendo: false };
  const renovarZap = () => {
    if (!conferirWhatsapp || zap.lendo || agora() - zap.quando < 60_000 || !whatsappAtivo(raiz)) return;
    zap.lendo = true;
    canalWhatsapp.estado().then(r => { zap.estado = r?.estado; }, () => { zap.estado = undefined; }).finally(() => { zap.quando = agora(); zap.lendo = false; });
  };
  // Ligar e desligar o canal pela tela (Configurar da Revy): em segundo plano, um por vez, com desfazer em cada falha.
  const ligacaoWhatsapp = criarLigacaoWhatsapp({ raiz, canal: canalWhatsapp, regenerar: () => regenerar(), reiniciar: () => reiniciar(['gateway'],{raiz}), agora, comando: comandoGateway });
  // O bot da Revy mudou (conectado, trocado ou tirado): o getMe guardado, o estado da Saúde e o pareamento em curso valiam para o bot de antes.
  const aoMudarTelegram = () => { telegram.esquecer?.(); canal.estado = undefined; canal.quando = -Infinity; cancelarPareamento(raiz); };
  // Contas conectadas na Composio: só mudam quando a pessoa pede pelo botão; nunca se consulta por conta própria.
  // A lista fica em disco para sobreviver ao reinício do painel.
  // O módulo de pessoas é lido a cada pedido: o deploy não reinicia o painel (moduloLigado em ops/comum/cliente.mjs).
  const pessoasLigado = () => moduloLigado('pessoas', raiz);
  // A tela mostra cada pessoa pelo nome; sem cadastro legível, o id.
  const nomeOuId = (id) => { try { return nomeDe(raiz, id); } catch { return id; } };
  // Voz: lido a cada pedido, como o de pessoas. Desligado, as rotas e os arquivos voz* não existem (404 de sempre).
  const vozLigada = () => moduloLigado('voz', raiz);
  // terminal: false no config/cliente.json: sem Claude Code no Chat (shell no host do painel), a não ser que o app de
  // desktop o peça sem shell (claudeSemTerminal; claudeNoChat). O nome ficou: é o portão do Claude Code no Chat.
  const terminalLigado = () => claudeNoChat(lerCliente(raiz));
  // Contas do Claude Code: lido a cada pedido. Desligado, a rota dos limites não existe.
  // O que o Meu perfil mostra além do nome e da foto. `telegram` só quando o canal vale para quem olha (o dono, ou o
  // colaborador com várias pessoas no Telegram); o id nunca sai.
  // De onde este pedido veio, para o Google voltar para lá. A porta é a do painel ou, no Docker, a de fora (REVY_PORTA).
  const origemDoGoogle = (pedido) => origemDoPainel({ host: pedido.headers.host, dominio, doTunel: doTunel(pedido), portas: [pedido.socket.localPort, Number((env ?? process.env).REVY_PORTA)] });
  // A conta do Google ligada, ou null para ligar. Sem conta e sem ter como ligar daqui, nada: o atalho não aparece.
  const googleDoPerfil = (eu, pedido) => {
    const email = emailDoGoogle(raiz, eu), pode = origemDoGoogle(pedido) && google.config();
    return email || pode ? { google: { email } } : {};
  };
  const perfilExtra = (eu, registro) => ({
    ...(!lerCliente(raiz).ocultar.includes('telegram') && (registro.dono === true || telegramMultipessoaLigado(raiz)) && { telegram: Number.isSafeInteger(registro.telegram?.id) && registro.telegram.id > 0 }),
  });
  const contasClaudeLigado = () => moduloLigado('contasClaude', raiz);
  const contasComposio = criarContasComposio({ raiz, env: env ?? process.env, buscar: buscarContas, buscarMarcas, ligado: pessoasLigado });
  const atualizarContas = contasComposio.atualizar;
  // Login por pessoa (ops/pessoas/senha.mjs): usuário é o slug do perfil dono. Enquanto não houver estado/conexoes/senhas.json,
  // vale o PAINEL_SENHA antigo com o usuário `dono`, que entra no perfil do único dono (ou PAINEL_DONO).
  const senhaAntiga = typeof senha === 'string' && senha.trim() ? digest('dono:' + senha) : null;
  const temSenhas = () => Object.keys(lerSenhas(raiz)).length > 0;
  // No app e no Docker a instalação pode não ter senha: entra-se com bilhete (bilhete.mjs). Arquivo de senhas ilegível não é "sem senha".
  const supervisor = (env ?? process.env).BRAIN_SUPERVISOR, noDocker = supervisor === 'docker';
  const semSenha = () => !senhaAntiga && !temSenhas();
  // De uma pessoa: quem criou a conta com o Google entra sem ter senha nenhuma.
  const semSenhaDe = pessoa => { const senhas = lerSenhas(raiz); return Object.keys(senhas).length ? !Object.hasOwn(senhas, pessoa) : !senhaAntiga; };
  const semConta = () => { try { return !senhaAntiga && instalacaoSemConta(raiz); } catch { return false; } };
  if (!['desktop', 'docker'].includes(supervisor) && semSenha()) throw new Error('painel: senha obrigatória');
  const csrf = randomBytes(32).toString('base64url');
  // Painel publicado pelo Cloudflare Tunnel (Resources/painel-publico.md). O cloudflared roda nesta máquina e
  // fala com o painel por 127.0.0.1; só então o IP de quem acessa vem de CF-Connecting-IP. Sem PAINEL_DOMINIO
  // o cabeçalho é ignorado: qualquer um poderia mandá-lo para fugir do bloqueio por IP.
  const dominio = String((env ?? process.env).PAINEL_DOMINIO ?? '').trim().toLowerCase() || null;
  const doTunel = pedido => Boolean(dominio) && ['127.0.0.1','::1','::ffff:127.0.0.1'].includes(pedido.socket.remoteAddress) && typeof pedido.headers['cf-connecting-ip'] === 'string';
  const porHttps = pedido => doTunel(pedido) || pedido.headers['x-forwarded-proto'] === 'https';
  const ipDe = pedido => doTunel(pedido) ? pedido.headers['cf-connecting-ip'].trim().slice(0, 64) : pedido.socket.remoteAddress ?? '';
  const permitida = pedido => origemPermitida(pedido, dominio);
  // Sem senha nem Google, o painel só abre neste computador: de fora (domínio, túnel, IP da rede) nenhuma sessão vale, e sobra a porta.
  const deFora = pedido => !ehDesteComputador(pedido, { docker: noDocker });
  // No computador da pessoa e sem conta: a primeira página que ela abre vira a de entrar, até ela criar a conta ou dizer "Agora não".
  // A demonstração não pergunta: a empresa inventada não é de ninguém.
  const noComputador = supervisor === 'desktop' || (noDocker && !dominio);
  const primeiraVez = () => noComputador && semConta() && (env ?? process.env).REVY_DEMO !== '1' && !existsSync(resolve(raiz, 'config/demo.json')) && !ficouParaDepois(raiz);
  const trancado = pedido => deFora(pedido) && semConta();
  // O bilhete e a criação da conta só existem nos nomes da instalação (loopback.mjs). Sem conta, o painel inteiro: ali não há senha
  // que segure um site de fora. Com conta, não: o nome do Tailscale ou de um proxy da pessoa não está em configuração nenhuma.
  const SO_NOS_NOSSOS = ['/entrar/bilhete', '/entrar/criar', COMECAR];
  const hostEstranho = (pedido, caminho) => !ehNomeDaInstalacao(pedido, dominio) && (SO_NOS_NOSSOS.includes(caminho) || (!chegouPorIp(pedido) && semConta()));
  // Sinais de aprendizado (ops/empresa/sinais.mjs): gravar nunca atrapalha a resposta.
  const sinalizar = sinal => { sinais.registrar(sinal).catch(() => {}); };
  const reformulou = detectorDeReformulacao();
  // Teto do Claude da pessoa (config/tetos.json); arquivo ilegível vale o padrão.
  const tetosDe = pessoa => { let t; try { t = lerTetos(raiz); } catch { t = validarTetos({}); } return tetoDe(t, pessoa); };
  const tetoDoClaude = pessoa => tetosDe(pessoa).claudeUsdPorMes;
  // Claude Code logado (o dono, com o Claude no Chat): o "conecte um modelo" vira "falta a chave do gateway".
  const claudeLogado = async () => { try { return terminalLigado() && (await claudeCode.estado({rapido:true}))?.estado === 'logado'; } catch { return false; } };
  // O aviso do topo da conversa (agente.aviso e, para quem só roda no Claude Code, avisoSoClaudeCode). `cc`: o login do Claude Code, ou null.
  const avisosDoTopo = cc => {
    if (!agente.confereModelo) return {}; // agente de teste (sem .env a conferir): vale o aviso que ele deu
    const claude = cc?.estado === 'logado', ambiente = env ?? process.env;
    return { aviso: avisoDeModelo(ambiente, { claudeCode: claude }), avisoSoClaudeCode: avisoDeModelo(ambiente, { claudeCode: claude, soClaudeCode: true }) };
  };
  // O seletor de modelo de cada tipo de agente (ops/agente/modelo.mjs, seletorDoTipo), com o aviso do topo que vale para ele: a
  // tela escolhe pelo `tipo` do agente da conversa, sem saber qual motor roda por baixo.
  // Só o dono escolhe modelo (o colaborador fica no padrão do gateway): para ele a lista vem vazia, com o aviso.
  const seletoresDoTopo = (cc, dono) => {
    const avisos = avisosDoTopo(cc), seletores = seletoresDosTipos({ env: env ?? process.env, precos: PRECOS, claudeCode: terminalLigado() });
    return Object.fromEntries(Object.entries(seletores).map(([tipo, s]) => [tipo, { ...(dono ? s : { modelos: [], padrao: null }),
      ...('aviso' in avisos && { aviso: TIPOS_SO_CLAUDE_CODE.includes(tipo) ? avisos.avisoSoClaudeCode : avisos.aviso }) }]));
  };
  // O passo do assistente (/configuracoes?passo=) que tira o aviso de modelo: o aviso só sai com o Claude fora, então onde o
  // painel usa o Claude o primeiro passo é entrar nele; sem o Claude no Chat, só a chave do DeepSeek resolve.
  const passoDoAviso = cc => (terminalLigado() && cc?.estado !== 'logado' ? 'claude' : 'deepseek');
  // Turno que vai pelo gateway sem chave nenhuma: o texto diz o que falta (com o Claude logado, só a chave do gateway).
  // O Claude Code é só do dono: para o colaborador vale o texto de sempre.
  const semGateway = async quem => { let doDono = false; try { doDono = lerPessoas(raiz)[quem]?.dono === true; } catch { /* sem pessoas.json */ } return erro(503, conecteUmModelo(env ?? process.env, { claudeCode: doDono && await claudeLogado() })); };
  // Modelo da conversa. O Claude tem teto por pessoa no mês; bateu, ou o banco não deixa conferir, volta ao padrão sem
  // Claude e avisa. Sem outro modelo conectado, recusa em vez de responder com o Claude.
  const escolhaComTeto = async (dados, quem) => {
    if (!provedoresConectados(env ?? process.env).length) throw await semGateway(quem);
    const escolha = escolhaDaConversa(dados, env ?? process.env);
    if (!ehClaude(escolha.modelo)) return { escolha, aviso: null };
    let claudeMes = null;
    try { claudeMes = (await gastos.resumo(quem,{agora:agora()})).claudeMes; } catch { /* banco fora */ }
    const teto = tetoDoClaude(quem);
    if (claudeMes !== null && claudeMes < teto) return { escolha, aviso: null };
    const reserva = padraoDaConversa(env ?? process.env, { semClaude: true });
    if (claudeMes === null) {
      const motivo = 'Não consegui conferir o gasto do Claude (banco fora do ar).';
      if (!reserva) throw erro(503, motivo);
      return { escolha: reserva, aviso: `${motivo} Esta resposta veio do DeepSeek.` };
    }
    const motivo = `O Claude chegou ao teto de US$ ${teto} deste mês.`;
    if (!reserva) throw erro(429, motivo);
    return { escolha: reserva, aviso: `${motivo} A conversa voltou para o DeepSeek.` };
  };
  // A conversa é de quem a gravou no banco. Ainda não gravada (primeira mensagem) ou com o banco fora,
  // vale a pessoa que a usou primeiro neste processo. Os passos ao vivo de uma conversa só voltam para ela.
  const donoDaConversa = new Map();
  const daPessoa = async (conversa, pessoa) => {
    let dona = null;
    try { dona = await conversas.donaDe(conversa); } catch { /* banco fora: segue o mapa deste processo */ }
    if (dona) return dona === pessoa;
    if (!donoDaConversa.has(conversa)) donoDaConversa.set(conversa, pessoa);
    return donoDaConversa.get(conversa) === pessoa;
  };
  // Voz: a resposta que ficou pronta depois de a chamada acabar vai para a conversa e avisa por push (como /api/agente/mensagem).
  voz.aoEntregar(async ({ pessoa, conversa, texto, erro }) => {
    await conversas.registrar(pessoa, { id: conversa, projeto: null, modelo: null, esforco: null, mensagens: [{ role: 'assistant', texto }] });
    // Falha depois de a voz desligar: o aviso diz o que houve, não que há resposta pronta, e pede o dono (passa no padrão).
    avisoDeAgente.avisar(avisoDaVoz({ pessoa, conversa, erro })).catch(() => {});
  });
  // token -> { pessoa, validade }; pessoa null é o login antigo. Fica em disco (sessoes.mjs) e sobrevive ao reinício.
  const marcaDaSenha = (pessoa) => {
    const senhas = lerSenhas(raiz);
    // Login antigo (sem pessoa): vale para o PAINEL_SENHA de agora, e acaba quando a primeira senha por pessoa é criada.
    if (pessoa === null) return Object.keys(senhas).length || !senhaAntiga ? false : sha(`sessao\0${senhaAntiga.toString('hex')}`).slice(0, 16);
    // Só dono entra no painel: quem deixa de ser perde a sessão no pedido seguinte. Sem o arquivo (o git trocando), não dá para saber.
    if (!existsSync(arquivoPessoas(raiz))) return null;
    return lerPessoas(raiz)[pessoa]?.dono === true && sha(`sessao\0${senhas[pessoa] ?? ''}`).slice(0, 16);
  };
  const arquivoDasSessoes = arquivoConexao(raiz, 'sessoes-painel');
  const sessoes = criarSessoes(arquivoDasSessoes, agora, marcaDaSenha);
  const donoDaInstalacao = () => { try { return donoDe(lerPessoas(raiz)) ?? null; } catch { return null; } };
  const inicialDe = nome => lerInicial((env ?? process.env)[nome]);
  const bilhetes = criarBilhetes({ agora, dono: donoDaInstalacao, ninguemEntrou: () => !existsSync(arquivoDasSessoes), ...(noDocker && { ...doRoot, inicial: inicialDe('REVY_BILHETE_INICIAL') }) });
  const codigos = noDocker ? criarCodigos({ agora, ...doRoot, inicial: inicialDe('REVY_CODIGO_INICIAL') }) : null;
  // Quem perdeu a sessão perde também os avisos. O banco fora não segura a troca da senha.
  const semAvisosDe = async (pessoa) => { try { await push.esquecer(pessoa); } catch (e) { console.error(`Painel: não tirei os aparelhos inscritos no push: ${e?.message ?? e}`); } };
  const limites = criarLimites({ agora });
  function entrar(usuario, tentativa) {
    if (temSenhas()) return { pessoa: quemEntra(raiz, usuario, tentativa) };
    if (senhaAntiga && timingSafeEqual(digest(`${usuario}:${tentativa}`), senhaAntiga)) return { pessoa: null, ok: true };
    return { pessoa: null };
  }

  // A senha de quem já entrou, pedida de novo. No login antigo (sem estado/conexoes/senhas.json) vale o PAINEL_SENHA.
  const senhaDe = (pessoa, tentativa) => (temSenhas() ? quemEntra(raiz, pessoa, tentativa) === pessoa : Boolean(senhaAntiga) && timingSafeEqual(digest(`dono:${tentativa}`), senhaAntiga));

  // A mesma, com o limite de tentativas: tudo o que pede a senha a quem já está dentro.
  const senhaConfere = (pessoa, tentativa) => {
    const regra = limites.dentro(pessoa);
    if (limites.cheio(regra)) throw erro(429, 'Muitas tentativas. Aguarde um minuto e tente de novo.');
    const certa = typeof tentativa === 'string' && senhaDe(pessoa, tentativa);
    (certa ? limites.acertou : limites.errou)(regra);
    return certa;
  };
  // Sem senha para pedir, vale ter acabado de entrar, com bilhete ou com o Google: quem copiou o cookie de uma sessão velha não passa.
  const exigirRecente = (sessao, pessoa) => {
    if (sessao.bilhete > agora() - RECENTE_MS) return;
    throw Object.assign(erro(403, emailDoGoogle(raiz, pessoa) && google.config() ? 'Por segurança, saia e entre de novo com o Google.' : supervisor === 'desktop' ? 'Por segurança, entre de novo: clique no ícone do Revy Agents perto do relógio e em Abrir no navegador.' : `Por segurança, entre de novo. No terminal: ${COMANDO_ENTRAR}`), { codigo: 'entre-de-novo' });
  };
  // O que pede a senha a quem já está dentro. De quem não tem senha, a que vier aqui passa a ser a dele.
  const provar = (sessao, token, pessoa, tentativa) => {
    if (!semSenhaDe(pessoa)) return senhaConfere(pessoa, tentativa);
    exigirRecente(sessao, pessoa);
    criarSenha(raiz, pessoa, tentativa);
    sessoes.renovar(token, pessoa);
    void semAvisosDe(pessoa);
    return true;
  };
  const google = criarGoogleLogin({ agora, buscar: buscarGoogle, config: () => configDoGoogle(env ?? process.env) });
  const entrada = criarEntrada({
    raiz, publica: PUBLICA, env: env ?? process.env, google, limites, entrar, versao: VERSAO, semConta, bilhetes, codigos, dono: donoDaInstalacao, primeiraVez, noComputador, exigirRecente, paginas: PAGINAS,
    marcaDe: marcaDaSenha, derrubar: pessoa => { sessoes.derrubar(pessoa); void semAvisosDe(pessoa); },
    aparelhos: criarAparelhos({ arquivo: arquivoConexao(raiz, 'aparelhos'), marcaDe: marcaDaSenha }),
    // Pela internet o cookie só anda em https e nunca vai junto de pedido vindo de outro site.
    abrirSessao: (nova, pessoa, seguro, { provou = false } = {}) => {
      sessoes.set(nova, { pessoa, validade: agora() + SESSAO_MS, ...(provou && { bilhete: agora() }) });
      const fim = `Path=/; Max-Age=${SESSAO_MS / 1000}${seguro ? '; Secure' : ''}`;
      return [`${seguro ? COOKIE_HTTPS : COOKIE}=${nova}; HttpOnly; SameSite=Lax; ${fim}`, `${COOKIE_VISTA}=${vistaDe(nova)}; SameSite=Lax; ${fim}`, ...(seguro ? [semSessao(COOKIE, true)] : [])];
    },
  });

  // Só o dono vê a tela da VPS. Sessão sem pessoa (login antigo) vale o único dono.
  const donoDaSessao = sessao => {
    try { return lerPessoas(raiz)[sessao.pessoa ?? agente.estado(undefined).dono]?.dono === true; } catch { return false; }
  };

  // Streams da tela abertos: token da sessão -> sockets. Caem no /sair, na expiração e se a sessão deixa de ser do dono.
  const telasAbertas = new Map();
  const fecharTelas = token => { for (const s of telasAbertas.get(token) ?? []) s.destroy(); telasAbertas.delete(token); };
  const sairDaSessao = token => { sessoes.delete(token); canalWhatsapp.encerrarSessao(token); fecharTelas(token); };
  const varrerTelas = setInterval(() => {
    for (const token of [...telasAbertas.keys()]) { const sessao = sessoes.get(token); if (!(sessao?.validade > agora()) || !donoDaSessao(sessao)) fecharTelas(token); }
  }, periodoVarredura);
  varrerTelas.unref();

  const servidor = createServer(async (pedido, resposta) => {
    proteger(resposta);
    // 180 dias só de https, e só para quem já chegou por ele (túnel ou Caddy): na máquina o painel é http.
    if ((pedido.headers['x-forwarded-proto'] ?? (doTunel(pedido) ? 'https' : 'http')) === 'https') resposta.setHeader('Strict-Transport-Security', 'max-age=15552000');
    const terminar = (status, texto) => {
      resposta.statusCode = statusNaCloudflare(pedido, status);
      // A norma manda recusar numa aba a resposta com `sandbox` e COOP juntos (o Chrome de hoje ainda abre).
      if (/\bsandbox\b/.test(resposta.getHeader('Content-Security-Policy'))) resposta.removeHeader('Cross-Origin-Opener-Policy');
      // A página de endereço errado é texto puro, sem passar pelo json() que traduz.
      if (texto === 'Página não encontrada.') texto = traduzirFrase(idioma(), texto);
      resposta.end(pedido.method === 'HEAD' ? undefined : texto);
    };

    let caminho, consulta;
    try {
      ({ pathname: caminho, search: consulta } = new URL(pedido.url, 'http://localhost'));
    } catch {
      return terminar(400, 'Caminho inválido.');
    }
    if (hostEstranho(pedido, caminho)) return terminar(421, '');

    // Um arquivo do painel. Pedido com a versão de agora: fica guardado no navegador e sai comprimido (compressao.mjs).
    const terminarArquivo = async (conteudo, tipo) => {
      if (caminho === '/sw.js' || !VERSAO.daVersaoAtual(caminho, consulta)) return terminar(200, conteudo);
      resposta.setHeader('Cache-Control', GUARDAR);
      if (!comprimivel(tipo)) return terminar(200, conteudo);
      resposta.setHeader('Vary', 'Accept-Encoding');
      const forma = formaAceita(pedido.headers['accept-encoding']);
      const menor = await comprimir({ endereco: decodeURIComponent(caminho), versao: new URLSearchParams(consulta).get('v'), forma, corpo: conteudo });
      if (menor) resposta.setHeader('Content-Encoding', forma);
      return terminar(200, menor ?? conteudo);
    };
    const json = (status, valor) => { resposta.setHeader('Content-Type', 'application/json; charset=utf-8'); return terminar(status, JSON.stringify(traduzirResposta(idioma(), caminho, valor))); };
    const ir = (status, destino) => { resposta.setHeader('Location', destino); return terminar(status, ''); };
    const leitura = ['GET','HEAD'].includes(pedido.method);
    const token = tokenDaSessao(pedido.headers.cookie, porHttps(pedido));
    const sessaoAtual = sessoes.get(token);
    const aberta = sessaoAtual?.validade > agora() && !trancado(pedido);
    const publico = () => porHttps(pedido);
    const idioma = () => {
      let pessoa = null; try { pessoa = aberta ? idiomaEscolhido(raiz, sessaoAtual.pessoa ?? Object.entries(lerPessoas(raiz)).find(([, p]) => p?.dono === true)?.[0]) : null; } catch { /* sem pessoas.json: vale o cookie */ }
      return idiomaDoPedido({ cookie: pedido.headers.cookie, pessoa, instalacao: lerCliente(raiz).idioma });
    };
    try {
      if (caminho === '/entrar' || caminho.startsWith('/entrar/')) {
        const respondeu = await entrada({
          pedido, resposta, caminho, consulta, leitura, aberta, terminar, ir, publico, idioma, permitida: () => permitida(pedido), ip: () => ipDe(pedido), corpo: limite => corpo(pedido, limite),
          json, sessao: sessaoAtual, cookie: nome => cookieSessao(pedido.headers.cookie, nome), origem: () => origemDoGoogle(pedido),
          pessoaDaSessao: () => sessaoAtual.pessoa ?? agente.estado(undefined).dono, deFora: deFora(pedido), nomeNosso: ehNomeDaInstalacao(pedido, dominio),
          fecharSessao: () => { if (sessaoAtual) sairDaSessao(token); },
        });
        if (respondeu) return;
      }
      if (PUBLICOS[caminho] && leitura) {
        resposta.setHeader('Content-Type', PUBLICOS[caminho][1]);
        const conteudo = await readFile(resolve(PUBLICA, PUBLICOS[caminho][0]));
        // O service worker sai com o `?v=` do sw-cache.js que ele carrega: muda um, muda o outro, e o navegador atualiza.
        return await terminarArquivo(caminho === '/sw.js' ? VERSAO.marcar(conteudo.toString('utf8'), caminho) : conteudo, PUBLICOS[caminho][1]);
      }
      // Sem sessão também: o navegador a busca sozinho, e o 302 para o login virava aviso no console. Não tem dado nenhum.
      if (caminho === '/especulacao.json' && leitura) {
        resposta.setHeader('Content-Type', 'application/speculationrules+json');
        return terminar(200, ESPECULACAO);
      }
      if (caminho === '/saude' && leitura) {
        resposta.setHeader('Content-Type', 'application/json; charset=utf-8');
        resposta.setHeader('Cache-Control', 'no-store');
        return terminar(200, JSON.stringify({ painel: 'ok', modelo: provedoresConectados(env ?? process.env).length ? 'conectado' : 'conecte um modelo' }));
      }
      // A ponte do Telegram (gancho do gateway, na mesma máquina): sem cookie nem CSRF; vale o token do canal, só por loopback direto.
      if (caminho === ROTA_CANAL_TELEGRAM) {
        if (pedido.method !== 'POST') return json(405,{erro:'Método não permitido.'});
        const bearer = /^Bearer (\S{1,200})$/.exec(pedido.headers.authorization ?? '')?.[1] ?? '';
        const certo = Buffer.from(tokenDoCanal), dado = Buffer.from(bearer);
        if (!ehLoopbackDireto(pedido) || dado.length !== certo.length || !timingSafeEqual(dado, certo)) return json(403,{erro:'Não permitido.'});
        let dadosCanal;
        try { dadosCanal = JSON.parse(await corpo(pedido, LIMITE_CANAL)); } catch (e) { if (e.status) throw e; throw erro(400,'Envie JSON.'); }
        if (typeof dadosCanal?.entrada !== 'string') throw erro(400,'Pedido inválido.');
        if (dadosCanal.contexto === true) return json(200,await telegramNoPainel.contexto({ entrada: dadosCanal.entrada }));
        if (typeof dadosCanal.texto !== 'string') throw erro(400,'Pedido inválido.');
        const proposta = typeof dadosCanal.proposta?.pedido === 'string' ? { pedido: dadosCanal.proposta.pedido } : null;
        return json(200,await telegramNoPainel.receber({ entrada: dadosCanal.entrada, texto: dadosCanal.texto, proposta }));
      }
      // As ferramentas do chat do Desenvolvedor (tarefas-do-chat.mjs), por loopback direto: o token do turno do Claude Code, ou o do canal
      // com a chave da conversa que o gancho do gateway pôs.
      if (caminho === ROTA_TAREFAS) {
        if (!esteiraLigada()) return json(404,{erro:'Página não encontrada.'});
        if (pedido.method !== 'POST') return json(405,{erro:'Método não permitido.'});
        const bearer = /^Bearer (\S{1,200})$/.exec(pedido.headers.authorization ?? '')?.[1];
        if (!ehLoopbackDireto(pedido) || !bearer) return json(403,{erro:'Não permitido.'});
        let t;
        try { t = JSON.parse(await corpo(pedido, LIMITE_TAREFAS)); } catch (e) { if (e.status) throw e; throw erro(400,'Envie JSON.'); }
        const certo = Buffer.from(tokenDoCanal), dado = Buffer.from(bearer);
        const doCanal = dado.length === certo.length && timingSafeEqual(dado, certo);
        return json(200, doCanal ? await tarefasDoChat.peloGateway({ chave: t?.chave, pessoa: t?.pessoa }, t?.nome, t?.args) : await tarefasDoChat.pelaSessao(bearer, t?.nome, t?.args));
      }
      // As tools da prospecção (MCP do claude, na mesma máquina): sem cookie nem CSRF; vale o token da execução, só por loopback direto.
      const rotaTool = ROTA_TOOL.exec(caminho);
      if (rotaTool) {
        if (!prospeccaoLigada()) return json(404,{erro:'Página não encontrada.'});
        if (pedido.method !== 'POST') return json(405,{erro:'Método não permitido.'});
        const bearer = /^Bearer (\S{1,200})$/.exec(pedido.headers.authorization ?? '')?.[1];
        if (!ehLoopbackDireto(pedido) || !bearer) return json(403,{erro:'Não permitido.'});
        let dadosTool;
        try { dadosTool = JSON.parse(await corpo(pedido, LIMITE_TOOL)); } catch (e) { if (e.status) throw e; throw erro(400,'Envie JSON.'); }
        return json(200,await rotasProspeccao.tool(rotaTool[1],bearer,dadosTool));
      }
      if (!aberta) return caminho.startsWith('/api/') ? json(401,{erro:'Sessão encerrada. Entre novamente no painel.'}) : ir(302, '/entrar');
      if (leitura && Object.hasOwn(PAGINAS, caminho) && primeiraVez()) { resposta.setHeader('Set-Cookie', cookieDoDestino(caminho, publico())); return ir(302, COMECAR); }
      if (caminho === '/sair') {
        if (pedido.method !== 'POST') { resposta.setHeader('Allow','POST'); return terminar(405, 'Método não permitido.'); }
        if (!permitida(pedido)) return terminar(403, 'Origem não permitida.');
        sairDaSessao(token);
        resposta.setHeader('Set-Cookie', [...(publico() ? [semSessao(COOKIE_HTTPS, true)] : []), semSessao(COOKIE, publico()), `${COOKIE_VISTA}=; SameSite=Lax; Path=/; Max-Age=0`]);
        // O que o navegador guardou desta pessoa (páginas e dados) vai embora com ela.
        resposta.setHeader('Clear-Site-Data', '"cache"');
        return ir(303, '/entrar');
      }
      // A versão do painel de agora (versao-estatica.mjs): a página aberta compara com a dela e oferece recarregar.
      if (caminho === '/api/versao-painel' && leitura) {
        resposta.setHeader('Cache-Control', 'no-store');
        return json(200, { versao: VERSAO.geral() });
      }
      if (caminho === '/api/tela/estado' && leitura) {
        if (!donoDaSessao(sessaoAtual)) return json(403, { erro: 'Só o dono vê a tela da VPS.' });
        resposta.setHeader('Cache-Control', 'no-store');
        return json(200, { disponivel: await telaVps.disponivel(), senha: senhaDaTela(raiz) });
      }
      // WhatsApp da prospecção: só o estado da conexão e o pedido do dono. Nunca conversa.
      if ((caminho === '/api/whatsapp/estado' || caminho === '/api/whatsapp/qr') && leitura) {
        if (!donoDaSessao(sessaoAtual)) return json(403, { erro: 'Só o dono vê o WhatsApp.' });
        resposta.setHeader('Cache-Control', 'no-store');
        try {
          if (caminho === '/api/whatsapp/estado') return json(200, await prospeccao.estado());
          const qr = await prospeccao.qr();
          if (!qr) return json(404, { erro: 'Sem QR agora.' });
          resposta.setHeader('Content-Type', 'image/svg+xml');
          return terminar(200, await QRCode.toString(qr, { type: 'svg' }));
        } catch {
          return json(502, { erro: 'O WhatsApp não respondeu.' });
        }
      }
      if (caminho.startsWith('/tela/')) {
        if (!donoDaSessao(sessaoAtual)) return terminar(403, 'Só o dono vê a tela da VPS.');
        return await telaVps.http(pedido, resposta, caminho);
      }
      if (/^\/api\/(skills|empresa|agente|claude-code|claude-contas|aprovacoes|fila|telegram|composio|fontes|arquivos|projetos|conversas|push|avisos|sino|rotinas|agentes|esteira|prospeccao|pessoas|perfil|consumo|canal-whatsapp|whatsapp-pessoal|limites|configuracoes|ajustes|banco|monitor)(\/|$)/.test(caminho)) {
        // O dono edita a pasta da Revy direto: não passa pela fila, mas o git acompanha como nas aprovações.
        // Quem está no painel: a pessoa da sessão; o login antigo (pessoa null) cai no único dono ou em PAINEL_DONO.
        const estadoDoAgente = () => agente.estado(sessaoAtual.pessoa ?? undefined);
        // Modelo e esforço são do dono: de colaborador a lista vai vazia e a escolha na mensagem é ignorada (vale o padrão).
        const ehDono = () => lerPessoas(raiz)[sessaoAtual.pessoa ?? estadoDoAgente().dono]?.dono === true;
        // Com `agente`: só o dono; a entrada vem do registro, e o modelo e o esforço são os da conversa (os que o navegador mandou,
        // como na Revy). Sem `agente`: null, tudo como antes.
        const motorDaConversa = async (d, quem) => {
          if (d.agente === undefined || d.agente === null) {
            // Sem `agente` numa conversa que é de um agente: rodaria na entrada da Revy com o id da conversa dele.
            let g = null;
            try { g = typeof d.conversa === 'string' ? await conversas.daPessoa?.(d.conversa.toLowerCase(),quem) : null; } catch { /* banco fora */ }
            if (g?.agente) throw erro(404,'Conversa não encontrada.');
            return null;
          }
          if (!ehDono()) throw erro(403,'Só o dono.');
          const motor = motorDoAgente(raiz,quem,d.agente);
          // Banco fora: a conferência de agente é pulada de propósito (o mesmo recuo da conferência de dono), a conversa não existe para conferir.
          const gravada = typeof d.conversa === 'string' ? await gravadaDe(d.conversa,quem) : null;
          if (gravada && !mesmoAgente(gravada.agente,motor.agente)) throw erro(404,'Conversa não encontrada.');
          if (typeof d.conversa === 'string') exigirQueContinue(motor.agente,d.conversa.toLowerCase(),gravada);
          return motor;
        };
        const escolhaPermitida = d => ehDono() ? d : {...d,modelo:undefined,esforco:undefined};
        // O commit sai como o dono, com a mensagem que o git-sync monta pelo que mudou ("Add Projects/obra/").
        const gravarNoGit = async apenas => {
          try { let s; for (let i = 0; i < 5; i++) { if (i) await new Promise(ok => setTimeout(ok,pausaSync)); s = await sincronizar({raiz,apenas}); if (s.status !== 'ocupado') break; } return s.status; } catch { return 'falhou'; }
        };
        // Primeira fala do agente novo: `apresentacao: true` no lugar do texto. A marca sai ANTES de rodar (duas abas, uma fala) e o
        // pedido que o agente recebe é do servidor, não do navegador; ele não vira mensagem do dono. Devolve como desfazer, ou null.
        const comecarApresentacao = async (d, motor, quem) => {
          if (d.apresentacao !== true) return null;
          if (!motor) throw erro(400,'A apresentação é de um agente.');
          // A conversa precisa ter um id válido e ainda não existir (sem mensagens) antes de a marca ser reivindicada.
          if (typeof d.conversa !== 'string' || !/^[0-9a-f-]{36}$/i.test(d.conversa)) throw erro(400,'Conversa inválida.');
          let existente = null;
          try { existente = await conversas.daPessoa?.(d.conversa.toLowerCase(),quem); } catch { /* banco fora: não há como conferir */ }
          if (existente) throw erro(409,'Essa conversa já começou.');
          if (!reivindicarApresentacao(raiz,motor.agente,agora())) throw erro(409,'Esse agente já se apresentou.');
          try { d.texto = pedidoDeApresentacao(raiz,quem,motor.agente); } catch (e) { devolverApresentacao(raiz,motor.agente); throw e; }
          await gravarNoGit([relativo.agentes]);
          // A marca só sai quando a fala foi gravada (`concluir`); se falhar, `desfazer` reabre na hora.
          return Object.assign(() => devolverApresentacao(raiz,motor.agente),{concluir:() => { try { concluirApresentacao(raiz,motor.agente); } catch { /* a marca fica; vale de novo em 10 min */ } }});
        };
        // Só as rotas do painel conhecem os blocos de opções e de rotina: a instrução vai junto da mensagem daquela vez, a todo
        // agente, a Revy também (agentes iguais). O bloco de rotina só propõe (proporRotinaDaFala): quem cria é o Criar do dono.
        const paraOAgente = (texto) => typeof texto === 'string' && texto.trim() ? comFormatoDoPainel(texto) : texto; // vazio segue vazio: a validação do 400 vê o que o dono mandou
        // A proposta de rotina escrita na fala: do agente da conversa, ou da Revy (sem `agente`) só para o dono, como o propor_cron dela.
        const proporDaFala = async (quem,motor,fala) => { if (motor || ehDono()) await proporRotinaDaFala(raiz,quem,motor?.agente ?? REVY,fala,agora()); };
        const dono = () => { const e = estadoDoAgente(); if (!e.disponivel) throw erro(503, e.motivo); return e.dono; };
        // Quem está no painel (a pessoa da sessão; o login antigo cai no único dono) e se pode mexer nas contas da Composio: só dono.
        const eu = () => sessaoAtual.pessoa ?? estadoDoAgente().dono;
        // Opções do formulário de agente: contas e personagens. O modelo não é do agente, é da conversa.
        const opcoesAgente = async () => opcoesDoAgente({raiz,env:env ?? process.env,pessoa:eu(),claudeCode:terminalLigado()});
        const podeComposio = () => !sessaoAtual.pessoa || ehDono();
        // Os dois "Melhorar com IA": modelo padrão da conversa, cancela se a tela desistir, registra o custo e não guarda cache.
        const melhoriaComModelo = async (pedir, { esforco } = {}) => {
          const desistiu = new AbortController();
          resposta.on('close', () => { if (!resposta.writableEnded) desistiu.abort(); });
          const quem = dono(), padrao = padraoDaConversa(env ?? process.env);
          if (!padrao) throw await semGateway(quem);
          const aceita = esforco && MODELOS.find((m) => m.ref === padrao.modelo)?.esforcos.includes(esforco);
          const escolha = aceita ? { ...padrao, esforco } : padrao;
          const r = await noGateway(escolha, () => pedir(escolha, desistiu.signal));
          try { await gastos.registrar({pessoa:quem,conversa:null,modelo:r.modelo ?? escolha.modelo,custo:r.custo ?? 0}); } catch { /* sem banco: o custo fica de fora */ }
          resposta.setHeader('Cache-Control','no-store');
          return r;
        };
        if (['GET','HEAD'].includes(pedido.method)) {
          // O link da linha "Fonte:" da conversa: arquivo .md da pasta da Revy, nas regras do brain__ler (podeVer, sem travessia).
          if (caminho === '/api/empresa') {
            const alvo = new URL(pedido.url,'http://localhost').searchParams.get('caminho') ?? '';
            let texto;
            try { if (!/\.md$/i.test(alvo)) throw new Error('não é .md'); texto = lerDaEmpresa(raiz,dono(),alvo); } catch (falha) { if (falha.status) throw falha; throw erro(404,'Arquivo não encontrado.'); }
            resposta.setHeader('Content-Type','text/plain; charset=utf-8');
            resposta.setHeader('Content-Security-Policy',"default-src 'none'; sandbox");
            return terminar(200,texto);
          }
          // Catálogo de apps da tela Conexões: só o dono, como as contas. A chave da Composio não entra aqui.
          if (caminho === '/api/composio/apps') {
            if (!podeComposio()) return json(403,{erro:'Só o dono.'});
            return json(200,await lerApps({ raiz, agora, buscar: buscarApps, idioma: idioma() }));
          }
          if (caminho === '/api/skills/lista') { resposta.setHeader('Cache-Control','no-store'); return json(200,{skills:resumirSkills(raiz)}); }
          if (caminho === '/api/skills') {
            const skill = new URL(pedido.url,'http://localhost').searchParams.get('skill');
            const arquivos = listarSkill(raiz,skill);
            return json(200,{skill,titulo:tituloDaSkill(arquivos.find(a=>a.nome==='SKILL.md')?.conteudo,skill),arquivos,scripts:estadoDosScripts(raiz,skill),agente:estadoDoAgente(),...(contasClaudeLigado() && (!sessaoAtual.pessoa || ehDono()) && {contasClaude:lerContas(raiz)}),csrf});
          }
          if (caminho === '/api/fontes/retorno') {
            dono();
            const q = new URL(pedido.url,'http://localhost').searchParams;
            try { return ir(302,'/mapa?fonte=' + await fontes.retorno({code:q.get('code'),state:q.get('state')})); } catch { return ir(302,'/mapa?fonte_erro=1'); }
          }
          if (caminho.startsWith('/api/arquivos/')) {
            let nome; try { nome = decodeURIComponent(caminho.slice(14)); } catch { nome = ''; }
            const q = new URL(pedido.url,'http://localhost').searchParams;
            const a = localizarArquivo(raiz,dono(),nome);
            if (!a) return json(404,{erro:'Arquivo não encontrado.'});
            if (q.get('info') === '1') return json(200,{nome:a.nome,bytes:a.bytes,formato:a.formato});
            const aberto = q.get('ver') === '1' && INLINE.has(a.formato);
            resposta.setHeader('Content-Type',FORMATOS[a.formato]);
            resposta.setHeader('Content-Disposition',`${aberto ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(a.nome)}`);
            resposta.setHeader('Content-Security-Policy',aberto ? "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; frame-ancestors 'self'" : "default-src 'none'; sandbox");
            return terminar(200,await readFile(a.caminho));
          }
          // A tela Monitor (monitor.mjs): o que os agentes fizeram, o que falhou e o passo a passo de uma resposta.
          if (/^\/api\/monitor(\/|$)/.test(caminho)) {
            if (!ehDono()) throw erro(403,'Só o dono.');
            resposta.setHeader('Cache-Control','no-store');
            const r = await monitor({ caminho, q: new URL(pedido.url,'http://localhost').searchParams, raiz, abrirBanco: servidor.abrirBanco, eu: eu(), agora: agora(), estado: estadoDosPassos });
            return json(r.status,r.corpo);
          }
          if (caminho === '/api/rotinas' && rotinasLigado(raiz)) { if (!ehDono()) throw erro(403,'Só o dono.'); resposta.setHeader('Cache-Control','no-store'); const quando = agora(); const estado = estadoRotinas(raiz,{agora:quando,fila}); const eventos = await estadoEventos(raiz,{fila,agora:quando}); return json(200,{...estado,eventos,csrf}); }
          // A ficha da tarefa agendada: o pedido e os destinos não vão no /api/estado, só aqui, para o dono logado.
          if (caminho.startsWith('/api/rotinas/')) {
            dono();
            const cron = lerCrons(raiz).find(c => c.id === decodeURIComponent(caminho.slice(13)));
            if (!cron) throw erro(404,'Rotina não encontrada.');
            resposta.setHeader('Cache-Control','no-store');
            return json(200,{...detalheDaRotina(cron), canal: canalDaRotina(cron, lerPessoas(raiz))});
          }
          // Print do QA: ramo próprio, binário (o GET genérico abaixo responde JSON). Só o dono, módulo ligado.
          if (caminho === '/api/esteira/print') {
            if (!esteiraLigada()) return json(404,{erro:'Página não encontrada.'});
            if (!ehDono()) throw erro(403,'Só o dono.');
            const { tipo, dados } = rotasEsteira.print(new URL(pedido.url,'http://localhost').searchParams);
            resposta.setHeader('Content-Type',tipo);
            resposta.setHeader('Content-Security-Policy',"default-src 'none'; sandbox");
            resposta.setHeader('X-Content-Type-Options','nosniff');
            resposta.setHeader('Cache-Control','no-store');
            return terminar(200,dados);
          }
          // Tela do card (design.html): origem opaca. O sandbox sem allow-same-origin isola do painel com ou sem iframe, e o
          // default-src 'none' cobre o connect-src: o HTML não faz pedido nenhum. Troca a CSP do painel só nesta resposta.
          if (caminho === '/api/esteira/design') {
            if (!esteiraLigada()) return json(404,{erro:'Página não encontrada.'});
            if (!ehDono()) throw erro(403,'Só o dono.');
            const dados = await rotasEsteira.design(new URL(pedido.url,'http://localhost').searchParams);
            resposta.setHeader('Content-Type','text/html; charset=utf-8');
            resposta.setHeader('Content-Security-Policy',CSP_DA_TELA);
            resposta.setHeader('X-Content-Type-Options','nosniff');
            resposta.setHeader('Referrer-Policy','no-referrer');
            resposta.setHeader('Cross-Origin-Resource-Policy','same-origin');
            resposta.setHeader('Cache-Control','no-store');
            return terminar(200,dados);
          }
          // Esteira do Desenvolvedor: só o dono; com o módulo desligado a rota não existe.
          if (caminho.startsWith('/api/esteira/')) {
            if (!esteiraLigada()) return json(404,{erro:'Página não encontrada.'});
            if (!ehDono()) throw erro(403,'Só o dono.');
            const corpo = await rotasEsteira.ler(caminho,new URL(pedido.url,'http://localhost').searchParams,{dono:dono()});
            if (corpo === undefined) return json(404,{erro:'Página não encontrada.'});
            resposta.setHeader('Cache-Control','no-store');
            return json(200,{...corpo,csrf});
          }
          // Agente de Prospecção (Quadro de leads e Busca): só o dono; com o módulo desligado a rota não existe.
          if (caminho.startsWith('/api/prospeccao/')) {
            if (!prospeccaoLigada()) return json(404,{erro:'Página não encontrada.'});
            if (!ehDono()) throw erro(403,'Só o dono.');
            const corpo = await rotasProspeccao.ler(caminho,new URL(pedido.url,'http://localhost').searchParams);
            if (corpo === undefined) return json(404,{erro:'Página não encontrada.'});
            resposta.setHeader('Cache-Control','no-store');
            // O QR do pareamento é a única resposta que não é JSON.
            if (typeof corpo.svg === 'string') { resposta.setHeader('Content-Type','image/svg+xml'); return terminar(200,corpo.svg); }
            // O print de amostra da Prévia é PNG.
            if (Buffer.isBuffer(corpo.png)) { resposta.setHeader('Content-Type','image/png'); return terminar(200,corpo.png); }
            return json(200,{...corpo,csrf});
          }
          // Tela Equipe: os agentes do dono e as contas de cada um. Só o dono.
          if (caminho === '/api/agentes/opcoes') { if (!ehDono()) throw erro(403,'Só o dono.'); validador?.aquecer(); baixarMarcasDosModelos({raiz,env:env ?? process.env,buscar:buscarMarcas}).catch(() => {}); resposta.setHeader('Cache-Control','no-store'); return json(200,{...await opcoesAgente(),csrf}); }
          // As rotinas deste agente para a conversa dele: propostas pendentes e já criadas (só o dono).
          if (caminho === '/api/agentes/rotinas') { if (!ehDono()) throw erro(403,'Só o dono.'); resposta.setHeader('Cache-Control','no-store'); return json(200,await rotinasDoAgente(raiz,eu(),new URL(pedido.url,'http://localhost').searchParams.get('id') ?? '')); }
          // A etapa em curso de um criar, salvar ou apagar (o `pedido` que o navegador mandou no POST). Só o dono.
          if (caminho === '/api/agentes/andamento') { if (!ehDono()) throw erro(403,'Só o dono.'); resposta.setHeader('Cache-Control','no-store'); return json(200,{etapa:etapaDoPedido(new URL(pedido.url,'http://localhost').searchParams.get('pedido'))}); }
          if (caminho === '/api/agentes') { if (!ehDono()) throw erro(403,'Só o dono.'); resposta.setHeader('Cache-Control','no-store'); const idUm=new URL(pedido.url,'http://localhost').searchParams.get('id'); if (idUm !== null) validador?.aquecer(); const estado=estadoAgentes(raiz,eu(),idUm); estado.agentes=await comAutonomia({raiz,banco:autonomia,agentes:estado.agentes,frase:fraseDaTool,comLista:idUm!==null}); if(idUm===null) estado.agentes=await comUltimas(estado.agentes,()=>conversas.ultimasPorAgente?.(eu())); return json(200,{...estado,csrf}); }
          // Bot do Telegram do agente: o estado (sem o token) e o QR de https://t.me/<usuario>. Só o dono.
          // O da Revy (id=revy) é o bot principal: o estado traz também o que falta para ela responder.
          if (caminho === '/api/agentes/telegram' || caminho === '/api/agentes/telegram/qr' || caminho === '/api/agentes/telegram/parear/qr') {
            if (!ehDono()) throw erro(403,'Só o dono.');
            resposta.setHeader('Cache-Control','no-store');
            // O QR do link de pareamento: só da sessão que pediu, e só enquanto o código vale.
            if (caminho === '/api/agentes/telegram/parear/qr') {
              const link = linkDoPareamento({raiz,sessao:token,agora});
              if (!link) return json(404,{erro:'Sem pareamento agora.'});
              resposta.setHeader('Content-Type','image/svg+xml');
              return terminar(200,await QRCode.toString(link,{type:'svg'}));
            }
            const id = new URL(pedido.url,'http://localhost').searchParams.get('id');
            if (caminho === '/api/agentes/telegram') return json(200,{...await estadoTelegram({raiz,id,buscar:buscarTelegram,agora:agora()}),csrf});
            const bot = id === 'revy' ? await botDaRevy({raiz,buscar:buscarTelegram,agora:agora()}) : botDaTela(raiz,id);
            if (!bot) return json(404,{erro:'Esse agente não tem bot no Telegram.'});
            resposta.setHeader('Content-Type','image/svg+xml');
            return terminar(200,await QRCode.toString(bot.link,{type:'svg'}));
          }
          // WhatsApp pessoal: o estado e o QR de quem está na tela, só do próprio dono.
          if (caminho === '/api/whatsapp-pessoal') { if (!ehDono()) throw erro(403,'Só o dono.'); resposta.setHeader('Cache-Control','no-store'); return json(200,{...await whatsappPessoal.estado(eu()),csrf}); }
          // Tela Pessoas: papel, marca e exceções (config/pessoas.json) e o registro de uso do banco. Só o dono.
          if (caminho === '/api/pessoas') { dono(); resposta.setHeader('Cache-Control','no-store'); return json(200,{...estadoPessoas(raiz,agora(),env ?? process.env),csrf}); }
          if (caminho === '/api/pessoas/uso') {
            dono();
            const pessoa = pessoaValida(raiz,new URL(pedido.url,'http://localhost').searchParams.get('pessoa'));
            resposta.setHeader('Cache-Control','no-store');
            return json(200,{uso:await uso.listar({pessoa,limite:50})});
          }
          // O que um colaborador com "agir sem aprovação" confirmou sozinho: o dono só lê (decidir recusa o dono nesses pedidos).
          if (caminho === '/api/pessoas/pedidos') {
            dono();
            const pessoa = pessoaValida(raiz,new URL(pedido.url,'http://localhost').searchParams.get('pessoa'));
            resposta.setHeader('Cache-Control','no-store');
            if (lerPessoas(raiz)[pessoa]?.dono === true) return json(200,{pedidos:[]});
            let pedidos;
            try { pedidos = await confirmadosSemDono(aprovacoes,pessoa,agora()); } catch { throw erro(503,'O registro de pedidos não está disponível agora.'); }
            return json(200,{pedidos});
          }
          // Meu perfil: quem está na sessão (o login antigo cai no dono). A foto de qualquer pessoa vale para o avatar.
          if (caminho === '/api/perfil') {
            const eu = sessaoAtual.pessoa ?? estadoDoAgente().dono;
            if (!eu) throw erro(503,'Nenhum dono cadastrado em config/pessoas.json.');
            const registro = lerPessoas(raiz)[eu] ?? {};
            resposta.setHeader('Cache-Control','no-store');
            return json(200,{...lerPerfil(raiz,eu),...preferenciasDe(raiz,eu),idioma:idioma(),...(ehDono() && {fuso:fusoDe(raiz)}),papel:registro.dono === true ? 'dono' : 'colaborador',...perfilExtra(eu,registro),temSenha:Object.hasOwn(lerSenhas(raiz),eu),...(semSenhaDe(eu) && {semSenha:true}),...(ehDono() && googleDoPerfil(eu,pedido)),minSenha:MIN_SENHA,...(contasClaudeLigado() && ehDono() && {contasClaude:{padrao:lerContas(raiz).padrao,contas:await claudeCode.contas()}}),...(vozLigada() && ehDono() && {voz:{ajustes:lerVozDoCliente(raiz) ?? normalizarVoz(AJUSTES_PADRAO),opcoes:opcoesDaVoz()}}),csrf});
          }
          // "Sua semana": só as conversas de quem está na sessão, e só dos agentes que a pessoa ainda usa.
          if (caminho === '/api/perfil/semana') {
            const eu = sessaoAtual.pessoa ?? estadoDoAgente().dono;
            if (!eu) throw erro(503,'Nenhum dono cadastrado em config/pessoas.json.');
            let linhas;
            try { linhas = await conversas.semana(eu,agora() - 7 * 864e5); } catch { throw erro(503,'A semana não está disponível agora.'); }
            const registro = lerAgentes(raiz), meus = new Set(['revy',...agentesDaPessoa(lerPessoas(raiz)[eu],registro)]);
            resposta.setHeader('Cache-Control','no-store');
            return json(200,{agentes:linhas.filter(l => meus.has(l.agente) && registro[l.agente]).map(l => ({ id:l.agente, nome:registro[l.agente].nome, personagem:registro[l.agente].personagem, conversas:l.conversas, ultima:l.ultima }))});
          }
          // O que o agente sabe do dono (USER.md, MEMORY.md): só o dono lê.
          if (caminho === '/api/perfil/memoria') {
            if (!ehDono()) throw erro(403,'Só o dono vê o que guardo sobre ele.');
            // A Memória e a gaveta da conversa salvam o "Aprende com você" e as instruções do agente.
            validador?.aquecer();
            resposta.setHeader('Cache-Control','no-store');
            return json(200,listarMemoria(raiz,sessaoAtual.pessoa ?? estadoDoAgente().dono));
          }
          if (caminho === '/api/perfil/foto') {
            const f = fotoDe(raiz,new URL(pedido.url,'http://localhost').searchParams.get('pessoa') ?? '');
            if (!f) return json(404,{erro:'Sem foto.'});
            resposta.setHeader('Content-Type',f.tipo);
            resposta.setHeader('Content-Security-Policy',"default-src 'none'; sandbox");
            return terminar(200,await readFile(f.caminho));
          }
          // `nomes`: a tela mostra cada pessoa pelo nome, não pelo id (estadoProjetos guarda o formato de antes).
          if (caminho === '/api/projetos') {
            const e = await estadoProjetos(raiz,{memoria:memoriaProjetosLigada(raiz) && ehDono(),hoje:hojeEmSaoPaulo(agora())});
            return json(200,{...e,nomes:Object.fromEntries((e.pessoas ?? []).map(id=>[id,nomeOuId(id)])),...(contasClaudeLigado() && (!sessaoAtual.pessoa || ehDono()) && {contasClaude:lerContas(raiz)}),csrf});
          }
          if (caminho === '/api/projetos/colheita') return json(200,{...colheitaDe(raiz),csrf});
          if (caminho === '/api/projetos/acesso') { if (!ehDono()) throw erro(403,'Só o dono.'); resposta.setHeader('Cache-Control','no-store'); return json(200,{...estadoDoAcesso(raiz),csrf}); }
          if (caminho.startsWith('/api/projetos/')) {
            const [slug, sub, ...nomeParte] = caminho.slice(14).split('/');
            if (!sub) return json(200,{...projetoDe(raiz,slug),csrf});
            // Memória do projeto (peça 5): só com memoriaProjetosLigada, lida a cada pedido. Desligada, cai no 404 de arquivo de hoje.
            if (sub === 'memoria' && !nomeParte.length && memoriaProjetosLigada(raiz)) {
              if (!ehDono()) throw erro(403,'Só o dono.');
              resposta.setHeader('Cache-Control','no-store');
              return json(200,{...await memoriaDe(raiz,slug,hojeEmSaoPaulo(agora())),csrf});
            }
            if (sub === 'conversas' && !nomeParte.length) {
              projetoDe(raiz,slug);
              resposta.setHeader('Cache-Control','no-store');
              return json(200,{conversas:await conversas.doProjeto(dono(),slug)});
            }
            if (sub === 'rotinas') return json(200,{rotinas:rotinasDe(raiz,slug),csrf});
            if (sub === 'imagem' && !nomeParte.length) {
              const im = imagemDoProjeto(raiz,slug);
              if (!im) return json(404,{erro:'Imagem não encontrada.'});
              resposta.setHeader('Content-Type',im.tipo);
              resposta.setHeader('Cache-Control','private, no-cache');
              resposta.setHeader('Content-Security-Policy',"default-src 'none'; sandbox");
              return terminar(200,await readFile(im.caminho));
            }
            let nome; try { nome = decodeURIComponent(nomeParte.join('/')); } catch { nome = ''; }
            const a = sub === 'arquivo' && arquivoDeConhecimento(raiz,slug,nome);
            if (!a) return json(404,{erro:'Arquivo não encontrado.'});
            const aberto = new URL(pedido.url,'http://localhost').searchParams.get('ver') === '1' && INLINE.has(a.formato);
            resposta.setHeader('Content-Type',FORMATOS[a.formato] ?? 'application/octet-stream');
            resposta.setHeader('Content-Disposition',`${aberto ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(a.nome)}`);
            resposta.setHeader('Content-Security-Policy',aberto ? "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; frame-ancestors 'self'" : "default-src 'none'; sandbox");
            return terminar(200,await readFile(a.caminho));
          }
          // Passos do turno (ops/agente/passos.mjs): o navegador pergunta de tempos em tempos desde o byte `desde`.
          if (caminho === '/api/agente/passos') {
            const quem = dono();
            const q = new URL(pedido.url,'http://localhost').searchParams, conversa = q.get('conversa');
            if (!/^[0-9a-f-]{36}$/i.test(conversa ?? '')) return json(400,{erro:'Conversa inválida.'});
            if (!(await daPessoa(conversa.toLowerCase(), quem))) return json(404,{erro:'Conversa não encontrada.'});
            resposta.setHeader('Cache-Control','no-store');
            // `desde=turno`: o turno em andamento desde o começo (a conversa reaberta depois de um F5 redesenha o que já houve).
            // `agora`: a hora do servidor, a mesma dos `t` dos eventos. A primeira leitura sai junto com o envio: com ela a tela sabe
            // quanto o turno esperou até o `inicio` (o CLI do gateway subindo, o repo preparado) e o Trace mostra essa espera.
            if (q.get('desde') === 'turno') return json(200,{...lerTurnoAtual(estadoOpenClaw ?? estadoDoOpenClaw(),conversa),agora:agora()});
            return json(200,{...lerPassos(estadoOpenClaw ?? estadoDoOpenClaw(),conversa,Number(q.get('desde') ?? -1)),agora:agora()});
          }
          // Os turnos acabados da conversa, para o Trace de resposta gravada sem passos (rotina, etapa da esteira, Prospecção).
          // Sem o pensamento nem a saída das ferramentas, salvo a do passo que falhou, cortada no fim (fimDaSaida): é ela que
          // explica a falha no Trace. A saída já vem mascarada do motor (registrarPasso).
          if (caminho === '/api/agente/turnos') {
            const quem = dono();
            const conversa = new URL(pedido.url,'http://localhost').searchParams.get('conversa');
            if (!/^[0-9a-f-]{36}$/i.test(conversa ?? '')) return json(400,{erro:'Conversa inválida.'});
            if (!(await daPessoa(conversa.toLowerCase(), quem))) return json(404,{erro:'Conversa não encontrada.'});
            // Conversa do Telegram/WhatsApp: os passos ficam na sessão do gateway, que a resposta copiada guarda (ops/canal/historico.mjs).
            // Só vale a sessão cujo id de conversa, refeito aqui, é esta conversa da pessoa: não dá para ler a sessão de outra.
            const q = new URL(pedido.url,'http://localhost').searchParams, sessaoDoCanal = q.get('sessao');
            let arquivo = conversa;
            if (sessaoDoCanal !== null) {
              const trecho = Number(q.get('trecho') ?? 0), canal = q.get('canal');
              if (!/^[\w.:-]{1,120}$/.test(sessaoDoCanal) || !Number.isSafeInteger(trecho) || trecho < 0 || !['telegram','whatsapp'].includes(canal) || idDaConversa(quem, sessaoDoCanal, trecho, canal) !== conversa.toLowerCase()) return json(404,{erro:'Conversa não encontrada.'});
              arquivo = sessaoDoCanal;
            }
            resposta.setHeader('Cache-Control','no-store');
            // Só o passo tem saída de ferramenta: no `modelo` e no `resumo`, `saida` são os tokens de saída e ficam (tirá-los
            // de tudo fazia o Trace da etapa somar só a entrada fora do cache: "Tokens 32" num turno de 1,1 mi).
            const leve = (e) => {
              if (e.tipo === 'pensamento' || e.tipo === 'parcial') return null;
              if (e.tipo !== 'passo') return e;
              const { saida, ...resto } = e;
              return e.ok === false && typeof saida === 'string' && saida.trim() ? { ...resto, saida: fimDaSaida(saida) } : resto;
            };
            return json(200,{ turnos: lerTurnos(estadoOpenClaw ?? estadoDoOpenClaw(),arquivo).map((t) => ({ ...t, eventos: t.eventos.map(leve).filter(Boolean) })) });
          }
          // Pedidos de aprovação desta conversa (ops/aprovacao/aprovacao.mjs): o cartão pergunta o estado ao abrir e ao esperar.
          if (caminho === '/api/aprovacoes') {
            const quem = dono(), conversa = new URL(pedido.url,'http://localhost').searchParams.get('conversa');
            if (!/^[0-9a-f-]{36}$/i.test(conversa ?? '')) return json(400,{erro:'Conversa inválida.'});
            // Conversa do Telegram: o pedido guarda a sessão do OpenClaw, não o id desta conversa; vale a janela dela.
            let janela = null;
            try { janela = await conversas.janelaDoZap(quem,conversa.toLowerCase()); } catch { /* banco fora: trata como conversa do painel */ }
            if (janela) return json(200,{aprovacoes:daConversaDoZap(await todasDoAgente(aprovacoes,quem),quem,janela).map(publica)});
            // O pedido fica na entrada do agente da conversa (`pessoa--agente`; a Revy é a própria pessoa): vale o agente gravado, nunca o do navegador.
            let entrada = quem;
            try { const gravada = await conversas.daPessoa?.(conversa.toLowerCase(),quem); if (gravada?.agente) entrada = idDaEntrada(quem,gravada.agente); } catch { /* banco fora: trata como a Revy */ }
            return json(200,{aprovacoes:(await daSessao(aprovacoes,conversa,agora())).filter(r => r.agente === entrada).map(publica)});
          }
          // O sino: o que espera o "sim" do dono em qualquer conversa.
          // pessoaNome/aprovadorNome: o pedido de colaborador mostra as pessoas pelo nome, não pelo id.
          if (caminho === '/api/aprovacoes/pendentes') return json(200,{aprovacoes:(await pendentesDaPessoa(aprovacoes,dono(),agora())).map(publicaComReview).map(a=>a.aprovador?{...a,pessoaNome:nomeOuId(a.pessoa),aprovadorNome:nomeOuId(a.aprovador)}:a)});
          // Histórico da pessoa da sessão (ops/empresa/conversas.mjs), painel e Telegram. Banco fora vira 503 com a frase fixa.
          if (caminho === '/api/conversas') {
            // ?agente=<id>: só as conversas desse agente (a Revy inclui as antigas, sem agente). Só o dono fala com agentes.
            const busca = new URL(pedido.url,'http://localhost').searchParams, agente = busca.get('agente'), umaId = busca.get('id');
            // ?id=<conversa>: a conversa da pessoa com o agente dela (a página abre ?abrir= sem saber de quem é).
            if (umaId !== null) {
              const gravada = await conversas.daPessoa?.(umaId.toLowerCase(),dono());
              if (!gravada) return json(404,{erro:'Conversa não encontrada.'});
              // Conversa com tarefas: elas e os avisos já vêm prontos (o mesmo de /api/esteira/conversa, que a tela relê).
              const comChat = ehDono() && gravada.agente && esteiraLigada() && chatLigado(raiz, gravada.agente);
              const doChat = comChat ? traduzirResposta(idioma(), '/api/esteira/conversa', await rotasEsteira.ler('/api/esteira/conversa',new URLSearchParams({conversa:umaId}),{dono:dono()})) : null;
              return json(200,{conversa:{id:gravada.id ?? umaId.toLowerCase(),...(ehDono() && gravada.agente && {agente:gravada.agente}),...doChat}});
            }
            if (!agente) return json(200,{conversas:await conversas.listar(dono())});
            const quem = dono(); if (!ehDono()) throw erro(403,'Só o dono.');
            // Com o chat das tarefas, a conversa própria da tarefa nascida nele não é um item; `com`: a que a página tem aberta vem mesmo assim.
            return json(200,{conversas:await conversas.listar(quem,{agente,...(esteiraLigada() && chatLigado(raiz,agente) && {semTarefas:true,com:busca.get('com')})})});
          }
          // Turnos que o agente ainda está respondendo: quem volta à página redesenha a pergunta e a bolha.
          if (caminho === '/api/agente/andamento') {
            resposta.setHeader('Cache-Control','no-store');
            const vivos = [...agente.andamento(sessaoAtual.pessoa ?? undefined),...(ehDono() ? claudeCode.andamento(dono()).map(a => ({...a,claudeCode:true})) : [])];
            // Turno que o painel anterior deixou no meio e esta subida está retomando: segue em andamento para a página que voltou.
            let retomando = [];
            try { const ja = new Set(vivos.map(a => a.conversa)); retomando = retomada.andamento(dono()).filter(a => !ja.has(a.conversa)); } catch { /* sem dono: nada a retomar */ }
            return json(200,{andamento:[...vivos,...retomando],falhas:[...(agente.falhas?.(sessaoAtual.pessoa ?? undefined) ?? []),...(ehDono() ? claudeCode.falhas?.(dono()) ?? [] : [])]}); }
          if (caminho === '/api/claude-code/estado') {
            if (!terminalLigado()) return json(404,{erro:'Página não encontrada.'});
            if (!ehDono()) throw erro(403,'Só o dono usa o Claude.');
            resposta.setHeader('Cache-Control','no-store');
            // ?conversa=<id>: junta o navegador da conversa (o Chat pinta o seletor).
            const conversa = new URL(pedido.url,'http://localhost').searchParams.get('conversa');
            // Com as contas ligadas, junta a lista (login e uso de cada uma) e a padrão, para o seletor da Conversa.
            const base = {...(await claudeCode.estado()),...(contasClaudeLigado() && {contas:await claudeCode.contas(),padrao:lerContas(raiz).padrao})};
            if (!conversa) return json(200,base);
            if (!(await daPessoa(conversa.toLowerCase(), dono()))) return json(404,{erro:'Conversa não encontrada.'});
            return json(200,{...base,navegador:claudeCode.navegador(conversa),navegadores:await claudeCode.listarNavegadores()});
          }
          // A chave pública VAPID, para o navegador se inscrever no push.
          // Resultado de rotina, lembrete e alerta: o que o sino mostra além dos pedidos de aprovação.
          // Quanto resta das assinaturas (Claude e OpenCode Go), para o cartão de limite do trilho. ?atualizar=1 relê o OpenCode.
          // Configurações (o assistente e o aviso do sino): o que falta dos quatro obrigatórios. Só o dono; nada de segredo,
          // só se está ligado. `sessao` muda a cada login: o aviso dispensado no sino volta no próximo login se ainda faltar algo.
          // O GitHub são dois acessos à mesma conta: o `gh` do Desenvolvedor e a conta GitHub da Composio dos agentes
          // (configuracoes-modelo.mjs, partesDoGithub). Os dois saem juntos aqui e em /api/configuracoes/github (o app GitHub
          // de Conexões), para a pessoa ver o mesmo estado nos dois lugares. Nada de token: só se está ligado e o nome da conta.
          const composioLigada = () => {
            const ambiente = env ?? process.env;
            let integracoes = {};
            try { integracoes = lerIntegracoes(raiz); } catch { /* ilegível: a Composio conta como desligada */ }
            return Boolean(ambiente.COMPOSIO_MCP_URL && ambiente.COMPOSIO_MCP_TOKEN && integracoes.composio && integracoes.composio.ativa !== false);
          };
          const githubJunto = async () => {
            const dev = await loginGithub.estado().catch(() => ({gh:false,logado:false,conta:null}));
            let c = null;
            try { c = contasComposio.vistas(eu()).find(x => x.toolkit === 'github') ?? null; } catch { /* registro ilegível: conta como não ligado */ }
            return {...dev,agentes:{ligado:Boolean(c),conta:c?.conta || null}};
          };
          // A faixa "banco fora do ar" (aviso-banco.mjs). Fora do /saude, que o Docker e o instalador leem sem esperar o banco.
          if (caminho === '/api/banco') {
            resposta.setHeader('Cache-Control','no-store');
            const estado = await estadoDoBanco(servidor.abrirBanco);
            return json(200,{banco:estado,...(estado === 'fora' && ehDono() && (env ?? process.env).BRAIN_SUPERVISOR === 'docker' && {comando:'docker compose up -d'})});
          }
          if (caminho === '/api/configuracoes/github') {
            if (!ehDono()) throw erro(403,'Só o dono.');
            resposta.setHeader('Cache-Control','no-store');
            return json(200,{github:await githubJunto(),composio:{ligada:composioLigada()}});
          }
          if (caminho === '/api/configuracoes') {
            if (!ehDono()) throw erro(403,'Só o dono.');
            resposta.setHeader('Cache-Control','no-store');
            const ambiente = env ?? process.env, claudeLigado = Boolean(terminalLigado());
            const [cc, contas, github] = await Promise.all([
              claudeLigado ? claudeCode.estado({rapido:true}).catch(() => null) : null,
              claudeLigado && contasClaudeLigado() ? claudeCode.contas().catch(() => null) : null,
              githubJunto(),
            ]);
            const logado = cc?.estado === 'logado' || Boolean(contas?.some(c => c.estado === 'logado'));
            return json(200,{
              claude:{disponivel:claudeLigado,logado,dica:logado ? null : cc?.dica ?? null,contas:contas ? contas.map(c => ({nome:c.nome,estado:c.estado,...(c.nunca && {nunca:true}),uso:Number.isFinite(c.limites?.janelas?.cincoHoras?.uso) ? c.limites.janelas.cincoHoras.uso : null})) : null},
              deepseek:{via:provedorConectado('opencode-go',ambiente) ? 'opencode-go' : provedorConectado('deepseek',ambiente) ? 'deepseek' : null},
              composio:{ligada:composioLigada()},
              github,
              desktop:ambiente.BRAIN_SUPERVISOR === 'desktop',
              sessao:sha(`painel-config\0${token}`).slice(0,16),
              csrf,
            });
          }
          if (caminho === '/api/limites') { if (!ehDono()) throw erro(403,'Só o dono vê os limites.'); resposta.setHeader('Cache-Control','no-store'); return json(200,await limitesProvedores.ler({atualizar:new URL(pedido.url,'http://localhost').searchParams.get('atualizar') === '1',claudeLigado:Boolean(terminalLigado())})); }
          if (caminho === '/api/avisos') { if (!ehDono()) throw erro(403,'Só o dono vê os avisos.'); resposta.setHeader('Cache-Control','no-store'); return json(200,lerAvisos(raiz)); }
          // O que o dono tirou do sino (só esconde; decidir continua onde o item mora). Vale em todo aparelho.
          if (caminho === '/api/sino/dispensados') { if (!ehDono()) throw erro(403,'Só o dono.'); resposta.setHeader('Cache-Control','no-store'); let dispensados; try { dispensados = await sino.listar(eu()); } catch { throw erro(503,'O registro do sino não está disponível agora.'); } return json(200,{dispensados}); }
          if (caminho === '/api/push') { dono(); return json(200,{chave:push.chavePublica()}); }
          // Ajustes: os agentes com o "Me avisar" do dono que pede. De colaborador vai vazio.
          if (caminho === '/api/ajustes') { resposta.setHeader('Cache-Control','no-store'); return json(200,{...await dadosDosAjustes({raiz,dono:ehDono() ? dono() : null,preferenciasDeAviso,estado:estadoOpenClaw ?? estadoDoOpenClaw()}),versao:VERSAO.geral().slice(0,7),csrf}); }
          if (caminho === '/api/avisos/me-avisar') {
            const id = new URL(pedido.url,'http://localhost').searchParams.get('agente') || 'revy';
            if (!idValido(id) || !Object.hasOwn(lerAgentes(raiz), id)) throw erro(404,'Esse agente não existe mais.');
            resposta.setHeader('Cache-Control','no-store');
            return json(200,{agente:id,nivel:await preferenciasDeAviso.ler(dono(),id),niveis:NIVEIS_DE_AVISO});
          }
          // O app de desktop (Electron não recebe Web Push) busca aqui os avisos que saíram depois do último que mostrou.
          if (caminho === '/api/push/avisos') { const quem = dono(); resposta.setHeader('Cache-Control','no-store'); return json(200,await push.avisosDesde(quem,new URL(pedido.url,'http://localhost').searchParams.get('desde'),{agora:agora()})); }
          // `modelos`: o que o seletor da conversa oferece (só com chave do provedor), e o padrão.
          // `donoNome`: a tela diz "Agente de Ana", não o id do perfil.
          if (caminho === '/api/agente') { const cc = ehDono() && terminalLigado() ? await claudeCode.estado({rapido:true}) : null; return json(200,{tela:(q=>contextoDaTela(raiz,{de:q.get('de'),skill:q.get('skill'),pessoa:q.get('pessoa'),projeto:q.get('projeto')}))(new URL(pedido.url,'http://localhost').searchParams),agente:(e=>(a=>({...a,...(ehDono() && (a.aviso || a.avisoSoClaudeCode) && {avisoPasso:passoDoAviso(cc)})}))({...e,...(e.dono && {donoNome:nomeOuId(e.dono)}),...avisosDoTopo(cc)}))(estadoDoAgente()),exemplos:exemplosDaPessoa(raiz,{dono:Boolean(estadoDoAgente().dono),semente:Math.floor(Number(agora())/864e5)+(sessaoAtual.pessoa ?? '').length}),audio:audio.ligado(),guardarSkill:moduloLigado('guardarSkill',raiz),modelos:ehDono() ? opcoesDaConversa(env ?? process.env,PRECOS,{claudeCode:terminalLigado()}) : [],seletores:seletoresDoTopo(cc,ehDono()),claudeCode:cc && contasClaudeLigado() ? {...cc,contasLigadas:true} : cc,padrao:padraoDaConversa(env ?? process.env),preferencias:(eu=>eu?preferenciasDe(raiz,eu):{tecnico:false,escolhas:{}})(sessaoAtual.pessoa ?? estadoDoAgente().dono),...(vozLigada() && ehDono() && {voz:{...voz.estado(),...voz.limites()}}),csrf}); }
          // A colheita da semana (ops/empresa/colheita.mjs), a mesma lista que vai ao dono pelo Telegram.
          if (caminho === '/api/fila/colheita') {
            dono();
            const c = await colherTudo(raiz,{agora:agora(),sinais,pendentes:() => pendentes(raiz)});
            return json(200,{texto:formatar(c),itens:c.candidatos.length});
          }
          // Só o dono vê o canal do Telegram: o bot responde? quando saiu o último aviso?
          if (caminho === '/api/telegram') { if (!ehDono()) throw erro(403,'Só o dono vê o Telegram.'); return json(200,await telegram.estado()); }
          // Canal WhatsApp de um agente (`?agente=`, sem ele a Revy): com o WhatsApp dele fora do gateway o QR dá 404.
          // O estado e o andamento do ligar respondem também desligado: é por eles que a tela do agente liga o canal.
          // Agente de esteira ou de prospecção dá 404 (agenteDoZap): a tela esconde o painel.
          if (caminho === '/api/canal-whatsapp' || caminho === '/api/canal-whatsapp/andamento' || (whatsappLigado(raiz) && caminho === '/api/canal-whatsapp/qr')) {
            if (!ehDono()) throw erro(403,'Só o dono vê o canal WhatsApp.');
            resposta.setHeader('Cache-Control','no-store');
            const { agente, conta } = agenteDoZap(raiz, new URL(pedido.url,'http://localhost').searchParams.get('agente') ?? undefined);
            if (caminho === '/api/canal-whatsapp/andamento') return json(200,ligacaoWhatsapp.andamento(agente));
            const ligado = whatsappDoAgente(raiz, agente);
            if (caminho === '/api/canal-whatsapp') return json(200,{...(ligado ? await canalWhatsapp.estado({ conta }) : {estado:'desligado',...TEXTOS_ZAP.desligado}),numero:numeroDoDono(raiz),csrf});
            const png = ligado ? canalWhatsapp.qr(token, conta) : null;
            if (!png) return json(404,{erro:'Sem código agora.'});
            resposta.setHeader('Content-Type','image/png');
            return terminar(200,png);
          }
          // As skills propostas numa conversa do painel (módulo guardarSkill). Só as da pessoa dona da conversa: a sessão sozinha não basta
          // (o MCP não amarra sessao à conversa). A dona e o dono da instalação veem; outra pessoa leva 404. Estado que muda: fora de LEITURAS.
          if (caminho === '/api/fila/skills') {
            if (!moduloLigado('guardarSkill',raiz)) return json(404,{erro:'Página não encontrada.'});
            resposta.setHeader('Cache-Control','no-store');
            const conversa = new URL(pedido.url,'http://localhost').searchParams.get('conversa');
            if (!/^[0-9a-f-]{36}$/i.test(conversa ?? '')) throw erro(400,'Conversa inválida.');
            const quem = eu(), id = conversa.toLowerCase();
            // Dona gravada no banco; ainda não gravada, ou com o banco fora, só vale a própria pessoa (nunca a de outra).
            let dona = null;
            try { dona = await conversas.donaDe(id); } catch { /* banco fora */ }
            dona ??= quem;
            if (dona !== quem && !ehDono()) return json(404,{erro:'Conversa não encontrada.'});
            const lista = await filaDe(raiz).daConversa({sessao:id});
            return json(200,{skills:lista.filter(p => p.pessoa === dona).map(p => ({id:p.id,nome:p.nome,quando:p.quando,conteudo:p.conteudo,estado:p.estado,criado:Date.parse(p.criadaEm),podeAprovar:ehDono() && p.estado === 'pendente'}))});
          }
          if (caminho === '/api/fila') {
            if (!ehDono()) throw erro(403,'Só o dono vê a fila.');
            const donoAtual = estadoDoAgente().dono;
            const lista = (await pendentes(raiz)).map(p => {
              if (p.tipo !== 'edicao') return p;
              try { const atual = lerDaEmpresa(raiz,donoAtual,p.caminho); return {...p,atual,mudou:sha(atual) !== p.base}; }
              catch { return {...p,atual:null,mudou:true}; }
            });
            let agentes = {};
            try { agentes = lerAgentes(raiz); } catch { /* registro ilegível: o cartão mostra o id do agente */ }
            // O horário em palavras vai nos dois modos; `personalizado` diz à tela que o cron cru vai na dica.
            const comHorario = lista.map(p => { if (p.tipo !== 'cron') return p; if (p.gatilho) return {...p,evento:linhasDoEvento(p,agentes),executorTipo:executorDe(p).tipo}; const quandoTexto = descreverHorario(p.horario); return {...p,quandoTexto,...(p.agente && p.agente !== 'revy' && {agenteNome:agentes[p.agente]?.nome ?? p.agente}),...(quandoTexto === HORARIO_PERSONALIZADO && {personalizado:true})}; });
            if (!filaMultipessoa(raiz)) return json(200,{pendentes:comHorario});
            return json(200,{pendentes:comHorario,multipessoa:true});
          }
        }
        const rotas = ['/api/conversas/salvar','/api/conversas/ocultar','/api/conversas/renomear','/api/avisos/lidos','/api/sino/dispensar','/api/sino/desfazer','/api/push/inscrever','/api/push/presenca','/api/avisos/me-avisar','/api/skills/salvar',...(contasClaudeLigado() ? ['/api/skills/conta'] : []),'/api/agente/mensagem','/api/agente/no-meio','/api/agente/cancelar','/api/claude-code/mensagem','/api/claude-code/no-meio','/api/claude-code/na-frente','/api/claude-code/resumir','/api/claude-code/cancelar','/api/claude-code/navegador',...(terminalLigado() ? ['/api/limites/atualizar','/api/limites/menu'] : []),...(contasClaudeLigado() ? ['/api/claude-contas/limites','/api/claude-contas/adicionar','/api/claude-contas/codigo','/api/claude-contas/esperar','/api/claude-contas/renomear','/api/claude-contas/remover'] : []),'/api/agente/resumir','/api/agente/audio','/api/aprovacoes/decidir','/api/arquivos/enviar','/api/fila/aprovar','/api/fila/recusar','/api/canal-whatsapp/ligar','/api/canal-whatsapp/desconectar',...(whatsappLigado(raiz) ? ['/api/canal-whatsapp/conectar','/api/canal-whatsapp/esperar'] : []),'/api/composio/atualizar','/api/composio/ligar','/api/configuracoes/chave','/api/configuracoes/github/entrar','/api/configuracoes/github/esperar',...(pessoasLigado() ? ['/api/composio/adicionar','/api/composio/renomear','/api/composio/dona'] : []),'/api/fontes/buscar','/api/fontes/entrar','/api/fontes/token','/api/fontes/navegador','/api/fontes/ferramentas','/api/fontes/confirmar','/api/fontes/descartar','/api/fontes/remover',...(coletaFontesLigada(raiz) ? ['/api/fontes/coletar'] : []),'/api/projetos/acesso','/api/projetos/acesso/projeto','/api/projetos/criar','/api/projetos/importar','/api/projetos/salvar','/api/projetos/remover','/api/projetos/arquivo','/api/projetos/remover-arquivo','/api/projetos/imagem','/api/projetos/remover-imagem',...(memoriaProjetosLigada(raiz) ? ['/api/projetos/fato','/api/projetos/fato-acao'] : []),'/api/projetos/melhorar','/api/rotinas/liberar','/api/rotinas/remover',...(rotinasLigado(raiz) ? ['/api/rotinas/ligar','/api/rotinas/horario'] : []),'/api/skills/remover','/api/skills/revogar-script','/api/pessoas/salvar','/api/pessoas/adicionar','/api/pessoas/agentes','/api/agentes/melhorar','/api/agentes/criar','/api/agentes/salvar','/api/agentes/parte','/api/agentes/autonomia','/api/agentes/aprende','/api/agentes/cor','/api/agentes/apagar','/api/agentes/telegram/conectar','/api/agentes/telegram/desconectar','/api/agentes/telegram/parear','/api/agentes/telegram/parear/esperar','/api/pessoas/timesheet',...(telegramMultipessoaLigado(raiz) ? ['/api/pessoas/telegram'] : []),'/api/consumo/liberar','/api/ajustes/skill','/api/ajustes/silencio','/api/ajustes/limite','/api/perfil/salvar','/api/perfil/preferencias','/api/perfil/fuso','/api/perfil/foto','/api/perfil/remover-foto','/api/perfil/senha','/api/perfil/google','/api/perfil/google-desligar','/api/perfil/memoria/ensinar','/api/perfil/memoria/editar','/api/perfil/memoria/esquecer',...(esteiraLigada() ? ROTAS_POST_ESTEIRA : []),...(prospeccaoLigada() && ehRotaPostProspeccao(caminho) ? [caminho] : [])];
        // Voz: as cinco rotas só existem com o módulo ligado; desligado, caem no 404 de rota desconhecida.
        if (vozLigada()) rotas.push(...ROTAS_VOZ);
        if (vozLigada()) rotas.push(ROTA_VOZ_PERFIL);
        rotas.push(...ROTAS_POST_WHATSAPP_PESSOAL);
        if (!rotas.includes(caminho) || (caminho.startsWith('/api/claude-code/') && !terminalLigado())) return json(404,{erro:'Página não encontrada.'});
        if (pedido.method !== 'POST') return json(405,{erro:'Método não permitido.'});
        if (typeof pedido.headers['x-painel-csrf'] !== 'string' || !timingSafeEqual(digest(pedido.headers['x-painel-csrf']),digest(csrf))) return json(403,{erro:'Reabra a página para continuar.',codigo:'csrf'});
        if (!permitida(pedido)) return json(403,{erro:'Origem não permitida.'});
        if (pedido.headers['content-type']?.split(';')[0] !== 'application/json') return json(400,{erro:'Envie JSON.'});
        // O áudio vem em base64 dentro do JSON: só essa rota aceita corpo grande.
        const texto = await corpo(pedido, caminho === '/api/agente/audio' ? LIMITE_CORPO_AUDIO : caminho === '/api/arquivos/enviar' ? Math.ceil(MAX_ANEXO*4/3)+4096 : caminho === '/api/projetos/arquivo' ? LIMITE_ARQUIVO_PROJETO : caminho === '/api/projetos/imagem' ? LIMITE_IMAGEM_PROJETO : caminho === '/api/perfil/foto' ? LIMITE_FOTO : caminho === '/api/conversas/salvar' ? LIMITE_CONVERSA : 262144);
        let dados;
        try {dados=JSON.parse(texto);} catch {throw erro(400,'JSON inválido.');}
        if (!dados || typeof dados!=='object' || Array.isArray(dados)) throw erro(400,'Pedido inválido.');
        if (caminho.startsWith('/api/agente/voz/')) {
          // Voz é do dono. Cada chamada é da pessoa que a abriu (a voz confere); a conversa é conferida no iniciar.
          if (!ehDono()) throw erro(403,'Só o dono usa a voz.');
          const quem = dono();
          resposta.setHeader('Cache-Control','no-store');
          const acao = caminho.slice(16);
          if (acao === 'iniciar') {
            const conversa = typeof dados.conversa === 'string' ? dados.conversa.toLowerCase() : '';
            if (!/^[0-9a-f-]{36}$/.test(conversa)) return json(400,{erro:'Conversa inválida.'});
            if (!(await daPessoa(conversa, quem))) return json(404,{erro:'Conversa não encontrada.'});
            // A voz fala na sessão da Revy: numa conversa de agente ela cairia na entrada errada.
            let dela = null;
            try { dela = await conversas.daPessoa?.(conversa,quem); } catch { /* banco fora */ }
            if (dela?.agente) return json(409,{erro:'A voz ainda não fala com este agente.'});
            // O navegador pode desistir durante o sino do catálogo; aí o servidor para e não cria a sessão.
            const parar = new AbortController();
            resposta.on('close',() => { if (!resposta.writableEnded) parar.abort(); });
            // `inicio` é a hora do servidor: o navegador conta o tempo da chamada a partir dela.
            const r = await voz.iniciar({pessoa:quem,conversa,sinal:parar.signal});
            // Enquanto a chamada existir o deploy espera (até o teto do servidor), como espera por um turno em andamento.
            if (typeof voz.fim === 'function') Promise.resolve(durante(() => voz.fim({ pessoa: quem, chamada: r.chamada }))).catch(() => {});
            return json(200,{...r,inicio:agora()});
          }
          if (acao === 'contexto') return json(200,await voz.contexto({pessoa:quem,chamada:dados.chamada,camada:dados.camada}));
          if (acao === 'ferramenta') {
            // O navegador desistiu de esperar (interrompeu, desligou): só a espera da voz para, o agente segue.
            const parar = new AbortController();
            resposta.on('close',() => { if (!resposta.writableEnded) parar.abort(); });
            const r = await durante(() => voz.ferramenta({pessoa:quem,chamada:dados.chamada,id:dados.id,nome:dados.nome,args:dados.args,sinal:parar.signal}));
            return json(200,r);
          }
          if (acao === 'fala') {
            const r = await voz.fala({pessoa:quem,chamada:dados.chamada,entryId:dados.entryId,role:dados.role,texto:dados.texto});
            if (!r.repetida) {
              try { await conversas.registrar(quem,{id:r.conversa,projeto:null,modelo:null,esforco:null,mensagens:[{role:dados.role,texto:dados.texto.trim(),voz:true}]}); } catch (e) { if (!e?.status) console.error(`Painel: a fala da voz não foi gravada pelo servidor: ${e?.message ?? e}`); }
            }
            return json(200,{ok:true});
          }
          if (acao === 'encerrar') return json(200,await voz.encerrar({pessoa:quem,chamada:dados.chamada}));
        }
        // O token do navegador só vale com a config gerada de novo e o gateway de pé outra vez: faz os dois agora, como a
        // Composio. Falhou o reinício: `reiniciar: true`, e a tela diz que vale quando o agente reiniciar.
        const religarNavegador = () => naFila(raiz, async () => {
          try { await regenerar(); await reiniciar(['gateway'],{raiz}); return { reiniciar: false }; }
          catch { return { reiniciar: true }; }
        });
        if (caminho.startsWith('/api/fontes/')) {
          if (!podeComposio()) throw erro(403,'Só o dono.');
          const quem = dono();
          const acao = caminho.slice(12);
          if (acao === 'entrar') {
            const retorno = enderecoDeRetorno({ host: pedido.headers.host, dominio, doTunel: doTunel(pedido) });
            if (!retorno) throw erro(400, dominio ? `Abra o painel por ${dominio} ou por localhost.` : 'Abra o painel por localhost ou 127.0.0.1.');
            return json(200,await fontes.entrar(dados,retorno,idioma()));
          }
          if (acao === 'remover' && pessoasLigado() && dados.tipo === 'composio') {
            // Ligado, a conta é uma só, pelo id, e só entre as que esta pessoa vê.
            if (typeof dados.conta !== 'string') throw erro(400,'Diga qual conta remover.');
            const r = await fontes.remover(dados, contasComposio.vistas(eu()), quem);
            contasComposio.esquecer(r.conta);
            return json(200, r);
          }
          if (acao === 'remover') {
            // Desligado, remover é por app. Um pedido por conta não vira remoção do app inteiro.
            if (dados.conta !== undefined) throw erro(400,'Remover uma conta só vale com o módulo de pessoas ligado.');
            const r = await fontes.remover(dados, contasComposio.vistas(), quem);
            if (r.tipo === 'navegador') return json(200, { ...r, ...(await religarNavegador()) });
            if (dados.tipo === 'composio') contasComposio.estado.lista = salvarContas(raiz, contasComposio.estado.lista.filter(c => c.toolkit !== r.id));
            return json(200, r);
          }
          if (acao === 'navegador') { const r = await fontes.guardarNavegador(dados, quem); return json(200, { ...r, ...(await religarNavegador()) }); }
          // Coleta de fatos (peça 5): só com coletaFontesLigada; a conta lida é a escolhida em coleta-fontes.json, e só se é de dona empresa.
          if (acao === 'coletar') {
            if (typeof dados.id !== 'string' || !Object.hasOwn(FONTES_COLETA, dados.id)) throw erro(400,'Fonte desconhecida.');
            if (typeof dados.ligada !== 'boolean') throw erro(400,'Pedido inválido.');
            if (dados.ligada) {
              const lista = contasComposio.vistas(eu()), chave = lerChaves(raiz)[dados.id];
              if (!contaDaColeta(dados.id,chave,lista)) throw erro(400,'Falta escolher a conta da Empresa que a coleta lê.');
              if (!coletaDisponivel(dados.id,lista,chave)) throw erro(400,'Reconecte esta fonte primeiro.');
            }
            const { mexidos } = gravarChave(raiz,dados.id,dados.ligada,hojeEmSaoPaulo(agora()));
            return json(200,{ ligada: dados.ligada, ligadaEm: lerChaves(raiz)[dados.id].ligadaEm, commit: await gravarNoGit(mexidos) });
          }
          return json(200,await ({buscar:fontes.procurar,token:fontes.guardarToken,ferramentas:fontes.ferramentas,confirmar:fontes.confirmar,descartar:fontes.descartar,remover:fontes.remover})[acao](dados));
        }
        // "Melhorar com IA": sessão nova e descartável no modelo padrão da conversa; não grava conversa.
        // O texto volta para a pessoa aceitar ou descartar; nada é salvo aqui.
        if (caminho === '/api/projetos/melhorar') {
          const r = await melhoriaComModelo((escolha,sinal) => agente.melhorar({texto:dados.texto,escolha,sinal,pessoa:sessaoAtual.pessoa ?? undefined}));
          return json(200,{texto:r.texto});
        }
        // Quem vê cada projeto: gravada, a regra já vale na próxima chamada. O commit fala com o remoto e segue sem segurar a resposta;
        // o que ele não levar, o timer commita.
        if (caminho === '/api/projetos/acesso' || caminho === '/api/projetos/acesso/projeto') {
          if (!ehDono()) throw erro(403,'Só o dono.');
          const quando = agora(), { arquivo, ...r } = mudarAcesso(raiz,dados,{doProjeto:caminho.endsWith('/projeto')});
          if (arquivo) quemPerdeuProjeto(quando);
          if (arquivo) gravarNoGit([arquivo]).then(c => { if (c === 'falhou') console.error('Painel: o commit de quem vê os projetos falhou; o timer tenta de novo.'); });
          return json(200,r);
        }
        if (caminho.startsWith('/api/projetos/')) {
          if (['fato','fato-acao'].includes(caminho.slice(14)) && !ehDono()) throw erro(403,'Só o dono.');
          // A conta padrão do projeto é do Claude Code do dono: quem não é dono, ou o módulo desligado, não mexe nela.
          if (dados && typeof dados === 'object' && 'contaClaude' in dados && !(contasClaudeLigado() && (!sessaoAtual.pessoa || ehDono()))) delete dados.contaClaude;
          const quando = agora(), r = acaoProjeto(raiz,caminho.slice(14),dados,hojeEmSaoPaulo(quando));
          if (r.mexidos.includes(ARQUIVO_PROJETOS_AGENTES)) quemPerdeuProjeto(quando);
          const commit = await gravarNoGit(r.mexidos), { mexidos, ...resto } = r;
          return json(200,{...resto,commit});
        }
        if (caminho === '/api/rotinas/ligar' || caminho === '/api/rotinas/horario') {
          if (!ehDono()) throw erro(403,'Só o dono.');
          const quando = agora(), r = acaoRotina(raiz,caminho.slice(13),dados,{agora:quando});
          let rotina = r.rotina;
          const cron = caminho === '/api/rotinas/ligar' && rotina ? lerCrons(raiz).find((c) => c.id === rotina.id) : null;
          if (cron && ehDeEvento(cron)) {
            try {
              const atual = (await estadoEventos(raiz,{fila,agora:quando})).find((e) => e.id === rotina.id);
              if (atual) rotina = atual;
            } catch { /* sem a fila, devolve o evento básico; a próxima leitura da tela completa */ }
          }
          return json(200,{rotina,commit:await gravarNoGit(r.mexidos)});
        }
        // O botão "Liberar" do painel: tira o "sim" da ação arriscada depois de cinco execuções aprovadas.
        if (caminho === '/api/rotinas/liberar') {
          const por = dono(), pessoas = lerPessoas(raiz);
          try { liberarArriscada(raiz,String(dados.id ?? ''),String(dados.tool ?? ''),{por,ehDono:p => pessoas[p]?.dono === true}); }
          catch (falha) { throw erro(409, falha.message); }
          return json(200,{commit:await gravarNoGit([relativo.crons])});
        }
        // A config do agente acompanha na próxima rodada do timer (ops/operacao/timer.mjs, passo permissoes).
        if (caminho.startsWith('/api/perfil/')) {
          const eu = sessaoAtual.pessoa ?? estadoDoAgente().dono;
          if (!eu) throw erro(503,'Nenhum dono cadastrado em config/pessoas.json.');
          // O jeito da voz: só o dono, lista fechada; vale a partir da próxima chamada.
          if (caminho === ROTA_VOZ_PERFIL) {
            if (!ehDono()) throw erro(403,'Só o dono ajusta a voz.');
            const ajustes = validarVoz(dados);
            return json(200,{ajustes,commit:await gravarNoGit([gravarVozNoCliente(raiz,ajustes)])});
          }
          if (caminho.startsWith('/api/perfil/memoria/')) {
            if (!ehDono()) throw erro(403,'Só o dono mexe no que guardo sobre ele.');
            const acao = caminho.slice(20), feito = acao === 'ensinar' ? ensinarMemoria(raiz,dados,hojeEmSaoPaulo(agora())) : acao === 'editar' ? editarMemoria(raiz,dados,eu) : esquecerMemoria(raiz,dados,eu);
            return json(200,{commit:await gravarNoGit(feito.mexidos),...(feito.item && {item:feito.item})});
          }
          // O fuso é um só, da casa toda: rotina, lembrete e hora escrita. `soSeVazio`: a página preenchendo a instalação nova.
          if (caminho === '/api/perfil/fuso') {
            if (!ehDono()) throw erro(403,'Só o dono muda o fuso horário.');
            if (dados?.soSeVazio === true && !semFusoEscolhido(raiz)) return json(200,{fuso:fusoDe(raiz)});
            const commit = await gravarNoGit([gravarFuso(raiz,dados?.fuso)]);
            return json(200,{fuso:fusoDe(raiz),commit});
          }
          if (caminho === '/api/perfil/preferencias') {
            const salvas = salvarPreferencias(raiz,eu,dados);
            if (dados?.idioma !== undefined) resposta.setHeader('Set-Cookie',cookieDoIdioma(dados.idioma,publico()));
            return json(200,salvas);
          }
          if (caminho === '/api/perfil/salvar') return json(200,salvarNome(raiz,eu,dados.nome));
          if (caminho === '/api/perfil/foto') return json(200,definirFoto(raiz,eu,base64(dados.base64,MAX_FOTO)));
          if (caminho === '/api/perfil/remover-foto') return json(200,removerFoto(raiz,eu));
          // O Google é mais uma chave da porta: ligar e desligar pedem a senha, como trocar a senha. Quem não tem senha liga logo depois de
          // entrar, e para desligar cria uma: sem ela ninguém mais entraria.
          if (caminho === '/api/perfil/google' || caminho === '/api/perfil/google-desligar') {
            if (!ehDono()) throw erro(403,'Só o dono.');
            if (caminho === '/api/perfil/google-desligar') {
              if (!emailDoGoogle(raiz,eu)) throw erro(400,'O Google já está desligado.');
              if (!provar(sessaoAtual,token,eu,dados.senha)) throw erro(400,'A senha atual não confere.');
              tirarGoogle(raiz,eu); sessoes.derrubar(eu,token); await semAvisosDe(eu);
              return json(200,{google:null,...googleDoPerfil(eu,pedido),usuario:usuarioDaPessoa(raiz,eu)});
            }
            const origem = origemDoGoogle(pedido);
            if (!origem) throw erro(400, dominio ? `Abra o painel por ${dominio} ou por localhost.` : 'Abra o painel por localhost ou 127.0.0.1.');
            if (!google.config()) throw erro(400,'O login com Google não está ligado neste painel.');
            if (semSenhaDe(eu)) exigirRecente(sessaoAtual,eu);
            else if (!senhaConfere(eu,dados.senha)) throw erro(400,'A senha atual não confere.');
            const { cookie, ...ida } = comecarALigar({ google, origem, pessoa: eu, marca: marcaDaSenha(eu), publico: publico(), idioma: idioma(), app: pedidoDoApp({ porta: dados.app_porta, prova: dados.app_prova }) });
            if (cookie) resposta.setHeader('Set-Cookie', cookie);
            return json(200,ida);
          }
          // Trocar a senha pede a atual; a primeira de uma instalação sem senha não tem atual. No login antigo, depois da troca o usuário
          // passa a ser o da pessoa.
          if (semSenhaDe(eu)) { provar(sessaoAtual,token,eu,dados.nova); return json(200,{ok:true,usuario:usuarioDaPessoa(raiz,eu)}); }
          if (!senhaConfere(eu,String(dados.atual ?? ''))) throw erro(400,'A senha atual não confere.');
          try { definirSenha(raiz,eu,String(dados.nova ?? '')); } catch (e) { throw erro(400,e.message.replace(/^a senha/,'A senha nova')); }
          sessoes.renovar(token,eu);
          await semAvisosDe(eu);
          return json(200,{ok:true,usuario:usuarioDaPessoa(raiz,eu)});
        }
        // Liberar mais no Consumo: só o dono. "hoje" vale até a meia-noite; "teto" muda o teto do dia de vez.
        // Quem usa cada skill: só o dono (vale nos dois motores, ops/skills/quem-usa.mjs).
        if (caminho === '/api/ajustes/skill') { dono(); const arquivo = gravarQuemUsa(raiz,dados); return json(200,{ok:true,commit:await gravarNoGit([arquivo])}); }
        // Horário de silêncio dos avisos: o de quem pede (o push é do dono).
        if (caminho === '/api/ajustes/silencio') { const arquivo = gravarSilencio(raiz,dono(),dados); return json(200,{ok:true,commit:await gravarNoGit([arquivo])}); }
        // Limite de gasto por dia de um agente: só o dono.
        if (caminho === '/api/ajustes/limite') { dono(); gravarLimite(raiz,dados); return json(200,{limites:await limitesDosAgentes({raiz,agentes:agentesDoRegistro(raiz),estado:estadoOpenClaw ?? estadoDoOpenClaw()}),commit:await gravarNoGit([relativo.tetos])}); }
        if (caminho === '/api/consumo/liberar') {
          dono(); const pessoa = pessoaValida(raiz,dados.pessoa);
          let teto; try { teto = liberarMais(raiz,pessoa,{modo:dados.modo,usd:Number(dados.usd)},agora()); } catch (e) { throw erro(400,'Valor inválido: use um número entre 0,01 e 1000.'); }
          return json(200,{teto,commit:await gravarNoGit([relativo.tetos])});
        }
        if (caminho === '/api/pessoas/adicionar') { dono(); const r = adicionarPessoa(raiz,dados,agora()); return json(200,{...r,commit:await gravarNoGit(r.mexidos)}); }
        // Id do Telegram de uma pessoa (peça 4): só com telegramMultipessoa, lido a cada pedido; só o dono; o id não volta para a tela.
        if (caminho === '/api/pessoas/telegram') { dono(); if (!ehDono()) throw erro(403,'Só o dono.'); const r = await definirTelegramPelaTela(raiz,dados,{regenerar,agora:agora()}); return json(200,{...r,commit:await gravarNoGit(r.mexidos)}); }
        if (caminho === '/api/pessoas/timesheet') {
          dono();
          const r = await definirTimesheet({raiz,pessoa:dados.pessoa,usuario:dados.usuario,id:dados.id,tokenId:dados.tokenId,token:dados.token,timesheetAcoes:dados.timesheetAcoes,regenerar,env:env ?? process.env,reiniciar:() => reiniciar(['gateway'],{raiz})});
          return json(200,{pessoa:r.pessoa,...(r.aviso && {aviso:r.aviso}),commit:await gravarNoGit([relativo.pessoas])});
        }
        if (caminho === '/api/pessoas/salvar') { dono(); const era = lerPessoas(raiz)[dados.pessoa]?.dono === true, r = salvarPessoa(raiz,dados,agora()); if (era && lerPessoas(raiz)[dados.pessoa]?.dono !== true) await semAvisosDe(dados.pessoa); return json(200,{...r,commit:await gravarNoGit([relativo.pessoas])}); }
        if (caminho === '/api/pessoas/agentes') {
          if (!ehDono()) throw erro(403,'Só o dono.'); dono();
          const { mexidos, ...r } = await salvarAgentesDaPessoa({ raiz, pessoa: dados.pessoa, agentes: dados.agentes, regenerar, agora: agora() });
          return json(200,{ ...r, commit: await gravarNoGit(mexidos) });
        }
        if (caminho.startsWith('/api/esteira/')) {
          if (!ehDono()) throw erro(403,'Só o dono.'); dono();
          const r = await rotasEsteira.escrever(caminho,dados,{dono:dono(),pedinte:{host:pedido.headers.host,local:!deFora(pedido),vale:() => { const s = sessoes.get(token); return s?.validade > agora() && donoDaSessao(s); }}});
          // O dono escreveu ao card pelo painel: as respostas dele ficam no painel, não vão mais ao Telegram.
          if (r === undefined) return json(404,{erro:'Página não encontrada.'});
          const tocado = caminho === '/api/esteira/confirmacao' ? (r.sim ? r.numero : null) : caminho.startsWith('/api/esteira/app/') ? null : dados?.numero;
          if (Number.isSafeInteger(tocado)) { try { desligarCard(raiz, tocado); } catch { /* sem a marca, nada muda */ } }
          return json(200,r);
        }
        if (caminho.startsWith('/api/prospeccao/')) {
          if (!ehDono()) throw erro(403,'Só o dono.');
          return json(200,await rotasProspeccao.escrever(caminho,dados,{dono:dono()}));
        }
        // Bot do Telegram do agente: o token vai só para o .env e não volta na resposta; o commit leva só config/agentes.json.
        if (caminho === '/api/agentes/telegram/conectar' || caminho === '/api/agentes/telegram/desconectar') {
          if (!ehDono()) throw erro(403,'Só o dono.'); dono();
          const gateway = { raiz, id: dados.id, regenerar, reiniciar: () => reiniciar(['gateway'],{raiz}), env: env ?? process.env, aoMudar: aoMudarTelegram };
          const { mexidos, ...r } = caminho.endsWith('/conectar') ? await conectarTelegram({ ...gateway, token: dados.token, buscar: buscarTelegram }) : await desconectarTelegram(gateway);
          // A Revy só mexe no .env (fora do git): sem arquivo para commitar, nada de git-sync (lista vazia pegaria tudo).
          return json(200,{ ...r, ...(mexidos.length && { commit: await gravarNoGit(mexidos) }) });
        }
        // Pareamento da conta do dono pelo bot de um agente (a Revy ou outro qualquer): o código é da sessão que pediu (uma espera
        // longa, a tela chama de novo).
        if (caminho === '/api/agentes/telegram/parear' || caminho === '/api/agentes/telegram/parear/esperar') {
          if (!ehDono()) throw erro(403,'Só o dono.'); dono();
          resposta.setHeader('Cache-Control','no-store');
          if (typeof dados.id !== 'string' || !dados.id) throw erro(400,'Agente inválido.');
          if (caminho.endsWith('/parear')) return json(200,await iniciarPareamento({raiz,sessao:token,buscar:buscarTelegram,agora,agente:dados.id}));
          const parar = new AbortController();
          resposta.once('close',() => parar.abort());
          const { mexidos, ...r } = await esperarPareamento({ raiz, sessao: token, agente: dados.id, buscar: buscarTelegram, agora, sinal: parar.signal, esperaMs: esperaPareamentoMs, regenerar, reiniciar: () => reiniciar(['gateway'],{raiz}), env: env ?? process.env, aoMudar: aoMudarTelegram });
          return json(200,{ ...r, ...(mexidos?.length && { commit: await gravarNoGit(mexidos) }) });
        }
        // Cor da conversa (gaveta de ajustes do chat): só a tela usa, então grava e commita sem passar pelo gateway.
        if (caminho === '/api/agentes/cor') {
          if (!ehDono()) throw erro(403,'Só o dono.');
          const r = definirCor(raiz, dados.id, dados.cor ?? null);
          return json(200,{ id: r.id, cor: r.agente.cor ?? null, commit: await gravarNoGit([r.arquivo]) });
        }
        // "Age sozinho" (ligar exige a senha de quem pede, com o mesmo limite de tentativas do login) e o desfazer do "Sempre deixar". Mora no banco, fora do git, e vale na próxima ação: os
        // motores perguntam a cada chamada. Um agente por pedido.
        if (caminho === '/api/agentes/autonomia') {
          if (!ehDono()) throw erro(403,'Só o dono.');
          const quem = { raiz, banco: autonomia, por: eu(), id: dados.id };
          const conferirSenha = () => provar(sessaoAtual,token,eu(),dados.senha);
          return json(200,{ ...(dados.tirar !== undefined ? await tirarSempre({...quem,nome:dados.tirar}) : await mudarAutonomia({...quem,autonomia:dados.autonomia,conferirSenha})), commit: false });
        }
        // "Melhorar com IA" do "Quem ele é": devolve a sugestão e não grava nada.
        if (caminho === '/api/agentes/melhorar') {
          if (!ehDono()) throw erro(403,'Só o dono.');
          // A pessoa espera na tela: esforço baixo quando o modelo aceita.
          const r = await melhoriaComModelo((escolha,sinal) => agente.melhorarAgente({nome:dados.nome,faz:dados.faz,instrucoes:dados.instrucoes,ajuste:dados.ajuste,anterior:dados.anterior,escolha,sinal,pessoa:sessaoAtual.pessoa ?? undefined}), {esforco:'low'});
          return json(200,{faz:r.faz,instrucoes:r.instrucoes});
        }
        if (caminho === '/api/agentes/criar' || caminho === '/api/agentes/salvar' || caminho === '/api/agentes/parte' || caminho === '/api/agentes/aprende' || caminho === '/api/agentes/apagar') {
          if (!ehDono()) throw erro(403,'Só o dono.'); dono();
          const { mexidos, ...r } = await aplicarAgente({ raiz, acao: caminho.slice(13), id: dados.id, dados: dados.dados, regenerar, reiniciar: () => reiniciar(['gateway'],{raiz}), agora: agora(), env: env ?? process.env, pessoa: eu(), trabalho: trabalhoDoAgente, usados: () => conversas.agentes?.(), pedido: dados.pedido, gravar: gravarNoGit });
          // O que ele fazia sozinho sai junto. Banco fora: as linhas que ficarem não valem para outro agente (autonomia-banco.mjs, `nascido`).
          if (caminho === '/api/agentes/apagar') await autonomia.apagar(dados.id,eu()).catch(e => console.error(`Painel: a autonomia do agente apagado não saiu do banco: ${e?.message ?? e}`));
          const proposta = caminho === '/api/agentes/criar' && dados.modelo ? await proporRotinaDoModelo({ raiz, pessoa: eu(), agente: r.id, modelo: dados.modelo, agora: agora() }) : null;
          // A IA escolhida no Novo agente é a da conversa dele, para esta pessoa: a mesma preferência que o seletor do chat grava.
          if (caminho === '/api/agentes/criar' && dados.escolha) { try { salvarPreferencias(raiz,eu(),{escolha:{...dados.escolha,agente:r.id}}); } catch (e) { console.warn(`agente ${r.id}: a escolha da IA não foi guardada: ${e.message}`); } }
          return json(200,proposta ? { ...r, proposta } : r);
        }
        if (caminho === '/api/conversas/salvar') { const quem = dono(); if (dados.agente && !ehDono()) throw erro(403,'Só o dono.');
          // A conversa não passa para um projeto que o agente dela não vê; a que já era dele segue guardada.
          if (dados.agente && typeof dados.projeto === 'string' && !agenteVe(raiz,dados.agente,dados.projeto) && (await gravadaDe(dados.id,quem))?.projeto !== dados.projeto) throw erro(400,'Projeto inválido.');
          return json(200,await conversas.salvar(quem,dados)); }
        if (caminho === '/api/avisos/lidos') { if (!ehDono()) throw erro(403,'Só o dono vê os avisos.'); marcarLidos(raiz); return json(200,{ok:true}); }
        if (caminho === '/api/sino/dispensar' || caminho === '/api/sino/desfazer') {
          if (!ehDono()) throw erro(403,'Só o dono.');
          const lista = caminho === '/api/sino/dispensar' ? lerItensDoSino(dados.itens) : lerChavesDoSino(dados.chaves);
          if (!lista) throw erro(400,'Itens inválidos.');
          try { await (caminho === '/api/sino/dispensar' ? sino.dispensar(eu(),lista) : sino.desfazer(eu(),lista)); } catch { throw erro(503,'O registro do sino não está disponível agora.'); }
          return json(200,{ok:true});
        }
        if (caminho === '/api/push/inscrever') return json(200,await push.inscrever(dono(),dados));
        if (caminho === '/api/push/presenca') { await push.marcarPresenca(dono(),dados.endpoint,agora(),{vendo:typeof dados.vendo === 'string' ? dados.vendo : null,fora:dados.fora === true}); return json(200,{ok:true}); }
        // "Me avisar" de um agente, da gaveta de ajustes: só da própria pessoa, em todos os aparelhos dela.
        if (caminho === '/api/avisos/me-avisar') {
          const id = dados.agente === undefined || dados.agente === null ? 'revy' : dados.agente;
          if (!idValido(id) || !Object.hasOwn(lerAgentes(raiz), id)) throw erro(404,'Esse agente não existe mais.');
          return json(200,await preferenciasDeAviso.gravar(dono(),id,dados.nivel));
        }
        if (caminho === '/api/conversas/ocultar') return json(200,await conversas.ocultar(dono(),dados.ids));
        // Renomear, para a conversa de qualquer agente: só o dono. A conversa de card fica com o título do card (o do Quadro,
        // da PR e dos avisos): renomear só a conversa deixaria dois nomes para a mesma coisa.
        if (caminho === '/api/conversas/renomear') {
          if (!ehDono()) throw erro(403,'Só o dono.');
          if (esteiraLigada() && await rotasEsteira.ehDeCard(dados.id)) throw erro(409,'A conversa de um card leva o título do card.');
          return json(200,await conversas.renomear(dono(),dados.id,dados.titulo));
        }
        if (caminho === '/api/composio/atualizar') {
          if (!pessoasLigado()) return json(200,{contas:await atualizarContas(dados.toolkit)});
          if (!podeComposio()) throw erro(403,'Só o dono.');
          return json(200,{contas:visiveisPara(await atualizarContas(dados.toolkit),eu())});
        }
        if (caminho === '/api/composio/ligar') {
          if (!podeComposio()) throw erro(403,'Só o dono.');
          const { mexidos, erroAoReiniciar } = await ligarComposio({raiz,env:env ?? process.env,url:dados.url,chave:dados.chave,buscar:buscarMcp,regenerar,reiniciar:() => reiniciar(['gateway'],{raiz})});
          return json(200,{ok:true,...(erroAoReiniciar && {aviso:'Ligado, mas o assistente não reiniciou sozinho. Tente de novo em instantes.'}),commit:await gravarNoGit(mexidos)});
        }
        // GitHub do Desenvolvedor pelo código de aparelho (github-login.mjs): só o dono e só sem login; o token fica no gh.
        if (caminho === '/api/configuracoes/github/entrar' || caminho === '/api/configuracoes/github/esperar') {
          if (!ehDono()) throw erro(403,'Só o dono.');
          resposta.setHeader('Cache-Control','no-store');
          if (caminho.endsWith('/entrar')) return json(200,await loginGithub.entrar());
          const parar = new AbortController();
          resposta.once('close',() => parar.abort());
          return json(200,await loginGithub.esperar({sinal:parar.signal}));
        }
        // A chave do DeepSeek (direto ou OpenCode Go) pelo passo de Configurações. Só o dono; a chave não volta na resposta.
        if (caminho === '/api/configuracoes/chave') {
          if (!ehDono()) throw erro(403,'Só o dono.');
          const { mexidos, aviso, erroAoReiniciar } = await ligarChaveDeModelo({raiz,env:env ?? process.env,provedor:dados.provedor,chave:dados.chave,buscar:buscarProvedor,regenerar,reiniciar:() => reiniciar(['gateway'],{raiz})});
          return json(200,{ok:true,...(aviso && {aviso}),...(erroAoReiniciar && {aviso:'Chave ligada, mas o assistente não reiniciou sozinho. Tente de novo em instantes.'}),commit:await gravarNoGit(mexidos)});
        }
        if (['/api/composio/adicionar','/api/composio/renomear','/api/composio/dona'].includes(caminho)) {
          if (!podeComposio()) throw erro(403,'Só o dono.');
          if (caminho === '/api/composio/adicionar') return json(200,await contasComposio.adicionar(dados,eu()));
          if (caminho === '/api/composio/renomear') return json(200,await contasComposio.renomear(dados,eu()));
          return json(200,contasComposio.definirDona(dados,eu()));
        }
        if (caminho === '/api/skills/salvar') { if (sessaoAtual.pessoa && !ehDono()) throw erro(403,'Só o dono.'); return json(200,salvarSkill(raiz,dados)); }
        // Conta padrão da skill: só o dono; troca, acrescenta ou tira só a linha do frontmatter do SKILL.md.
        if (caminho === '/api/skills/conta') {
          if (sessaoAtual.pessoa && !ehDono()) throw erro(403,'Só o dono.');
          if (dados.conta !== null && !lerContas(raiz).contas.some(c => c.nome === dados.conta)) throw erro(400,'Conta do Claude desconhecida.');
          const arquivo = caminhoDaSkill(raiz,dados.skill);
          if (!existsSync(arquivo)) throw erro(404,'Skill não encontrada.');
          gravarAtomico(arquivo,trocarContaDaSkill(await readFile(arquivo,'utf8'),dados.conta));
          return json(200,{contaClaude:dados.conta,commit:await gravarNoGit([relative(realpathSync(raiz),arquivo).split(sep).join('/')])});
        }
        // Apagar skill ou rotina: só o dono, pela confirmação da ficha. Grava direto e o git acompanha.
        if (caminho === '/api/skills/remover') { dono(); const r = removerSkill(raiz,dados.skill); if (lerQuemUsa(raiz)[dados.skill]) r.mexidos.push(definirQuemUsa(raiz,dados.skill,null)); return json(200,{...r,commit:await gravarNoGit(r.mexidos)}); }
        // Revogar script de nível 3: só o dono. Volta a rodar só com nova proposta aprovada.
        if (caminho === '/api/skills/revogar-script') {
          const por = sessaoAtual.pessoa ?? dono(), pessoas = lerPessoas(raiz);
          let rel;
          try { rel = revogarScript(raiz,String(dados.skill ?? ''),String(dados.acao ?? ''),{por,ehDono:p => pessoas[p]?.dono === true,agora:agora()}); }
          catch (falha) { throw erro(409, falha.message); }
          return json(200,{scripts:estadoDosScripts(raiz,dados.skill),commit:await gravarNoGit([rel])});
        }
        if (caminho === '/api/rotinas/remover') {
          dono();
          if (typeof dados.id !== 'string' || !lerCrons(raiz).some(c => c.id === dados.id)) throw erro(404,'Rotina não encontrada.');
          removerCron(raiz,dados.id);
          return json(200,{id:dados.id,commit:await gravarNoGit([relativo.crons])});
        }
        // Devolve só o texto: quem envia ao agente é a pessoa, depois de conferir a transcrição.
        if (caminho === '/api/agente/audio') { resposta.setHeader('Cache-Control','no-store'); return json(200,{texto:await audio.transcrever({base64:dados.audio,tipo:dados.tipo})}); }
        if (caminho === '/api/arquivos/enviar') { resposta.setHeader('Cache-Control','no-store'); return json(200,salvarAnexo(raiz,dono(),dados)); }
        // Aceitar ou Recusar no cartão: só o dono do painel, e só pedido feito no perfil dele.
        if (caminho === '/api/aprovacoes/decidir') {
          // "Sempre deixar": só o dono, só no Aceitar, e só no pedido que o servidor gravou como liberável (ops/aprovacao/autonomia.mjs).
          if (dados.sempre === true) {
            if (!ehDono()) throw erro(403,'Só o dono muda o que o agente faz sozinho.');
            if (dados.decisao !== 'aceitar' || (await lerAprovacao(aprovacoes,dados.id))?.sempre !== true) throw erro(400,'Esta ação sempre pede o seu sim.');
          }
          const r = await decidir(aprovacoes,{id:dados.id,pessoa:dono(),decisao:dados.decisao,evento:dados.evento},agora());
          if (r.erro) return json(/^Quem aprova/.test(r.erro) ? 403 : 409,{erro:r.erro,...(r.aprovacao && {aprovacao:publica(r.aprovacao)})});
          if (r.aprovacao.estado === 'recusado') sinalizar({pessoa:dono(),tipo:'recusa_sim',conversa:r.aprovacao.sessao ?? null,detalhe:{titulo:r.aprovacao.titulo,onde:r.aprovacao.onde,tool:r.aprovacao.tool}});
          // O sim desta vez já vale; se a lista não gravar, o agente só volta a perguntar na próxima.
          let avisoSempre = false;
          if (dados.sempre === true) { try { await liberarSempre({raiz,banco:autonomia,por:eu(),pedido:r.aprovacao,acao:nomeDaAcao(r.aprovacao.tool),frase:fraseDaTool(r.aprovacao.tool)}); } catch (e) { console.error(`Painel: o "Sempre deixar" não foi guardado: ${e?.message ?? e}`); avisoSempre = true; } }
          // "Quer liberar?" de uma rotina: o Aceitar acrescenta a tool à lista aprovada dela.
          if (r.aprovacao.estado === 'aceito' && r.aprovacao.tipo === 'liberar') { liberarAcao(raiz,r.aprovacao.cron,r.aprovacao.tool); await gravarNoGit([relativo.crons]); }
          // Pedido do Telegram ou do WhatsApp: o agente retoma lá. Sem esperar, para não segurar a resposta do clique.
          // Pedido de colaborador (aprovador) ou de agente delegado (conversa): a conversa de quem pediu continua, ou ele recebe o aviso de recusa.
          if ((r.aprovacao.aprovador || r.aprovacao.conversa) && caminhoDaDecisao(r.aprovacao) !== 'claude-code') Promise.resolve().then(() => retomarColaborador(r.aprovacao,dados.decisao)).catch(() => console.error('Painel: a conversa de quem pediu não foi retomada.'));
          const canalDoPedido = r.aprovacao.aprovador ? 'nenhum' : caminhoDaDecisao(r.aprovacao);
          if (['telegram','whatsapp'].includes(canalDoPedido)) Promise.resolve().then(() => retomar(r.aprovacao,dados.decisao)).catch(() => console.error(`Painel: o agente não retomou a conversa do ${canalDoPedido === 'whatsapp' ? 'WhatsApp' : 'Telegram'}.`));
          return json(200,{aprovacao:publica(r.aprovacao),...(avisoSempre && {avisoSempre:true})});
        }
        // "Resumir e continuar em conversa nova": o resumo sai da sessão da conversa, no modelo dela.
        if (caminho === '/api/agente/resumir') {
          const desistiu = new AbortController();
          resposta.on('close', () => { if (!resposta.writableEnded) desistiu.abort(); });
          if (typeof dados.conversa === 'string' && !(await daPessoa(dados.conversa.toLowerCase(), dono()))) return json(404,{erro:'Conversa não encontrada.'});
          const quem = dono(), motor = await motorDaConversa(dados,quem);
          const { escolha, aviso } = await escolhaComTeto(escolhaPermitida(dados), quem);
          const r = await noGateway(escolha, () => agente.resumir({conversa:dados.conversa,escolha,sinal:desistiu.signal,pessoa:sessaoAtual.pessoa ?? undefined,...(motor && {entrada:motor.entrada})}));
          try { await gastos.registrar({pessoa:quem,conversa:dados.conversa.toLowerCase(),modelo:r.modelo ?? escolha.modelo,custo:r.custo ?? 0}); } catch { /* sem banco: o custo fica só na resposta */ }
          resposta.setHeader('Cache-Control','no-store');
          return json(200,{...r,escolha,...(aviso && {aviso})});
        }
        // Botão de parar: o único jeito de cortar um turno. Fechar a aba ou ir para outra tela não para o agente.
        if (caminho === '/api/agente/cancelar') {
          if (typeof dados.conversa === 'string' && !(await daPessoa(dados.conversa.toLowerCase(), dono()))) return json(404,{erro:'Conversa não encontrada.'});
          // Turno que esta subida ainda retoma (esperando o gateway ou o envio de novo): o Parar vale para ele também.
          return json(200,{cancelado:agente.cancelar({conversa:dados.conversa,pessoa:sessaoAtual.pessoa ?? undefined}) || (typeof dados.conversa === 'string' && retomada.cancelar(dono(),dados.conversa))});
        }
        if (caminho === '/api/claude-code/cancelar') {
          if (!ehDono()) throw erro(403,'Só o dono usa o Claude.');
          if (typeof dados.conversa !== 'string' || !(await daPessoa(dados.conversa.toLowerCase(), dono()))) return json(404,{erro:'Conversa não encontrada.'});
          const c = claudeCode.cancelar({conversa:dados.conversa,pessoa:dono()});
          return json(200,c?.fechando ? {cancelado:false,fechando:true} : {cancelado:c || retomada.cancelar(dono(),dados.conversa)});
        }
        // Mensagem com o turno do Claude Code em curso: entra na próxima pausa entre passos (`agora`: corta o passo). Sem turno que
        // ouça, `entregue: false` e a tela a manda como o próximo turno. Na-frente: corta o passo para ele ler as que esperam.
        if (caminho === '/api/claude-code/no-meio' || caminho === '/api/claude-code/na-frente') {
          if (!ehDono()) throw erro(403,'Só o dono usa o Claude.');
          if (typeof dados.conversa !== 'string' || !(await daPessoa(dados.conversa.toLowerCase(), dono()))) return json(404,{erro:'Conversa não encontrada.'});
          if (esteiraLigada() && await rotasEsteira.ehDeCard(dados.conversa)) throw erro(409,DO_CARD);
          resposta.setHeader('Cache-Control','no-store');
          if (caminho === '/api/claude-code/na-frente') return json(200,claudeCode.naFrente({conversa:dados.conversa,pessoa:dono()}));
          const anexos = Array.isArray(dados.anexos) && dados.anexos.length ? dados.anexos : undefined;
          return json(200,claudeCode.mensagemNoMeio({conversa:dados.conversa,pessoa:dono(),texto:dados.texto,anexos,agora:dados.agora === true}));
        }
        if (caminho === '/api/claude-code/navegador') {
          if (!ehDono()) throw erro(403,'Só o dono usa o Claude.');
          if (typeof dados.conversa !== 'string' || !(await daPessoa(dados.conversa.toLowerCase(), dono()))) return json(404,{erro:'Conversa não encontrada.'});
          resposta.setHeader('Cache-Control','no-store');
          return json(200,await claudeCode.escolherNavegador({conversa:dados.conversa,id:dados.navegador}));
        }
        // Uso das janelas de 5 horas e 7 dias de uma conta: só dono e só com o módulo das contas ligado.
        // Cartão de limite: relê de verdade o uso de uma conta do Claude (a mesma leitura de Ajustes, um prompt mínimo
        // no haiku, uma por conta de cada vez) e devolve os limites já com ela. O navegador pede conta por conta.
        // Qual conta do Claude o item do trilho mostra (vale em todo aparelho); a escolha fica fora do git.
        if (caminho === '/api/limites/menu') {
          if (!ehDono()) throw erro(403,'Só o dono vê os limites.');
          if (typeof dados.conta !== 'string' || !lerContas(raiz).contas.some(c => c.nome === dados.conta)) throw erro(400,'Conta do Claude desconhecida.');
          resposta.setHeader('Cache-Control','no-store');
          gravarContaDoMenu(raiz,dados.conta);
          return json(200,await limitesProvedores.ler({claudeLigado:true}));
        }
        if (caminho === '/api/limites/atualizar') {
          if (!ehDono()) throw erro(403,'Só o dono vê os limites.');
          if (typeof dados.conta !== 'string' || !lerContas(raiz).contas.some(c => c.nome === dados.conta)) throw erro(400,'Conta do Claude desconhecida.');
          resposta.setHeader('Cache-Control','no-store');
          await claudeCode.atualizarLimites(dados.conta);
          return json(200,await limitesProvedores.ler({claudeLigado:true}));
        }
        if (caminho === '/api/claude-contas/limites') {
          if (!ehDono()) throw erro(403,'Só o dono usa o Claude.');
          if (typeof dados.conta !== 'string' || !lerContas(raiz).contas.some(c => c.nome === dados.conta)) throw erro(400,'Conta do Claude desconhecida.');
          resposta.setHeader('Cache-Control','no-store');
          return json(200,{janelas:await claudeCode.atualizarLimites(dados.conta)});
        }
        // Contas de Ajustes, Modelos. Adicionar serve também para "Entrar de novo": registra se for nova e abre o login, que
        // devolve o link; o código colado vai para o mesmo processo. Adicionar, renomear e remover viram commit do dono.
        // Esperar: no PC da pessoa o login termina sozinho, sem código; a tela pergunta de novo enquanto vier { fim: false }.
        if (/^\/api\/claude-contas\/(adicionar|codigo|esperar|renomear|remover)$/.test(caminho)) {
          if (!ehDono()) throw erro(403,'Só o dono usa o Claude.');
          resposta.setHeader('Cache-Control','no-store');
          const acao = caminho.slice(19), texto = v => (typeof v === 'string' ? v.trim() : '');
          const existe = nome => lerContas(raiz).contas.some(c => c.nome === nome);
          if (acao === 'adicionar') {
            const nome = texto(dados.nome);
            const commit = existe(nome) ? null : await gravarNoGit(adicionarConta(raiz, nome, { home: casaClaude }).mexidos);
            // A pasta e o link do histórico também para conta que já estava no registro (VPS nova, backup, login por SSH).
            prepararPasta(nome, casaClaude);
            return json(200,{...(await loginClaude.comecar(nome)),commit});
          }
          if (acao === 'codigo') {
            const nome = texto(dados.nome);
            if (!existe(nome)) throw erro(400,'Conta do Claude desconhecida.');
            const r = await loginClaude.codigo(nome, dados.codigo);
            const estado = await claudeCode.estado({ forcar: true, conta: nome });
            if (!r.ok && estado?.estado !== 'logado') throw erro(400,'O Claude recusou o código. Clique em Entrar de novo e use o código novo.');
            return json(200,{estado});
          }
          if (acao === 'esperar') {
            const nome = texto(dados.nome);
            if (!existe(nome)) throw erro(400,'Conta do Claude desconhecida.');
            const r = await loginClaude.esperarFim(nome, ESPERA_DO_LOGIN_MS);
            if (!r) return json(200,{fim:false});
            return json(200,{fim:true,estado:await claudeCode.estado({ forcar: true, conta: nome })});
          }
          const de = acao === 'renomear' ? texto(dados.de) : texto(dados.nome), para = acao === 'renomear' ? texto(dados.para) : null;
          // Com um turno ou a leitura do uso rodando na conta, mexer na pasta dela deixaria o claude gravando no lugar velho.
          // Um login aberto e esquecido não segura: ele é encerrado antes.
          if (claudeCode.emUso?.(de)) throw erro(409,`A conta ${de} está em uso agora. Espere terminar e tente de novo.`);
          const r = acao === 'renomear' ? renomearConta(raiz, de, para, { home: casaClaude }) : removerConta(raiz, de, { home: casaClaude });
          loginClaude.encerrar(de);
          // Skills e projetos que apontavam para ela seguem o nome novo (ou ficam sem conta), no mesmo commit; o uso e as
          // conversas também. Conversa que o banco não conseguiu trocar cai na padrão com aviso, na hora de rodar.
          // O registro já mudou: se a troca estourar no meio, o que já foi gravado vai mesmo assim para o commit e o erro diz o que faltou.
          const mexidos = [...r.mexidos];
          let falhou = null;
          try { trocarReferencias(raiz, de, para, mexidos); moverLimites(raiz, de, para); } catch (e) { falhou = e; }
          try { await conversas.trocarContaClaude?.(de, para); } catch (e) { console.error(`Painel: as conversas da conta ${de} não foram trocadas: ${e?.message ?? e}`); }
          const commit = await gravarNoGit(mexidos);
          if (falhou) {
            console.error(`Painel: a troca das referências da conta ${de} parou no meio: ${falhou?.message ?? falhou}`);
            throw erro(500,`A conta ${de} foi ${acao === 'renomear' ? `renomeada para ${para}` : 'removida'}, mas a troca nas skills e projetos parou no meio (${falhou?.message ?? falhou}). Confira os que ainda citam ${de}.`);
          }
          return json(200,{contas:await claudeCode.contas(),commit});
        }
        if (caminho === '/api/claude-code/mensagem' || caminho === '/api/claude-code/resumir') {
          if (!ehDono()) throw erro(403,'Só o dono usa o Claude.');
          if (typeof dados.conversa === 'string' && !(await daPessoa(dados.conversa.toLowerCase(), dono()))) return json(404,{erro:'Conversa não encontrada.'});
          // Conversa de card: só a esteira fala nela (o claude-code.mjs também recusa pela marca do ciclo).
          if (esteiraLigada() && await rotasEsteira.ehDeCard(dados.conversa)) throw erro(409,DO_CARD);
          const quem = dono(), pedidoEm = agora(), conversaDoTurno = typeof dados.conversa === 'string' ? dados.conversa.toLowerCase() : null;
          // Com `agente`: a entrada vem do registro; o modelo e o esforço são os da conversa, como na Revy.
          const motor = await motorDaConversa(dados,quem);
          // Claude Code com DeepSeek (OpenCode Go): só com a chave no ambiente; não usa conta, então não grava nem devolve conta.
          const modeloCC = dados.modelo === undefined || dados.modelo === null ? CLAUDE_CODE.ref : dados.modelo;
          if (!ehClaudeCode(modeloCC) || (ehClaudeCodeOpencode(modeloCC) && !temClaudeCodeDeepseek(env ?? process.env))) throw erro(400,'Modelo indisponível para o Claude.');
          const comConta = contasClaudeLigado() && versaoDoClaude(modeloCC) !== null;
          // Desligado, a conta é sempre a pessoal (o ~/.claude de hoje), venha o que vier do navegador. Ligado, a mesma regra
          // do navegador: a escolhida e, sem ela (aba aberta antes de ligar), a padrão do registro; conta que sumiu cai com aviso.
          const { conta, aviso: avisoConta } = contasClaudeLigado()
            ? contaEfetiva({ registro: lerContas(raiz), escolhida: typeof dados.conta === 'string' ? dados.conta : null })
            : { conta: 'pessoal', aviso: null };
          // "Resumir e continuar": o resumo sai da sessão da conversa no Claude Code (claude-code.mjs resumir), no modelo e na conta dela.
          if (caminho === '/api/claude-code/resumir') {
            const desistiu = new AbortController();
            resposta.on('close', () => { if (!resposta.writableEnded) desistiu.abort(); });
            const r = await claudeCode.resumir({conversa:dados.conversa,pessoa:quem,agente:motor?.agente,conta,modelo:modeloCC,sinal:desistiu.signal});
            resposta.setHeader('Cache-Control','no-store');
            return json(200,{...r,escolha:{modelo:modeloCC,esforco:dados.esforco ?? null,...(comConta && {conta,...(avisoConta && {avisoConta})})}});
          }
          if (typeof dados.conversa === 'string' && retomada.ocupada(quem,dados.conversa)) throw erro(503,RETOMANDO);
          // Continuar do aviso de interrompido: as do meio que o agente não leu vão numa nota antes do pedido; a bolha fica só com o pedido.
          const notaContinuar = dados.continuar === true && typeof dados.conversa === 'string' ? notaDoContinuar(turnosDoChat.lerContinuar(quem,dados.conversa.toLowerCase())) : null;
          // A tarefa a que o dono ligou a mensagem na tela (chat do Desenvolvedor): vai numa nota do painel, e o texto fica como ele escreveu.
          const sobre = (await tarefasDoChat?.ligada({pessoa:quem,agente:motor?.agente,numero:dados.tarefa})) ?? null;
          // O marcador de ocupado cobre a rota toda (envio, gravação e push): o deploy não reinicia o painel no meio.
          const soltarConversa = ocuparConversa(quem,dados.conversa,motor?.agente);
          const desfazerApresentacao = await comecarApresentacao(dados,motor,quem).catch(e => { soltarConversa(); throw e; });
          // O turno em curso fica em disco até a troca ir para o banco, com as mensagens do meio (retomar-chat.mjs).
          const turno = desfazerApresentacao || typeof dados.conversa !== 'string' ? null : turnosDoChat.abrir({ motor:'claude-code', dono:quem, conversa:dados.conversa.toLowerCase(), agente:motor?.agente ?? null, ...(sobre && {sobre}), texto:typeof dados.texto === 'string' ? dados.texto : '', ...(typeof dados.skill === 'string' && {skill:dados.skill,chamada:dados.chamada === true}), ...(Array.isArray(dados.anexos) && dados.anexos.length && {anexos:dados.anexos.filter(a => typeof a === 'string')}), ...(typeof dados.projeto === 'string' && {projeto:dados.projeto}), ...(typeof dados.resumo === 'string' && {resumo:dados.resumo}), modelo:modeloCC, esforco:typeof dados.esforco === 'string' ? dados.esforco : null, ...(conta && {conta}), ...(notaContinuar && {nota:notaContinuar}), podePropor:true, desde:agora(), comecou:agora() });
          const r = await durante(async () => {
            const anexos = Array.isArray(dados.anexos) && dados.anexos.length ? dados.anexos : undefined;
            // Skill, projeto e resumo: as mesmas notas do chat no gateway (contexto-da-conversa.mjs).
            const contexto = {...(dados.skill !== undefined && dados.skill !== null && {skill:dados.skill,chamada:dados.chamada === true}),...(dados.projeto !== undefined && dados.projeto !== null && {projeto:dados.projeto}),...(dados.resumo !== undefined && dados.resumo !== null && {resumo:dados.resumo})};
            const r = await claudeCode.enviar({texto:paraOAgente(dados.texto),conversa:dados.conversa,esforco:dados.esforco,pessoa:quem,conta,anexos,modelo:modeloCC,...contexto,...(motor && {agente:motor.agente}),ouvirNoMeio:!desfazerApresentacao,...(desfazerApresentacao && {canal:'sistema'}),...(notaContinuar && {nota:notaContinuar}),...(turno && {aoMeio:(meio) => turno.atualizar({meio}),aoProcesso:(processo) => turno.atualizar({processo})}),
              // A apresentação não é fala do dono: sem as ferramentas de tarefa.
              ...(!desfazerApresentacao && comTarefas({pessoa:quem,agente:motor?.agente,conversa:dados.conversa,escolha:{modelo:modeloCC,conta:comConta ? conta : null,esforco:dados.esforco ?? null},desde:pedidoEm,sobre}))});
            // Turno que terminou (respondido ou parado): o guardado de um Continuar antigo sai, usado ou não (o aviso dele já não é a última fala).
            if (typeof dados.conversa === 'string') turnosDoChat.apagarContinuar(dados.conversa.toLowerCase());
            const pergunta = {role:'user',texto:dados.texto,...(typeof dados.skill === 'string' && {skill:dados.skill}),...(anexos && {anexos:anexos.map(nome => ({nome}))}),...(sobre && {tarefa:sobre.numero})};
            // As mensagens que o Claude leu no meio do turno ficam onde ele as leu, entre os blocos da resposta (troca-do-turno.mjs).
            const fala = {role:'assistant',texto:r.mensagem,modelo:r.modelo,...(r.uso && {uso:r.uso})};
            // A apresentação não grava a pergunta: o pedido escondido nunca é mensagem do dono.
            try { await conversas.registrar(quem,{id:dados.conversa,projeto:typeof dados.projeto === 'string' ? dados.projeto : null,modelo:modeloCC,esforco:dados.esforco ?? null,...(motor && {agente:motor.agente}),...(comConta && {contaClaude:conta}),mensagens:desfazerApresentacao ? horaDaTroca(motor?.agente,[fala]) : [...horaDaTroca(motor?.agente,trocaDoTurno(pergunta,r,fala),pedidoEm),...pendentesDoMeio(r)]}); } catch (e) { if (!e?.status) console.error(`Painel: a conversa não foi gravada pelo servidor: ${e?.message ?? e}`); }
            desfazerApresentacao?.concluir();
            await proporDaFala(quem,motor,r.mensagem);
            avisoDeAgente.avisar({pessoa:quem,agente:motor?.agente ?? null,evento:'resposta',titulo:RESPONDEU,conversa:dados.conversa}).catch(() => {});
            return r;
          }).catch(e => { desfazerApresentacao?.(); throw e; }).finally(() => { if (motor && conversaDoTurno) turnoTerminou(raiz,motor.agente,conversaDoTurno,pedidoEm,agora()); turno?.fechar(); soltarConversa(); });
          resposta.setHeader('Cache-Control','no-store');
          return json(200,{...r,escolha:{modelo:modeloCC,esforco:dados.esforco ?? null,...(comConta && {conta,...(avisoConta && {avisoConta})})}});
        }
        // Mensagem com o turno do gateway em curso (qualquer agente e modelo do OpenClaw): vai ao turno, que a lê na próxima
        // fronteira entre ferramentas (agente.mjs, mensagemNoMeio). Sem turno que ouça, `entregue: false` e a tela a põe na fila.
        if (caminho === '/api/agente/no-meio') {
          if (typeof dados.conversa !== 'string' || !(await daPessoa(dados.conversa.toLowerCase(), dono()))) return json(404,{erro:'Conversa não encontrada.'});
          if (esteiraLigada() && await rotasEsteira.ehDeCard(dados.conversa)) throw erro(409,DO_CARD);
          resposta.setHeader('Cache-Control','no-store');
          const anexos = Array.isArray(dados.anexos) && dados.anexos.length ? dados.anexos : undefined;
          return json(200,await agente.mensagemNoMeio({conversa:dados.conversa,pessoa:sessaoAtual.pessoa ?? undefined,texto:dados.texto,anexos}));
        }
        if (caminho === '/api/agente/mensagem') {
          // O agente segue mesmo com a aba fechada: a troca vai para o banco e o push avisa. Quem para é /api/agente/cancelar.
          if (typeof dados.conversa === 'string' && !(await daPessoa(dados.conversa.toLowerCase(), dono()))) return json(404,{erro:'Conversa não encontrada.'});
          // "Meu navegador" só vale para quem está na máquina do gateway; pelo túnel vira o PC do escritório.
          // Conversa de card: só a esteira fala nela, e ela roda no Claude Code (o gateway não é o motor do card).
          if (esteiraLigada() && await rotasEsteira.ehDeCard(dados.conversa)) throw erro(409,DO_CARD);
          const naMaquina = !doTunel(pedido) && ['127.0.0.1','::1','::ffff:127.0.0.1'].includes(pedido.socket.remoteAddress);
          const navegador = dados.navegador === 'meu' && !naMaquina ? 'escritorio' : dados.navegador;
          const quem = dono();
          // Com `agente`: a entrada vem do registro do agente; o modelo e o esforço são os da conversa, como na Revy.
          const motor = await motorDaConversa(dados,quem);
          if (motor?.soClaudeCode) throw erro(409,'Esse modelo não roda neste agente. Escolha outro no seletor.');
          const { escolha, aviso } = await escolhaComTeto(escolhaPermitida(dados), quem);
          const conversaDoSinal = typeof dados.conversa === 'string' ? dados.conversa.toLowerCase() : null, conversaDoTurno = conversaDoSinal, pedidoEm = agora();
          const refeita = typeof dados.texto === 'string' && dados.apresentacao !== true ? reformulou(quem, dados.texto, agora()) : null;
          if (refeita) sinalizar({pessoa:quem,tipo:'reformulada',conversa:conversaDoSinal,detalhe:refeita});
          if (typeof dados.conversa === 'string' && retomada.ocupada(quem,dados.conversa)) throw erro(503,RETOMANDO);
          // Continuar do aviso de interrompido: as do meio que o agente não leu vão numa nota antes do pedido; a bolha fica só com o pedido.
          const notaContinuar = dados.continuar === true && typeof dados.conversa === 'string' ? notaDoContinuar(turnosDoChat.lerContinuar(quem,dados.conversa.toLowerCase())) : null;
          // O marcador de ocupado cobre a rota toda (envio, gastos, gravação e push): o deploy não reinicia o painel no meio.
          const soltarConversa = ocuparConversa(quem,dados.conversa,motor?.agente);
          const desfazerApresentacao = await comecarApresentacao(dados,motor,quem).catch(e => { soltarConversa(); throw e; });
          // O turno em curso fica em disco até a troca ir para o banco: o painel que reiniciar no meio o retoma (retomar-chat.mjs).
          // A apresentação não: a marca dela volta sozinha em 10 min. `unidade`: o scope do CLI, que segue vivo sem o painel.
          const unidade = `brain-chat-${randomUUID()}`;
          const turno = desfazerApresentacao || typeof dados.conversa !== 'string' ? null : turnosDoChat.abrir({ motor:'openclaw', dono:quem, sessao:sessaoAtual.pessoa ?? null, conversa:dados.conversa.toLowerCase(), agente:motor?.agente ?? null, entrada:motor?.entrada ?? null, texto:typeof dados.texto === 'string' ? dados.texto : '', ...(typeof dados.skill === 'string' && {skill:dados.skill,chamada:dados.chamada === true}), ...(Array.isArray(dados.anexos) && dados.anexos.length && {anexos:dados.anexos.filter(a => typeof a === 'string')}), ...(typeof dados.projeto === 'string' && {projeto:dados.projeto}), ...(navegador && {navegador}), ...(dados.tela && typeof dados.tela === 'object' && {tela:dados.tela}), ...(dados.criar && typeof dados.criar === 'object' && {criar:dados.criar}), ...(typeof dados.resumo === 'string' && {resumo:dados.resumo}), escolha, unidade, ...(notaContinuar && {nota:notaContinuar}), podePropor:Boolean(motor || ehDono()), desde:agora(), comecou:agora() });
          const r = await durante(async () => {
          let r;
          try { r = await noGateway(escolha, () => agente.enviar({...dados,texto:paraOAgente(dados.texto),navegador,escolha,pessoa:sessaoAtual.pessoa ?? undefined,entrada:motor?.entrada,agente:motor?.agente,unidade,nota:notaContinuar,ouvirNoMeio:!desfazerApresentacao,...(turno && {aoMeio:(meio) => turno.atualizar({meio})})})); }
          catch (e) {
            if (e.status === 499) sinalizar({pessoa:quem,tipo:'cortado',conversa:conversaDoSinal});
            if (e.custo > 0) { try { await gastos.registrar({pessoa:quem,conversa:conversaDoSinal,modelo:escolha.modelo,custo:e.custo}); } catch { /* sem banco */ } }
            throw e;
          }
          // Turno que terminou (respondido ou parado): o guardado de um Continuar antigo sai, usado ou não.
          if (typeof dados.conversa === 'string') turnosDoChat.apagarContinuar(dados.conversa.toLowerCase());
          if (r.parado) sinalizar({pessoa:quem,tipo:'cortado',conversa:conversaDoSinal});
          try { await gastos.registrar({pessoa:quem,conversa:dados.conversa?.toLowerCase() ?? null,modelo:r.modelo ?? escolha.modelo,custo:r.custo ?? 0}); } catch { /* sem banco: o custo fica só na resposta */ }
          // A troca vai para o histórico já aqui: o celular com a tela apagada não chega a salvar. O salvar do navegador, se vier, regrava com passos e prints.
          const pergunta = {role:'user',texto:dados.texto,...(typeof dados.skill === 'string' && {skill:dados.skill}),...(Array.isArray(dados.anexos) && dados.anexos.length && {anexos:dados.anexos.map(nome => ({nome}))})};
          const fala = {role:'assistant',texto:r.mensagem,...(Number.isFinite(r.custo) && {custo:r.custo}),...(r.modelo && {modelo:r.modelo}),...(r.uso && {uso:r.uso})};
          // As mensagens que ele leu no meio do turno ficam onde ele as leu, entre os blocos da resposta (troca-do-turno.mjs).
          try { await conversas.registrar(quem,{id:dados.conversa,projeto:dados.projeto ?? null,modelo:escolha.modelo ?? null,esforco:escolha.esforco ?? null,...(motor && {agente:motor.agente}),mensagens:desfazerApresentacao ? [fala] : [...trocaDoTurno(pergunta,r,fala),...pendentesDoMeio(r)]}); } catch (e) { if (!e?.status) console.error(`Painel: a conversa não foi gravada pelo servidor: ${e?.message ?? e}`); }
          desfazerApresentacao?.concluir();
          await proporDaFala(quem,motor,r.mensagem);
          // Resposta pronta com a aba fechada ou o celular bloqueado: push. O texto não vai na notificação (tela bloqueada).
          if (typeof dados.conversa === 'string') avisoDeAgente.avisar({pessoa:quem,agente:motor?.agente ?? null,evento:'resposta',titulo:RESPONDEU,conversa:dados.conversa}).catch(() => {});
          return r;
          }).catch(e => { desfazerApresentacao?.(); throw e; }).finally(() => { if (motor && conversaDoTurno) turnoTerminou(raiz,motor.agente,conversaDoTurno,pedidoEm,agora()); turno?.fechar(); soltarConversa(); });
          return json(200,{...r,escolha,...(aviso && {aviso})});
        }
        // WhatsApp pessoal: só o dono, sempre o da própria sessão (whatsapp-pessoal.mjs).
        if (caminho.startsWith('/api/whatsapp-pessoal/')) {
          if (!ehDono()) throw erro(403,'Só o dono.');
          resposta.setHeader('Cache-Control','no-store');
          const quem = eu(), acao = caminho.slice(22);
          const { mexidos = [], ...r } = acao === 'conectar' ? await whatsappPessoal.conectar(quem) : acao === 'agentes' ? await whatsappPessoal.escolherAgentes(quem,dados.agentes,regenerar)
            : acao === 'desconectar' ? await whatsappPessoal.desconectar(quem,regenerar) : await whatsappPessoal.apagarMensagens(quem);
          return json(200,mexidos.length ? {...r,commit:await gravarNoGit(mexidos)} : r);
        }
        if (caminho.startsWith('/api/canal-whatsapp/')) {
          if (!ehDono()) throw erro(403,'Só o dono conecta o canal WhatsApp.');
          resposta.setHeader('Cache-Control','no-store');
          const pessoa = sessaoAtual.pessoa ?? estadoDoAgente().dono;
          // O agente vem no corpo (`agente`); sem ele, a Revy.
          const pedido = typeof dados.agente === 'string' ? dados.agente : undefined;
          // Ligar o canal (e trocar o número): começa em segundo plano; o andamento vem do GET /andamento.
          if (caminho === '/api/canal-whatsapp/ligar') return json(200,ligacaoWhatsapp.ligar({numero:dados.numero,gravar:gravarNoGit,agente:pedido}));
          if (caminho === '/api/canal-whatsapp/desconectar') return json(200,await ligacaoWhatsapp.desligar({pessoa,gravar:gravarNoGit,agente:pedido}));
          const { agente, conta } = agenteDoZap(raiz, pedido);
          if (!whatsappDoAgente(raiz, agente)) return json(404,{erro:'Página não encontrada.'});
          if (caminho === '/api/canal-whatsapp/conectar') return json(200,await canalWhatsapp.iniciar({sessao:token,pessoa,conta}));
          // O navegador que desiste de esperar aborta o pedido; o fluxo segue valendo para a próxima chamada.
          const parar = new AbortController();
          resposta.once('close',() => parar.abort());
          return json(200,await canalWhatsapp.esperar({sessao:token,pessoa,sinal:parar.signal,conta}));
        }
        const por = dono();
        try {
          if (caminho === '/api/fila/recusar') return json(200,await recusar(raiz,dados.id,{por,motivo:typeof dados.motivo === 'string' ? dados.motivo : ''}));
          const p = await aprovar(raiz,dados.id,{por,peloPainel:true});
          let commit;
          try {
            // O timer pode estar com a trava do git-sync: tenta de novo, sem parar o painel enquanto espera.
            let r;
            for (let i = 0; i < 5; i++) {
              if (i) await new Promise(ok => setTimeout(ok,pausaSync));
              r = await sincronizar({raiz,mensagem:mensagemDaProposta(p),apenas:p.mexidos});
              if (r.status !== 'ocupado') break;
            }
            commit = r.status;
          } catch { commit = 'falhou'; }
          return json(200,{proposta:p,commit});
        } catch (falha) { throw erroDaFila(falha); }
      }
      if (!['GET','HEAD'].includes(pedido.method)) { resposta.setHeader('Allow','GET, HEAD'); return terminar(405,'Painel somente leitura.'); }
      if (caminho === '/api/estado') {
        // Consumo de todos, conexões e rotinas: só o dono (o login antigo cai no dono do agente).
        if (sessaoAtual.pessoa && lerPessoas(raiz)[sessaoAtual.pessoa]?.dono !== true) return json(403,{erro:'Só o dono.'});
        resposta.setHeader('Content-Type', 'application/json; charset=utf-8');
        renovarCanal(); renovarZap();
        const estado = await snapshot({ raiz, agora: agora(), buscar, ambiente: env ?? process.env, telegram: canal.estado, canalWhatsapp: zap.estado, estadoOpenClaw, contasComposio: contasComposio.vistas(sessaoAtual.pessoa ?? agente.estado(undefined).dono), pessoa: sessaoAtual.pessoa ?? agente.estado(undefined).dono, claudeLogado: await claudeLogado() });
        if (typeof estado.saude?.resumo === 'string') estado.saude = { ...estado.saude, resumo: traduzirFrase(idioma(), estado.saude.resumo), itens: (estado.saude.itens ?? []).map((i) => ({ ...i, nome: traduzirFrase(idioma(), i.nome), texto: traduzirFrase(idioma(), i.texto) })) };
        if (estado.consumo?.provedores) estado.consumo = { ...estado.consumo, provedores: estado.consumo.provedores.map((p) => ({ ...p, ...(p.motivo && { motivo: traduzirFrase(idioma(), p.motivo) }), ...(p.falha && { falha: traduzirFrase(idioma(), p.falha) }) })) };
        // Nome só das fontes nossas: o das outras é o que a pessoa ligou.
        const daCasa = new Set(['brain', 'modelo', 'navegador']);
        if (Array.isArray(estado.conexoes)) estado.conexoes = estado.conexoes.map((c) => ({ ...c, ...(daCasa.has(c.id) && { nome: traduzirFrase(idioma(), c.nome) }), ...(c.nota && { nota: traduzirFrase(idioma(), c.nota) }) }));
        return json(200, estado);
      }
      const marca = /^\/marcas\/composio\/([a-z0-9_]+)\.svg$/.exec(caminho);
      if (marca) {
        let svg = await readFile(resolve(pastaMarcas(raiz), marca[1] + '.svg')).catch(() => null);
        // Logo de app do catálogo: baixada na primeira vez que a tela pede (a CSP não deixa a página buscar fora).
        // Só app da lista e uma tentativa por hora, para a rota não virar um baixador de qualquer coisa.
        if (!svg && appDoCatalogo(raiz, marca[1]) && !(agora() - (logosFalhas.get(marca[1]) ?? -Infinity) < 3_600_000)) {
          await baixarMarcas({ raiz, slugs: [marca[1]], buscar: buscarMarcas }).catch(() => {});
          svg = await readFile(resolve(pastaMarcas(raiz), marca[1] + '.svg')).catch(() => null);
          if (!svg) logosFalhas.set(marca[1], agora());
        }
        if (!svg) return terminar(404, 'Página não encontrada.');
        resposta.setHeader('Content-Type', 'image/svg+xml');
        resposta.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'");
        // Logo de conta: muda quase nunca, então fica guardado como as outras imagens do painel.
        resposta.setHeader('Cache-Control', IMAGEM_GUARDADA);
        return terminar(200, svg);
      }
      const fonte = /^\/marcas\/fontes\/([a-z][a-z0-9_]{0,40})\.(svg|png|ico)$/.exec(caminho);
      if (fonte) {
        const img = await readFile(resolve(pastaFontes(raiz), `${fonte[1]}.${fonte[2]}`)).catch(() => null);
        if (!img) return terminar(404, 'Página não encontrada.');
        resposta.setHeader('Content-Type', { svg: 'image/svg+xml', png: 'image/png', ico: 'image/x-icon' }[fonte[2]]);
        resposta.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'");
        resposta.setHeader('Cache-Control', IMAGEM_GUARDADA);
        return terminar(200, img);
      }
      // A página antiga do canal virou o bloco da Revy em Configurar: quem tinha o endereço guardado cai lá.
      if (caminho === '/canal-whatsapp') {
        if (!donoDaSessao(sessaoAtual)) return terminar(403, 'Só o dono vê o canal WhatsApp.');
        return ir(302, '/agente?id=revy#whatsapp');
      }
      if (caminho === '/memoria' && !donoDaSessao(sessaoAtual)) return terminar(403, 'Só o dono vê o que guardo sobre ele.');
      if (caminho === '/configuracoes' && !donoDaSessao(sessaoAtual)) return terminar(403, 'Só o dono vê a Configuração.');
      if (caminho === '/monitor' && !donoDaSessao(sessaoAtual)) return terminar(403, 'Só o dono vê o Monitor.');
      if (caminho === '/rotinas') {
        if (!rotinasLigado(raiz)) return terminar(404, 'Página não encontrada.');
        if (!donoDaSessao(sessaoAtual)) return terminar(403, 'Só o dono vê as rotinas.');
      }
      // Todos os prints do QA de um card numa página só (sem JavaScript, CSP própria). Só o dono, módulo ligado.
      const dePrints = /^\/card\/([1-9]\d{0,8})\/prints$/.exec(caminho);
      if (dePrints) {
        if (!esteiraLigada()) return terminar(404, 'Página não encontrada.');
        if (!donoDaSessao(sessaoAtual)) return terminar(403, 'Só o dono vê os prints.');
        let dados;
        try { dados = await rotasEsteira.prints(Number(dePrints[1])); } catch (e) { if (e?.status === 404) return terminar(404, 'Card não encontrado.'); throw e; }
        resposta.setHeader('Content-Type', 'text/html; charset=utf-8');
        resposta.setHeader('Content-Security-Policy', CSP_DOS_PRINTS);
        resposta.setHeader('Cache-Control', 'no-store');
        return terminar(200, paginaDePrints(dados));
      }
      if (caminho === '/quadro') {
        if (!esteiraLigada()) return terminar(404, 'Página não encontrada.');
        if (!donoDaSessao(sessaoAtual)) return terminar(403, 'Só o dono vê o quadro.');
      }
      if (caminho === '/prospeccao') {
        if (!prospeccaoLigada()) return terminar(404, 'Página não encontrada.');
        if (!donoDaSessao(sessaoAtual)) return terminar(403, 'Só o dono vê o quadro.');
      }
      const ocultar = lerCliente(raiz).ocultar;
      if (ocultar.includes(TRILHO_ATIVO[caminho])) return terminar(404, 'Página não encontrada.');
      if (PAGINAS[caminho]) {
        resposta.setHeader('Content-Type', 'text/html; charset=utf-8');
        resposta.setHeader('Speculation-Rules', '"/especulacao.json"');
        // Sessão aberta antes desta marca existir (ou com a marca apagada): a página a recebe aqui.
        if (cookieSessao(pedido.headers.cookie, COOKIE_VISTA) !== vistaDe(token)) {
          resposta.setHeader('Set-Cookie', `${COOKIE_VISTA}=${vistaDe(token)}; SameSite=Lax; Path=/; Max-Age=${Math.max(0, Math.floor((sessaoAtual.validade - agora()) / 1000))}${publico() ? '; Secure' : ''}`);
        }
        if (caminho === '/vps') resposta.setHeader('Content-Security-Policy', CSP_VPS);
        // Voz ligada e dono: a conversa pode abrir o WebSocket do Google. Desligado, a CSP é a de sempre.
        if (caminho === '/conversa' && vozLigada() && donoDaSessao(sessaoAtual)) resposta.setHeader('Content-Security-Policy', CSP_VOZ);
        const arquivo = caminho === '/quadro' && chatLigado(raiz, new URLSearchParams(consulta).get('agente') ?? '') ? QUADRO_POR_AGENTE : PAGINAS[caminho];
        return terminar(200, VERSAO.marcar(await pagina(arquivo, caminho, donoDaSessao(sessaoAtual), donoDaSessao(sessaoAtual) && filaMultipessoa(raiz), donoDaSessao(sessaoAtual) && rotinasLigado(raiz), ocultar, idioma(), raiz, { consulta, navegador: pedido.headers['user-agent'] }), caminho));
      }
      // Arquivos voz*: com o módulo desligado são o mesmo 404 de arquivo que não existe.
      if (/^\/voz[-.]/.test(caminhoDecodificado(caminho)) && !vozLigada()) return terminar(404, 'Página não encontrada.');
      const estatico = COMUNS[caminho] ? { arquivo: resolve(COMUM, COMUNS[caminho]), tipo: TIPOS['.mjs'] } : arquivoPublico(caminho);
      if (!estatico) return terminar(404, 'Página não encontrada.');
      let conteudo;
      try { conteudo = await readFile(estatico.arquivo); } catch (falha) { if (falha.code === 'ENOENT' || falha.code === 'EISDIR') return terminar(404, 'Página não encontrada.'); throw falha; }
      resposta.setHeader('Content-Type', estatico.tipo);
      if (estatico.tipo.startsWith('image/') && !VERSAO.daVersaoAtual(caminho, consulta)) {
        const etiqueta = `"${sha(conteudo).slice(0, 32)}"`;
        resposta.setHeader('Cache-Control', IMAGEM_GUARDADA);
        resposta.setHeader('ETag', etiqueta);
        if ((pedido.headers['if-none-match'] ?? '').split(',').some((e) => e.trim().replace(/^W\//, '') === etiqueta)) { resposta.removeHeader('Content-Type'); return terminar(304); }
      }
      await terminarArquivo(/^text\/(javascript|css)/.test(estatico.tipo) ? VERSAO.marcar(conteudo.toString('utf8'), caminho) : conteudo, estatico.tipo);
    } catch (falha) {
      // Resposta que já começou não muda de status: fecha. E `status` de comando que falhou é código de saída (1, 128), não HTTP:
      // o Node recusa ou deixa o pedido pendurado, e a mensagem dele não é para a tela.
      if (resposta.headersSent) return resposta.destroy();
      const status = Number.isInteger(falha?.status) && falha.status >= 400 && falha.status <= 599 ? falha.status : null;
      if (caminho.startsWith('/api/')) return json(status ?? (falha?.code === 'ENOENT' ? 404 : 500),{erro:status ? falha.message : caminho.startsWith('/api/skills') ? 'Não foi possível abrir a skill.' : 'Não foi possível concluir. Tente atualizar.',...(falha?.codigo && {codigo:falha.codigo})});
      terminar(status ?? 500, status ? falha.message : 'Não foi possível ler o estado local. Tente atualizar.');
    }
  });

  servidor.on('upgrade', (pedido, socket, cabeca) => {
    const recusar = linha => { socket.on('error', () => {}); /* cliente que não lê não segura o socket aberto */ socket.setTimeout(2000, () => socket.destroy()); socket.end(`HTTP/1.1 ${linha}\r\nConnection: close\r\n\r\n`, () => socket.destroy()); };
    const token = tokenDaSessao(pedido.headers.cookie, porHttps(pedido));
    const sessao = sessoes.get(token);
    if (!(sessao?.validade > agora()) || trancado(pedido)) return recusar('401 Unauthorized');
    if (!permitida(pedido) || !donoDaSessao(sessao)) return recusar('403 Forbidden');
    telaVps.upgrade(pedido, socket, cabeca);
    if (socket.destroyed) return;
    if (!telasAbertas.has(token)) telasAbertas.set(token, new Set());
    telasAbertas.get(token).add(socket);
    socket.once('close', () => { const set = telasAbertas.get(token); set?.delete(socket); if (set?.size === 0) telasAbertas.delete(token); });
  });
  servidor.on('close', () => clearInterval(varrerTelas));
  servidor.apps = appsDoPainel;
  servidor.on('close', () => appsDoPainel?.encerrar());
  servidor.esteira = esteira;
  servidor.telegramNoPainel = telegramNoPainel;
  // A rotina do chat das tarefas consulta e cria; o resto espera o dono na conversa. Só a do dono, como o chat.
  servidor.tarefasDaRotina = ({ pedido, rotina, nomeDaRotina, ...t }) => (lerPessoas(raiz)[t.pessoa]?.dono === true ? comTarefas({ ...t, desde: agora(), rotina: { id: rotina, nome: nomeDaRotina, pedido } }) : {});
  // O gancho do gateway acha a porta e o token da ponte do Telegram aqui (estado/canal-interno.json, 0600).
  servidor.on('listening', () => { try { const { port, address } = servidor.address(); abrirCanalInterno(raiz, port, tokenDoCanal, address); } catch (e) { console.error(`Painel: a ponte do Telegram não abriu: ${e?.message ?? e}`); } });
  servidor.guardarBilhete = bilhetes.guardar;
  servidor.buscasDaProspeccao = buscasDaProspeccao;
  // O aviso de agente deste processo: as rotinas no chat avisam pela mesma janela de agrupar que o chat e o card.
  servidor.avisarAgente = avisoDeAgente.avisar;
  // O executor das rotinas por evento (iniciar) usa o mesmo banco e o mesmo registro de pedidos do painel.
  servidor.abrirBanco = typeof banco === 'function' ? banco : async () => banco;
  servidor.aprovacoes = aprovacoes;
  // Voz: fecha as chamadas abertas (e a conexão com o gateway) quando o painel para. O SIGTERM do deploy chama isto direto.
  servidor.on('close', () => { voz.encerrarTodas().catch(() => {}); });
  servidor.encerrarVoz = () => voz.encerrarTodas().catch(() => {});
  // O uso das contas lido sozinho enquanto há uso (leitura-do-uso.mjs); iniciar() chama o tique uma vez por minuto.
  const OPENCODE = 'opencode:go'; // o ':' não cabe em nome de conta
  servidor.leituraDoUso = criarLeituraDoUso({
    emUso: usoRecente.emUso, agora,
    contas: async () => {
      const oc = limitesProvedores.opencode?.(), doClaude = terminalLigado() ? await claudeCode.contas() : [];
      return [...doClaude.map((c) => ({ id: c.nome, lidoEm: c.limites?.lidoEm, logada: c.estado === 'logado' })), ...(oc ? [{ id: OPENCODE, lidoEm: oc.lidoEm, logada: true }] : [])];
    },
    ler: (id) => (id === OPENCODE ? limitesProvedores.ler({ atualizar: true, claudeLigado: false }) : claudeCode.atualizarLimites(id)),
  });
  // Na subida (iniciar), depois de parar os scopes órfãos do claude: retoma os turnos do chat que o painel anterior deixou no meio.
  servidor.retomarChat = () => retomada.retomar();
  return servidor;
}

const OCUPADA = 'Esta conversa ainda está respondendo. Aguarde ou abra outra.';
const RETOMANDO = 'Esta conversa ainda está respondendo: o painel reiniciou e está retomando a resposta. Aguarde.';
// O Parar de um turno retomado que ainda corre no gateway: parar o scope do CLI (agente.mjs) manda SIGTERM ao CLI, que aborta o
// turno no gateway. Só o nome que o painel dá (brain-chat-<uuid>), só no linux.
function pararScopeDoChat(unidade) {
  if (process.platform !== 'linux' || !/^brain-chat-[0-9a-f-]{36}$/.test(String(unidade))) return Promise.resolve();
  return new Promise((ok) => execFile('systemctl', ['--user', 'stop', `${unidade}.scope`], { timeout: 10_000 }, () => ok()));
}

// Onde o painel escuta. Padrão loopback; PAINEL_HOST=0.0.0.0 (ou o IP da rede de casa) abre para a rede local.
// Fora do loopback o acesso é http puro: o cookie fica sem Secure e o CSRF aceita só o Origin igual ao Host do pedido.
export function hospedeDoPainel(env = process.env) {
  const host = String(env.PAINEL_HOST ?? '').trim();
  if (!host) return '127.0.0.1';
  if (!isIP(host)) throw new Error('PAINEL_HOST inválido');
  // Com PAINEL_DOMINIO o painel é público pelo túnel + Access, que chega por loopback: escutar na rede passaria por fora do Access.
  // No container isso é papel do compose.yml, que publica a porta só para a própria máquina; em loopback ela não chegaria aqui.
  if (env.BRAIN_SUPERVISOR === 'docker') return host;
  if (String(env.PAINEL_DOMINIO ?? '').trim() && !['127.0.0.1', '::1'].includes(host)) throw new Error('PAINEL_HOST fora do loopback com PAINEL_DOMINIO: o painel público só escuta em 127.0.0.1');
  return host;
}

function iniciar() {
  try {
    const porta = Number(process.env.PAINEL_PORT || 8787);
    if (!Number.isInteger(porta) || porta < 1 || porta > 65535) throw new Error();
    const raizDoPainel = raizDoWorkspace();
    // O banco é um só para o painel e para o chat do agente de Prospecção (que abre a execução do token do MCP); a porta é a real,
    // a que o MCP usa no loopback.
    const banco = bancoPreguicoso({ raiz: raizDoPainel, env: process.env });
    // O histórico das conversas no banco: a sessão que o motor perdeu recomeça com as últimas mensagens (historico-da-conversa.mjs).
    const conversasDoBanco = criarConversas(banco);
    const historico = (pessoa, id, opcoes) => conversasDoBanco.historico(pessoa, id, opcoes);
    const claudeCode = criarClaudeCode({ raiz: raizDoPainel, env: process.env, estadoPassos: () => estadoDoOpenClaw(), vagas: criarVagas({ maximo: maximoDeProcessos(process.env) }), prospeccao: { banco: bancoDaProspeccao(banco), porta }, historico });
    let ocupacao = null;
    try { ocupacao = criarOcupacao(arquivoDoMarcador(pastaDeEstado(raizDoPainel)), { limparJa: false }); } catch { /* fora do git: sem deploy automático para segurar */ }
    const validador = criarValidador({ raiz: raizDoPainel });
    const servidor = criarServidor({
      raiz: raizDoPainel,
      ocupacao,
      senha: process.env.PAINEL_SENHA,
      conferirTelegram: true,
      conferirWhatsapp: true,
      // De onde sai o uso por pessoa do bloco "consumo": a pasta de estado do OpenClaw deste perfil.
      estadoOpenClaw: estadoDoOpenClaw(),
      claudeCode,
      agente: criarAgente({ raiz: raizDoPainel, historico }),
      conversas: conversasDoBanco,
      banco,
      recomecarSessoes: () => cuidarDasSessoesPeloGateway(raizDoPainel, { so: 'recomecar', chamar: chamarGateway(raizDoPainel), registro: registroNoBanco(banco) })(Date.now()),
      // Salvar agente valida a config do gateway num validador aberto (ops/operacao/validador.mjs), não pelo CLI a cada vez.
      validador,
    });
    servidor.on('close', () => validador.parar());
    // O trabalho de fundo é de um painel só por banco (ops/comum/painel-unico.mjs): a cópia que um card ou uma pessoa abrir com o
    // mesmo banco mostra as telas e não reabre card, rotina nem conversa. Começa quando o banco responde.
    let pararRespostas = null;
    const comecarFundo = () => quandoForOPainel(() => {
      // Turnos do chat comum que o reinício cortou (retomar-chat.mjs): depois do pararEscoposOrfaos, nenhum claude antigo mexe na
      // worktree enquanto a conversa roda de novo.
      servidor.retomarChat().catch((e) => console.error(`Painel: o chat não retomou: ${e?.message ?? e}`));
      // Worktrees de conversa do Claude Code paradas há 7 dias saem (a branch fica).
      claudeCode.limpar().catch(() => {});
      setInterval(() => claudeCode.limpar().catch(() => {}), 6 * 3600_000).unref();
      // Com o Claude ou o OpenCode em uso, o uso de cada conta é lido a cada 10 minutos (leitura-do-uso.mjs).
      setInterval(() => servidor.leituraDoUso.tique(), 60_000).unref();
      // Esteira (módulo desenvolvedor): os scopes órfãos já pararam acima; só então o recuperar reabre as etapas, e só depois
      // o despachante começa (na hora, com o relógio de rede). O servidor ao fechar para os dois.
      if (servidor.esteira) {
        servidor.on('close', ligarEsteira(servidor.esteira, raizDoPainel));
      }
      // Prospecção: busca que o restart cortou vira interrompida e o container dela sai.
      // E a execução do chat que ficou `rodando` morreu com o processo: fecha, senão o agente trava no 409 e o token seguiria vivo.
      if (moduloLigado('prospeccao', raizDoPainel)) {
        // Rodada de respostas: o serviço grava `na-fila` + NOTIFY e o executor roda o claude restrito aqui, na vaga do painel.
        // Só depois de fechar o que ficou `rodando`: a que estava `na-fila` segue na fila.
        const executorDeRespostas = criarExecutorDeRespostas({ raiz: raizDoPainel, banco: bancoDaProspeccao(banco), vagas: claudeCode.vagas, porta, rodar: (pedido) => claudeCode.usoRecente.durante(() => rodarDoClaude(pedido)), env: process.env, bin: BINARIO(process.env) });
        pararRespostas = () => executorDeRespostas.parar().catch(() => {});
        recuperarExecucoes(bancoDaProspeccao(banco)).catch((e) => console.error(`Painel: as execuções da prospecção não se recuperaram: ${e?.message ?? e}`)).then(() => executorDeRespostas.iniciar());
      }
      servidor.buscasDaProspeccao?.recuperar().catch((e) => console.error(`Painel: as buscas da prospecção não se recuperaram: ${e?.message ?? e}`));
      // Rotina de horário de agente que conversa no Claude Code (o de esteira e o de Prospecção): o timer abre a conversa e
      // põe o item na fila; aqui ela roda no Claude Code, nessa conversa, como uma mensagem do chat (ops/rotinas/no-chat.mjs).
      // Um item por vez, a cada 30 s. Sem rotina desses agentes, o tique não consulta o banco.
      {
        const rotinasNoChat = criarRotinasNoChat({
          raiz: raizDoPainel, fila: filaNoBanco(servidor.abrirBanco), conversas: criarConversas(banco), claudeCode,
          enviar: entregaDoAmbiente(raizDoPainel, { ambiente: process.env }), durante: (fn) => (ocupacao ? ocupacao.durante(fn) : fn()), avisar: servidor.avisarAgente, tarefas: servidor.tarefasDaRotina,
        });
        let relogioNoChat = null, noChatFechado = false;
        servidor.on('close', () => { noChatFechado = true; clearInterval(relogioNoChat); });
        Promise.resolve().then(() => rotinasNoChat.recuperar()).catch((e) => console.error(`Painel: as rotinas no chat não recuperaram: ${e?.message ?? e}`)).then(() => {
          if (noChatFechado) return;
          relogioNoChat = setInterval(() => { rotinasNoChat.tique().catch((e) => console.error(`Painel: rotina no chat falhou: ${e?.message ?? e}`)); }, 30_000);
          relogioNoChat.unref();
        });
      }
      // As respostas de antes da tela Monitor existir entram uma vez, devagar, depois de o painel assentar.
      const importar = setTimeout(() => { importarPassos({ raiz: raizDoPainel, consultar: async (...a) => (await banco()).consultar(...a) }).catch((e) => console.error(`Painel: as respostas antigas não entraram no Monitor: ${e?.message ?? e}`)); }, 20_000);
      importar.unref();
      servidor.on('close', () => clearTimeout(importar));
      // Rotinas por evento com executor claude-code: só com o módulo ligado na subida; desligado, nada é criado. O recuperar
      // devolve à fila o que morreu com o processo anterior e só depois o relógio de 60 s começa. Um item por vez.
      if (moduloLigado('rotinasEvento', raizDoPainel)) {
        const executorRotinas = criarExecutorDeRotinas({
          raiz: raizDoPainel, fila: filaNoBanco(servidor.abrirBanco), claudeCode, esteira: servidor.esteira, registro: servidor.aprovacoes, github: criarGitHub(),
          enviarAoDono: (texto, opcoes) => enviosDoMotor(raizDoPainel, { ambiente: process.env }).enviarAoDono(texto, opcoes),
        });
        let relogioRotinas = null, rotinasFechadas = false;
        servidor.on('close', () => { rotinasFechadas = true; clearInterval(relogioRotinas); });
        Promise.resolve().then(() => executorRotinas.recuperar()).catch((e) => console.error(`Painel: as rotinas por evento não recuperaram: ${e?.message ?? e}`)).then(() => {
          if (rotinasFechadas) return;
          relogioRotinas = setInterval(() => { executorRotinas.tique().catch(() => {}); }, 60_000);
          relogioRotinas.unref();
        });
      }
    }, { raiz: raizDoPainel });
    // Nada que mexe no que já está rodando acontece antes de a porta ser deste processo: com a porta tomada, quem está nela é o
    // painel de verdade, com as conversas e o marcador dele. `listening` vem antes de qualquer pedido.
    let soltarFundo = null;
    servidor.on('close', () => soltarFundo?.());
    servidor.once('listening', () => {
      // Scope de `claude` sobrevive ao restart do painel: na subida todo que existir é órfão.
      const { parados } = pararEscoposOrfaos({ prefixoUnits: lerCliente(raizDoPainel).prefixoUnits });
      if (parados > 0) console.log(`Painel: ${parados} scope(s) de claude órfão(s) parado(s).`);
      try { ocupacao?.limpar(); } catch { /* sem apagar a sobra o deploy só espera à toa */ }
      soltarFundo = comecarFundo();
      servidor.apps?.iniciar();
    });
    servidor.on('error', (e) => {
      if (servidor.listening) return console.error(`Painel: erro no servidor: ${e?.message ?? e}`);
      console.error(`Painel: não foi possível abrir a porta local (${e?.code ?? 'erro'}).`);
      process.exit(1);
    });
    // Deploy (systemd) manda SIGTERM: fecha as chamadas de voz antes de sair, para o Google não continuar a sessão.
    const encerrar = () => {
      servidor.encerrarVoz?.();
      // Corta a rodada de respostas em andamento (vira `interrompida`) antes de sair.
      Promise.allSettled([pararRespostas?.(), servidor.apps?.encerrar()]).finally(() => servidor.close(() => process.exit(0)));
      setTimeout(() => process.exit(0), 10_000).unref();
    };
    // Promessa sem `catch` em qualquer canto derrubaria o painel com todas as conversas junto: fica no log.
    process.on('unhandledRejection', (e) => console.error(`Painel: promessa sem tratamento: ${e?.stack ?? e}`));
    process.once('SIGTERM', encerrar);
    process.once('SIGINT', encerrar);
    // O app de desktop manda pela entrada padrão o hash de cada bilhete que vai usar (desktop/local/supervisor.mjs, `enviar`). Só no app: no
    // Linux outro processo do mesmo usuário escreveria nela por /proc.
    if (process.env.BRAIN_SUPERVISOR === 'desktop') aCadaLinha(process.stdin, (linha) => { try { servidor.guardarBilhete(JSON.parse(linha).bilhete); } catch { /* não é nosso */ } }).catch(() => {});
    const host = hospedeDoPainel();
    servidor.listen(porta, host, () => console.log(`Painel local em http://${host}:${porta}`));
  } catch {
    console.error('Painel: crie a senha com "node ops/pessoas/senha.mjs definir <pessoa>" (ou defina PAINEL_SENHA) e use uma PAINEL_PORT válida e, se definir, um PAINEL_HOST que seja um IP (0.0.0.0 para a rede de casa; com PAINEL_DOMINIO só 127.0.0.1).');
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) iniciar();
