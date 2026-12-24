import { comNotas, locale, tx, txDado, txHtml, txData, txPergunta, txMotivo } from './idioma.mjs';
import { tecnicoLigado, definirTecnico, escolhaLembrada, ehNomeCru, fontesVisiveis, semCaminhoDoServidor } from './preferencias.mjs';
import { lerTabela, extrairMedia, nomeNoPainel, pedacosInline, separarFontes } from './markdown.mjs';
import { MAX_PRINTS, PRINT, abertoAoVivo, ancoraDaAprovacao, aprovacaoValida, comDecisao, duracao, falhou as passoFalhou, juntar, novoPassos, passoParaGravar, situacaoDaAprovacao } from './passos.mjs';
import { PILULA, anoteiDoTurno, estadoDoCartao, fontesDoResumo, modeloDoPasso, paradoDe, passoNaLista, tempoDoTurno } from './cartao.mjs';
import { miolo } from './projetos-comum.mjs';
import { chamadasDoTrace, montarTrace, passosDoModelo, rotuloDaMemoria, traceParaGravar, traceValido } from './trace.mjs';
import { abrirTrace } from './trace-janela.mjs';
import { contaDoGrupo, ehFala, fraseViva, iconeDoPasso, linhaDeResultado, montarBloco, passoDeGente, resultadoBom, svgDoIcone, textoDasFalhas } from './bloco-trabalho.mjs';
import { chaveDosItens, distribuir, itensDoCard, linhaDeEtapa, seloDoBloco } from './bloco-servidor.mjs';
import { DIAS, horarioCron, slugDeSkill, tipoDeCriacao } from './criar.mjs';
import { arquivar, escolhasDoAndamento, escolhasGuardadas } from './historico.mjs';
import { caiuNoCaminho, semJson } from './resposta.mjs';
import { citarPergunta, estadoDasPerguntas, juntarEscolhas, lerCitada, lerPergunta } from './pergunta.mjs';
import { lerBlocos } from './blocos.mjs';
import { semFormatoDoPainel } from './formato-do-painel.mjs';
import { inscreverPush } from './push.js';
import { atalhoDeEnvio, criarFilas, ehConversaOcupada, ESPERA_OCUPADA_MS, jaLeu, ondeLeu, tentarDeNovo } from './fila-envio.mjs';
import { itemDaFila, dicaRodarAgora } from './fila-lista.mjs';
import { acharModelo, bolinha, CLAUDE_CODE, CLAUDE_CODE_DEEPSEEK, contaDaConversa, corpoDoClaudeCode, ehClaudeCode, nomeDoLogin, podeEnviar, rotaDaMensagem, rotaDeCancelar, usaConta, usoDaConta } from './claude-code.mjs';
import { avisoDeTroca, barraDeContexto, usd, usoValido } from './contexto.mjs';
import { avatarHtml, ajustarAvatares, escapar } from './personagens.mjs';
import { mostrarAviso } from './toast.mjs';
import { chavesDasFalas, reconciliar, textoVisto } from './conversa-lugar.mjs';
import { comOQueDisse, criarEscritas, semPontaCrua, vigiarSubida } from './escrita.mjs';
import { BOLINHA, bolinhaDoCard, linhaDeBarreira, comentarioHtml, esperaDoCard, faseViva, linhaDeGasto, linhasDeAndamento, nivelDoCard, passosDoCard, situacaoDoCard, nivelHtml, opcoesDeNivelHtml, ondeDoCard, linhaDoTopo, entregasHtml, opcoesDaPergunta, respostasEmOrdem, semMarca, qaHtml, achadosHtml, discordanciaHtml, retomarHtml, designHtml } from './esteira-conversa.mjs';
import { montarPassos } from './passos-trilho.mjs';
import { cartaoDaProposta, semAprovacaoNoChat, separarPropostas, textoDoAjuste } from './prospeccao-proposta.mjs';
import { montarTrabalho } from './prospeccao-trabalho.mjs';
import { conversasPorDia } from './barra-lista.mjs';
import { fecharBarra, mostrarConversas } from '/trilho.js';
import { lerJunto } from './leitura-junta.mjs';
import { guardarConversaCedo, htmlParaGuardar, lerConversaCedo } from './conversa-guardada.mjs';
import { letraDaFonte, manchete, resumoDosPassos, separadorDeHora, tabelaEmCsv, tabelaEmMarkdown } from './chat-forma.mjs';
import { ligarSeletor, NOMES_DO_ESFORCO } from './seletor-modelo.mjs';
import { ligarMenuMais } from './menu-mais.mjs';
import { lidoHa } from './limites-formato.mjs';
import { anelHtml } from './espera.mjs';
import { ligarGaveta } from './gaveta-ajustes.mjs';
import { corDoAgente } from './gaveta-dados.mjs';
import { casarTurnos, mensagemAoVivo, rotuloDoTurno, turnoCortado, turnoGravavel } from './turnos.mjs';
import { alvoDoSim, ehSim } from './sim-do-chat.mjs';
import { paraDesenhar } from './texto-ao-vivo.mjs';
import { itensDosPassos, partesDoTurno, semRespostaAoParar } from './partes-do-turno.mjs';
import { CIDADE } from './fuso.mjs';
import { abrirContas } from './tarefa-acoes.mjs';
import { chatLigadoNa, criarChatDeTarefas } from './chat-tarefas.mjs';
import { calarQuando, jaVisto, tocar } from './sons.mjs';
import { resumoCurto } from './sino-dispensa.mjs';
import { usarClique } from './decidir-aprovacao.mjs';

const $ = id => document.getElementById(id);
// A caixa da lista de conversas mora na barra lateral, e quem a muda de lugar é o trilho.js. Guardada aqui, a Conversa a
// acha mesmo quando ela sai da página por um instante (getElementById daria null e quebraria abertura e envio).
const caixaHist = $('cv-hist'), listaHist = $('historico'), maisHist = $('hist-mais'), contaHist = $('hist-conta');
// O seletor único de modelo e esforço e o "+" do campo (seletor-modelo.mjs, menu-mais.mjs; spec de 19 dez 2026).
const seletor = ligarSeletor({ caixa: $('modelo-escolha'), botao: $('seletor'), menu: $('menu-modelo'), selModelo: $('escolher-modelo'), selVersao: $('escolher-versao'), selEsforco: $('escolher-esforco'), selConta: $('escolher-conta'), listaModelos: $('lista-modelos'), listaVersoes: $('lista-versoes'), blocoVersoes: $('bloco-versoes'), listaEsforcos: $('lista-esforcos'), blocoEsforco: $('bloco-esforco'), listaContas: $('lista-contas'), blocoConta: $('cc-conta'), idadeConta: $('idade-contas'), nota: $('nota-modelo'), aoAbrir: () => relerUso() });
const menuMais = ligarMenuMais({ caixa: document.querySelector('.cv-mais'), botao: $('mais'), menu: $('menu-mais'), fechaCom: [() => fecharMenuProjetos()] });
let conversa = null, csrf, agente, estadoClaudeCode = null;
// A conversa na tela, para a presença do push (push.js): com ela aberta e visível, o aviso dela não vira push em aparelho nenhum.
const marcarVendo = () => { document.documentElement.dataset.vendo = conversa ?? ''; document.dispatchEvent(new Event('painel-vendo')); };
// A ficha da Revy na lista de agentes (só a cor dela importa aqui); a de outro agente é o agenteFixo.
let fichaDaRevy = null;
const gaveta = ligarGaveta({ botao: $('ajustes'), raiz: $('gaveta'), seletor, csrf: () => csrf, rosto: (a) => avatarHtml(a, 56),
  agente: () => (agenteFixo ? { id: agenteId, nome: agenteFixo.nome, fixo: agenteFixo } : { id: 'revy', nome: tx('Revy'), fixo: fichaDaRevy }),
  aoCor: (cor) => { if (!agenteFixo) fichaDaRevy = { ...(fichaDaRevy ?? {}), cor }; pintarCor(); } });
let voz = null; // a tela de voz, quando o módulo está ligado (ligarVoz, no fim do arquivo)
// Som nenhum por cima do ditado nem da conversa por voz.
calarQuando(() => Boolean(gravador) || Boolean(voz?.ocupada?.()));
const somDeEnvio = () => tocar('enviar', { conversa });
// Fala nova de um turno que acabou: uma vez por texto, nesta aba ou em outra.
const somDeResposta = (id, texto) => tocar('resposta', { conversa: id, chaves: [`r:${id}:${resumoCurto(texto)}`] });
// Conversas esperando o agente: id -> {abortar, pendente, passos}. Cada conversa responde uma vez por vez (o servidor
// trava igual), mas várias andam juntas. `pendente` é a bolha "digitando", que segue viva fora da tela.
const emCurso = new Map();
// Mensagens mandadas ao turno do Claude Code em curso, por conversa (ver "mensagem no meio do turno").
const noMeio = new Map();
// Resposta que chegou com a pessoa em outra conversa (ponto na lista) e envio que falhou lá (volta ao campo ao abrir).
const prontas = new Set(), falhas = new Map();
const ocupada = () => emCurso.has(conversa);
// O card trabalha sem etapa ao vivo na tela (a fase do servidor: testes, PR; a fila; um turno só de resposta): o Parar e o Esc
// valem para ele também (/api/esteira/parar, /api/esteira/na-frente). `parandoCard`: a conversa cujo Parar espera o servidor.
let parandoCard = null;
const cardParavel = () => Boolean(cardAtual?.podeParar && !emCurso.has(conversa));
// Mensagens escritas enquanto a conversa responde: id -> [{texto, skill}]. Saem uma por vez, na ordem, quando a anterior
// termina (respondida ou parada). Erro para a fila daquela conversa até a pessoa retomar. Fica no localStorage
// (sobrevive ao recarregar) e cada item tem dono: a aba que o pôs; ver fila-envio.mjs.
const filas = criarFilas();
// Batida da aba a cada 20 s; a retomada pega itens de uma aba que morreu (recarregar) quando passam os 180 s.
setInterval(() => { filas.bater(); seguirFila(conversa); }, 20_000);
// Aba escondida tem timer contido: bate ao voltar e ao sair (o 'saiu' deixa o id ser reassumido após recarregar).
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { filas.bater(); seguirFila(conversa); } else filas.bater(); });
addEventListener('pagehide', () => filas.sair());
// Outra aba mexeu na fila desta conversa (pôs, mandou, tirou, editou): o desenho acompanha, para nenhuma ação valer sobre um item
// que já não está ali. `key` null: o localStorage inteiro foi limpo.
addEventListener('storage', (e) => { if (conversa && (e.key === null || e.key === filas.chaveDe(conversa))) { pintarFila(); controles(); } });
// Skill chamada com `/`: skills do projeto, a escolhida (chip) e o item destacado no popover.
let skills = [], skillEscolhida = null, achadas = [], destaque = 0;
// slug -> título, para o passo "Usando a skill …" dizer o nome que o dono vê (o slug fica na dica)
const titulosDasSkills = () => Object.fromEntries(skills.filter(s => s?.nome && s.titulo).map(s => [s.nome, s.titulo]));
let audioLigado = false, audioMotivo = '', gravador = null, transcrevendo = false, relogio = null;
const MAX_GRAVACAO_S = 120;
// Histórico no banco (/api/conversas): até 20 {id,titulo,quando,projeto,canal,mensagens}, 100 mensagens cada.
// Só o ponteiro da conversa aberta fica no aparelho: `vb:conversa-atual:<dono>`. A lista antiga do navegador
// (`vb:conversas:<dono>`) é apagada sem importar. Conversa do Telegram ou do WhatsApp abre só para leitura.
const MAX_HIST = 20, MAX_MSGS = 100;
let atuais = [], somenteLeitura = false, canalAtual = null;
// Mensageiros em que o agente conversa fora do painel: a conversa abre só para leitura.
const NOME_CANAL = { telegram: tx('Telegram'), whatsapp: 'WhatsApp' };
const canalDeZap = canal => Object.hasOwn(NOME_CANAL, canal);
const SVG_CANAL = {
  telegram: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M21 4 3 11l6 2 2 6 3-4 5 3Z"/><path d="m9 13 12-9"/></svg>',
  whatsapp: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M3 21l1.6-4.6A8.5 8.5 0 1 1 8 19.4L3 21z"/><path d="M9.2 8.6c0 3.3 2.9 6.2 6.2 6.2l1-1.5-2.1-1-.9.8c-.9-.4-1.8-1.3-2.2-2.2l.8-.9-1-2.1-1.8.7z"/></svg>',
};
// Pedidos do Telegram mostrados na conversa aberta: só em memória, a cópia local do zap vem do banco e não guarda cartão.
let aprovZap = [];
// Pedidos do Claude Code durante o turno: o turno fica parado no "sim", então o cartão entra ao vivo, abaixo do status.
let aprovVivo = [];
// As gravações vão uma de cada vez, na ordem: a última vence no banco.
let gravando = Promise.resolve();
// Anexos ainda não enviados: {id, nome, bytes, formato, estado: 'enviando'|'ok'|'erro', pct, salvo, previa, erro}.
let pend = [];
const MAX_ANEXOS = 10, MAX_ANEXO = 20 * 1048576;
const EXT_ANEXO = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'pdf', 'docx', 'xlsx', 'pptx', 'csv'];
const EXT_IMAGEM = ['png', 'jpg', 'jpeg', 'webp', 'gif'];
// Modo de criação (/conversa?criar=rotina|skill): 'rotina', 'skill' ou null. Vale até a primeira mensagem ser entregue.
let criando = null;
let hist = { ativa: null, itens: [] };
const ocultando = new Set(); // apagadas que esperam o fim do Desfazer (apagarComDesfazer)
// Projeto da conversa aberta (slug ou null) e os projetos ativos {slug: {nome, icone, cor}}. Projeto arquivado some do mapa.
let projetoAtual = null, projetos = {};
// Tela de onde veio o Conversar: {de, skill|pessoa, selo, chips}. Sai com o clique no selo.
let telaAtual = null, exemplosGerais = null;
// Navegador das mensagens: sempre 'meu' (a pessoa vê no próprio Chrome). O botão "PC do escritório" saiu em
// 22 out 2026 até o painel ir para lá; pelo túnel o servidor troca 'meu' por 'escritorio' e o painel mostra os prints.
const navegador = 'meu';
// Modelo e esforço da conversa (/api/agente traz a lista com chave e o padrão: DeepSeek no esforço máximo).
let preferencias = { tecnico: false, escolhas: {} }, modelos = [], padraoModelo = { modelo: null, esforco: null }, modeloAtual = null, esforcoAtual = null, seletorDoServidor = false;
// O menu mostra também o que não roda, apagado e com o aviso do que falta (decisão do dono, 20 dez 2026); `modelos` são os que rodam.
let modelosNoMenu = [];
// Conversa presa a um agente (só o dono): `agenteId` vai em todo envio e no salvar; `agenteFixo` é o registro dele (null com o
// agente apagado, que abre em leitura). Sem agente vale a Revy: nada disso entra no pedido.
let agenteId = null, agenteFixo = null, agenteApagado = false;
let paginaPronta = false; // a abertura (abrir) acabou: agente, lista e conversa já são os desta página
// A abertura quebrou no meio: a conversa que o estado aponta pode não ser a da tela. Enviar nela levaria a mensagem para
// outra conversa (ou para lugar nenhum); o envio fica parado, com o texto no campo, até recarregar.
let aberturaFalhou = false;
// Agente com esteira (o Desenvolvedor): o seletor é o da conversa, só com os modelos que rodam a esteira (o `claude` CLI).
// No Novo pedido a escolha vai na criação do card; na conversa do card ele mostra o que o card gravou, travado; nas outras
// conversas do agente fica escondido, no Claude Code. Os outros agentes escolhem o modelo na conversa, como a Revy.
// Com o chat do Desenvolvedor ligado (esteira.chat), a conversa que não é de um card é o chat de todo agente, com as tarefas dentro
// (chat-tarefas.mjs): modelo, anexo, fila, mensagem no meio e Parar são os de sempre. A de um card continua com a tela dela.
const conversaDeCard = () => cartoes.has(conversa) || situacaoCard.get(conversa) === 'card';
const chatDeTarefas = () => chatLigadoNa(agenteFixo) && !agenteApagado && !conversaDeCard();
const comEsteira = () => Boolean(agenteFixo?.esteira) && !chatDeTarefas();
const daConversa = () => agenteId ? { agente: agenteId } : {};
// O endereço limpo mantém o agente: recarregar a página não pode largar a conversa dele.
const enderecoLimpo = () => location.pathname + (agenteId ? `?agente=${encodeURIComponent(agenteId)}` : '');
let contaFixa = null, contaAtual = null, avisoConta = null; // conta do Claude da conversa (ver recalcularConta)
// "DeepSeek", "Claude", "Claude Haiku": o nome do modelo como o botão do campo o mostra.
function nomeDoModelo(ref) {
  const m = acharModelo(modelos, ref), versao = m?.versoes?.find(v => v.ref === ref);
  return m ? `${m.nome}${versao ? ` ${versao.nome}` : ''}` : String(ref ?? '').split('/').pop();
}
const nomeCurtoModelo = ref => nomeDoModelo(ref).replace(/^Claude /, '');
const ESFORCOS = NOMES_DO_ESFORCO; // os mesmos nomes em todo lugar que escolhe o esforço (seletor-modelo.mjs)
const movimento = () => matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth';
function elemento(tag, texto, classe) {
  const n = document.createElement(tag);
  if (texto !== undefined) n.textContent = texto;
  if (classe) n.className = classe;
  return n;
}
const NOTA_FECHANDO = tx('Terminando: rodando testes e juntando na main…');
const limparFechando = () => { if ($('mensagem-status').textContent === NOTA_FECHANDO) avisar(''); };
function avisar(texto) { $('mensagem-status').textContent = texto; $('mensagem-status').hidden = !texto; }
function expirou(texto) { location.href = '/entrar'; avisar(texto); }
function ajustar() {
  const campo = $('pedido');
  // Vazio, o campo fica com a altura de uma linha: medido com o placeholder, ele cresceria pelo texto de exemplo.
  if (!campo.value) { campo.style.height = ''; return; }
  campo.style.height = 'auto';
  campo.style.height = `${Math.min(campo.scrollHeight, 208)}px`;
}
// "Mensagem para Desenvolvedor"; no celular, só "Mensagem" (o nome não cabe ao lado do seletor).
// No celular o campo divide a linha com o seletor de modelo: o texto longo ficaria cortado no meio.
const textoOcupado = noTurno => (matchMedia('(max-width: 520px)').matches ? (noTurno ? tx('Lê entre passos') : tx('Entra na fila')) : noTurno ? tx('Escreva; ele lê entre um passo e outro…') : tx('Escreva a próxima; ela entra na fila…'));
const paraOAgente = () => (matchMedia('(max-width: 520px)').matches ? tx('Mensagem') : tx`Mensagem para ${agenteFixo?.nome ?? tx('Revy')}`);
function controles() {
  const podeEscrever = Boolean(agente?.disponivel && !somenteLeitura && !agenteApagado);
  // Falar não abre em cima de um turno de texto: as duas escritas disputariam a mesma conversa.
  voz?.bloquear(!podeEscrever || ocupada() || Boolean(agenteId));
  const livre = !ocupada() && podeEscrever;
  // Com resposta em andamento dá para seguir escrevendo: o Enter põe na fila.
  $('pedido').disabled = !podeEscrever;
  // Claude Code trabalhando: o que se escreve vai a ele, que lê na próxima pausa entre passos.
  const noTurno = ouveNoMeio(conversa) && !skillEscolhida && !tarefas.ligada() && !cardAtual;
  if (agenteApagado) $('pedido').placeholder = MOTIVO_APAGADO;
  else if (!somenteLeitura) $('pedido').placeholder = tarefas.dica(atuais.length === 0) || (ocupada() ? textoOcupado(noTurno) : paraOAgente());
  const subindo = pend.some(a => a.estado === 'enviando'), falhou = pend.some(a => a.estado === 'erro');
  // Com o turno em curso, o que está no campo (texto, anexo ou os dois) vai para a fila; o anexo que ainda sobe segura o envio.
  const temTexto = Boolean($('pedido').value.trim()), temAlgo = temTexto || pend.length > 0;
  $('enviar').disabled = ocupada() ? !podeEscrever || subindo || falhou || !temAlgo : !livre || subindo || falhou || !temAlgo || Boolean(criando && !criacao());
  // Com o turno em curso, Enter põe na fila (como no Claude); a fila aparece na conversa. No celular não há Enter: com
  // texto escrito, o botão de enviar volta ao lado do Parar e põe na fila (7 dez 2026).
  $('enviar').hidden = ocupada() && !temAlgo;
  const rotuloEnviar = ocupada() ? (noTurno ? tx('Enviar: ele lê na próxima pausa (Enter)') : tx('Pôr na fila (Enter)')) : tx('Enviar (Enter)');
  $('enviar').title = rotuloEnviar; $('enviar').setAttribute('aria-label', ocupada() && !noTurno ? tx('Pôr mensagem na fila') : tx('Enviar mensagem'));
  // O clipe fica livre durante o turno, em todo agente: o anexo espera no campo e vai junto do próximo envio (fila ou card).
  $('anexar').disabled = !podeEscrever || pend.length >= MAX_ANEXOS;
  // Conversa de card ou "Novo pedido" (esteira do Desenvolvedor): o envio vai para a esteira, nunca para a fila.
  const novo = modoNovoPedido();
  pintarModeloDaEsteira();
  if (cardAtual || novo) {
    const escrito = $('pedido').value.trim();
    // Card cancelado não responde mais: o campo fecha e diz o que fazer. Concluído ainda responde e aceita mais pedido. Com a pergunta do repo aberta, o que se escreve é a resposta.
    const fim = cardAtual?.card.estado === 'cancelado' ? tx('Card cancelado. Abra uma Nova conversa.') : '';
    $('pedido').placeholder = novo ? (matchMedia('(max-width: 520px)').matches ? tx('O que eu faço?') : tx('Novo pedido: o que você quer que eu faça?')) : fim || (temPerguntaAberta(conversa) ? tx('Escolha acima ou escreva sua resposta…') : cardAtual?.card.estado === 'feito' ? tx('Pergunte ou peça mais alguma coisa…') : paraOAgente());
    if (fim) { $('pedido').disabled = true; $('anexar').disabled = true; }
    // O repo não é pré-requisito: o pedido pode nomeá-lo, e sem ele o card pergunta.
    $('enviar').disabled = !podeEscrever || !escrito || subindo || falhou || Boolean(fim);
    $('enviar').hidden = ocupada() && !escrito;
    const rotuloCard = novo ? tx('Enviar o novo pedido (Enter)') : tx('Mandar para o card (Enter)');
    $('enviar').title = rotuloCard; $('enviar').setAttribute('aria-label', novo ? tx('Enviar novo pedido') : tx('Mandar mensagem para o card'));
  }
  for (const id of ['criar-nome', 'criar-hora', 'criar-dias']) $(id).disabled = ocupada();
  $('cancelar').hidden = !ocupada() && !cardParavel();
  // Parar já pedido: o botão espera a resposta (o Claude Code salva o que estava feito antes de responder).
  $('cancelar').disabled = Boolean(emCurso.get(conversa)?.cancelado) || (parandoCard !== null && parandoCard === conversa);
  $('escolher-projeto').disabled = ocupada();
  for (const b of document.querySelectorAll('.cv-sugestoes button')) b.disabled = !livre;
  $('gravar').hidden = !audioLigado;
  $('chat-form').title = !audioLigado ? audioMotivo : '';
  $('gravar').disabled = !gravador && (!podeEscrever || transcrevendo);
  $('gravar').classList.toggle('gravando', Boolean(gravador));
  const rotulo = gravador ? tx('Parar gravação') : transcrevendo ? tx('Transcrevendo áudio…') : tx('Gravar áudio');
  $('gravar').setAttribute('aria-label', rotulo); $('gravar').title = rotulo;
  if (!gravador) $('gravar').querySelector('.cv-mic-t').textContent = transcrevendo ? '…' : '';
  ajustar();
}
// Chip `/nome` no compositor: a skill que vai junto da próxima mensagem.
function escolher(nome) {
  skillEscolhida = nome;
  $('chip-skill').hidden = !nome;
  $('chip-skill').querySelector('span').textContent = nome ? `/${nome}` : '';
  fecharSlash(); controles(); pintarEstadoClaudeCode();
}
function fecharSlash() { achadas = []; $('slash').hidden = true; $('pedido').setAttribute('aria-expanded', 'false'); $('pedido').removeAttribute('aria-activedescendant'); }
function pintarSlash() {
  const lista = $('slash');
  lista.replaceChildren();
  achadas.forEach((sk, k) => {
    const li = elemento('li', undefined, `slash-item${k === destaque ? ' ativo' : ''}`);
    li.id = `slash-${k}`; li.setAttribute('role', 'option'); li.setAttribute('aria-selected', String(k === destaque));
    li.append(elemento('strong', `/${sk.nome}`), elemento('span', sk.descricao));
    li.addEventListener('mousedown', e => { e.preventDefault(); escolher(sk.nome); $('pedido').value = ''; controles(); $('pedido').focus(); });
    lista.append(li);
  });
  lista.hidden = !achadas.length;
  $('pedido').setAttribute('aria-expanded', String(achadas.length > 0));
  if (achadas.length) { $('pedido').setAttribute('aria-activedescendant', `slash-${destaque}`); lista.children[destaque].scrollIntoView({ block: 'nearest' }); }
}
// `/` no começo e sem espaço: filtra as skills pelo que foi digitado.
function atualizarSlash() {
  const m = $('pedido').value.match(/^\/([a-z0-9-]*)$/i);
  if (!m || skillEscolhida || !agente?.disponivel || criando) return fecharSlash();
  const q = m[1].toLowerCase();
  achadas = skills.filter(sk => sk.nome.includes(q));
  destaque = 0; pintarSlash();
}
// O que o formulário de criação manda junto da primeira mensagem, ou null se falta algo.
function criacao() {
  if (criando === 'skill') { const nome = slugDeSkill($('criar-nome').value); return nome ? { tipo: 'skill', nome } : null; }
  const nome = $('criar-nome').value.trim(), horario = horarioCron($('criar-hora').value, $('criar-dias').value);
  return nome && horario ? { tipo: 'rotina', nome, horario } : null;
}
function notaDaCriacao() {
  const nota = $('criar-nota'), dados = criacao();
  nota.classList.toggle('falta', !dados && Boolean($('criar-nome').value.trim()));
  if (criando === 'skill') nota.textContent = dados ? tx`Será salva em Skills/${dados.nome}/SKILL.md.` : tx('Use um nome com letras. Ele vira o nome da pasta da skill.');
  else nota.textContent = dados ? tx`${DIAS.find(([v]) => v === $('criar-dias').value)[1]}, às ${$('criar-hora').value}, no horário de ${CIDADE}.` : tx('Escolha um nome e um horário.');
}
// A tela vazia mostra a apresentação ou, no modo de criação, o formulário.
function inicio() {
  const vazia = atuais.length === 0;
  $('chat-inicio').hidden = !vazia || Boolean(criando);
  $('criar').hidden = !vazia || !criando;
  $('pedido').placeholder = somenteLeitura ? tx`Conversa do ${NOME_CANAL[canalAtual]}: aqui é só leitura. Responda pelo ${NOME_CANAL[canalAtual]}.` : !criando ? tx('Escreva sua mensagem…') : criando === 'skill' ? tx('Explique quando usar a skill e o passo a passo…') : tx('Explique o que a rotina deve fazer e quem recebe o resultado…');
}
function abrirCriacao(tipo) {
  criando = tipo;
  $('criar-titulo').textContent = tipo === 'skill' ? tx('Nova skill') : tx('Nova rotina');
  $('criar-passo').textContent = tipo === 'skill'
    ? (skillsLigado ? tx('Agora explique ao agente, na conversa abaixo, quando a skill deve ser usada e como ela funciona. Ele monta a proposta e mostra aqui na conversa para você aprovar.') : tx('Agora explique ao agente, na conversa abaixo, quando a skill deve ser usada e como ela funciona. Ele monta a proposta e ela chega nas notificações (sino) do painel para você aprovar.'))
    : tx('Agora explique ao agente, na conversa abaixo, o que a rotina deve fazer. Ele monta a proposta e ela chega nas notificações (sino) do painel para você aprovar.');
  $('campo-hora').hidden = $('campo-dias').hidden = tipo === 'skill';
  $('criar-nome').maxLength = tipo === 'skill' ? 64 : 60;
  $('criar-nome').placeholder = tipo === 'skill' ? 'ata-de-reuniao' : tx('Resumo da manhã');
  $('criar-nome').value = '';
  // Vindo de Ajustes, Skills, Nova skill: o nome e o que ela faz já preenchidos, uma vez só.
  if (tipo === 'skill') try {
    const nova = JSON.parse(sessionStorage.getItem('revy-skill-nova'));
    sessionStorage.removeItem('revy-skill-nova');
    if (nova) { $('criar-nome').value = String(nova.nome); if (!$('pedido').value) $('pedido').value = String(nova.faz); }
  } catch { /* segue em branco */ }
  inicio(); notaDaCriacao(); controles();
  if (agente?.disponivel) $('criar-nome').focus();
}
function fecharCriacao() {
  if (!criando) return;
  criando = null;
  history.replaceState(null, '', enderecoLimpo());
  inicio();
}
function chaves() {
  const dono = agente?.dono || 'geral';
  const so = agenteId ? `${dono}:${agenteId}` : dono;
  return { antiga: `vb:conversas:${dono}`, atual: `vb:conversa-atual:${so}`, escolhas: `vb:escolhas:${so}` };
}
// Modelo, esforço, conta e projeto escolhidos à mão na conversa aberta. O banco só a conhece depois da primeira
// resposta: até lá (e no meio do primeiro turno) é daqui que o F5 repõe as escolhas.
function guardarEscolhas() {
  try { localStorage.setItem(chaves().escolhas, JSON.stringify({ id: conversa, em: Date.now(), modelo: modeloAtual, esforco: esforcoAtual, conta: contaFixa, projeto: projetoAtual })); } catch { /* sem armazenamento: o F5 volta ao padrão */ }
}
function lerEscolhas(id, quando) {
  try { return escolhasGuardadas(JSON.parse(localStorage.getItem(chaves().escolhas) || 'null'), id, quando); } catch { return {}; }
}
// O ponteiro da conversa ativa só pode ser lido depois que `agente` chegar: a chave leva o dono.
function lerAtiva() {
  try { const { antiga, atual } = chaves(); localStorage.removeItem(antiga); return localStorage.getItem(atual) || null; } catch { return null; /* sem armazenamento: abre conversa nova */ }
}
function eraDeTarefa(id) { try { return Boolean(id) && localStorage.getItem(`${chaves().atual}:tarefa`) === id; } catch { return false; } }
// A lista vem do banco; banco fora deixa a lista vazia e o aviso na tela.
// A conversa própria de uma tarefa nascida num chat (`doChat`) não é um item da lista: ela abre pelo popup, e a lista acende o chat. O
// servidor só a manda quando a página diz que está com ela (`com`); se o chat foi apagado, ela volta a ser um item como os outros.
const chatDaConversa = new Map();
const doChatVivo = id => { const chat = chatDaConversa.get(id); return chat && !ocultando.has(chat) ? chat : null; };
async function lerHist(doAgente = agenteId, quieto = false, com = chatLigadoNa(agenteFixo) && doAgente === agenteId ? conversa : null) {
  try {
    const { conversas } = await pedir('/api/conversas' + (doAgente ? `?agente=${encodeURIComponent(doAgente)}${com ? `&com=${encodeURIComponent(com)}` : ''}` : ''));
    for (const e of conversas) if (typeof e?.doChat === 'string') chatDaConversa.set(e.id, e.doChat); else chatDaConversa.delete(e?.id);
    const itens = conversas.filter(e => e && typeof e.id === 'string' && Array.isArray(e.mensagens) && !ocultando.has(e.id)).map(e => ({ ...e, projeto: typeof e.projeto === 'string' ? e.projeto : undefined }));
    limparErroDoHist(); return { itens };
  } catch (e) { if (!quieto) { erroDoHist = e.message; avisar(e.message); } return { itens: [] }; }
}
// O erro de leitura do histórico fica na linha de status até o banco responder de novo: uma leitura ou uma gravação que
// dá certo o tira. Só ele: a linha também leva outras notas (NOTA_FECHANDO, erro da abertura), que não são dele.
let erroDoHist = '';
function limparErroDoHist() { if (erroDoHist && $('mensagem-status').textContent === erroDoHist) avisar(''); erroDoHist = ''; }
function gravarHist() {
  try {
    const { atual } = chaves();
    if (hist.ativa) localStorage.setItem(atual, hist.ativa);
    else localStorage.removeItem(atual);
    // A recarga na conversa de uma tarefa: a lista não a traz, e é isto que diz para pedi-la (abrir).
    if (doChatVivo(hist.ativa)) localStorage.setItem(`${atual}:tarefa`, hist.ativa); else localStorage.removeItem(`${atual}:tarefa`);
  } catch { /* sem armazenamento: o ponteiro fica só na memória */ }
}
let naFila = 0;
function enfileirar(url, dados) {
  // A falha vai no toast, o mesmo canal da exclusão que não salvou (avisarNaoSalvo).
  naFila++;
  gravando = gravando.then(() => pedir(url, dados)).then(limparErroDoHist, e => mostrarAviso(tx`Histórico não salvo: ${e.message}`, { ms: 6000 })).finally(() => { naFila--; });
  return gravando;
}
// Versão nova do painel no ar (atualizar.mjs): a página só recarrega sozinha sem turno rodando aqui nem gravação na fila.
window.painelOcupado = () => emCurso.size > 0 || naFila > 0;
function tituloDe(msgs) {
  const primeira = msgs.find(m => m.role === 'user');
  // Conversa aberta por uma rotina: o nome dela fica como título, também quando o dono continua a conversa.
  if (primeira?.rotina?.titulo) return primeira.rotina.titulo;
  const dita = semFormatoDoPainel(primeira?.texto) || '', texto = (lerCitada(dita)?.resposta ?? dita).replace(/\s+/g, ' ').trim();
  return texto ? texto.slice(0, 40) + (texto.length > 40 ? '…' : '') : msgs.some(m => m.resumo) ? tx('Continuação') : tx('Conversa');
}
function quandoRelativo(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const hora = d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
  const agora = new Date();
  const mesmoDia = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  if (mesmoDia(d, agora)) return tx`hoje, ${hora}`;
  const ontem = new Date(agora);
  ontem.setDate(agora.getDate() - 1);
  if (mesmoDia(d, ontem)) return tx`ontem, ${hora}`;
  return `${d.toLocaleDateString(locale, { day: '2-digit', month: '2-digit' })}, ${hora}`;
}
// Arquiva a conversa atual na lista (só quando já tem mensagem do usuário, ou o resumo de uma
// conversa anterior) e salva tudo.
// `escolha`: a pessoa trocou modelo, esforço, conta ou projeto à mão; grava mesmo sem mensagem nova.
function persistir({ escolha = false } = {}) {
  if (!conversa) return;
  hist.ativa = conversa;
  if (escolha) guardarEscolhas();
  // Conversa de card: quem grava as mensagens é o servidor (a esteira); salvar daqui apagaria o que ele escreveu.
  if (cardAtual || cartoes.has(conversa)) { gravarHist(); renderHist(); return; }
  if (atuais.some(m => m.role === 'user' || m.resumo)) {
    const antes = hist.itens.find(e => e.id === conversa);
    // O nome que o dono deu (Renomear) fica; sem ele, o título é o começo da primeira pergunta.
    const entrada = { id: conversa, titulo: antes?.tituloProprio ? antes.titulo : tituloDe(atuais), ...(antes?.tituloProprio && { tituloProprio: true }), quando: new Date().toISOString(), projeto: projetoAtual ?? undefined, modelo: modeloAtual ?? undefined, esforco: esforcoAtual ?? undefined, contaClaude: contaFixa ?? undefined, agente: agenteId ?? undefined, mensagens: atuais.slice(-MAX_MSGS) };
    const i = hist.itens.findIndex(e => e.id === conversa);
    if (i >= 0 && canalDeZap(hist.itens[i].canal)) { gravarHist(); renderHist(); return; }
    salvarEntrada(entrada, { forcar: escolha });
  }
  gravarHist(); renderHist();
}
// Mensagens não lidas que esta tela tirou da conversa e pôs na fila (Mandar, Tentar de novo, as do meio): o banco só apaga o que
// o salvar diz; o que só falta na lista fica lá (ops/empresa/juntar-mensagens.mjs).
const tiradas = new Map();
const tirarDaConversa = (id, textos) => { if (textos.length) tiradas.set(id, [...(tiradas.get(id) ?? []), ...textos].slice(-MAX_MSGS)); };
function levarTiradas(id) { const tirar = tiradas.get(id); tiradas.delete(id); return tirar ? { tirar } : {}; }
function salvarEntrada(entrada, { forcar = false } = {}) {
  if (cartoes.has(entrada.id)) return;
  const r = arquivar(hist.itens, entrada, { maxItens: MAX_HIST, maxMsgs: MAX_MSGS, forcar });
  hist.itens = r.itens;
  // A pergunta ainda sem resposta fica fora do banco: o servidor a grava junto com a resposta (conversas.registrar
  // acrescenta no fim), e gravá-la antes a deixaria duplicada.
  const mensagens = emCurso.has(entrada.id) && entrada.mensagens.at(-1)?.role === 'user' ? entrada.mensagens.slice(0, -1) : entrada.mensagens;
  if (r.mudou && mensagens.length) enfileirar('/api/conversas/salvar', { id: entrada.id, titulo: entrada.titulo, projeto: entrada.projeto ?? null, modelo: entrada.modelo ?? null, esforco: entrada.esforco ?? null, contaClaude: entrada.contaClaude ?? null, ...daConversa(), mensagens, ...levarTiradas(entrada.id) });
}
// Resposta (ou resumo) de uma conversa que não está na tela: entra na cópia dela da lista e vai para o banco.
function anexarFora(id, mensagem) {
  const e = hist.itens.find(x => x.id === id);
  if (!e) return;
  const mensagens = [...e.mensagens, mensagem].slice(-MAX_MSGS);
  salvarEntrada({ ...e, titulo: e.tituloProprio ? e.titulo : tituloDe(mensagens), quando: new Date().toISOString(), mensagens });
  prontas.add(id); renderHist();
}
// Ícone do canal: decorativo, o nome acessível fica no item (ou no span do topo).
function iconeZap(canal = 'telegram') {
  const i = elemento('span', undefined, 'icone-zap');
  i.innerHTML = SVG_CANAL[canal];
  return i;
}
// Selo do topo: some na conversa do painel e, nas de mensageiro, segue o canal.
function pintarCanal() {
  const selo = $('canal-zap');
  selo.hidden = !somenteLeitura;
  if (!somenteLeitura) return;
  const nome = NOME_CANAL[canalAtual];
  selo.setAttribute('aria-label', tx`Conversa do ${nome}, só leitura`);
  selo.title = nome;
  selo.innerHTML = SVG_CANAL[canalAtual];
}
// A lista mora na barra lateral, embaixo do agente aberto (trilho.js), agrupada por dia (barra-lista.mjs).
// Histórico grande fica nas VISIVEIS mais novas (mais a aberta e as respondendo); "Ver mais" mostra tudo e a escolha fica guardada.
const VISIVEIS = 8, CHAVE_TUDO = 'sb-hist-tudo';
let histTudo = (() => { try { return localStorage.getItem(CHAVE_TUDO) === '1'; } catch { return false; } })();
// Renomear: { id, valor } da conversa com o nome em edição. A lista se repinta sozinha (andamento, respostas): o campo e o
// texto voltam no lugar, com o foco, e o blur dessa troca não conta como "sair do campo".
let renomeando = null, repintandoHist = false;
// A lista da barra é só a vista: quebrar ao pintá-la não pode parar quem a chamou. O envio a pinta antes de mandar, e uma
// falha aqui deixava a mensagem fora do campo, sem ir ao servidor (21 dez 2026). A conversa segue; a barra avisa.
function renderHist() {
  try { pintarHist(); } catch (e) {
    repintandoHist = false; console.error(e);
    avisar(tx('A lista de conversas não se atualizou. Recarregue a página para vê-la.'));
  }
}
function pintarHist() {
  const lista = listaHist;
  const comFoco = document.activeElement?.classList?.contains('hist-renomear-campo');
  repintandoHist = true;
  lista.replaceChildren();
  repintandoHist = false;
  const naLista = hist.itens.filter(e => !doChatVivo(e.id)), acesa = doChatVivo(conversa) ?? conversa;
  contaHist.textContent = naLista.length ? String(naLista.length) : '';
  const grupos = conversasPorDia(naLista);
  const ordem = grupos.flatMap(g => g.itens.map(x => x.conversa.id));
  const fica = new Set(histTudo ? ordem : ordem.filter((id, i) => i < VISIVEIS || id === acesa || emCurso.has(id)));
  const escondidas = ordem.length - fica.size, mais = maisHist;
  mais.hidden = ordem.length <= VISIVEIS;
  mais.textContent = histTudo ? tx('Ver menos') : tx`Ver mais (${escondidas})`;
  mais.setAttribute('aria-expanded', String(histTudo));
  for (const { dia, itens: todos } of grupos) {
    const itens = todos.filter(x => fica.has(x.conversa.id));
    if (!itens.length) continue;
    lista.append(elemento('li', dia, 'sb-dia'));
    for (const { conversa: e, hora } of itens) {
      const li = elemento('li', undefined, `hist-item${e.id === acesa ? ' atual' : ''}${emCurso.has(e.id) ? ' respondendo' : prontas.has(e.id) ? ' pronta' : ''}`);
      li.dataset.id = e.id;
      const abrir = elemento('button', undefined, 'hist-abrir');
      abrir.type = 'button';
      if (e.id === acesa) abrir.setAttribute('aria-current', 'true');
      const zap = canalDeZap(e.canal), meta = elemento('span', undefined, 'hist-meta');
      // A bolinha diz o estado pela cor; a dica e o nome do botão dizem em palavras.
      const bola = bolinhas.has(e.id) ? bolinhas.get(e.id) : chatsEsperando.has(e.id) ? 'voce' : emCurso.has(e.id) ? 'trabalhando' : null;
      const nota = prontas.has(e.id) ? tx('resposta nova') : falhas.has(e.id) ? tx('não enviada') : '';
      if (zap) meta.append(iconeZap(e.canal));
      meta.append(elemento('span', hora, 'hist-hora'));
      abrir.append(elemento('span', e.titulo, 'hist-titulo'), meta);
      abrir.setAttribute('aria-label', [e.titulo, zap && NOME_CANAL[e.canal], bola && BOLINHA[bola], nota, quandoRelativo(e.quando)].filter(Boolean).join(', '));
      abrir.title = nota ? `${e.titulo} (${nota})` : e.titulo;
      abrir.addEventListener('click', () => retomar(e.id));
      const apagar = elemento('button', undefined, 'hist-apagar');
      apagar.type = 'button';
      apagar.title = tx('Apagar conversa');
      apagar.setAttribute('aria-label', tx`Apagar a conversa ${e.titulo}`);
      apagar.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/></svg>';
      apagar.addEventListener('click', () => apagarConversa(e.id));
      apagar.hidden = emCurso.has(e.id);
      // Renomear, em todo agente. A conversa de card leva o título do card (Quadro, PR, avisos): ela não tem o lápis.
      const renomear = elemento('button', undefined, 'hist-renomear');
      renomear.type = 'button';
      renomear.title = tx('Renomear conversa');
      renomear.setAttribute('aria-label', tx`Renomear a conversa ${e.titulo}`);
      renomear.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4ZM13.5 6.5l4 4"/></svg>';
      renomear.addEventListener('click', () => comecarRenomear(e.id));
      renomear.hidden = emCurso.has(e.id) || cartoes.has(e.id) || bolinhas.has(e.id);
      if (renomeando?.id === e.id) { li.classList.add('renomeando'); li.append(campoDeRenomear(e)); }
      else li.append(abrir, renomear, apagar);
      if (bola) { const b = elemento('span', undefined, 'hist-bola'); b.dataset.bola = bola; b.title = BOLINHA[bola]; b.setAttribute('aria-hidden', 'true'); li.append(b); }
      lista.append(li);
    }
  }
  if (!naLista.length) lista.append(elemento('li', tx('Nenhuma conversa ainda. Escreva no chat para começar.'), 'sb-nada'));
  // A barra (trilho.js) pode mudar a lista de lugar: o blur dessa mudança também não conta.
  repintandoHist = true;
  mostrarConversas({ agente: agenteId ?? 'revy', caixa: caixaHist, trabalhando: emCurso.size > 0 });
  repintandoHist = false;
  if (renomeando && comFoco) { const c = lista.querySelector('.hist-renomear-campo'); if (c) { c.focus({ preventScroll: true }); c.setSelectionRange(c.value.length, c.value.length); } }
  guardarCedo();
}
// O que a próxima abertura pinta antes da rede (conversa-cedo.js): a lista como está agora, o cabeçalho e o rosto do agente.
// Só depois da abertura (antes dela a lista é a do guardado ou o esqueleto), e uma vez por volta do relógio.
let guardarAgendado = false;
function guardarCedo() {
  if (!paginaPronta || !agente || guardarAgendado) return;
  guardarAgendado = true;
  setTimeout(() => {
    guardarAgendado = false;
    const av = $('chat-inicio').querySelector('#inicio-av'), mais = maisHist; // o rosto só existe na conversa de um agente
    guardarConversaCedo(agenteId ?? 'revy', {
      dono: agente.dono || 'geral', hist: htmlParaGuardar(listaHist), mais: mais.hidden ? '' : mais.textContent,
      cabeca: agenteId ? htmlParaGuardar($('cabeca-agente')) : '', chat: tarefas.guardar(), inicioAv: agenteId && av ? htmlParaGuardar(av) : '',
      inicioNome: agenteId ? $('chat-inicio').querySelector('h2').textContent : '', nome: $('nome-agente').textContent,
      sugestoes: agenteId || telaAtual ? '' : htmlParaGuardar(document.querySelector('.cv-sugestoes')), // os de uma tela de origem não valem para a próxima
      titulo: document.title, esteira: Boolean(esteiraDoAgente()), comChat: chatLigadoNa(agenteFixo),
    });
  }, 0);
}
const esteiraNaUltimaVisita = () => {
  const q = new URLSearchParams(location.search), id = q.get('agente');
  const g = id && !q.has('abrir') ? lerConversaCedo(id) : null;
  return g?.esteira === true ? (g.comChat ? ['cards'] : ['opcoes', 'cards']) : [];
};
function pintarModelo() {
  const sm = $('escolher-modelo'), sv = $('escolher-versao'), se = $('escolher-esforco'), est = comEsteira() ? seletorDaEsteira() : undefined;
  const lista = est ? est.lista : modelosNoMenu, valor = est ? est.valor : modeloAtual, marcado = acharModelo(lista, valor);
  // O que não roda fica no menu, apagado, com o aviso; não dá para escolher. O da conversa continua marcado mesmo assim.
  sm.replaceChildren(...lista.map(m => {
    const o = new Option(m.nome, m.ref, false, m === marcado), aviso = est?.fixo ? null : avisoDoModelo(m);
    if (aviso) { o.dataset.aviso = aviso; o.disabled = m !== marcado; }
    return o;
  }));
  // As versões só do Claude marcado; sem escolha, a de fábrica. O card aberto traz a versão no nome, travada: nada a escolher.
  const versoes = marcado?.versoes ?? [], versao = versoes.some(v => v.ref === valor) ? valor : marcado?.versaoPadrao;
  sv.replaceChildren(...versoes.map(v => new Option(v.nome, v.ref, false, v.ref === versao)));
  sv.value = versao ?? '';
  const esforcos = est ? est.esforcos : acharModelo(modelos, modeloAtual)?.esforcos ?? [];
  se.replaceChildren(...esforcos.map(e => new Option(ESFORCOS[e] ?? e, e, false, e === esforcoAtual)));
  sm.parentElement.hidden = est === null || !lista.length;
  se.parentElement.hidden = sm.parentElement.hidden || Boolean(est) && !esforcos.length;
  // No card aberto o modelo fica e o esforço troca (vale a partir da próxima etapa); card fechado trava os dois.
  const fixo = Boolean(est?.fixo), livre = Boolean(est?.esforcoLivre), esforcoFixo = fixo && !livre;
  sm.disabled = fixo; se.disabled = esforcoFixo || esforcos.length < 2;
  sm.title = fixo ? tx('Fixo neste card') : est ? tx('Modelo do novo pedido') : tx('Modelo desta conversa');
  se.title = esforcoFixo ? tx('Fixo neste card') : livre ? tx('Esforço do card: vale a partir da próxima etapa') : tx('Esforço de raciocínio');
  pintarEstadoClaudeCode();
  seletor.pintar({ visivel: !sm.parentElement.hidden, fixo, esforcoFixo, notaTexto: livre ? tx('Modelo fixo neste card. O esforço vale a partir da próxima etapa.') : fixo ? tx('Fixo neste card.') : '' });
}
// Conta do Claude da conversa (contas ligadas: o estado traz `contas` e `padrao`). `contaFixa` é a escolha à mão ou a
// conta que a conversa já usou (salva no banco); sem ela, a skill do chip e o projeto levam o seletor para a padrão deles.
function contasLigadas() { return Array.isArray(estadoClaudeCode?.contas); }
function contaPara(skill) {
  return contaDaConversa({ contas: estadoClaudeCode?.contas, padrao: estadoClaudeCode?.padrao, escolhida: contaFixa,
    skill: skills.find(s => s.nome === skill)?.contaClaude, projeto: projetos[projetoAtual]?.contaClaude });
}
function recalcularConta() {
  if (!contasLigadas()) { contaAtual = null; avisoConta = null; return; }
  // Conversa de card: a conta foi gravada na criação do card e não muda até o fim dele.
  if (cardAtual) { contaAtual = cardAtual.card.conta ?? null; avisoConta = null; return; }
  ({ conta: contaAtual, aviso: avisoConta } = contaPara(skillEscolhida));
  // A conversa já está fixa numa conta e a skill do chip pede outra: segue na da conversa, mas diz.
  const daSkill = skills.find(s => s.nome === skillEscolhida)?.contaClaude;
  if (!avisoConta && contaFixa && daSkill && daSkill !== contaAtual && estadoClaudeCode.contas.some(c => c.nome === daSkill)) {
    avisoConta = tx`A skill ${skillEscolhida} usa a conta ${nomeDoLogin(daSkill)}; esta conversa está na ${nomeDoLogin(contaAtual)}.`;
  }
}
// O login que vale é o da conta escolhida; sem as contas, o estado único de sempre.
function estadoDaConta() { return (contasLigadas() && estadoClaudeCode.contas.find(c => c.nome === contaAtual)) || estadoClaudeCode; }
function pintarConta() {
  const aviso = $('cc-conta-aviso'), usa = usaConta(modeloAtual), visivel = usa && contasLigadas();
  aviso.hidden = !visivel || !avisoConta;
  if (!visivel) { seletor.pintarContas(usa && estadoClaudeCode?.contasLigadas ? 'carregando' : null); return; }
  // No card, a conta troca quando o servidor deixa (mais de uma, tarefa viva): a troca vai para o card, não para a conversa.
  const sel = $('escolher-conta'), fixa = Boolean(cardAtual) && !cardAtual.card?.podeTrocarConta, contas = estadoClaudeCode.contas;
  // No card, só a conta dele (a que saiu do registro ainda aparece pelo nome); fora dele, todas.
  const doCard = contaAtual ?? 'pessoal', mostradas = fixa ? [contas.find(c => c.nome === doCard) ?? { nome: doCard }] : contas;
  sel.replaceChildren(...mostradas.map(c => new Option(nomeDoLogin(c.nome), c.nome)));
  sel.value = fixa ? doCard : contaAtual; sel.disabled = fixa;
  sel.title = fixa ? tx('Fixo neste card') : tx('Conta do Claude desta conversa');
  const lidas = mostradas.map(c => c.limites?.lidoEm).filter(Number.isFinite); // com várias, vale a leitura mais antiga
  seletor.pintarContas({ itens: mostradas.map(c => usoDaConta(c)), escolhida: sel.value, fixa,
    idade: lendoUso ? tx('Lendo o uso…') : lidas.length ? tx`Uso ${lidoHa(Math.min(...lidas)).toLowerCase()}` : '' });
  aviso.textContent = avisoConta ?? '';
}
// O uso das contas tem um dono só na página: o cartão de limites da barra (limites-cartao.mjs), que consulta o guardado a cada
// minuto e avisa aqui (`limites`). O menu que abre com leitura velha pede a ele que releia (`limites-reler`).
let lendoUso = false;
document.addEventListener('limites', ({ detail }) => {
  lendoUso = detail.lendo;
  if (!contasLigadas()) return;
  for (const c of estadoClaudeCode.contas) {
    const lida = detail.contas.find(x => x.conta === c.nome), janela = id => lida.janelas.find(j => j.id === id);
    if (lida?.lidoEm > (c.limites?.lidoEm ?? 0)) c.limites = { lidoEm: lida.lidoEm, janelas: { cincoHoras: janela('sessao'), seteDias: janela('semana') } };
  }
  pintarConta();
});
function relerUso() {
  if (!seletor.aberto() || !usaConta(modeloAtual) || !contasLigadas()) return;
  const contas = estadoClaudeCode.contas.filter(c => c.estado === 'logado' && (!cardAtual || cardAtual.card?.podeTrocarConta || c.nome === contaAtual)).map(c => c.nome);
  document.dispatchEvent(new CustomEvent('limites-reler', { detail: { contas } }));
}
// Bolinha do Claude Code (logado / login expirou / binário ausente): só aparece com ele escolhido.
// O /api/agente da abertura traz o estado rápido, sem a lista de contas: conversa reaberta no Claude Code (ou página
// recarregada com ele escolhido) ficava sem o seletor da conta. Falta a lista: pede uma vez o estado completo.
let contasPedidas = false;
function pintarEstadoClaudeCode() {
  const el = $('cc-estado'), ligado = ehClaudeCode(modeloAtual);
  if (ligado && !contasPedidas && estadoClaudeCode && !Array.isArray(estadoClaudeCode.contas)) { contasPedidas = true; atualizarEstadoClaudeCode(); }
  // O DeepSeek não tem login: a bolinha (e a lista de contas) é só do Claude Code da assinatura.
  recalcularConta(); pintarConta();
  pintarNavegador();
  // Logado não aparece (spec de 19 dez 2026): só o problema, dentro do menu do seletor, com a dica do que fazer.
  const b = usaConta(modeloAtual) ? bolinha(estadoDaConta()) : null;
  el.hidden = !b || b.chave === 'logado';
  $('seletor').classList.toggle('com-aviso', !el.hidden);
  if (el.hidden) return;
  el.className = `cv-cc-estado ${b.classe}`; el.title = b.dica; el.querySelector('span').textContent = tx`Claude: ${b.rotulo}. ${b.dica}`;
}
// Navegador do Claude Code nesta conversa. Opção fora do ar some da lista, menos a escolha atual (fica desabilitada, com o motivo).
let navegadorAtual = 'nenhum', navegadoresDisp = [];
function pintarNavegador() {
  // Seletor escondido desde 7 dez 2026: toda conversa do Claude Code usa o padrão do servidor (navegadorPadrao: VPS ou app).
  const caixa = $('cc-navegador'), sel = $('escolher-navegador'), visivel = false;
  caixa.hidden = !visivel;
  if (!visivel) return;
  sel.replaceChildren(...navegadoresDisp.filter(n => n.ok || n.id === navegadorAtual).map(n => {
    const o = document.createElement('option');
    o.value = n.id; o.textContent = n.nome;
    if (!n.ok) { o.disabled = true; o.title = n.motivo ?? tx('Indisponível'); }
    return o;
  }));
  sel.value = navegadorAtual;
}
// O navegador da conversa do Claude Code. A escrita não é mais lida: toda conversa tem acesso completo (19 dez 2026).
async function atualizarEscrita() {
  if (!ehClaudeCode(modeloAtual) || !conversa) { navegadoresDisp = []; pintarNavegador(); return; }
  const daConversa = conversa;
  try {
    const e = await pedir(`/api/claude-code/estado?conversa=${encodeURIComponent(daConversa)}`);
    if (conversa !== daConversa) return; // a pessoa trocou de conversa: a resposta é da outra
    navegadorAtual = e.navegador ?? 'nenhum'; navegadoresDisp = Array.isArray(e.navegadores) ? e.navegadores : [];
  } catch { if (conversa !== daConversa) return; navegadoresDisp = []; }
  pintarNavegador();
}
let navegadorPedindo = false;
$('escolher-navegador').addEventListener('change', async (ev) => {
  const sel = ev.target, novo = sel.value, antigo = navegadorAtual, daConversa = conversa;
  navegadorPedindo = true; sel.disabled = true;
  try {
    const r = await pedir('/api/claude-code/navegador', { conversa: daConversa, navegador: novo });
    if (conversa === daConversa) navegadorAtual = r.navegador ?? novo;
  } catch (e) {
    if (conversa === daConversa) { navegadorAtual = antigo; erroDoChat(e.message); }
  } finally {
    navegadorPedindo = false; sel.disabled = false;
    if (conversa === daConversa) pintarNavegador();
  }
});
// Ao focar, refaz a lista: o PC pode ter ligado ou caído desde a última leitura. Não mexe na escrita nem na escolha atual.
$('escolher-navegador').addEventListener('focus', async () => {
  if (navegadorPedindo || !ehClaudeCode(modeloAtual) || !conversa) return;
  const daConversa = conversa;
  try {
    const e = await pedir(`/api/claude-code/estado?conversa=${encodeURIComponent(daConversa)}`);
    if (conversa !== daConversa || navegadorPedindo || !Array.isArray(e.navegadores)) return;
    navegadoresDisp = e.navegadores; pintarNavegador();
  } catch { /* mantém a lista que já está */ }
});
async function atualizarEstadoClaudeCode() {
  try { estadoClaudeCode = await pedir('/api/claude-code/estado'); } catch { estadoClaudeCode = null; }
  pintarModelo(); // o login pode ter mudado: o Claude acende ou apaga no menu (pintarModelo repinta o estado também)
  relerUso();
  atualizarEscrita();
}
// Por que o modelo não roda agora, ou null. Sem chave: o aviso do servidor. O Claude da assinatura sem nenhuma conta logada: o
// mesmo texto da bolinha do login. Sem o estado do login (colaborador, painel sem o Claude), ele não é apagado.
function avisoDoModelo(m) {
  if (m?.disponivel === false) return m.aviso || tx('Não está disponível agora.');
  if (!usaConta(m?.ref) || !estadoClaudeCode) return null;
  if (contasLigadas()) return estadoClaudeCode.contas.some(c => c.estado === 'logado') ? null : tx('Nenhuma conta do Claude está logada. Entre de novo em Ajustes, Modelos.');
  const b = bolinha(estadoClaudeCode);
  return b.chave === 'logado' ? null : b.dica;
}
// Modelo guardado na conversa, se ainda for oferecido; senão o padrão.
// Conversa gravada no antigo "Claude Code (DeepSeek)": num agente sem esteira ele reabre como DeepSeek, que agora roda no gateway.
const modeloGravado = ref => ref === CLAUDE_CODE_DEEPSEEK && !comEsteira() && !modelos.some(m => m.ref === ref) ? padraoModelo.modelo : ref;
// Conversa nova: abre com o último modelo e esforço que a pessoa usou com este agente (guardado no servidor, vale em todo
// aparelho dela). Modelo que não roda mais (sem login, saiu do ar) cai no padrão do agente.
const chaveDaEscolha = () => agenteId || 'revy';
function lembrarEscolha() {
  if (!modeloAtual || !agente) return;
  const chave = chaveDaEscolha(), antes = preferencias.escolhas?.[chave];
  if (antes?.modelo === modeloAtual && (antes.esforco ?? null) === (esforcoAtual ?? null)) return;
  preferencias.escolhas = { ...preferencias.escolhas, [chave]: { modelo: modeloAtual, ...(esforcoAtual && { esforco: esforcoAtual }) } };
  pedir('/api/perfil/preferencias', { escolha: { agente: chave, modelo: modeloAtual, esforco: esforcoAtual ?? null } }).catch(() => {});
}
function usarModelo(modelo, esforco, { nova = false } = {}) {
  // Agente com esteira: o do card, o do Novo pedido ou o Claude Code (escolherNaEsteira). Os outros agentes seguem a regra da
  // Revy: o da conversa, ou o padrão.
  if (comEsteira()) { escolherNaEsteira(); pintarModelo(); return; }
  // A conversa volta no modelo dela se ele ainda roda; senão (e numa conversa nova) o padrão ou o primeiro que dá para escolher.
  const livres = modelos.filter(x => !avisoDoModelo(x));
  if (nova && !modelo) { const l = escolhaLembrada(preferencias.escolhas, chaveDaEscolha(), livres); if (l) { modelo = l.modelo; esforco = l.esforco; } }
  const ref = modeloGravado(modelo), pedido = acharModelo(modelos, ref);
  const m = pedido ?? livres.find(x => x.ref === padraoModelo.modelo) ?? livres[0] ?? null;
  modeloAtual = pedido ? ref : m?.ref ?? null;
  esforcoAtual = m?.esforcos.includes(esforco) ? esforco : m?.ref === padraoModelo.modelo && m.esforcos.includes(padraoModelo.esforco) ? padraoModelo.esforco : m?.padrao ?? null;
  pintarModelo();
}
// Troca de modelo com contexto em cache: o aviso aparece na tela e o seletor só muda no "Trocar".
let trocaPendente = null;
// Só a versão mudou (Opus para Haiku): o esforço fica. Outro modelo abre no esforço padrão dele, ou na versão e no esforço que
// a pessoa usava nele nesta conversa antes de sair (Haiku, DeepSeek, Claude: volta ao Haiku).
const usadoNaConversa = new Map();
function aplicarTroca(ref) {
  const antes = modeloAtual, de = acharModelo(modelos, antes), para = acharModelo(modelos, ref);
  if (de) usadoNaConversa.set(`${conversa}|${de.ref}`, { modelo: antes, esforco: esforcoAtual });
  const volta = de !== para && para?.ref === ref ? usadoNaConversa.get(`${conversa}|${ref}`) : null;
  usarModelo(volta?.modelo ?? ref, de === para ? esforcoAtual : volta?.esforco ?? null);
  avisarTrocaDeMotor(antes); persistir({ escolha: true }); lembrarEscolha();
}
function pedirTroca(ref) {
  const m = acharModelo(modelos, ref), nome = nomeDoModelo(ref);
  const texto = m && ref !== modeloAtual && tecnicoLigado() ? avisoDeTroca(atuais, { ...m, nome }) : null;
  if (!texto) { aplicarTroca(ref); return; }
  trocaPendente = ref; pintarModelo(); seletor.fechar();
  $('troca-texto').textContent = texto; $('troca-sim').textContent = tx`Trocar para ${nome}`;
  $('troca-modelo').hidden = false; $('troca-modelo').focus();
}
function fecharTroca(confirmar = false) {
  const ref = trocaPendente; trocaPendente = null; $('troca-modelo').hidden = true;
  if (confirmar && ref) aplicarTroca(ref);
  if (ref) $('seletor').focus();
}
// Contexto acima da caixa de texto: último turno, cache e custo da conversa (site/publico/contexto.mjs).
// O número vai em destaque e o resto apagado; o leitor de tela recebe a frase inteira.
// O contador do contexto é detalhe técnico: a conversa compacta sozinha perto de 400 mil e segue a mesma, então quem não ligou
// "Mostrar detalhes técnicos" não o vê (pedido do dono, 22 dez 2026).
function pintarContexto() {
  const b = tecnicoLigado() ? barraDeContexto(atuais) : null, caixa = $('contexto');
  caixa.hidden = !b;
  if (!b) return;
  caixa.dataset.nivel = b.nivel ?? '';
  caixa.title = b.texto;
  $('contexto-texto').replaceChildren(...b.partes.map(p => { const item = elemento('span', undefined, 'cv-contexto-parte'); item.dataset.tipo = p.tipo; item.append(elemento('b', p.valor), elemento('span', ` ${p.resto}`, 'cv-contexto-resto')); return item; }));
  $('contexto-texto').setAttribute('aria-label', b.texto);
  $('contexto-medidor').hidden = b.fracao === null;
  $('contexto-cheio').style.width = `${Math.min(100, Math.round((b.fracao ?? 0) * 100))}%`;
  acomodarContexto();
}
// Na mesma linha das pílulas quando cabe; quando o flex quebra, o contexto desce inteiro e alinha à esquerda.
function acomodarContexto() {
  const caixa = $('contexto');
  if (caixa.hidden) return;
  caixa.classList.remove('quebrou');
  const primeira = caixa.parentElement.firstElementChild;
  if (caixa.offsetTop > primeira.offsetTop + primeira.offsetHeight / 2) caixa.classList.add('quebrou');
}
// A linha muda de largura com a janela, e cada pílula com o nome do modelo ou do projeto.
const observarLinha = new ResizeObserver(() => requestAnimationFrame(acomodarContexto));
observarLinha.observe(document.querySelector('.cv-seletores'));
// O projeto da conversa: o item "Usar um projeto" do "+" diz qual, e a etiqueta dele fica no campo (o × tira).
function pintarProjeto() {
  pintarEstadoClaudeCode();
  const chip = $('chip-projeto'), p = projetoAtual ? projetos[projetoAtual] : null;
  const nome = projetoAtual ? (p ? p.nome : `${projetoAtual} (arquivado)`) : tx('nenhum');
  $('projeto-atual').textContent = nome;
  chip.hidden = !projetoAtual;
  chip.classList.toggle('arquivado', Boolean(projetoAtual) && !p);
  chip.style.removeProperty('--cor');
  if (!projetoAtual) return;
  chip.querySelector('.cv-projeto-icone').innerHTML = p ? miolo(p, null) : '·'; chip.querySelector('.cv-projeto-nome').textContent = nome;
  if (p) chip.style.setProperty('--cor', p.cor);
}
// Botão "Projetos" do topo: liga a conversa aberta a um projeto (ou a nenhum). O contexto entra a partir da próxima mensagem.
function pintarMenuProjetos() {
  const ul = $('lista-projetos');
  ul.replaceChildren();
  for (const [slug, p] of [[null, { nome: tx('Sem projeto'), icone: '–' }], ...Object.entries(projetos)]) {
    const li = elemento('li', undefined, `cv-proj-item${slug === projetoAtual ? ' atual' : ''}`);
    li.setAttribute('role', 'option');
    li.setAttribute('aria-selected', String(slug === projetoAtual));
    const icone = elemento('span', slug ? undefined : p.icone, 'cv-projeto-icone');
    if (slug) icone.innerHTML = miolo(p, null);
    li.append(icone, elemento('span', p.nome, 'cv-projeto-nome'));
    if (p.cor) li.style.setProperty('--cor', p.cor);
    li.addEventListener('click', () => escolherProjeto(slug));
    ul.append(li);
  }
  if (!Object.keys(projetos).length) {
    const vazio = elemento('li', tx('Nenhum projeto ainda.'), 'cv-proj-vazio');
    vazio.setAttribute('role', 'presentation');
    ul.append(vazio);
  }
}
function abrirMenuProjetos() {
  if (ocupada()) return;
  pintarMenuProjetos();
  $('lista-projetos').hidden = false;
  $('escolher-projeto').setAttribute('aria-expanded', 'true');
}
function fecharMenuProjetos() {
  $('lista-projetos').hidden = true;
  $('escolher-projeto').setAttribute('aria-expanded', 'false');
}
function escolherProjeto(slug) {
  fecharMenuProjetos(); menuMais.fechar();
  if (ocupada() || slug === projetoAtual) return;
  projetoAtual = slug;
  pintarProjeto(); persistir({ escolha: true }); $('pedido').focus();
}
let grudado = true;
const pertoDoFim = () => { const c = $('conversa'); return c.scrollHeight - c.scrollTop - c.clientHeight < 80; };
// Quem segue o fim (grudado, sem texto no campo) fica no fim: o conteúdo que entrou neste quadro ainda não foi preso pelo
// ResizeObserver, então medir a distância agora dizia "longe do fim", a pintura ancorava a fala de cima e a rolagem descia;
// o evento de rolagem lia isso como a pessoa subindo e soltava o fim (abrir o card com o Fazer rodando parava no meio).
const segueOFim = () => !faltaPergunta() && ((grudado && !escrevendo()) || pertoDoFim());
// Com algo escrito no campo em foco, a conversa não se mexe sozinha: o texto novo avisa pelo botão. Campo vazio é quem mandou
// e espera a resposta: ela rola até aparecer.
const escrevendo = () => { const a = document.activeElement; return Boolean(a === $('pedido') || a?.matches('.cv-perg-livre input')) && a.value.trim() !== ''; };
// Respondeu um cartão e a mesma fala ainda tem pergunta aberta: a conversa fica onde está, nem a resposta que cresce embaixo a
// puxa, para dar para clicar na próxima sem procurar. A última resposta, uma mensagem do campo, o botão do fim, ou descer até o
// fim passando das perguntas, voltam a seguir o fim.
let falaComPerguntas = null;
const perguntasQueFaltam = () => (falaComPerguntas?.isConnected ? [...falaComPerguntas.querySelectorAll('.cv-perg:not(.respondida)')] : []);
const faltaPergunta = () => perguntasQueFaltam().length > 0;
function rolar(forcar = false) {
  const c = $('conversa');
  if (forcar) grudado = true;
  if (grudado && !faltaPergunta() && (forcar || !escrevendo())) {
    // Abrir uma conversa é um salto: animar milhares de pixels não mostra nada e deixa o fim correr enquanto o resto desenha.
    const longe = c.scrollHeight - c.scrollTop - c.clientHeight > c.clientHeight;
    c.scrollTo({ top: c.scrollHeight, behavior: longe ? 'instant' : movimento() });
  }
  else { $('rolar-fim').hidden = false; $('rolar-fim').classList.add('novo'); }
}
// Conteúdo que chega depois (markdown, imagem, cartão de proposta, prévia, opções) muda a altura sem passar por rolar():
// quem está no fim continua no fim. Quem subiu para ler fica onde está. O ResizeObserver pega o que cresce; o que entra
// na lista pega o MutationObserver (o primeiro aviso do ResizeObserver de um nó recém-movido nem sempre vem).
let mudouEm = -Infinity; // quando algo da conversa mudou de tamanho pela última vez
const crescendo = () => escritas.escrevendo || performance.now() - mudouEm < 400;
function fixarNoFim() {
  const c = $('conversa');
  mudouEm = performance.now();
  if (manterAncora()) return;
  if (faltaPergunta()) { $('rolar-fim').hidden = pertoDoFim(); return; }
  if (!grudado || escrevendo() || c.scrollHeight - c.scrollTop - c.clientHeight < 1) return;
  c.scrollTo({ top: c.scrollHeight, behavior: 'instant' });
}
const fimVivo = new ResizeObserver(fixarNoFim);
// Abrir ou fechar um recolhível da conversa (o bloco, um grupo, "Ver erro", o comando, "Ver mais"): o que a pessoa tocou fica
// onde estava e o conteúdo abre para baixo. Sem isso, quem estava no fim era puxado de volta ao fim e o que abriu subia, e para
// fechar era preciso rolar para cima. A âncora vale por um instante (o tempo de o conteúdo entrar e de as imagens medirem).
let ancoraDoToque = null;
const RECOLHIVEL = 'summary:not(.ch-anda > summary), .es-andamento-mais, [data-ver-todos], .cv-ver-mais';
function segurarAncora(el) {
  ancoraDoToque = { el, topo: el.getBoundingClientRect().top, ate: performance.now() + 800 };
  grudado = false; // quem abriu algo para ler não é puxado de volta ao fim pelo próximo passo; voltar ao fim gruda de novo
}
function manterAncora() {
  const a = ancoraDoToque;
  if (!a) return false;
  if (!a.el.isConnected || performance.now() > a.ate) { ancoraDoToque = null; return false; }
  const d = a.el.getBoundingClientRect().top - a.topo;
  if (Math.abs(d) >= 0.5) $('conversa').scrollTop += d;
  return true;
}
function vigiarRecolhiveis(c) {
  c.addEventListener('click', e => { const alvo = e.target.closest?.(RECOLHIVEL); if (alvo && c.contains(alvo) && !e.target.closest('a, button:not(.es-andamento-mais):not([data-ver-todos]):not(.cv-ver-mais)')) segurarAncora(alvo); }, true);
  c.addEventListener('toggle', () => { if (ancoraDoToque) requestAnimationFrame(manterAncora); }, true);
  // O clique de mouse não leva o foco ao recolhível: com ele focado, qualquer tecla depois (o atalho do print, um Shift)
  // acendia o anel de teclado em volta dele. Pelo Tab o foco chega como sempre e o anel aparece.
  c.addEventListener('mousedown', e => { if (e.button === 0 && e.target.closest?.('summary') && c.contains(e.target) && !e.target.closest('a, input, textarea')) e.preventDefault(); });
  // Rolar com a roda ou o dedo é a pessoa mandando: a âncora solta na hora.
  for (const tipo of ['wheel', 'touchstart']) c.addEventListener(tipo, () => { ancoraDoToque = null; }, { passive: true });
}
function vigiarAltura(c) {
  fimVivo.observe(c); // a área também muda: o quadro de entregas abre em cima, o campo cresce embaixo
  for (const n of c.children) fimVivo.observe(n);
  new MutationObserver(ms => {
    let entrou = false;
    for (const m of ms) {
      for (const n of m.removedNodes) if (n.nodeType === 1 && !n.isConnected) fimVivo.unobserve(n);
      for (const n of m.addedNodes) if (n.nodeType === 1) { fimVivo.observe(n); entrou = true; }
    }
    if (entrou) requestAnimationFrame(fixarNoFim);
  }).observe(c, { childList: true });
}
// Texto simples para DOM seguro: parágrafos, listas, citações, blocos de código, negrito, itálico, `código` e link. Nunca innerHTML.
function inline(pai, texto, aberto = false) { montarPedacos(pai, pedacosInline(texto, { aberto })); }
function montarPedacos(pai, pedacos) {
  for (const p of pedacos) {
    if (p.tipo === 'texto') pai.append(p.texto);
    else if (p.tipo === 'codigo') pai.append(elemento('code', p.texto));
    else if (p.tipo === 'link') { const a = elemento('a', p.texto); a.href = p.endereco; a.target = '_blank'; a.rel = 'noopener noreferrer'; pai.append(a); }
    else { const n = elemento(p.tipo === 'negrito' ? 'strong' : 'em'); montarPedacos(n, p.filhos); pai.append(n); }
  }
}
function tabela(alvo, t) {
  const caixa = elemento('div', undefined, 'cv-tabela'), tab = elemento('table'), cab = elemento('thead'), tr = elemento('tr');
  t.cab.forEach((c, k) => { const th = elemento('th'); inline(th, c); th.className = t.alinhos[k]; th.scope = 'col'; tr.append(th); });
  cab.append(tr); tab.append(cab);
  const corpo = elemento('tbody');
  for (const l of t.corpo) {
    const linha = elemento('tr');
    l.forEach((c, k) => { const td = elemento('td'); inline(td, c); td.className = t.alinhos[k]; linha.append(td); });
    corpo.append(linha);
  }
  tab.append(corpo); caixa.append(tab); alvo.append(caixa);
  // Copiar como Markdown ou CSV (spec de 19 dez 2026): o texto vem da tabela lida, não do que a tela desenhou.
  const acoes = elemento('div', undefined, 'cv-tabela-acoes');
  for (const [rotulo, texto, aviso] of [[tx('Copiar como Markdown'), () => tabelaEmMarkdown(t), tx('Tabela copiada como Markdown')], [tx('Copiar como CSV'), () => tabelaEmCsv(t), tx('Tabela copiada como CSV')]]) {
    const b = elemento('button', undefined, 'cv-tabela-copiar'); b.type = 'button';
    b.insertAdjacentHTML('beforeend', ICONE_COPIAR); b.append(elemento('span', tx('Copiar como '), 'cv-so-largo'), rotulo.replace(tx('Copiar como '), ''));
    b.setAttribute('aria-label', rotulo);
    b.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(texto()); mostrarAviso(aviso); } catch { mostrarAviso(tx('Não consegui copiar a tabela.')); }
    });
    acoes.append(b);
  }
  alvo.append(acoes);
  const dica = () => { const m = caixa.scrollWidth - caixa.clientWidth; caixa.classList.toggle('mais-esq', caixa.scrollLeft > 2); caixa.classList.toggle('mais-dir', caixa.scrollLeft < m - 2); };
  caixa.addEventListener('scroll', dica, { passive: true });
  new ResizeObserver(dica).observe(caixa); new ResizeObserver(dica).observe(tab);
}
// "Fonte: Spaces/revy/MEMORY.md · github (...)": o caminho abre o arquivo (o servidor confere o acesso); o resto é texto.
// As fontes de uma resposta viram uma linha só, "N fontes", que abre a lista (sem o "Fonte:" de cada uma).
const ICONE_FONTE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h9l4 4v14H6Z"/><path d="M14 3v5h5M9 13h7M9 17h5"/></svg>';
const ICONE_ABRE = '<svg class="cv-fontes-seta" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>';
// Cada fonte com a inicial do site ou do arquivo num quadradinho (spec de 19 dez 2026): nada é buscado fora do painel.
function letraDe(partes) {
  const i = elemento('span', letraDaFonte(partes.slice(1).map(p => p.caminho ?? p.texto).join(' ')), 'cv-fonte-letra');
  i.setAttribute('aria-hidden', 'true');
  return i;
}
function linhaDeFontes(fontes) {
  const d = elemento('details', undefined, 'cv-fontes'), s = elemento('summary'), ul = elemento('ul');
  s.insertAdjacentHTML('beforeend', ICONE_FONTE); // markup fixo, sem texto de terceiros
  s.append(elemento('span', fontes.length === 1 ? tx('1 fonte') : tx`${fontes.length} fontes`));
  s.insertAdjacentHTML('beforeend', ICONE_ABRE);
  for (const partes of fontes) {
    const li = elemento('li');
    li.append(letraDe(partes));
    for (const parte of partes.slice(1)) {
      if (!parte.caminho) { li.append(parte.texto); continue; }
      const a = elemento('a', parte.texto);
      a.href = `/api/empresa?caminho=${encodeURIComponent(parte.caminho)}`; a.target = '_blank'; a.rel = 'noopener noreferrer';
      li.append(a);
    }
    ul.append(li);
  }
  d.append(s, ul);
  return d;
}
// `aberto`: resposta ainda chegando (marca sem par não aparece solta).
function renderTexto(alvo, texto, { aberto = false } = {}) {
  const { corpo, fontes: todas } = separarFontes(texto), fontes = fontesVisiveis(todas, tecnicoLigado());
  const blocos = corpo.split(/```[^\n]*\n?/);
  blocos.forEach((bloco, k) => {
    if (k % 2) { const pre = elemento('pre'); pre.append(elemento('code', bloco.replace(/\n$/, ''))); alvo.append(pre); return; }
    let lista = null;
    const linhas = bloco.split('\n');
    for (let i = 0; i < linhas.length; i++) {
      const linha = linhas[i];
      const t = lerTabela(linhas, i);
      if (t) { lista = null; tabela(alvo, t); i = t.proximo - 1; continue; }
      if (/^ {0,3}([-*_])(\s*\1){2,}\s*$/.test(linha)) { lista = null; alvo.append(elemento('hr')); continue; }
      if (/^ {0,3}>/.test(linha)) {
        const dentro = [];
        for (; i < linhas.length && /^ {0,3}>/.test(linhas[i]); i++) dentro.push(linhas[i].replace(/^ {0,3}> ?/, ''));
        i--; lista = null;
        const citacao = elemento('blockquote'); renderTexto(citacao, dentro.join('\n'), { aberto }); alvo.append(citacao);
        continue;
      }
      const item = linha.match(/^\s*(?:[-*]|(\d+)[.)])\s+(.*)/);
      if (item) {
        const tipo = item[1] ? 'ol' : 'ul';
        if (!lista || lista.localName !== tipo) { lista = elemento(tipo); alvo.append(lista); }
        // O número escrito vale: lista com linha em branco entre os itens (o spec do card) não recomeça em 1.
        const li = elemento('li'); if (item[1]) li.value = Number(item[1]); inline(li, item[2], aberto); lista.append(li);
        continue;
      }
      lista = null;
      if (!linha.trim()) continue;
      const titulo = linha.match(/^(#{1,4})\s+(.*)/);
      const n = elemento(titulo ? (titulo[1].length <= 2 ? 'h3' : 'h4') : 'p'); inline(n, titulo ? titulo[2] : linha, aberto); alvo.append(n);
    }
  });
  if (fontes.length && !aberto) alvo.append(linhaDeFontes(fontes)); // ainda chegando: as fontes esperam o fim
}
const ICONE_COPIAR = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/></svg>';
function botaoCopiar(texto) {
  const b = elemento('button', undefined, 'cv-icone');
  b.type = 'button'; b.title = tx('Copiar'); b.setAttribute('aria-label', tx('Copiar resposta'));
  b.insertAdjacentHTML('beforeend', ICONE_COPIAR); // markup fixo, sem texto de terceiros
  b.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(texto); b.title = tx('Copiado'); b.setAttribute('aria-label', tx('Copiado')); }
    catch { b.title = tx('Não foi possível copiar'); }
    setTimeout(() => { b.title = tx('Copiar'); b.setAttribute('aria-label', tx('Copiar resposta')); }, 1600);
  });
  return b;
}
const tamanho = b => b < 1024 ? `${b} B` : b < 1048576 ? `${Math.round(b / 1024)} KB` : `${(b / 1048576).toFixed(1).replace('.', ',')} MB`;
const rotaArquivo = nome => `/api/arquivos/${encodeURIComponent(nome)}`;
// Cartão do arquivo gerado pelo agente: selo do formato, nome, tamanho, Baixar e, para PDF e imagem, prévia recolhida.
function cartao(caminho, rotulo) {
  const nome = nomeNoPainel(caminho), c = elemento('div', undefined, 'cv-arquivo');
  const formato = (nome || caminho).split('.').pop().toLowerCase().slice(0, 4);
  const selo = elemento('span', formato.toUpperCase(), 'cv-selo'); selo.style.setProperty('--formato', 'var(--muted)');
  const dados = elemento('div', undefined, 'cv-arquivo-dados'), nm = elemento('span', rotulo || nome || caminho.split('/').pop(), 'cv-arquivo-nome'), meta = elemento('span', nome ? '' : tx('arquivo indisponível no painel'), 'cv-arquivo-meta');
  dados.append(nm, meta);
  const topo = elemento('div', undefined, 'cv-arquivo-topo'); topo.append(selo, dados); c.append(topo);
  if (!nome) { c.classList.add('indisponivel'); return c; }
  const acoes = elemento('div', undefined, 'cv-arquivo-acoes'), baixar = elemento('a', tx('Baixar'), 'cv-baixar');
  baixar.href = rotaArquivo(nome); baixar.setAttribute('download', nome); acoes.append(baixar); topo.append(acoes);
  fetch(`${rotaArquivo(nome)}?info=1`).then(r => r.ok ? r.json() : Promise.reject()).then(i => {
    meta.textContent = tamanho(i.bytes);
    if (!['pdf', 'png', 'jpg', 'jpeg', 'webp'].includes(i.formato)) return;
    const ver = elemento('button', tx('Prévia'), 'cv-previa-botao'); ver.type = 'button'; ver.setAttribute('aria-expanded', 'false');
    let previa = null;
    ver.addEventListener('click', () => {
      if (!previa) {
        previa = i.formato === 'pdf' ? elemento('iframe', undefined, 'cv-previa') : elemento('img', undefined, 'cv-previa');
        previa.hidden = true; previa.src = `${rotaArquivo(nome)}?ver=1`; previa.title = previa.alt = tx`Prévia de ${nome}`; c.append(previa);
      }
      previa.hidden = !previa.hidden; ver.setAttribute('aria-expanded', String(!previa.hidden)); ver.textContent = previa.hidden ? tx('Prévia') : tx('Fechar');
    });
    acoes.prepend(ver);
  }).catch(() => { meta.textContent = tx('arquivo indisponível no painel'); c.classList.add('indisponivel'); acoes.remove(); });
  return c;
}
// ---- Anexos: prints e PDFs no compositor e na mensagem ----
const extDe = nome => (nome.split('.').pop() || '').toLowerCase();
const nomeAmigavel = nome => nome.replace(/^recebido-\d{4}-\d\d-\d\d-/, '');
function anexosValidos(lista) {
  if (!Array.isArray(lista)) return undefined;
  const ok = lista.filter(a => a && typeof a.nome === 'string' && /^recebido-\d{4}-\d\d-\d\d-[\w-]{1,60}\.[a-z0-9]{2,5}$/i.test(a.nome)).map(a => ({ nome: a.nome, formato: extDe(a.nome), bytes: Number(a.bytes) || 0 }));
  return ok.length ? ok : undefined;
}
function miniatura(a) {
  const b = elemento('button', undefined, 'cv-miniatura'), img = elemento('img');
  b.type = 'button'; b.title = b.ariaLabel = tx`Abrir ${nomeAmigavel(a.nome)}`;
  img.src = `${rotaArquivo(a.nome)}?ver=1`; img.alt = nomeAmigavel(a.nome); img.loading = 'lazy';
  b.append(img); b.addEventListener('click', () => ampliar(img.src, img.alt));
  return b;
}
function ampliar(src, alt) {
  $('lightbox-img').src = src; $('lightbox-img').alt = alt;
  if (!$('lightbox').open) $('lightbox').showModal();
}
function seloDe(formato) {
  const selo = elemento('span', formato.toUpperCase().slice(0, 4), 'cv-selo'); selo.style.setProperty('--formato', 'var(--muted)');
  return selo;
}
function pintarAnexos() {
  const ul = $('anexos'); ul.replaceChildren(); ul.hidden = !pend.length;
  for (const a of pend) {
    const imagem = EXT_IMAGEM.includes(a.formato) && a.estado !== 'erro'; // imagem que falhou vira chip com o motivo
    const li = elemento('li', undefined, `cv-anexo ${imagem ? 'cv-anexo-img' : 'cv-anexo-chip'} ${a.estado}`);
    if (imagem) {
      const img = elemento('img'); img.src = a.previa || `${rotaArquivo(a.salvo)}?ver=1`; img.alt = a.nome; li.append(img);
      li.title = a.estado === 'erro' ? `${a.nome}: ${a.erro}` : `${a.nome} · ${tamanho(a.bytes)}`;
    } else {
      const dados = elemento('div', undefined, 'cv-arquivo-dados');
      dados.append(elemento('span', a.nome, 'cv-arquivo-nome'), elemento('span', a.estado === 'erro' ? a.erro : a.estado === 'enviando' ? tx`Enviando ${a.pct}%` : tamanho(a.bytes), 'cv-arquivo-meta'));
      if (a.estado === 'erro') li.title = `${a.nome}: ${a.erro}`;
      if (a.estado === 'erro') li.title = `${a.nome}: ${a.erro}`;
      li.append(seloDe(a.formato), dados);
    }
    if (a.estado === 'enviando') { const barra = elemento('span', undefined, 'cv-anexo-barra'), i = elemento('i'); barra.append(i); barra.style.setProperty('--pct', `${a.pct}%`); li.append(barra); }
    const x = elemento('button', '×', 'cv-anexo-x'); x.type = 'button'; x.ariaLabel = x.title = tx`Remover ${a.nome}`;
    x.addEventListener('click', () => { if (a.previa) URL.revokeObjectURL(a.previa); a.cancelado = true; a.xhr?.abort(); pend = pend.filter(p => p !== a); pintarAnexos(); controles(); });
    li.append(x); ul.append(li);
  }
}
function limparAnexos() { for (const a of pend) { a.cancelado = true; a.xhr?.abort(); if (a.previa) URL.revokeObjectURL(a.previa); } pend = []; pintarAnexos(); }
function subirAnexo(a, arquivo) {
  // O 403 do csrf velho (o painel reiniciou): pega o novo e sobe de novo, uma vez.
  const subir = (base64, deNovo = false) => new Promise((ok, falha) => {
    const xhr = new XMLHttpRequest(); a.xhr = xhr;
    xhr.open('POST', '/api/arquivos/enviar'); xhr.setRequestHeader('Content-Type', 'application/json'); xhr.setRequestHeader('X-Painel-CSRF', csrf);
    xhr.upload.onprogress = e => { if (e.lengthComputable) { a.pct = Math.round(e.loaded / e.total * 100); pintarAnexos(); } };
    xhr.onerror = () => falha(new Error(tx('Sem conexão com o painel.')));
    xhr.onload = () => {
      let r = {}; try { r = JSON.parse(xhr.responseText); } catch { /* resposta sem JSON */ }
      if (xhr.status === 401) { location.href = '/entrar'; return falha(new Error(tx('Sessão encerrada.'))); }
      if (xhr.status === 403 && r.codigo === 'csrf' && !deNovo && !a.cancelado) return renovarCsrf().then(() => subir(base64, true)).then(ok, falha);
      xhr.status === 200 ? ok(r) : falha(new Error(r.erro || tx('Não foi possível enviar.')));
    };
    xhr.send(JSON.stringify({ nome: a.nome, base64 }));
  });
  return emBase64(arquivo).then(base64 => subir(base64)).then(r => { a.salvo = r.nome; a.bytes = r.bytes; a.estado = 'ok'; a.pct = 100; })
    .catch(e => { if (a.cancelado) return; a.estado = 'erro'; a.erro = e.message; })
    .finally(() => { if (!a.cancelado) { pintarAnexos(); controles(); } });
}
function adicionarArquivos(lista) {
  $('chat-erro').hidden = true;
  const problemas = [];
  for (const arquivo of lista) {
    const formato = extDe(arquivo.name), generico = /^image\.\w+$/i.test(arquivo.name);
    const nome = generico ? `print-${new Date().toTimeString().slice(0, 8).replaceAll(':', '')}.${arquivo.type.split('/')[1] || 'png'}` : arquivo.name;
    if (pend.length >= MAX_ANEXOS) { problemas.push(tx`Máximo de ${MAX_ANEXOS} arquivos por mensagem.`); break; }
    if (!EXT_ANEXO.includes(extDe(nome))) { problemas.push(tx`${arquivo.name}: tipo não aceito (use imagem, PDF, Word, Excel, PowerPoint ou CSV).`); continue; }
    if (arquivo.size > MAX_ANEXO) { problemas.push(tx`${arquivo.name}: maior que 20 MB.`); continue; }
    if (!arquivo.size) { problemas.push(tx`${arquivo.name}: arquivo vazio.`); continue; }
    const f = extDe(nome), a = { id: crypto.randomUUID(), nome, bytes: arquivo.size, formato: f, estado: 'enviando', pct: 0, previa: EXT_IMAGEM.includes(f) ? URL.createObjectURL(arquivo) : '' };
    pend.push(a); subirAnexo(a, arquivo);
  }
  pintarAnexos(); controles();
  if (problemas.length) erroDoChat(problemas.join(' '));
}
function marca() {
  const m = elemento('span', undefined, 'cv-marca');
  m.setAttribute('aria-hidden', 'true');
  // Conversa de agente: quem fala é ele, com o rosto dele.
  if (agenteFixo) { m.classList.add('cv-marca-agente'); m.innerHTML = avatarHtml(agenteFixo, 28, 'deco'); ajustarAvatares(m); return m; }
  // O losango do revyagent, igual ao de entrar.html e de conversa.html.
  m.innerHTML = '<svg viewBox="-80 -630 670 670"><path d="M60 -60V-330A190 190 0 0 1 250 -520" fill="none" stroke="currentColor" stroke-width="120" stroke-linecap="round"/><circle cx="440" cy="-520" r="70" fill="currentColor"/></svg>';
  return m;
}
// As falas que tomam o lugar do eco da pergunta respondida (acrescentar) já estavam na tela: desenhá-las não rola a conversa.
let trocandoEco = false;
// Separador de hora entre blocos (spec de 19 dez 2026): "sex., 18 dez · 14:27" no começo e quando muda o dia, "14:37"
// quando passam 10 min. A hora é a gravada (`quando`) ou, na fala que acabou de entrar, a de agora (`data-hora`). Uma
// passada só depois de cada leva de falas: abrir uma conversa desenha todas e separa uma vez.
let separando = false;
function separarDepois() { if (separando) return; separando = true; queueMicrotask(() => { separando = false; pintarSeparadores(); }); }
// Só mexe no separador que mudou: tirar e repor todos faria a leitura pular quando chega fala nova.
function pintarSeparadores() {
  const c = $('conversa'), certos = new Set();
  let antes = null;
  for (const m of c.querySelectorAll(':scope > .cv-msg:not(.digitando)')) {
    const ms = Number(m.dataset.hora ?? m.dataset.quando), rotulo = separadorDeHora(antes, ms), ja = m.previousElementSibling?.classList.contains('cv-quando') ? m.previousElementSibling : null;
    if (rotulo) {
      if (ja && ja.textContent === rotulo) certos.add(ja);
      else { const p = elemento('p', undefined, 'cv-quando'), t = elemento('time', rotulo); t.dateTime = new Date(ms).toISOString(); p.append(t); m.before(p); certos.add(p); }
    }
    if (Number.isFinite(ms) && ms > 0) antes = ms;
  }
  for (const n of c.querySelectorAll(':scope > .cv-quando')) if (!certos.has(n)) n.remove();
  tarefas.encaixar(); // os cartões das tarefas criadas, cada um depois da resposta dele
}
function desenhar(role, texto, pendente = false, skill = null, anexos = [], custo = null) {
  const div = montarFala(role, texto, pendente, skill, anexos, custo);
  div.dataset.hora = String(Date.now()); separarDepois();
  $('conversa').insertBefore(div, $('esteira-ponta')); // a ponta e a fila ficam sempre depois da última mensagem
  travarPerguntas();
  if (!trocandoEco) rolar(role === 'user');
  return div;
}
// A fala pronta, fora da tela: desenhar() a põe na conversa; o eco da pergunta respondida (ecoDaPergunta) também a usa.
function montarFala(role, texto, pendente = false, skill = null, anexos = [], custo = null) {
  const div = elemento('div', undefined, `cv-msg ${role}${pendente ? ' pending' : ''}`);
  // A chave da fala (conversa-lugar.mjs): a releitura acha a mesma fala na tela pelo papel e pelo texto que se vê.
  div._base = baseDaFala(role, texto); div._texto = String(texto ?? '');
  const corpo = elemento('div', undefined, 'cv-corpo');
  if (role === 'user') {
    // Fala do dono é só o que ele escreveu: a instrução que o painel manda junto ao agente nunca aparece aqui.
    texto = semFormatoDoPainel(texto);
    if (skill) corpo.append(elemento('span', `/${skill}`, 'cv-chip'));
    // Resposta de um cartão: a pergunta pequena em cima, a resposta embaixo.
    const citada = lerCitada(texto);
    if (citada) corpo.append(elemento('span', citada.pergunta, 'cv-citada'), citada.resposta);
    else corpo.append(texto);
    if (anexos?.length) {
      const coluna = elemento('div', undefined, 'cv-user-col'), lista = elemento('div', undefined, `cv-anexos${anexos.length === 1 ? ' um' : ''}`);
      for (const a of anexos) lista.append(EXT_IMAGEM.includes(a.formato) ? miniatura(a) : cartao(`/privado/_/arquivos/${a.nome}`, nomeAmigavel(a.nome)));
      coluna.append(lista); if (texto) coluna.append(corpo); div.append(coluna);
    } else div.append(corpo);
  }
  else {
    // Blocos de opções e de rotina, em todo agente (a Revy também): o bloco válido sai do texto e vira cartão.
    const blocos = lerBlocos(comNotas(texto));
    const { texto: limpo, midias } = extrairMedia(blocos.texto);
    let p = blocos.opcoes.length ? null : lerPergunta(limpo);
    // No agente de Prospecção a proposta só se aprova no cartão dela: opção de "aprovar" vinda da fala sai.
    if (agenteFixo?.tipo === 'prospeccao') {
      blocos.opcoes = blocos.opcoes.map(o => ({ ...o, opcoes: semAprovacaoNoChat(o.opcoes) }));
      // Sem a opção, a numeração da fala não bate mais: a resposta vai pelo texto da opção.
      if (p && semAprovacaoNoChat(p.opcoes).length !== p.opcoes.length) p = { ...p, opcoes: semAprovacaoNoChat(p.opcoes), direto: true };
    }
    // A primeira frase vira manchete (spec de 19 dez 2026), só na resposta inteira: a parcial ainda chegando fica como veio.
    const base = p ? p.antes : limpo, curtinha = base.trim().length <= 160 && !base.trim().includes('\n'); // fala curta não ganha manchete
    renderTexto(corpo, pendente || curtinha ? base : manchete(base)); for (const m of midias) corpo.append(cartao(m));
    if (p) { corpo.append(cartaoDePergunta(p, p.direto === true)); if (p.depois) { const d = elemento('div'); renderTexto(d, p.depois); corpo.append(...d.childNodes); } }
    for (const o of blocos.opcoes) corpo.append(cartaoDePergunta(o, true));
    // Fala curta (a intenção, "Li. Estou rodando os testes") vai num balão menor.
    if (!p && !blocos.opcoes.length && !blocos.rotinas.length && !midias.length && limpo.trim().length <= 160 && !limpo.trim().includes('\n')) div.classList.add('curta');
    for (const r of blocos.rotinas) corpo.append(cartaoDeRotina(r));
    if (blocos.rotinas.length) agendarRotinas();
    div.append(marca(), corpo, elemento('div', undefined, 'cv-acoes')); div.querySelector('.cv-acoes').append(botaoCopiar(limpo));
    if (custo && Number.isFinite(custo.valor)) div.querySelector('.cv-acoes').append(elemento('span', `${usd(custo.valor)}${custo.modelo ? ` · ${nomeCurtoModelo(custo.modelo)}` : ''}`, 'cv-custo'));
  }
  return div;
}
const baseDaFala = (role, texto) => `${role}:${textoVisto(role === 'user' ? semMarca(semFormatoDoPainel(String(texto ?? ''))) : texto)}`;
// Pergunta com opções: cada opção responde com um clique; embaixo, o campo para responder com texto.
// `direto` (bloco ```opcoes do agente): a resposta é o texto da opção, sem o número; `varias` deixa marcar mais de uma e enviar juntas.
function cartaoDePergunta({ pergunta, opcoes, varias }, direto = false) {
  const card = elemento('section', undefined, 'cv-perg'), p = { pergunta: pergunta || tx('Escolha uma opção'), opcoes, varias: direto && varias === true && opcoes.length > 1 };
  card._p = p; card._chave = JSON.stringify([p, direto]);
  card.setAttribute('aria-label', p.pergunta);
  const lista = elemento('div', undefined, 'cv-perg-opcoes');
  const enviarMarcadas = elemento('button', tx('Enviar'), 'cv-perg-enviar'); enviarMarcadas.type = 'button'; enviarMarcadas.disabled = true;
  const botoes = [], marcadas = () => opcoes.filter((_, k) => botoes[k].getAttribute('aria-pressed') === 'true');
  opcoes.forEach((o, i) => {
    const b = elemento('button', undefined, 'cv-perg-opcao'); b.type = 'button'; botoes.push(b);
    b.append(elemento('span', p.varias ? '' : String(i + 1), 'cv-perg-n'), elemento('span', o, 'cv-perg-txt'));
    if (p.varias) {
      b.setAttribute('aria-pressed', 'false'); b.classList.add('varias');
      b.addEventListener('click', () => { b.setAttribute('aria-pressed', String(b.getAttribute('aria-pressed') !== 'true')); enviarMarcadas.disabled = !marcadas().length; });
    } else b.addEventListener('click', () => responder(card, direto ? o : `${i + 1}. ${o}`));
    lista.append(b);
  });
  const livre = elemento('form', undefined, 'cv-perg-livre');
  const campo = elemento('input'); campo.type = 'text'; campo.maxLength = 4000 - citarPergunta(p.pergunta, '').length; campo.placeholder = tx('Outra resposta…'); campo.setAttribute('aria-label', tx('Responder com texto'));
  const ir = elemento('button', '↑', 'cv-perg-ir'); ir.type = 'submit'; ir.setAttribute('aria-label', tx('Enviar resposta')); ir.disabled = true;
  campo.addEventListener('input', () => { ir.disabled = !campo.value.trim(); });
  livre.addEventListener('submit', e => { e.preventDefault(); responder(card, campo.value); });
  livre.append(campo, ir);
  enviarMarcadas.addEventListener('click', () => responder(card, juntarEscolhas(opcoes, marcadas())));
  const dita = elemento('p', undefined, 'cv-perg-dita'); dita.hidden = true;
  card.append(elemento('div', p.pergunta, 'cv-perg-q'));
  if (opcoes.length) card.append(lista);
  if (p.varias) card.append(enviarMarcadas);
  card.append(dita, livre);
  return card;
}
// O que cada pergunta da tela já teve de resposta sai das mensagens (estadoDasPerguntas), inclusive as que ainda esperam na fila e
// as que estão a caminho do turno: tirada da fila, ou recusada, a mensagem some daqui e o cartão abre de novo.
const respostasACaminho = new Set(); // { id: conversa, texto }, do clique até o servidor dizer onde a resposta ficou
function lerPerguntasDaTela() {
  const falas = [], cards = [];
  for (const el of $('conversa').querySelectorAll(':scope > .cv-msg')) {
    const dono = el.classList.contains('user'), dela = dono ? [] : [...el.querySelectorAll('.cv-perg')];
    cards.push(...dela);
    falas.push({ role: dono ? 'user' : 'assistant', texto: dono ? semFormatoDoPainel(el._texto) : el._texto, perguntas: dela.map(c => c._p), vale: !el.matches('.nao-lida, .tirada, .cv-da-rotina') });
  }
  for (const x of [...filas.itens(conversa), ...[...respostasACaminho].filter(x => x.id === conversa)]) falas.push({ role: 'user', texto: x.texto });
  const ler = (mais = []) => estadoDasPerguntas([...falas, ...mais], { nota: notaDeTirada, qualquer: Boolean(cardAtual) });
  return { cards, estados: ler(), com: texto => ler([{ role: 'user', texto }]) };
}
let abrindoConversa = false; // as falas entram uma a uma: as perguntas são lidas uma vez, no fim
function travarPerguntas() {
  if (abrindoConversa || !$('conversa').querySelector('.cv-perg')) return;
  const { cards, estados } = lerPerguntasDaTela();
  cards.forEach((c, i) => pintarCartaoDePergunta(c, estados[i]));
}
// A respondida mostra a escolha e trava; a que ficou para trás (já há perguntas mais novas) segue clicável, sem chamar atenção.
function pintarCartaoDePergunta(card, { respondida, resposta, escolhidas, repetida, antiga }) {
  const fechada = respondida || repetida || somenteLeitura || agenteApagado, estado = JSON.stringify([fechada, antiga, escolhidas, resposta]);
  if (card._estado === estado) return;
  card._estado = estado;
  // O foco fica no cartão (o leitor de tela diz a pergunta e a resposta, e o Tab segue para a próxima), nunca no corpo da página.
  if (fechada && card !== document.activeElement && card.contains(document.activeElement)) { card.tabIndex = -1; card.focus({ preventScroll: true }); }
  card.classList.toggle('respondida', fechada); card.classList.toggle('antiga', antiga && !fechada);
  card.querySelectorAll('.cv-perg-opcao').forEach((b, k) => {
    const escolhida = escolhidas.includes(k);
    b.disabled = fechada; b.classList.toggle('escolhida', escolhida);
    if (escolhida) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
    if (card._p.varias && respondida) b.setAttribute('aria-pressed', String(escolhida));
  });
  for (const n of card.querySelectorAll('.cv-perg-livre, .cv-perg-enviar')) n.hidden = fechada;
  const dita = card.querySelector('.cv-perg-dita'), escrita = escolhidas.length ? '' : resposta;
  dita.textContent = escrita; dita.hidden = !escrita;
  const com = escrita || escolhidas.map(k => card._p.opcoes[k]).join(', ');
  card.setAttribute('aria-label', com ? tx`${card._p.pergunta} Respondida: ${com}` : card._p.pergunta);
}
// A resposta dada pelo cartão é uma mensagem como a do campo, sem passar por ele: o rascunho e os anexos ficam onde estão. Com o
// agente trabalhando ela vai ao turno (ou à fila, quando ele não ouve no meio). Nunca passa pelo "sim" digitado, que aprova um pedido.
function responder(card, resposta) {
  resposta = resposta.trim();
  if (!resposta || card.classList.contains('respondida') || voz?.ocupada?.()) return;
  const id = conversa;
  if (cardAtual) { if (!ocupada()) enviarAoCard(resposta, false, null, true); return; } // conversa de tarefa: como sempre
  if (aberturaFalhou) return erroDoChat(tx('A conversa não abriu direito, então a resposta não foi enviada. Recarregue a página e responda de novo.'));
  const incerto = cardIncerto();
  if (incerto || !agente?.disponivel) return erroDoChat(incerto || tx('Agente indisponível'));
  // A única pergunta aberta, na última fala, com a conversa parada: vai só a resposta. Fora disso (outra aberta, a conversa andou,
  // o agente trabalhando, um texto livre que ninguém saberia de qual pergunta é), ela leva a pergunta.
  const { cards, estados, com } = lerPerguntasDaTela(), k = cards.indexOf(card), abertas = estados.filter(e => !e.respondida && !e.repetida).length;
  const sozinha = abertas === 1 && !ocupada() && !filas.itens(id).length && com(resposta)[k].escolhidas.length > 0;
  const item = { texto: sozinha ? resposta : citarPergunta(card._p.pergunta, resposta), skill: null, anexos: [] };
  falaComPerguntas = card.closest('.cv-msg');
  if (!ocupada()) return enviar(null, { ...item, doCartao: true });
  somDeEnvio();
  if (ouveNoMeio(id)) return enviarNoMeio(id, { ...item, doCartao: true });
  soltarFila(id); filas.por(id, item);
  pintarFila(); controles(); rolar(true);
}
function digitando(naTela = true) {
  const div = elemento('div', undefined, 'cv-msg assistant digitando');
  div.dataset.desde = String(Date.now()); // começo do turno: o cartão conta o tempo daqui
  const corpo = elemento('div', undefined, 'cv-corpo');
  const bolhas = elemento('span', undefined, 'typing-dots');
  for (let i = 0; i < 3; i++) { const b = document.createElement('span'); b.setAttribute('aria-hidden', 'true'); bolhas.append(b); }
  bolhas.append(elemento('span', tx('O agente está digitando…'), 'visually-hidden'));
  const vivo = elemento('div', undefined, 'cv-vivo'); vivo.setAttribute('aria-live', 'polite');
  // O texto que o Claude Code ainda está escrevendo fica fora do aria-live: o leitor de tela não relê cada pedaço.
  corpo.append(vivo, elemento('div', undefined, 'cv-parcial'), bolhas);
  div.append(marca(), corpo);
  if (naTela) { $('conversa').append(div); rolar(); }
  return div;
}

// Proposta de rotina do agente (bloco ```rotina): o servidor já a pôs na fila (o sino mostra a mesma); aqui ela vira cartão
// com Criar e Descartar, que usam as rotas do sino. O estado vem do servidor (pendente, criada ou não criada), então vale
// ao recarregar e quando a decisão foi tomada no sino. Texto do agente entra só por textContent.
const normaliza = t => String(t ?? '').trim().replace(/\s+/g, ' ');
function cartaoDeRotina(r) {
  const card = elemento('section', undefined, 'cv-rotina');
  card.dataset.estado = 'carregando'; card.setAttribute('aria-label', tx('Proposta de rotina')); card._r = r;
  return card;
}
function pintarRotina(card, estado, dados = {}) {
  const r = card._r, nome = dados.nome || r.nome || tx('Nova rotina');
  card.dataset.estado = estado; card.replaceChildren();
  if (estado === 'criada' || estado === 'nao-criada') {
    card.classList.add('encerrada');
    card.append(elemento('p', estado === 'criada' ? tx`Rotina criada · ${nome}` : tx('Rotina não criada'), estado === 'criada' ? 'cv-rotina-feita' : 'cv-rotina-nota'));
    return;
  }
  card.classList.remove('encerrada');
  if (estado === 'pendente') card.dataset.id = dados.id;
  const linhas = elemento('dl', undefined, 'cv-rotina-linhas');
  if (Array.isArray(dados.evento)) for (const [rotulo, texto] of dados.evento) linhas.append(elemento('dt', rotulo), elemento('dd', texto));
  else linhas.append(elemento('dt', tx('Quando')), elemento('dd', dados.quandoTexto || r.horario));
  linhas.append(elemento('dt', tx('O que roda')), elemento('dd', r.pedido));
  card.append(elemento('div', nome, 'cv-rotina-nome'), linhas);
  if (estado === 'pendente') card.append(elemento('p', tx('Sugestão do agente. Confira antes de criar.'), 'cv-rotina-dica'));
  if (estado === 'pendente') {
    const pe = elemento('div', undefined, 'cv-rotina-pe');
    const criar = elemento('button', tx('Criar'), 'cv-rotina-sim'), descartar = elemento('button', tx('Descartar'), 'cv-rotina-nao');
    for (const b of [criar, descartar]) b.type = 'button';
    const aviso = elemento('p', undefined, 'cv-rotina-aviso'); aviso.setAttribute('role', 'status');
    criar.addEventListener('click', () => decidirRotina(card, 'criar'));
    descartar.addEventListener('click', () => decidirRotina(card, 'descartar'));
    pe.append(criar, descartar); card.append(pe, aviso);
  } else if (estado === 'erro') card.append(elemento('p', tx('Não consegui conferir esta proposta agora.'), 'cv-rotina-aviso'));
  else if (estado === 'desconhecida') card.append(elemento('p', tx('Esta proposta não está mais na fila.'), 'cv-rotina-aviso'));
}
async function decidirRotina(card, acao) {
  const botoes = [...card.querySelectorAll('button')], aviso = card.querySelector('.cv-rotina-aviso');
  // O botão clicado mostra o anel e o que está acontecendo até o servidor responder; no erro volta ao rótulo dele.
  const clicado = card.querySelector(acao === 'criar' ? '.cv-rotina-sim' : '.cv-rotina-nao'), rotulo = clicado.textContent;
  botoes.forEach(b => { b.disabled = true; }); aviso.textContent = '';
  clicado.setAttribute('aria-busy', 'true'); clicado.innerHTML = anelHtml(16); clicado.append(acao === 'criar' ? tx('Criando…') : tx('Descartando…'));
  try {
    await pedir(`/api/fila/${acao === 'criar' ? 'aprovar' : 'recusar'}`, { id: card.dataset.id });
    pintarRotina(card, acao === 'criar' ? 'criada' : 'nao-criada', { nome: card._nome });
  } catch (e) { aviso.textContent = e.message; clicado.removeAttribute('aria-busy'); clicado.textContent = rotulo; botoes.forEach(b => { b.disabled = false; }); agendarRotinas(); }
}
// Skill proposta na conversa (módulo guardarSkill): o servidor já a pôs na fila (o sino mostra a mesma); aqui ela vira cartão
// depois da fala do agente que a trouxe, com Aprovar e Ajustar. Nome, quando e conteúdo entram só por textContent. O módulo
// desligado (campo do /api/agente) não pede nada e a tela fica como era.
let skillsLigado = false, skillsAgendadas = false;
const ENCERRADA_SKILL = { recusada: tx('Não guardada'), expirada: tx('Venceu sem resposta'), substituida: tx('Trocada por uma versão nova') };
function cartaoDeSkill(s) {
  const card = elemento('section', undefined, 'cv-skill'); card.dataset.id = s.id; card.dataset.estado = s.estado; card.setAttribute('aria-label', tx('Proposta de skill'));
  if (s.estado === 'aprovada') { card.classList.add('encerrada'); card.append(elemento('p', tx('Skill guardada · vale para todos os agentes'), 'cv-skill-feita')); return card; }
  if (ENCERRADA_SKILL[s.estado]) { card.classList.add('encerrada'); card.append(elemento('p', `${ENCERRADA_SKILL[s.estado]} · ${s.nome}`, 'cv-skill-nota')); return card; }
  const quando = elemento('p', undefined, 'cv-skill-linha');
  quando.append(elemento('span', tx('Quando usar'), 'cv-skill-rotulo'), elemento('span', s.quando, 'cv-skill-quando'));
  const pre = elemento('pre', undefined, 'cv-skill-md'); pre.textContent = s.conteudo; pre.tabIndex = 0;
  card.append(elemento('div', tx('Proposta de skill'), 'cv-skill-topo'), elemento('div', s.nome, 'cv-skill-nome'), quando, pre);
  if (s.estado !== 'pendente') return card;
  if (!s.podeAprovar) { card.append(elemento('p', tx('Enviada ao dono para aprovar.'), 'cv-skill-dica')); return card; }
  const pe = elemento('div', undefined, 'cv-skill-pe'), aprovar = elemento('button', tx('Aprovar'), 'cv-skill-sim'), ajustar = elemento('button', tx('Ajustar'), 'cv-skill-nao'), recusar = elemento('button', tx('Não guardar'), 'cv-skill-nao');
  for (const b of [aprovar, ajustar, recusar]) b.type = 'button';
  const aviso = elemento('p', undefined, 'cv-skill-aviso'); aviso.setAttribute('role', 'status');
  aprovar.addEventListener('click', () => aprovarSkill(card, s));
  ajustar.addEventListener('click', () => { $('pedido').value = tx`Ajuste na skill ${s.nome}: `; controles(); $('pedido').focus(); $('pedido').setSelectionRange($('pedido').value.length, $('pedido').value.length); });
  recusar.addEventListener('click', () => recusarSkill(card, s));
  pe.append(aprovar, ajustar, recusar); card.append(pe, aviso);
  return card;
}
async function aprovarSkill(card, s) {
  const botoes = [...card.querySelectorAll('button')], aviso = card.querySelector('.cv-skill-aviso');
  botoes.forEach(b => { b.disabled = true; }); aviso.textContent = '';
  try { await pedir('/api/fila/aprovar', { id: s.id }); card.replaceWith(cartaoDeSkill({ ...s, estado: 'aprovada' })); }
  catch (e) { aviso.textContent = e.message; botoes.forEach(b => { b.disabled = false; }); }
}
// O motivo fixo é o que o servidor e a tool recusou_skill reconhecem como o "não" dado na conversa: anota uma linha só.
async function recusarSkill(card, s) {
  const botoes = [...card.querySelectorAll('button')], aviso = card.querySelector('.cv-skill-aviso');
  botoes.forEach(b => { b.disabled = true; }); aviso.textContent = '';
  try { await pedir('/api/fila/recusar', { id: s.id, motivo: tx('recusada na conversa') }); card.replaceWith(cartaoDeSkill({ ...s, estado: 'recusada' })); }
  catch (e) { aviso.textContent = e.message; botoes.forEach(b => { b.disabled = false; }); }
}
function agendarSkills() { if (!skillsLigado || skillsAgendadas) return; skillsAgendadas = true; setTimeout(hidratarSkills, 0); }
let skillsChave = '';
async function hidratarSkills() {
  skillsAgendadas = false;
  const id = conversa;
  if (!skillsLigado || !id || somenteLeitura) return;
  let r;
  try { r = await pedir(`/api/fila/skills?conversa=${encodeURIComponent(id)}`); } catch (e) { if (e.status === 404) skillsLigado = false; return; }
  if (id !== conversa || !Array.isArray(r?.skills)) return;
  const lista = r.skills.filter(s => s && typeof s.id === 'string' && typeof s.nome === 'string' && typeof s.conteudo === 'string');
  // Decidindo agora: não repinta por cima.
  if ($('conversa').querySelector('.cv-skill button:disabled')) return;
  // Mesmo conjunto de id:estado e os cartões ainda na tela: não recria (perderia o foco e a rolagem do texto).
  const chave = lista.map(s => `${s.id}:${s.estado}`).join('|');
  if (chave === skillsChave && $('conversa').querySelectorAll('.cv-skill').length === lista.length) return;
  skillsChave = chave;
  const divs = [...$('conversa').querySelectorAll('.cv-msg')];
  $('conversa').querySelectorAll('.cv-skill').forEach(n => n.remove());
  const ultimo = new Map();
  for (const s of lista) {
    const card = cartaoDeSkill({ ...s, quando: String(s.quando ?? '') }), i = ancoraDaAprovacao(atuais, s.criado);
    if (i < 0 || !divs[i] || !atuais.some(m => Number.isFinite(m.quando))) $('conversa').insertBefore(card, $('esteira-ponta'));
    else (ultimo.get(i) ?? divs[i]).after(card);
    if (i >= 0) ultimo.set(i, card);
  }
  if (lista.length) rolar();
}
addEventListener('focus', agendarSkills);

let rotinasAgendadas = false;
function agendarRotinas() { if (rotinasAgendadas) return; rotinasAgendadas = true; setTimeout(hidratarRotinas, 0); }
async function hidratarRotinas() {
  rotinasAgendadas = false;
  const cards = [...$('conversa').querySelectorAll('.cv-rotina')].filter(c => ['carregando', 'pendente', 'erro'].includes(c.dataset.estado));
  if (!cards.length) return;
  let l;
  try { l = await pedir(`/api/agentes/rotinas?id=${encodeURIComponent(agenteId ?? 'revy')}`); } catch { for (const c of cards) if (c.dataset.estado === 'carregando') pintarRotina(c, 'erro'); return; }
  const acha = (lista, r) => lista.find(x => normaliza(x.pedido) === normaliza(r.pedido) && normaliza(x.horario) === normaliza(r.horario));
  for (const c of cards) {
    if (c.querySelector('button:disabled')) continue; // decidindo agora
    const pend = acha(l.pendentes ?? [], c._r), feita = pend ? null : acha(l.criadas ?? [], c._r);
    c._nome = (pend ?? feita)?.nome ?? undefined;
    if (pend) { if (c.dataset.estado !== 'pendente' || c.dataset.id !== pend.id) pintarRotina(c, 'pendente', pend); }
    else if (feita) pintarRotina(c, 'criada', feita);
    else pintarRotina(c, 'desconhecida');
  }
  rolar(); // o cartão cresceu: quem está no fim continua no fim
}
// Voltou à aba: a decisão pode ter sido tomada no sino.
addEventListener('focus', () => { if ($('conversa').querySelector('.cv-rotina[data-estado="pendente"], .cv-rotina[data-estado="erro"]')) agendarRotinas(); });

// Agente criado agora: na primeira abertura, sem mensagens, ele fala primeiro. O pedido é escondido (o servidor o monta e
// marca "já se apresentou" antes de rodar); pelo mesmo caminho e modelo de uma mensagem normal, sem mensagem do dono na tela.
// Sem modelo que rode (o aviso do topo já diz), ela espera a próxima abertura.
let semModelo = false;
const podeApresentar = () => Boolean(agenteFixo?.faltaSeApresentar && !agenteApagado && agente?.disponivel && !semModelo && !somenteLeitura && !cardAtual && !esteiraDoAgente() && !criando && atuais.length === 0 && conversa && !ocupada());
async function apresentar() {
  if (!podeApresentar()) return;
  const id = conversa, abortar = new AbortController();
  agenteFixo.faltaSeApresentar = false;
  const pendente = digitando(), passos = acompanhar(pendente, id);
  emCurso.set(id, { abortar, pendente, passos, claudeCode: ehClaudeCode(modeloAtual) }); controles(); renderHist();
  try {
    const corpo = ehClaudeCode(modeloAtual)
      ? { ...corpoDoClaudeCode({ texto: undefined, conversa: id, esforco: esforcoAtual, conta: contasLigadas() ? contaPara(null).conta : undefined, anexos: [], modelo: modeloAtual, agente: agenteId }), apresentacao: true }
      : { conversa: id, ...daConversa(), navegador, ...(modeloAtual && { modelo: modeloAtual, esforco: esforcoAtual }), apresentacao: true };
    const r = await pedir(rotaDaMensagem(modeloAtual), corpo, abortar.signal);
    await concluir(id, r, { passos, pendente, guardados: [] });
    // A primeira fala é lida do começo, não do fim (a pergunta com opções vem logo depois).
    if (conversa === id) { grudado = false; $('conversa').scrollTo({ top: 0 }); }
  } catch (e) {
    passos.parar(); pendente.remove(); emCurso.delete(id);
    // 409: outra aba já fez a apresentação; as outras falhas devolvem a marca no servidor, e a próxima abertura tenta de novo.
    if (e.status !== 409 && e.name !== 'AbortError' && conversa === id) erroDoChat(e.message);
  } finally { renderHist(); controles(); inicio(); }
}
// Passos e pensamento do turno (ops/agente/passos.mjs): ao vivo na mensagem pendente, recolhidos na final.
function passosValidos(m) {
  // A linha "o painel reiniciou" (retomar-chat.mjs) vai junto, para a conversa gravada e a recarregada ainda a mostrarem.
  const reinicio = p => (p?.reinicio === 'seguiu' || p?.reinicio === 'retomou' ? p.reinicio : null);
  const passos = Array.isArray(m.passos) ? m.passos.filter(p => p && (typeof p.rotulo === 'string' || reinicio(p) || (typeof p.texto === 'string' && p.texto))).slice(0, 200).map(p => typeof p.texto === 'string' && p.texto ? { texto: p.texto.slice(0, 8000), ok: true } : reinicio(p) ? { reinicio: reinicio(p), ok: true } : passoParaGravar(p, m.t0)) : []; // a saída fica só na tela, não vai pro banco; só a resposta de outro agente é guardada
  const pensamento = typeof m.pensamento === 'string' ? m.pensamento.slice(0, 8000) : '';
  const aprovacoes = Array.isArray(m.aprovacoes) ? m.aprovacoes.map(aprovacaoValida).filter(Boolean).slice(-10) : [];
  const prints = Array.isArray(m.prints) ? m.prints.filter(n => typeof n === 'string' && PRINT.test(n)).slice(-MAX_PRINTS) : [];
  // Duração do turno e se ele foi parado, para o cartão. Histórico de antes de 2 dez só tem o texto do Parar.
  const duracaoDoTurno = Number.isFinite(m.duracao) && m.duracao >= 0 ? Math.round(m.duracao) : null;
  const parado = paradoDe(m);
  // Trace: as chamadas ao modelo e o resumo do motor (trace.mjs); o `ini` de cada passo vai no próprio passo.
  const trace = traceValido(m.trace);
  return { ...(passos.length && { passos }), ...(trace && { trace }), ...(pensamento && { pensamento }), ...(aprovacoes.length && { aprovacoes }), ...(prints.length && { prints }), ...(duracaoDoTurno != null && { duracao: duracaoDoTurno }), ...(parado && { parado: true }) };
}
// Cartão de aprovação (ops/aprovacao/aprovacao.mjs), abaixo da fala do agente. Pendente pulsa e conta o tempo;
// Aceitar/Recusar decidem no painel e mandam a mensagem visível para o agente retomar.
function cartaoDeAprovacao(a) {
  const card = elemento('section', undefined, 'cv-aprov');
  card.dataset.id = a.id; card.setAttribute('aria-label', tx`Pedido de aprovação: ${txDado(a.titulo)}`);
  const topo = elemento('div', undefined, 'cv-aprov-topo'); topo.append(elemento('span', undefined, 'cv-aprov-pulso'), elemento('span', undefined, 'cv-aprov-selo'));
  const linhas = elemento('dl', undefined, 'cv-aprov-linhas');
  for (const [r, v] of [...a.detalhes, ...(a.onde ? [[tx('Onde'), txDado(a.onde)]] : [])]) linhas.append(elemento('dt', txDado(r)), elemento('dd', r === 'Quem pode ver' ? txDado(v) : txData(v)));
  const pe = elemento('div', undefined, 'cv-aprov-pe');
  const aceitar = elemento('button', tx('Aceitar'), 'cv-aprov-sim'), recusar = elemento('button', tx('Recusar'), 'cv-aprov-nao');
  aceitar.type = recusar.type = 'button';
  aceitar.addEventListener('click', () => decidirAprovacao(a.id, 'aceitar'));
  recusar.addEventListener('click', () => decidirAprovacao(a.id, 'recusar'));
  pe.append(aceitar, recusar);
  if (a.sempre) { const sempre = elemento('button', tx('Sempre deixar'), 'cv-aprov-sempre'); sempre.type = 'button'; sempre.title = tx('Aceita e não pergunta mais por esta ação, nesta conta, com este agente.'); sempre.addEventListener('click', () => decidirAprovacao(a.id, 'aceitar', true)); pe.append(sempre); }
  pe.append(elemento('span', undefined, 'cv-aprov-tempo'));
  card.append(topo, elemento('div', txDado(a.titulo), 'cv-aprov-acao'));
  if (linhas.children.length) card.append(linhas);
  card.append(pe);
  if (a.caminho === 'telegram' || a.caminho === 'whatsapp' || a.caminho === 'delegado' || a.caminho === 'claude-code') { card.classList.add('cv-aprov-zap'); const aviso = elemento('p', undefined, 'cv-aprov-aviso'); aviso.setAttribute('role', 'status'); card.append(aviso); }
  pintarAprovacao(card, a);
  return card;
}
function pintarAprovacao(card, a) {
  const s = situacaoDaAprovacao(a, Date.now());
  card.classList.toggle('pendente', s.pendente);
  card.classList.toggle('recusado', a.estado === 'recusado');
  card.querySelector('.cv-aprov-selo').textContent = s.pendente ? tx('Precisa da sua aprovação') : tx('Pedido de aprovação');
  card.querySelector('.cv-aprov-tempo').textContent = s.texto;
  for (const b of card.querySelectorAll('button')) b.hidden = !s.pendente;
  card.classList.toggle('esperando', s.pendente);
  repintarCartoes(); // o âmbar do cartão de status segue a aprovação: decidida ou vencida, volta a Pronto
}
function anexarAprovacoes(div, aprovacoes) {
  if (!aprovacoes?.length) return;
  let antes = div;
  for (const a of aprovacoes) {
    // O mesmo pedido em mais de uma fala (o agente tentou de novo) ou já na tela (ao vivo, lido do servidor): um cartão só, o da fala mais nova.
    $('conversa').querySelector(`.cv-aprov[data-id="${a.id}"]`)?.remove();
    // Decidido no cartão ao vivo antes de a resposta chegar: a fala guarda a decisão, não o pendente do passo.
    const vivo = aprovVivo.find(x => x.id === a.id);
    if (vivo && vivo.estado !== 'pendente') Object.assign(a, { estado: vivo.estado, decidido: vivo.decidido });
    const card = cartaoDeAprovacao(a); antes.after(card); antes = card;
  }
  vigiarAprovacoes();
}
// Onde está o pedido no histórico desta conversa: a mensagem do agente que o trouxe (a mais nova, que é a do cartão).
function aprovacaoEm(id) {
  for (let k = atuais.length - 1; k >= 0; k--) { const a = atuais[k].aprovacoes?.find(x => x.id === id); if (a) return a; }
  return aprovZap.find(x => x.id === id) ?? aprovVivo.find(x => x.id === id) ?? null;
}
// Os pedidos do turno com o estado que a tela já sabe (decidido no cartão, lido do servidor): os eventos do motor só dizem pendente.
const aprovacoesFrescas = lista => (Array.isArray(lista) ? lista : []).map(a => aprovacaoEm(a.id) ?? a);
const copiasDaAprovacao = id => [...atuais.flatMap(m => m.aprovacoes?.filter(x => x.id === id) ?? []), ...aprovZap.filter(x => x.id === id), ...aprovVivo.filter(x => x.id === id)];
// Pedidos da conversa lidos do servidor (GET /api/aprovacoes?conversa=). No zap todos os cartões vêm daqui. No painel o cartão
// vem com a resposta do turno; daqui entra só o pendente que nenhuma fala traz (o passo do pedido se perdeu, como até 20 dez).
// Cada um entra logo depois da fala do agente que vem após o pedido (regra em ancoraDaAprovacao); sem horário, no fim.
// Devolve a lista lida (null sem resposta do servidor): o Aceitar de fora e o "sim" digitado decidem a partir dela.
let aprovacoesLidas = null;
function lerAprovacoesDaConversa(id, divs = null) {
  const promessa = carregarAprovacoes(id, divs);
  aprovacoesLidas = { id, promessa };
  return promessa;
}
async function carregarAprovacoes(id, divs) {
  let r;
  try { r = await pedir(`/api/aprovacoes?conversa=${id}`); } catch { return null; }
  if (id !== conversa) return null;
  const lidas = r.aprovacoes.map(aprovacaoValida).filter(Boolean).sort((x, y) => (x.criado ?? 0) - (y.criado ?? 0));
  const novas = lidas.filter(a => !aprovacaoEm(a.id) && !$('conversa').querySelector(`.cv-aprov[data-id="${a.id}"]`) && (somenteLeitura || situacaoDaAprovacao(a, Date.now()).pendente));
  aprovZap.push(...novas);
  const ultimo = new Map(), sem = !atuais.some(m => Number.isFinite(m.quando)), ponta = $('esteira-ponta');
  const noFim = card => $('conversa').insertBefore(card, ponta?.parentNode === $('conversa') ? ponta : null);
  for (const a of novas) {
    const i = ancoraDaAprovacao(atuais, a.criado), card = cartaoDeAprovacao(a);
    if (sem || !Number.isFinite(a.criado) || (i >= 0 && !divs?.[i]?.isConnected)) noFim(card);
    else if (i < 0) divs?.[0]?.isConnected ? divs[0].before(card) : noFim(card);
    else (ultimo.get(i) ?? divs[i]).after(card);
    if (i >= 0) ultimo.set(i, card);
  }
  if (novas.length) vigiarAprovacoes();
  return lidas;
}
function atualizarAprovacao(nova) {
  const valida = aprovacaoValida(nova), copias = valida ? copiasDaAprovacao(valida.id) : [];
  if (!copias.length) return;
  for (const a of copias) Object.assign(a, valida);
  if (copias.some(a => !aprovZap.includes(a) && !aprovVivo.includes(a))) persistir();
  const card = $('conversa').querySelector(`.cv-aprov[data-id="${valida.id}"]`);
  if (card) pintarAprovacao(card, copias[0]);
}
// Aceitar/Recusar do sino ou da Equipe (?abrir=&aprov=&decisao=): decide pelo cartão da conversa. Sem o cartão na tela, lê os
// pedidos dela, desenha o que falta e decide. Se nem assim, diz o porquê: o clique nunca se perde calado.
const MOTIVO_DO_PEDIDO = { aceito: tx('Esse pedido já foi aceito.'), usado: tx('Esse pedido já foi aceito.'), recusado: tx('Esse pedido já foi recusado.') };
async function decidirDeFora(abrirId, id, decisao) {
  if (conversa !== abrirId) return erroDoChat(tx('Não achei a conversa desse pedido.'));
  const pendente = () => $('conversa').querySelector(`.cv-aprov.pendente[data-id="${CSS.escape(id)}"]`);
  let lidas = null;
  if (!pendente()) lidas = await (aprovacoesLidas?.id === conversa ? aprovacoesLidas.promessa : lerAprovacoesDaConversa(conversa));
  if (conversa !== abrirId) return;
  if (pendente()) return decidirAprovacao(id, decisao);
  const a = aprovacaoEm(id) ?? lidas?.find(x => x.id === id);
  if (a) return erroDoChat(MOTIVO_DO_PEDIDO[a.estado] ?? tx('Esse pedido expirou.'));
  erroDoChat(lidas ? tx('Não achei o pedido nesta conversa.') : tx('Não consegui ler o pedido agora. Tente de novo.'));
}
// "sim" digitado (sim-do-chat.mjs, a lista do Telegram) com um pedido esperando nesta conversa: aprova pelo cartão, como o
// Aceitar. Com mais de um, não aprova nenhum e pede o cartão. Sem pedido, devolve false e o "sim" vai ao agente.
async function aprovarPeloSim() {
  const id = conversa, lidas = await lerAprovacoesDaConversa(id);
  if (conversa !== id) return true;
  // Sem resposta do servidor, valem os cartões pendentes da tela.
  const pendentes = lidas ? lidas.filter(a => situacaoDaAprovacao(a, Date.now()).pendente) : [...$('conversa').querySelectorAll('.cv-aprov.pendente')].map(c => ({ id: c.dataset.id }));
  const alvo = alvoDoSim(pendentes);
  if (alvo.tipo === 'nenhum') return false;
  if (alvo.tipo === 'varios') { erroDoChat(alvo.aviso); return true; }
  $('pedido').value = ''; controles();
  await decidirAprovacao(alvo.id, 'aceitar');
  return true;
}
async function decidirAprovacao(id, decisao, sempre = false) {
  const a = aprovacaoEm(id), card = $('conversa').querySelector(`.cv-aprov[data-id="${id}"]`);
  if (!a || !card) { erroDoChat(tx('Não achei o pedido nesta conversa.')); return; }
  for (const b of card.querySelectorAll('button')) b.disabled = true;
  try {
    const r = await pedir('/api/aprovacoes/decidir', { id, decisao, ...(sempre && { sempre: true }) });
    atualizarAprovacao(r.aprovacao);
    if (r.avisoSempre) erroDoChat(tx('Aceitei esta vez, mas não consegui guardar o "Sempre deixar".'));
    // Pedido do Telegram: o servidor acorda o agente lá; aqui não se manda mensagem nenhuma.
    if (a.caminho === 'telegram' || a.caminho === 'whatsapp' || a.caminho === 'delegado' || a.caminho === 'claude-code' || somenteLeitura) { const aviso = card.querySelector('.cv-aprov-aviso'); if (aviso) aviso.textContent = decisao === 'aceitar' ? (a.caminho === 'delegado' ? tx('Aprovado.') : a.caminho === 'claude-code' ? tx('O Claude Code continua.') : tx`O agente continua pelo ${a.caminho === 'whatsapp' ? 'WhatsApp' : tx('Telegram')}.`) : tx('Recusado.'); return; }
    // A mensagem visível é o que faz o agente retomar: ele refaz a chamada ou pergunta o que mudar.
    $('pedido').value = decisao === 'aceitar' ? `Aprovado: ${a.titulo}. Pode fazer.` : `Recusei: ${a.titulo}.`;
    controles();
    // Turno ainda no ar (Aceitar no cartão ao vivo): o envio entra na fila e vai quando ele acabar, em vez de ficar parado no campo.
    $('chat-form').requestSubmit();
  } catch (e) {
    erroDoChat(e.message);
    // 409 traz o estado real (expirou, já respondido): o cartão passa a mostrá-lo.
    try { const r = await pedir(`/api/aprovacoes?conversa=${conversa}`); for (const x of r.aprovacoes) atualizarAprovacao(x); } catch { /* fica como está */ }
  } finally { for (const b of card.querySelectorAll('button')) b.disabled = false; pintarAprovacao(card, a); }
}
// Um relógio só para todos os cartões: a contagem a cada 1 s e o estado do servidor a cada 15 s,
// enquanto houver pendente na tela (o "sim" pode ter vindo do Telegram).
let relogioAprov = null, ultimaSincronia = 0;
function vigiarAprovacoes() {
  if (relogioAprov) return;
  relogioAprov = setInterval(async () => {
    const cards = [...$('conversa').querySelectorAll('.cv-aprov.pendente')];
    for (const card of cards) { const a = aprovacaoEm(card.dataset.id); if (a) pintarAprovacao(card, a); }
    if (!$('conversa').querySelector('.cv-aprov.pendente')) { clearInterval(relogioAprov); relogioAprov = null; return; }
    if (Date.now() - ultimaSincronia < 15000) return;
    ultimaSincronia = Date.now();
    try { const r = await pedir(`/api/aprovacoes?conversa=${conversa}`); for (const x of r.aprovacoes) atualizarAprovacao(x); } catch { /* tenta no próximo ciclo */ }
  }, 1000);
}
// Pedido novo: som de aviso e, com a aba escondida, notificação do navegador. A permissão é pedida no primeiro cartão.
const somDePedido = (a, id) => tocar('aviso', { conversa: id, chaves: [`aprov-${a.id}`] });
function chamarAtencao(a, id = conversa) {
  somDePedido(a, id);
  if (!('Notification' in window)) return;
  // O primeiro cartão pede a permissão e já inscreve o push: o próximo pedido chega mesmo com a aba fechada.
  if (Notification.permission === 'default') { inscreverPush({ csrf: async () => csrf, pedirPermissao: true }).catch(() => {}); return; }
  if (Notification.permission === 'granted' && document.hidden) {
    const n = new Notification(tx('Precisa da sua aprovação'), { body: `${txDado(a.titulo)}${a.onde ? ` · ${txDado(a.onde)}` : ''}`, tag: `aprov-${a.id}` });
    n.onclick = () => { window.focus(); n.close(); };
  }
}
// Bloco que a pessoa abre e fecha; a escolha dela sobrevive às remontagens ao vivo (abertos/fechados, por id).
function dobraLembrada(id, classe, resumo, dentro, aberto, abertos, fechados) {
  const d = elemento('details', undefined, classe), sum = elemento('summary'); sum.append(...resumo);
  d.open = abertos.has(id) || (aberto && !fechados.has(id));
  let esperado = d.open;
  d.addEventListener('toggle', () => { if (d.open === esperado) return; esperado = d.open; (d.open ? abertos : fechados).add(id); (d.open ? fechados : abertos).delete(id); });
  d.append(sum, dentro); return d;
}
const icone = (nome, classe) => { const s = document.createElement('span'); s.innerHTML = svgDoIcone(nome, classe); return s.firstElementChild; };
// Os passos do bloco (bloco-trabalho.mjs): ícone, nome, o detalhe em mono, o tempo e, se falhou, a pílula e o "Ver erro"
// com a saída. Ao vivo, o último passo com saída fica aberto até o próximo começar.
function listaDePassos(passos, rodando = false, abertos = new Set(), fechados = new Set()) {
  const ul = elemento('ul', undefined, 'cv-passos-lista');
  const ultimo = rodando ? passos.findLastIndex(p => !p.texto && !p.comentario && !p.reinicio) : -1;
  passos.forEach((p, i) => {
    if (p.texto) {
      const li = elemento('li', undefined, 'cv-passo-texto'), corpo = elemento('div'); renderTexto(corpo, p.texto);
      // Texto comprido entre os passos fica na primeira linha, para não virar uma página dentro do bloco.
      if (p.texto.length <= 400) li.append(...corpo.childNodes);
      else li.append(dobraLembrada(p.id, 'cv-passo-longo', [elemento('span', p.texto.replace(/[`*#]/g, '').trim().split('\n')[0].slice(0, 120))], corpo, false, abertos, fechados));
      ul.append(li); return;
    }
    if (p.divisor) return;
    // O painel reiniciou no meio do turno: uma emenda na lista, não um passo. O trabalho de antes fica em cima, o de agora embaixo.
    if (p.reinicio) {
      const li = elemento('li', undefined, 'cv-passo-reinicio');
      li.append(icone('reinicio', 'cv-passo-icone'), elemento('span', p.reinicio === 'seguiu' ? tx('O painel reiniciou. O agente seguiu trabalhando.') : tx('O painel reiniciou. Retomei de onde parei.'), 'cv-reinicio-texto'));
      ul.append(li); return;
    }
    if (p.comentario) { ul.append(elemento('li', tx`Comentário de ${p.comentario.autor} na PR`, 'cv-passo-divisor')); return; }
    // O passo que o pedido de aprovação segurou (`decisao`, passos.mjs) não é erro nem fica "rodando": leva a pílula do sim.
    const feito = p.ok !== undefined || Boolean(p.decisao), falhou = passoFalhou(p);
    const li = elemento('li', undefined, `cv-passo${feito ? (falhou ? ' erro' : p.decisao ? ` sim ${p.decisao.estado}` : '') : ' rodando'}`);
    const linha = elemento('span', undefined, 'cv-passo-linha');
    const nome = elemento('span', feito ? txDado(p.rotulo) : `${txDado(p.rotulo)}…`, `cv-passo-nome${feito ? '' : ' bt-brilho'}`); if (p.skill) nome.title = p.skill; // o slug só na dica
    linha.append(icone(iconeDoPasso(p), 'cv-passo-icone'), nome);
    // O detalhe do comando é o resumo de gente ("3 arquivos"), sem a fonte mono; o comando cru fica no "ver comando".
    const tec = tecnicoLigado(), detalhe = p.detalhe && !p.rotulo.includes(p.detalhe) && (tec || !ehNomeCru(p.detalhe)) ? elemento('span', tec ? p.detalhe : semCaminhoDoServidor(p.detalhe), `cv-passo-detalhe${p.gente ? ' gente' : ''}`) : null;
    if (detalhe) {
      detalhe.title = tec ? p.detalhe : semCaminhoDoServidor(p.detalhe); // a linha corta com reticências; o texto inteiro fica no title
      const ajudante = modeloDoPasso(p);
      if (ajudante) detalhe.replaceChildren(elemento('span', `${ajudante.modelo}:`, 'cv-modelo'), ` ${ajudante.tarefa}`);
      linha.append(detalhe);
    }
    // A pílula "falhou" e o tempo vão no fim da linha, alinhados à direita (o tempo é sempre o último).
    if (falhou) linha.append(elemento('span', tx('falhou'), 'bt-falhou'));
    else if (p.decisao) linha.append(elemento('span', p.decisao.texto, `bt-sim ${p.decisao.estado}`));
    if (p.comando && !falhou) linha.append(elemento('span', tx('ver comando'), 'cv-passo-ver'));
    if (feito && p.ms != null && p.ms >= 1000) linha.append(elemento('span', duracao(p.ms), 'cv-passo-tempo')); // abaixo de 1 s é ruído
    if (p.saida || p.comando) {
      const d = elemento('details', undefined, `cv-passo-saida${falhou ? ' erro' : ''}`); d.open = abertoAoVivo(p.id, i, ultimo, abertos, fechados);
      // O toggle também dispara quando o código abre; só conta o que muda o estado que pusemos.
      let esperado = d.open;
      d.addEventListener('toggle', () => { if (d.open === esperado) return; esperado = d.open; (d.open ? abertos : fechados).add(p.id); (d.open ? fechados : abertos).delete(p.id); });
      // Falhou: "Ver erro" embaixo da linha. Deu certo: a própria linha abre o comando e a saída, sem rótulo a mais.
      const sum = elemento('summary');
      if (falhou) { sum.append(icone('chev', 'bt-chev'), tx('Ver erro')); li.append(linha); }
      else { sum.append(linha); if (p.comando) sum.setAttribute('aria-label', tx`${txDado(p.rotulo)}${p.detalhe ? `, ${p.detalhe}` : ''}: ver comando`); }
      d.append(sum);
      if (p.comando) d.append(elemento('pre', `$ ${tec ? p.comando : semCaminhoDoServidor(p.comando)}`, 'cv-passo-cmd'));
      if (p.saida) d.append(elemento('pre', tec ? p.saida : semCaminhoDoServidor(p.saida)));
      li.append(d);
    } else li.append(linha);
    ul.append(li);
  });
  return ul;
}
// Um grupo do bloco (variante "por tarefa"): a fala do agente no título, quantos passos, o selo do resultado e as falhas.
// Só o grupo atual vem aberto; a escolha da pessoa fica.
function grupoDoBloco(g, i, t) {
  const id = `grupo:${i}:${g.titulo ?? ''}`, vivo = g.atual && !t.fim;
  const resumo = [icone('chev', 'bt-chev'), elemento('span', g.titulo ?? tx('Começando'), `bt-grupo-nome${vivo ? ' bt-brilho' : ''}`)];
  const conta = contaDoGrupo(g); if (conta) resumo.push(elemento('span', `· ${conta}`, 'bt-grupo-conta'));
  if (vivo) { const ponto = elemento('span', undefined, 'bt-grupo-vivo'); ponto.setAttribute('aria-label', tx('agora')); resumo.push(ponto); }
  if (g.resultado) { const selo = elemento('span', undefined, `bt-selo${g.resultadoBom ? '' : ' ruim'}`); selo.append(icone(g.resultadoBom ? 'check' : 'aviso', ''), g.resultado); resumo.push(selo); }
  else if (!g.atual && g.passos && !g.falhas) { const ok = icone('check', 'bt-grupo-ok'); ok.setAttribute('aria-label', tx('feito')); ok.removeAttribute('aria-hidden'); resumo.push(ok); }
  if (g.falhas) resumo.push(elemento('span', textoDasFalhas(g.falhas), 'bt-falhou'));
  const d = dobraLembrada(id, `bt-grupo${vivo ? ' atual' : ''}`, resumo, listaDePassos(g.itens, vivo, t.abertos, t.fechados), vivo, t.abertos, t.fechados);
  d.querySelector('summary').classList.add('bt-grupo-topo');
  return d;
}
// Print do navegador, servido pela rota de arquivos da pessoa.
const urlDoPrint = nome => `/api/arquivos/${encodeURIComponent(nome)}?ver=1`;
function quadro(nome, rotulo) {
  const img = elemento('img', undefined, 'cv-quadro-img'); img.src = urlDoPrint(nome); img.alt = rotulo; img.loading = 'lazy';
  img.addEventListener('click', () => ampliar(img.src, rotulo));
  return img;
}
// ---- bloco de trabalho do turno (bloco-trabalho.mjs; mockup aprovado em 19 dez 2026, variante "por tarefa") ----
// Ao vivo: o rosto do agente respirando, a frase do momento com o detalhe em mono, o tempo e o Trace; aberto, os passos
// juntados pelas falas do agente. Acabado: uma linha "Fazer · 10 passos · 1 falhou · 3 min ›", e a resposta embaixo.
// `t` = { passos, pensamento, prints, aprovacoes, fim, parado, duracao, desde, parcial, resposta, etapa, abertos, fechados };
// o bloco guarda `t` para repintar quando uma aprovação muda. Vale para todo agente: o rosto e a cor vêm da ficha dele.
function fraseDoCartao(estado, t) {
  const feitos = (t.passos ?? []).filter(p => !p.texto && !p.divisor && !p.comentario && !p.reinicio);
  if (estado === 'trabalhando') return fraseViva(t.passos, t).frase;
  if (estado === 'esperando' && t.pergunta) return tx('Responda a pergunta abaixo');
  if (estado === 'esperando') return t.aprovacoes?.findLast(a => situacaoDaAprovacao(a, Date.now()).pendente)?.titulo ?? '';
  if (estado === 'erro') { const n = feitos.length, m = comDecisao(feitos, t.aprovacoes).filter(passoFalhou).length; return tx`${n === 1 ? tx('1 passo') : tx`${n} passos`}, ${m} com erro`; }
  return fontesDoResumo(t.passos);
}
// O turno ao vivo tem bloco desde o começo ("Pensando…"), antes do primeiro passo; acabado, só com passo.
const estadoDoBloco = (t) => estadoDoCartao({ ...t, agora: Date.now() }) ?? (t.fim ? null : t.pergunta ? 'esperando' : 'trabalhando');
// O rosto de quem trabalha: o do agente da conversa, ou o da Revy.
const rostoDoAgente = () => avatarHtml(agenteFixo ?? { nome: tx('Revy'), personagem: fichaDaRevy?.personagem ?? 'revy' }, 30, 'deco');
function rostoVivo() {
  const av = elemento('span', undefined, 'bt-av');
  av.innerHTML = `${rostoDoAgente()}<span class="bt-pontos" aria-hidden="true"><i></i><i></i><i></i></span>`; ajustarAvatares(av);
  return av;
}
function pintarCartao(card) {
  const t = card._t, estado = estadoDoBloco(t);
  if (!estado) return;
  card.dataset.estado = estado;
  card.querySelector('.cv-pilula').textContent = PILULA[estado];
  card.querySelector('.bt-av').classList.toggle('vivo', estado === 'trabalhando');
  // Turno que acabou vira uma linha só: "Fazer · 6 passos · 1 falhou · 4 min ›". O resumo das fontes fica na dica.
  // Esperando um "sim" segue chamando a atenção.
  const passos = comDecisao(semRepetir(t, card), t.aprovacoes); // o passo esperando o sim não é falha ("2 falharam" contava ele)
  const linha = Boolean(t.fim) && estado !== 'esperando' && estado !== 'trabalhando', r = resumoDosPassos(passos);
  card.classList.toggle('linha', linha && r.n > 0);
  const vivo = estado === 'trabalhando' ? fraseViva(passos, t) : null;
  const etapa = vivo ? (t.etapa ? rotuloDoTurno(t) : montarBloco(passos).etapa) : null;
  const frase = linha && r.n ? (t.etapa ? `${rotuloDoTurno(t)} · ${r.texto}` : r.texto) : vivo ? vivo.frase : fraseDoCartao(estado, t), alvo = card.querySelector('.cv-cartao-frase');
  if (alvo.textContent !== frase) { alvo.textContent = frase; alvo.title = linha ? fraseDoCartao(estado, t) || frase : frase; }
  alvo.classList.toggle('bt-brilho', Boolean(vivo));
  const etq = card.querySelector('.bt-etq'); etq.textContent = etapa ? `${etapa} · ` : ''; etq.hidden = !etapa;
  const det = card.querySelector('.bt-det'); det.textContent = vivo?.detalhe ?? ''; det.title = det.textContent; det.hidden = !det.textContent; det.classList.toggle('gente', vivo?.gente === true); // o resumo do comando é frase, não código
  const falhou = card.querySelector('.cv-cartao-falhou');
  falhou.textContent = linha ? r.falhou : ''; falhou.hidden = !falhou.textContent;
  // Recolhido, o resultado ruim da esteira neste turno ("testes: 1 falhou") fica à vista na linha; o verde não ganha selo.
  const selo = card.querySelector('.bt-selo-srv'), texto = linha ? seloDoBloco(card._servidor) : '';
  if (selo.textContent !== texto) selo.textContent = texto; selo.hidden = !texto;
  pintarTempo(card);
}
function pintarTempo(card) {
  const t = card._t, vivo = !t.fim && Number.isFinite(t.desde);
  card.querySelector('.cv-cartao-tempo').textContent = tempoDoTurno(vivo ? Date.now() - t.desde : t.duracao);
}
// Um texto aparece uma vez só na conversa: o que o agente disse e já é uma fala à vista (o balão gravado, ou os textos que o
// balão deste bloco mostra, `t.mostrados`) não vira também o título de um grupo do bloco nem o topo do bloco ao vivo.
// Só contam as falas do mesmo turno, entre o bloco de trabalho anterior (ou a mensagem que abriu o turno) e a fala `d` que leva o
// bloco: um "Pronto." de ontem não esconde o de agora. `inicio`: o começo do turno, na hora em que as falas são gravadas.
function falasDoTurno(d, inicio) {
  const ditas = new Set(), antesDoTurno = (n) => { const q = Number(n.dataset.quando); return q > 0 && Number.isFinite(inicio) ? q < inicio - 1000 : null; };
  for (let n = d?.previousElementSibling; n; n = n.previousElementSibling) {
    if (!n.classList.contains('cv-msg')) continue;
    const antes = antesDoTurno(n);
    if (antes === true || (n.classList.contains('user') && antes === null) || n.querySelector(':scope > .cv-cartao')) break;
    if (n.classList.contains('assistant') && !n.hidden && n._m?.texto) ditas.add(textoVisto(n._m.texto));
  }
  return ditas;
}
function semRepetir(t, card) {
  const ditas = falasDoTurno(card.closest('.cv-msg'), card._inicio ?? t.inicio ?? t.desde);
  for (const x of t.mostrados ?? []) ditas.add(textoVisto(x));
  const resposta = textoVisto(t.resposta);
  return (t.passos ?? []).filter(p => !p.texto || textoVisto(p.texto) === resposta || !ditas.has(textoVisto(p.texto)));
}
function repintarCartoes() { for (const c of $('conversa').querySelectorAll('.cv-cartao')) if (c._t) pintarCartao(c); }
// O que a esteira disse no tempo deste turno (bloco-servidor.mjs): linhas discretas no pé do bloco, depois do último grupo.
// O resultado do QA e do Review leva os critérios num recolhível: "Ver erro" quando falhou, a própria linha quando passou.
function linhasDoServidor(itens, t) {
  const ul = elemento('ul', undefined, 'cv-passos-lista bt-servidor');
  for (const it of itens) {
    const li = elemento('li', undefined, `cv-passo srv${it.ruim ? ' ruim' : ''}${it.certo ? ' certo' : ''}`);
    const linha = elemento('span', undefined, 'cv-passo-linha');
    linha.append(icone(it.certo ? 'check' : it.ruim ? 'aviso' : it.tipo === 'aviso' ? 'nota' : 'ponto', 'cv-passo-icone'), elemento('span', txDado(it.texto), 'cv-passo-nome'));
    if (it.tipo === 'qa' && it.prints && it.numero != null) {
      const a = elemento('a', tx`Ver prints (${it.prints})`, 'cv-passo-link'); a.href = `/card/${encodeURIComponent(it.numero)}/prints`; a.target = '_blank'; a.rel = 'noopener noreferrer';
      linha.append(a);
    }
    if (it.itens?.length) {
      const lista = elemento('ul', undefined, 'bt-criterios');
      for (const c of it.itens) {
        const item = elemento('li', undefined, c.ok ? 'ok' : 'falhou'), marca = icone(c.ok ? 'check' : 'erro', 'bt-criterio-marca');
        marca.removeAttribute('aria-hidden'); marca.setAttribute('role', 'img'); marca.setAttribute('aria-label', c.ok ? tx('Passou') : tx('Falhou'));
        const txt = elemento('div'); txt.append(elemento('strong', c.titulo)); if (c.texto) txt.append(elemento('span', c.texto));
        item.append(marca, txt); lista.append(item);
      }
      const resumo = it.ruim ? [icone('chev', 'bt-chev'), it.tipo === 'qa' ? tx('Ver erro') : tx('Ver o que corrigir')] : [linha];
      const d = dobraLembrada(`srv:${it.id}`, `cv-passo-saida${it.ruim ? ' erro' : ''}`, resumo, lista, false, t.abertos, t.fechados);
      if (it.ruim) li.append(linha);
      li.append(d);
    } else li.append(linha);
    ul.append(li);
  }
  return ul;
}
// O que fica dentro do bloco aberto: o pensamento, os passos (em grupos quando o agente falou entre eles), o que a esteira
// disse neste turno e os prints.
function conteudoDoCartao(card, t = card._t, servidor = card._servidor ?? []) {
  const dentro = elemento('div', undefined, 'cv-cartao-dentro');
  if (t.pensamento) {
    const resumo = [icone('pensar', 'bt-icone'), elemento('span', tx('Pensamento')), icone('chev', 'bt-chev')];
    dentro.append(dobraLembrada('pensamento', 'cv-detalhe bt-pensamento', resumo, elemento('div', t.pensamento, 'cv-pensamento'), false, t.abertos, t.fechados));
  }
  const passos = comDecisao(semRepetir(t, card), t.aprovacoes).map(p => (p.texto || p.divisor || p.comentario || p.reinicio ? p : { ...passoDeGente(p), ...(t.fim && { ok: p.ok !== false }) }));
  const b = montarBloco(passos, { fim: Boolean(t.fim), resposta: t.resposta });
  if (b.simples) { const itens = b.grupos.flatMap(g => g.itens); if (itens.length) dentro.append(listaDePassos(itens, !t.fim, t.abertos, t.fechados)); }
  else for (const [i, g] of b.grupos.entries()) dentro.append(grupoDoBloco(g, i, t));
  if (servidor?.length) dentro.append(linhasDoServidor(servidor, t));
  if (t.prints?.length) { const faixa = elemento('div', undefined, 'cv-prints'); for (const n of t.prints) faixa.append(quadro(n, tx('Print do navegador'))); dentro.append(faixa); }
  return dentro;
}
function cartaoDoTurno(t) {
  if (!estadoDoBloco(t)) return null;
  t.abertos ??= new Set(); t.fechados ??= new Set();
  const card = elemento('section', undefined, `cv-cartao bt${t.fim ? '' : ' ao-vivo'}`); card._t = t;
  const det = elemento('details', undefined, 'cv-cartao-passos'), topo = elemento('summary', undefined, 'cv-cartao-topo');
  const cabeca = elemento('span', undefined, 'bt-cabeca'), frase = elemento('span', undefined, 'bt-frase');
  frase.append(elemento('span', undefined, 'bt-etq'), elemento('span', undefined, 'cv-cartao-frase'));
  cabeca.append(elemento('span', undefined, 'cv-pilula'), frase, elemento('span', undefined, 'cv-cartao-falhou'), elemento('span', undefined, 'bt-selo-srv'), icone('chev', 'bt-chev'), elemento('span', undefined, 'bt-det'));
  const meta = elemento('span', undefined, 'bt-meta'); meta.append(elemento('span', undefined, 'cv-cartao-tempo'));
  topo.append(rostoVivo(), cabeca, meta, elemento('span', tx('Ver passos'), 'cv-cartao-ver visually-hidden'));
  det.append(topo);
  // O conteúdo só é montado quando abre (e remontado ao vivo enquanto aberto): fechado, o bloco é só a linha.
  det.addEventListener('toggle', () => { det.querySelector('.cv-cartao-dentro')?.remove(); det.querySelector('.cv-cartao-ver').textContent = det.open ? tx('Recolher') : tx('Ver passos'); if (!det.open) return; const d = conteudoDoCartao(card); det.append(d); if (!card._t.fim) d.scrollTop = d.scrollHeight; });
  card.append(det);
  pintarCartao(card);
  // Ao vivo o bloco abre: o grupo atual fica à vista (a pessoa pode recolher). Acabado, fica a linha.
  if (!t.fim && !t.pergunta) det.open = true;
  return card;
}
// Novo estado do mesmo turno (ao vivo): troca o `t`, repinta o topo e, se aberto, remonta o que está dentro.
function atualizarCartao(card, t) {
  card._t = t; pintarCartao(card);
  const det = card.querySelector('.cv-cartao-passos');
  if (!det.open) return;
  // A lista ao vivo rola dentro do bloco (altura fixa no CSS) e acompanha o fim, a não ser que a pessoa tenha subido nela.
  const antes = det.querySelector('.cv-cartao-dentro'), topo = antes?.scrollTop ?? 0;
  const noFim = !antes || antes.scrollHeight - antes.scrollTop - antes.clientHeight < 40;
  // O que a pessoa acabou de abrir aqui dentro é redesenhado junto: a âncora passa para o nó novo, e a lista não corre para o fim.
  const tocado = antes && ancoraDoToque ? [...antes.querySelectorAll(RECOLHIVEL)].indexOf(ancoraDoToque.el) : -1;
  antes?.remove();
  const novo = conteudoDoCartao(card); det.append(novo);
  novo.scrollTop = noFim && tocado < 0 ? novo.scrollHeight : topo;
  if (tocado >= 0) ancoraDoToque.el = novo.querySelectorAll(RECOLHIVEL)[tocado] ?? ancoraDoToque.el;
}
// A fase do servidor e a espera do card (antes de a etapa ter passos) usam o mesmo topo vivo, sem nada para abrir.
function blocoVivo(texto, { desde = null, classe = '' } = {}) {
  const card = elemento('section', undefined, `cv-cartao bt ao-vivo${classe ? ` ${classe}` : ''}`), topo = elemento('div', undefined, 'cv-cartao-topo');
  card.dataset.estado = 'trabalhando';
  const cabeca = elemento('span', undefined, 'bt-cabeca'), frase = elemento('span', undefined, 'bt-frase'), alvo = elemento('span', texto, 'cv-cartao-frase bt-brilho');
  alvo.title = texto; frase.append(alvo);
  cabeca.append(elemento('span', tx('Trabalhando'), 'cv-pilula'), frase);
  const av = rostoVivo(); av.classList.add('vivo');
  topo.append(av, cabeca);
  if (desde != null) { card.dataset.desde = String(desde); const meta = elemento('span', undefined, 'bt-meta'); meta.append(elemento('span', tempoDoTurno(Date.now() - desde), 'cv-cartao-tempo')); topo.append(meta); }
  card.append(topo);
  return card;
}
// Sem ferramenta no turno (um "oi"), os passos do cartão são as chamadas ao modelo: toda resposta medida, de qualquer modelo,
// motor ou agente, ganha a mesma linha com "Ver passos" e o Trace. Elas não vão para o banco: saem do trace aqui.
const temTool = passos => (passos ?? []).some(p => p && !p.texto && !p.divisor && !p.comentario && !p.reinicio);
const passosDoCartao = (passos, modelos) => (temTool(passos) ? passos : [...(passos ?? []), ...passosDoModelo(modelos)]);
function anexarPassos(div, m) {
  const card = cartaoDoTurno({ passos: passosDoCartao(m.passos, chamadasDoTrace(traceValido(m.trace))), pensamento: m.pensamento, prints: m.prints, aprovacoes: m.aprovacoes, fim: true, parado: m.parado === true, duracao: m.duracao, etapa: m.etapa, resposta: m.texto, mostrados: div._ditos });
  // A linha "N passos · tempo ›" e a "Memória: N salvas ›" ficam fora do balão da resposta, acima e abaixo dele.
  const corpo = div.querySelector('.cv-corpo');
  // O começo do turno: é por ele que o que a esteira disse depois entra neste bloco (porNosBlocos).
  if (card) { card._inicio = Number.isFinite(m.desde) ? m.desde : Number.isFinite(m.t0) ? m.t0 : (Number.isFinite(m.quando) ? m.quando : Date.now()) - (Number.isFinite(m.duracao) ? m.duracao : 0); corpo.before(card); botaoDoTrace(card, m); agendarBlocos(); }
  // "Aprende com você": a pílula recolhida "Memória: N salvas" sai do passo da ferramenta e continua lá depois de recarregar.
  const fatos = anoteiDoTurno(m);
  if (fatos.length) corpo.after(pilulaDaMemoria(fatos));
}
// Trace (trace.mjs, trace-janela.mjs): o botão entra no cartão de toda resposta com algo medido (ferramenta ou chamada ao
// modelo), na gravada com os passos, na que ganhou o turno lido do arquivo (completarTraces) e no turno ao vivo.
const ICONE_TRACE = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 4h6M5 8h8.5M3.5 12h5"/></svg>';
function botaoDoTrace(card, m) {
  const t = montarTrace(m);
  if (!t) return;
  const b = elemento('button', undefined, 'cv-cartao-trace'); b.type = 'button';
  b.innerHTML = txHtml`${ICONE_TRACE}<span>Trace</span>`; b.setAttribute('aria-label', m.etapa ? tx`Abrir o Trace da etapa ${rotuloDoTurno(m)}` : tx('Abrir o Trace desta resposta'));
  b.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); abrirTrace(t, { agente: agenteFixo?.nome ?? tx('Revy'), volta: b, titulo: m.etapa ? tx`Trace · ${rotuloDoTurno(m)}` : tx('Trace') }); });
  card.querySelector('.cv-cartao-tempo').after(b);
}
// Os tempos dos eventos são do relógio do servidor: o "agora" do turno ao vivo anda a partir do último evento que chegou,
// não do relógio deste aparelho (que pode estar adiantado ou atrasado).
function marcarRelogio(estado, eventos) {
  const t = Math.max(...eventos.map(e => e?.t).filter(Number.isFinite));
  if (Number.isFinite(t) && t >= (estado.relogio?.t ?? 0)) estado.relogio = { t, em: Date.now() };
}
const agoraDoServidor = (estado) => (estado.relogio ? estado.relogio.t + (Date.now() - estado.relogio.em) : Date.now());
// Trace do turno ao vivo: o botão aparece no cartão assim que há algo medido e a janela aberta se atualiza a cada segundo.
function botaoDoTraceAoVivo(card, estado) {
  if (card.querySelector('.cv-cartao-trace') || !montarTrace(mensagemAoVivo(estado, agoraDoServidor(estado)))) return;
  const b = elemento('button', undefined, 'cv-cartao-trace'); b.type = 'button';
  b.innerHTML = txHtml`${ICONE_TRACE}<span>Trace</span>`; b.setAttribute('aria-label', tx('Abrir o Trace deste turno, ao vivo'));
  b.addEventListener('click', e => {
    e.preventDefault(); e.stopPropagation();
    const m = () => { const x = mensagemAoVivo(estado, agoraDoServidor(estado)); return { ...x, aprovacoes: aprovacoesFrescas(x.aprovacoes) }; }, d = abrirTrace(montarTrace(m()), { agente: agenteFixo?.nome ?? tx('Revy'), volta: b, titulo: m().etapa ? tx`Trace · ${rotuloDoTurno(m())} · ao vivo` : tx('Trace · ao vivo') });
    const relogio = setInterval(() => { if (!d.isConnected) clearInterval(relogio); else d.atualizar(montarTrace(m())); }, 1000);
  });
  card.querySelector('.cv-cartao-tempo').after(b);
}
// Resposta gravada sem passos (rotina que virou conversa, etapa da esteira, Prospecção sozinha): o turno que o motor gravou
// para esta conversa (/api/agente/turnos) vira a linha com o Trace. Lido no máximo a cada 20 s por conversa.
const turnosLidos = new Map();
// As conversas cujos turnos gravados já chegaram (ou falharam): antes disso as respostas ainda não têm bloco, e o que a esteira
// disse não é distribuído (porNosBlocos), para não piscar solto ou no bloco errado e depois pular para o certo.
const turnosChegaram = new Set();
const faltaTurno = () => [...$('conversa').querySelectorAll(':scope > .cv-msg.assistant:not(.digitando)')].some(d => d._m && !d._m.andamento && !(d._m.passos?.length) && !d.querySelector('.cv-cartao'));
async function completarTraces(id = conversa) {
  if (!id) return;
  esconderFalasDoBloco();
  const todas = [...$('conversa').querySelectorAll(':scope > .cv-msg.assistant:not(.digitando)')];
  const faltam = todas.filter(d => d._m && !d._m.andamento && !(d._m.passos?.length) && !d.querySelector('.cv-cartao'));
  if (!faltam.length) return;
  let lido = turnosLidos.get(id);
  if (!lido || Date.now() - lido.em > 20_000) {
    turnosLidos.set(id, { em: Date.now(), turnos: lido?.turnos ?? [] });
    // Telegram/WhatsApp: os passos estão na sessão do gateway que a resposta copiada guarda; o servidor confere que é desta conversa.
    const doCanal = canalAtual && faltam.map(d => d._m).find(m => m.sessao), extra = doCanal ? `&sessao=${encodeURIComponent(doCanal.sessao)}&trecho=${doCanal.trecho ?? 0}&canal=${canalAtual}` : '';
    try { lido = { em: Date.now(), turnos: (await pedir(`/api/agente/turnos?conversa=${id}${extra}`)).turnos ?? [] }; } catch { turnosChegaram.add(id); agendarBlocos(); return; }
    turnosLidos.set(id, lido);
    if (!turnosChegaram.has(id)) { turnosChegaram.add(id); agendarBlocos(); }
  }
  if (conversa !== id) return;
  // Um turno vai com uma resposta só, também entre duas leituras: o que já está numa linha não casa de novo com a fala que
  // chegou depois (antes, a fala da transição repetia "Entender · 9 passos" da etapa de cima).
  const usados = new Set(todas.map(d => d._turno).filter(Boolean)), livres = lido.turnos.filter(t => !usados.has(chaveDoTurno(t)));
  const pares = casarTurnos(faltam.map(d => d._m), livres);
  if (!pares.size) return;
  // A linha entra acima do balão: quem está lendo fica na mesma altura (a primeira fala à vista não se mexe).
  const c = $('conversa'), noFim = segueOFim(), { top: topo, bottom: fundo } = c.getBoundingClientRect();
  const ancora = noFim ? null : [...c.querySelectorAll(':scope > .cv-msg')].find(m => { const r = m.getBoundingClientRect(); return r.bottom > topo + 1 && r.top < fundo; });
  const y = ancora?.getBoundingClientRect().top;
  for (const [i, j] of pares) {
    const d = faltam[i];
    if (d.isConnected && !d.querySelector('.cv-cartao')) { const tg = cortarNoMeio(d, livres[j]); anexarPassos(d, { ...d._m, ...tg, aprovacoes: d._m.aprovacoes?.length ? d._m.aprovacoes : aprovacoesFrescas(tg.aprovacoes) }); d._turno = chaveDoTurno(livres[j]); }
  }
  esconderFalasDoBloco();
  if (ancora?.isConnected) c.scrollTop += ancora.getBoundingClientRect().top - y;
}
const chaveDoTurno = (t) => `${t?.desde}:${t?.fim}`;
// O turno gravado que leu mensagens do dono no meio (a etapa do card: turnos.mjs, turnoCortado): o que ele fez antes de ler cada
// uma vira um bloco logo acima dela, e a fala `d` fica só com o resto. A mensagem que não está na tela antes de `d` não corta:
// os passos dela seguem para o bloco seguinte. Devolve o turno para a fala `d`.
function cortarNoMeio(d, turno) {
  const tg = turnoGravavel(turno), cortado = turnoCortado(turno);
  if (!cortado) return tg;
  let sobra = [];
  for (const p of cortado.partes) {
    const u = falaDoMeio(p.id), passos = [...sobra, ...p.passos];
    sobra = passos;
    if (!u || !(u.compareDocumentPosition(d) & Node.DOCUMENT_POSITION_FOLLOWING) || !passos.some(x => !x.texto)) continue;
    sobra = [];
    // O bloco que a leitura fechou já está na tela (posto ao vivo): não entra de novo.
    if ([...$('conversa').querySelectorAll(':scope > .cv-msg[data-corte]')].some(x => x.dataset.corte === p.id)) continue;
    u.before(falaDaParte({ role: 'assistant', texto: '', passos, ...(p.etapa && { etapa: p.etapa }), ...(Number.isFinite(p.desde) && { desde: p.desde }), ...(Number.isFinite(p.duracao) && { duracao: p.duracao }) }));
  }
  return { ...tg, passos: [...sobra, ...cortado.resto.passos] };
}
// As falas curtas que o agente disse no meio do trabalho já estão no bloco, como títulos dos grupos: a mensagem solta sai da
// conversa. Só a marcada pelo servidor (`andamento`, esteira.mjs): uma resposta ao dono igual a um texto do turno ("Anotei,
// sigo daqui.") é resposta, e fica.
function esconderFalasDoBloco() {
  const c = $('conversa'), ditas = new Set();
  for (const card of c.querySelectorAll('.cv-cartao')) for (const p of card._t?.passos ?? []) if (p.texto && ehFala(p.texto)) ditas.add(p.texto.trim());
  for (const d of c.querySelectorAll(':scope > .cv-msg.assistant:not(.digitando)')) {
    if (!d._m?.andamento || d.querySelector('.cv-cartao')) continue;
    d.hidden = ditas.has(d._m.texto.trim());
  }
  agendarBlocos();
}
// ---- O que a esteira disse, dentro dos blocos (bloco-servidor.mjs) ----
// Os blocos da conversa, na ordem, com o começo de cada turno: os gravados (anexarPassos) e o ao vivo (o `desde` dele).
function blocosDaConversa() {
  // O começo do bloco vivo na hora do servidor (o `inicio` do turno), a mesma das horas da esteira; o `desde` é a do navegador,
  // e um relógio adiantado ou atrasado punha as linhas no bloco errado. Sem o começo ainda lido, o `desde` serve.
  // O bloco do "pensando" de um card (sem etapa ainda) não é bloco de trabalho: o que a esteira disse não vai para dentro dele.
  return [...$('conversa').querySelectorAll('.cv-cartao.bt')].filter(b => b._t && !b._soPensando).map(b => ({ b, inicio: Number.isFinite(b._inicio) ? b._inicio : b._t.fim ? NaN : Number.isFinite(b._t.inicio) ? b._t.inicio : b._t.desde }));
}
// Põe em cada bloco as linhas que são dele e devolve as que não acharam bloco (só quando a conversa ainda não tem nenhum). O bloco
// só se repinta quando o que mostra muda; aberto, o conteúdo é remontado no lugar.
let soltosPintados = '[]';
function porNosBlocos(c = cardAtual, { pintando = false } = {}) {
  if (c && !turnosChegaram.has(conversa) && faltaTurno()) { if (pintando) soltosPintados = '[]'; return []; }
  const blocos = c ? blocosDaConversa() : [];
  const itens = c ? itensDoCard(c, { fase: emCurso.has(conversa) ? null : c.fase }) : [];
  const { porBloco, soltos } = distribuir(itens, blocos.map(x => ({ inicio: x.inicio })));
  blocos.forEach(({ b }, i) => {
    const lista = porBloco[i], chave = chaveDosItens(lista);
    if ((b._chaveSrv ?? '[]') === chave) return;
    b._servidor = lista; b._chaveSrv = chave;
    if (!b._t.fim) { atualizarCartao(b, b._t); return; }
    pintarCartao(b);
    const det = b.querySelector('.cv-cartao-passos'), velho = det?.open && det.querySelector('.cv-cartao-dentro');
    if (velho) { const topo = velho.scrollTop; const novo = conteudoDoCartao(b); velho.replaceWith(novo); novo.scrollTop = topo; }
  });
  // O que fica solto mudou fora da pintura do card (um bloco chegou e levou as linhas): a ponta se repinta já, sem esperar 3 s.
  const chave = chaveDosItens(soltos);
  if (pintando) soltosPintados = chave; else if (chave !== soltosPintados) queueMicrotask(pintarEsteira);
  return soltos;
}
let blocosAgendados = false;
function agendarBlocos() { if (blocosAgendados) return; blocosAgendados = true; queueMicrotask(() => { blocosAgendados = false; if (cardAtual) porNosBlocos(); }); }
const ICONE_MEMORIA = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 2.5h7v11L8 11l-3.5 2.5Z"/></svg>';
const SETA_MEMORIA = '<svg class="cv-memoria-seta" viewBox="0 0 16 16" aria-hidden="true"><path d="m4.5 6.2 3.5 3.5 3.5-3.5"/></svg>';
function pilulaDaMemoria(fatos) {
  const d = elemento('details', undefined, 'cv-memoria'), s = elemento('summary');
  s.innerHTML = `${ICONE_MEMORIA}<span></span>${SETA_MEMORIA}`; s.querySelector('span').textContent = rotuloDaMemoria(fatos.length);
  const lista = elemento('ul');
  for (const f of fatos) {
    const li = elemento('li'); li.innerHTML = ICONE_MEMORIA;
    li.append(elemento('span', tx('Salvo'), 'cv-memoria-salvo'), elemento('span', f, 'cv-memoria-fato'));
    lista.append(li);
  }
  d.append(s, lista);
  return d;
}
const ESPERA_DO_FIM_MS = 2000;
// A cada quanto a tela pergunta pelo turno: o motor grava o texto ao vivo a cada 150 ms (ops/agente/passos.mjs), e a 0,7 s o
// texto pulava aos blocos. Pedido curto (lê o arquivo desde o último byte), um de cada vez.
const LEITURA_AO_VIVO_MS = 250;
// A fala do agente aparece escrita aos poucos (escrita.mjs), em todo agente e motor. O cursor discreto marca onde ela cresce; os
// cartões do texto (pergunta, rotina) só existem na tela quando a escrita chega neles.
const escritas = criarEscritas({
  cursor: () => { const c = elemento('span', undefined, 'cv-cursor'); c.setAttribute('aria-hidden', 'true'); return c; },
  aoTerminar: fala => { travarPerguntas(); if (fala?.querySelector('.cv-rotina')) agendarRotinas(); },
});
function desenharParcial(alvo, parcial, { escrevendo = true } = {}) {
  const { texto, curta } = paraDesenhar(escrevendo ? semPontaCrua(parcial) : parcial);
  alvo.classList.toggle('curta', curta && texto.trim() !== '');
  escritas.vivo(alvo.closest('.cv-msg'), alvo, parcial, { desenhado: texto, aberto: escrevendo, desenhar: t => { const d = elemento('div'); renderTexto(d, t, { aberto: true }); return d; } });
}
// ---- o turno cortado pelas mensagens do meio (partes-do-turno.mjs) ----
// Mensagem do dono lida no meio do turno fica onde ele a leu: o bloco do que ele fez até ali fecha em cima dela, e a resposta a
// ela e o resto do trabalho vêm em blocos novos, embaixo. A mesma regra corta a conversa gravada (servidor e salvar daqui), então
// o que aparece ao vivo é o que volta ao recarregar.
const paraGravar = ({ rotulo, ms, ok, detalhe, texto, anotei, saida, desde, reinicio, sim, barrado }) => ({ rotulo, ms, ok, detalhe, texto, anotei, saida, desde, reinicio, sim, barrado });
const passosDaParte = (itens, p) => itens.slice(p.de, p.ate).map(i => i.passo).filter(Boolean);
// O tempo de um bloco fechado, pelos passos dele (o relógio do servidor): do começo do primeiro ao fim do último.
function tempoDosPassos(passos) {
  const feitos = passos.filter(p => Number.isFinite(p.desde));
  if (!feitos.length) return undefined;
  const ini = Math.min(...feitos.map(p => p.desde)), fim = Math.max(...feitos.map(p => p.desde + (Number.isFinite(p.ms) ? p.ms : 0)));
  return Math.max(0, fim - ini);
}
// A fala de um bloco fechado por uma mensagem do meio (ou pela resposta a ela), como a conversa a grava.
function mensagemDaParte(p, itens, t0, texto = p.texto) {
  // O começo da etapa não é um passo: ele diz de qual etapa é o bloco (o turno gravado corta igual, turnoCortado).
  const passos = passosDaParte(itens, p).filter(x => !x.divisor), etapa = itens.slice(0, p.ate).findLast(i => i.passo?.divisor)?.passo.etapa;
  return { role: 'assistant', texto, ...(etapa && { etapa }), ...passosValidos({ passos: passos.map(paraGravar), t0, duracao: tempoDosPassos(passos) }) };
}
// Fala sem texto (o bloco que a mensagem fechou no meio do trabalho) mostra só o bloco: nada de balão vazio.
function marcarSoBloco(d, m) { d.classList.toggle('so-bloco', m.role === 'assistant' && !String(m.texto ?? '').trim() && !d._ditos?.length); }
const textosLongos = (passos) => (passos ?? []).filter(p => p.texto && !p.divisor && !p.comentario && !p.reinicio && !ehFala(p.texto)).map(p => p.texto);
// O bloco que uma mensagem do meio fechou não tem resposta própria: o balão dele mostra os textos longos que ele disse ali, os mesmos
// que estavam ao vivo, em vez de sumirem para dentro do bloco. O que já é uma fala gravada à vista não repete (o andamento do
// card, que pode chegar depois do bloco).
function pintarDitos(d) {
  const m = d._m; if (!m || String(m.texto ?? '').trim()) return;
  const inicio = d.querySelector(':scope > .cv-cartao')?._inicio, ditas = new Set();
  for (const n of $('conversa').querySelectorAll(':scope > .cv-msg.assistant')) if (n !== d && !n.hidden && n._m?.texto && Number.isFinite(inicio) && Number(n.dataset.quando) >= inicio - 1000) ditas.add(textoVisto(n._m.texto));
  const ditos = textosLongos(m.passos).filter(x => !ditas.has(textoVisto(x)));
  if (JSON.stringify(ditos) === JSON.stringify(d._ditos ?? [])) return;
  d._ditos = ditos;
  const corpo = d.querySelector(':scope > .cv-corpo'); corpo.replaceChildren();
  renderTexto(corpo, ditos.join('\n\n')); d.querySelector(':scope > .cv-acoes')?.replaceChildren(botaoCopiar(ditos.join('\n\n')));
  marcarSoBloco(d, m);
  const card = d.querySelector(':scope > .cv-cartao'); if (card?._t) atualizarCartao(card, { ...card._t, mostrados: ditos });
}
function acertarDitos() { for (const d of $('conversa').querySelectorAll(':scope > .cv-msg.assistant:not(.digitando)')) pintarDitos(d); }
function falaDaParte(m) {
  const d = montarFala('assistant', m.texto);
  d._m = m; d._parte = true; d.dataset.hora = String(Date.now()); marcarSoBloco(d, m); anexarPassos(d, m); pintarDitos(d); separarDepois();
  return d;
}
// O turno cortado como entra na conversa: as partes na ordem, cada bloco com os passos dele, a última com `final` (a resposta
// com o resto do que o turno guarda: Trace, pensamento, aprovações, prints). `doMeio`: as lidas (com id); a que as partes não
// citam vai antes de tudo, como era. `textos`: os do servidor, quando batem com as partes (a conversa gravada usa os dele).
function trocaCortada(estado, final, doMeio, textos = null) {
  const itens = itensDosPassos(estado.passos, estado.cortes), partes = partesDoTurno(itens, final.texto);
  const falas = partes.filter(p => p.tipo === 'fala'), deles = Array.isArray(textos) && textos.length === falas.length ? textos : null;
  const porId = new Map(doMeio.map(m => [m.id, m])), usadas = new Set(), lista = [];
  partes.forEach(p => {
    if (p.tipo === 'meio') { const m = porId.get(p.id); if (m && !usadas.has(m.id)) { usadas.add(m.id); lista.push(m); } return; }
    const k = falas.indexOf(p);
    if (k < falas.length - 1) return lista.push(mensagemDaParte(p, itens, estado.t0, deles ? deles[k] : p.texto));
    const { passos: _doTurno, ...resto } = final, daParte = passosValidos({ passos: passosDaParte(itens, p).map(paraGravar), t0: estado.t0 }).passos;
    lista.push({ ...resto, ...(daParte && { passos: daParte }) });
  });
  return [...doMeio.filter(m => !usadas.has(m.id)), ...lista].map(({ id: _id, ...m }) => m);
}
// Pergunta ao painel, a cada LEITURA_AO_VIVO_MS, o que o motor anotou deste turno. Falha de rede não derruba o turno.
// `retomar`: turno que já estava rodando quando a página abriu (F5, outra aba): lê desde o começo dele, não do fim.
// `card`: a etapa do card (adotarEtapa). Só a leitura corta o bloco: a resposta à mensagem a esteira grava na conversa, e ela entra
// pela releitura, logo depois da mensagem (partes-do-turno.mjs, soLidas). `aoVirar`: a etapa seguinte começou antes de a tela ver
// esta acabar; este bloco para no fim dela (o texto fica) e quem chama o fecha e adota a nova.
function acompanhar(pendente, id, { retomar = false, card: doCard = false, aoVirar = null } = {}) {
  const estado = novoPassos(), vivo = pendente.querySelector('.cv-vivo'), parcial = pendente.querySelector('.cv-parcial'), abertos = new Set(), fechados = new Set();
  // O "pensando" do card já traz o bloco (blocoPensando): ele segue o mesmo, atualizado no lugar.
  let pos = 0, parado = false, ocupado = false, virou = false, dito = false, card = vivo?.querySelector(':scope > .cv-cartao') ?? null, relogioCartao = card ? setInterval(() => pintarTempo(card), 1000) : null, escrito = '';
  // Partes do turno já postas na conversa (cortadas por mensagens do meio): `postas[k]` é a fala do bloco k fechado; `inicioDaParte`,
  // a hora (desta página) em que o bloco vivo começou, para o tempo dele.
  const postas = [];
  let feitas = 0, inicioDaParte = null;
  const cortado = () => { const itens = itensDosPassos(estado.passos, estado.cortes); return { itens, partes: partesDoTurno(itens, '', { soLidas: doCard }) }; };
  // Cada parte que fechou (todas menos a última, a viva) entra na conversa antes do bloco vivo. A mensagem do meio vai para logo
  // depois do bloco que ela fechou quando a leitura dela passa (virarFala).
  const postarPartes = () => {
    if (!estado.cortes?.length) return;
    const { itens, partes } = cortado();
    for (; feitas < partes.length - 1; feitas++) {
      const p = partes[feitas];
      if (p.tipo !== 'fala') continue;
      const d = falaDaParte(mensagemDaParte(p, itens, estado.t0)); escritas.nova(d, { de: pendente });
      if (partes[feitas + 1]?.tipo === 'meio') d.dataset.corte = partes[feitas + 1].id;
      postas[feitas] = d; inicioDaParte = Date.now();
      if (pendente.isConnected) porParte(d, partes[feitas + 1], pendente);
    }
  };
  // A hora do servidor quando o envio saiu (a primeira leitura vai junto com ele): a espera até o `inicio` vai para o Trace.
  // Só vale se cabe no tempo que a página contou desde o envio: um relógio do servidor diferente do dos passos não vira espera.
  let servidorNoEnvio = null;
  const medirEspera = () => {
    if (retomar || estado.espera != null || !Number.isFinite(estado.t0) || !Number.isFinite(servidorNoEnvio)) return;
    const espera = estado.t0 - servidorNoEnvio, decorrido = Date.now() - Number(pendente.dataset.desde);
    estado.espera = espera >= 0 && espera <= decorrido + 500 ? Math.min(espera, decorrido) : 0;
  };
  // Ao vivo: um bloco de trabalho só, desde o começo ("Pensando…", com o rosto respirando).
  // Cada evento repinta o topo; o tempo corre num relógio de 1 s que só troca o texto do tempo.
  // Com cortes, o bloco vivo mostra só os passos da parte em curso; as chamadas ao modelo são do turno inteiro e não entram.
  const passosVivos = () => { if (!estado.cortes?.length) return passosDoCartao(estado.passos, estado.modelos?.length ? estado.modelos : chamadasDoTrace({ resumo: estado.resumo })); const { itens, partes } = cortado(); return passosDaParte(itens, partes.at(-1)); };
  const dados = () => ({ passos: passosVivos(), pensamento: estado.pensamento, prints: estado.prints, aprovacoes: aprovacoesFrescas(estado.aprovacoes), fim: false, pergunta: esperaResposta(id), desde: desdeDoTurno(), inicio: Number.isFinite(estado.t0) ? estado.t0 : undefined, parcial: estado.parcial, mostrados: jaDitos(), abertos, fechados });
  // O texto ao vivo do balão: os textos longos que ele já disse nesta parte e o que ainda escreve, um embaixo do outro. O que já
  // apareceu não sai para dar lugar ao seguinte. O curto vira o título do grupo no bloco; o que já é uma fala à vista não repete.
  const jaDitos = () => { const ditas = falasDoTurno(pendente, estado.t0 ?? undefined); return textosLongos(passosVivos()).filter(x => !ditas.has(textoVisto(x))); };
  // `dito`: o texto da etapa já fechou no servidor e fica à vista até a fala gravada entrar; gravada (inteira ou sem o resumo), ele sai.
  const jaGravado = agora => dito && [...falasDoTurno(pendente, estado.t0 ?? undefined)].some(x => x === agora || x.startsWith(agora) || (x.length > 40 && agora.startsWith(x)));
  const aoVivo = () => {
    const ditos = jaDitos(); let agora = textoVisto(estado.parcial);
    if (agora && jaGravado(agora)) agora = '';
    // O último parcial ainda repetido depois de o texto fechar não aparece duas vezes.
    return [...ditos, ...(agora && !textoVisto(ditos.at(-1)).startsWith(agora) ? [estado.parcial] : [])].join('\n\n');
  };
  // O turno adotado (F5, outra aba, etapa do card) conta do começo dele no servidor, não de quando a página abriu. O turno
  // mandado daqui conta do envio, sempre: o `inicio` chega depois (o gateway ou o Claude subindo) e o relógio não volta a zero.
  const desdeDoTurno = () => (retomar && Number.isFinite(estado.t0) && estado.relogio ? Date.now() - (agoraDoServidor(estado) - estado.t0) : Number(pendente.dataset.desde));
  const desenharVivo = () => {
    // Claude Code escrevendo: o texto cresce com o mesmo desenho da resposta, que entra no lugar dele no fim (concluir).
    // O servidor repete o último parcial a cada leitura: só redesenha quando ele muda.
    const texto = aoVivo();
    if (escrito !== texto) { escrito = texto; desenharParcial(parcial, escrito, { escrevendo: Boolean(estado.parcial) }); }
    postarPartes();
    if (card) atualizarCartao(card, dados());
    else {
      card = cartaoDoTurno(dados());
      vivo.replaceChildren(card); pendente.classList.add('com-cartao');
      if (!parado) relogioCartao = setInterval(() => pintarTempo(card), 1000); // a última puxada depois do parar() não liga relógio
    }
    // O pedido entra com os botões assim que chega, nos dois motores: o Claude Code segura o turno até o "sim"; no OpenClaw o
    // turno acaba logo depois do pedido e o cartão passa para baixo da resposta (anexarAprovacoes). Já na tela (outra fala, ou
    // lido do servidor), não repete.
    for (const a of estado.aprovacoes) {
      if (vivo.querySelector(`.cv-aprov[data-id="${a.id}"]`) || $('conversa').querySelector(`.cv-aprov[data-id="${a.id}"]`)) continue;
      const meu = aprovVivo.find(x => x.id === a.id) ?? (aprovVivo.push({ ...a }), aprovVivo.at(-1));
      vivo.append(cartaoDeAprovacao(meu)); vigiarAprovacoes(); somDePedido(meu, id);
    }
    botaoDoTraceAoVivo(card, estado);
    // Com o navegador em uso, "Ver tela" amplia o último print; a faixa de prints fica dentro de "Ver passos".
    if (estado.prints.length && !card.querySelector('.cv-cartao-tela')) {
      const ver = elemento('button', tx('Ver tela'), 'cv-cartao-tela'); ver.type = 'button';
      ver.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); ampliar(urlDoPrint(estado.prints.at(-1)), tx('Tela do navegador agora')); });
      card.querySelector('.cv-cartao-tempo').before(ver);
    }
    esconderFalasDoBloco();
    if (pendente.isConnected && !esperaResposta(id)) rolar(); // com pergunta na tela, o andamento não tira a pessoa dela
  };
  desenharVivo();
  const puxar = async () => {
    if (ocupado || virou) return; ocupado = true;
    try {
      const r = await pedir(`/api/agente/passos?conversa=${id}&desde=${pos}`);
      // O último parcial vem em toda leitura enquanto existe: repetido (o texto e o raciocínio ao vivo) não é novidade. No turno mandado daqui, parcial antes do
      // `inicio` é de outro turno (sobra no arquivo) e não entra.
      let comecou = retomar || estado.t0 != null;
      pos = r.pos; const novos = r.eventos.filter(e => { if (e.tipo === 'inicio' || e.tipo === 'retomada') comecou = true; return e.tipo !== 'parcial' || (comecou && ((e.texto ?? '') !== estado.parcial || (e.pensamento ?? '') !== (estado.pensamentoVivo ?? ''))); });
      if (doCard) {
        let fim = estado.fim; const i = novos.findIndex(e => { if (e.tipo === 'fim') fim = true; return e.tipo === 'inicio' && fim; });
        if (i >= 0) { virou = true; novos.splice(i); queueMicrotask(() => aoVirar?.()); }
        lidaPelosPassos(id, novos);
        // No fim de cada turno da etapa o servidor manda um parcial vazio: a fala vai para a conversa. Ela só chega na releitura, então
        // o texto não sai da tela por ele. Uma leitura no mesmo pedaço fecha o bloco sem ele, como antes.
        for (let k = novos.length - 1; k >= 0; k--) {
          if (novos[k].tipo !== 'parcial') continue;
          if (novos[k].texto) dito = false;
          else if (!novos[k].pensamento) { novos.splice(k, 1); dito = Boolean(estado.parcial); }
        }
        if (dito && novos.some(e => e.tipo === 'lida')) { estado.parcial = ''; dito = false; }
      }
      if (novos.length) { marcarRelogio(estado, novos); juntar(estado, novos, titulosDasSkills()); medirEspera(); desenharVivo(); leuNoMeio(id, novos); if (tirarDaFila(id, x => jaLeu(x, novos))) trazerResposta(id); else if (esperandoFala.has(id) && novos.some(e => e.tipo === 'texto')) trazerResposta(id); }
    } catch { /* o próximo ciclo tenta de novo */ } finally { ocupado = false; }
  };
  const pronto = pedir(`/api/agente/passos?conversa=${id}&desde=${retomar ? 'turno' : -1}`).then(r => {
    pos = r.pos; if (Number.isFinite(r.agora)) servidorNoEnvio = r.agora;
    if (retomar && r.eventos?.length) { marcarRelogio(estado, r.eventos); juntar(estado, r.eventos, titulosDasSkills()); jaVisto(estado.aprovacoes.map(a => `aprov-${a.id}`)); desenharVivo(); leuNoMeio(id, r.eventos); if ((r.agora ?? Date.now()) - estado.t0 > performance.now()) escritas.terminarTudo(); } // começou antes de a página abrir: o que já tinha chegado entra inteiro
  }, () => { pos = 0; });
  const timer = setInterval(() => { if (!parado) pronto.then(puxar); }, LEITURA_AO_VIVO_MS);
  return {
    estado, texto: aoVivo,
    // O começo do turno, o mesmo do relógio do cartão: a duração gravada no fim bate com o que a pessoa viu contar.
    desde: desdeDoTurno,
    repintar() { const texto = aoVivo(); if (escrito !== texto) { escrito = texto; desenharParcial(parcial, escrito, { escrevendo: Boolean(estado.parcial) }); } if (card) atualizarCartao(card, dados()); },
    temTexto: () => aoVivo() !== '',
    // Este texto já está à vista no balão ao vivo?
    mostra: texto => { const x = textoVisto(texto); return x !== '' && [...jaDitos(), estado.parcial, aoVivo()].some(y => textoVisto(y) === x); },
    // O turno já acabou no servidor? Lê os passos agora, sem esperar o próximo ciclo.
    async acabou() { await pronto; for (let k = 0; ocupado && k < 40; k++) await new Promise(ok => setTimeout(ok, 50)); await puxar(); return Boolean(estado.fim) || virou; },
    // O começo da parte viva (sem cortes, o do turno): a duração gravada da última fala é a dela.
    inicioDaParte: () => inicioDaParte,
    // Ele leu `idm` agora (o Esc valeu, ou os passos mostram a leitura sem o passo `lida`): o bloco vivo fecha aqui, como no `lida`.
    ler(idm) { if (parado || estado.cortes?.some(c => c.id === idm)) return; juntar(estado, [{ tipo: 'lida', id: idm }]); desenharVivo(); },
    // A conversa redesenhada (mostrar) põe de volta, antes de `vivo`, as partes fechadas e as mensagens lidas, na ordem.
    repor(vivo) {
      if (!estado.cortes?.length) return false;
      const { partes } = cortado();
      partes.slice(0, -1).forEach((p, k) => {
        if (p.tipo === 'fala') { if (postas[k] && !postas[k].isConnected) porParte(postas[k], partes[k + 1], vivo); return; }
        const el = itensNoMeio(id).find(x => x.id === p.id && x.lida)?.el;
        if (el && !el.isConnected) vivo.before(el);
      });
      return true;
    },
    // `esperarFim`: a resposta chegou, mas no gateway o fim da chamada ao modelo, o resumo e o `fim` saem de hooks que o
    // OpenClaw não espera (llm_output, agent_end): a última leitura vinha antes deles e o "oi" ficava sem cartão nem Trace.
    // Com o turno começado e sem `fim`, lê de novo por até ESPERA_DO_FIM_MS.
    async parar({ esperarFim = false } = {}) {
      tirarDaFila(id); esperandoFala.delete(id); parado = true; clearInterval(timer); clearInterval(relogioCartao); await pronto; ocupado = false; await puxar();
      for (const ate = Date.now() + ESPERA_DO_FIM_MS; esperarFim && estado.t0 != null && !estado.fim && Date.now() < ate;) { await new Promise(r => setTimeout(r, 200)); ocupado = false; await puxar(); }
      return estado;
    },
  };
}
// `junto`: leitura da abertura, dividida com a barra e o sino (leitura-junta.mjs) em vez de um pedido a mais.
// O csrf muda quando o painel reinicia (deploy): o POST com o velho volta 403 `codigo: 'csrf'`. A página busca o novo e manda
// o mesmo pedido de novo, uma vez, sem recarregar: o que o dono escreveu segue no caminho. Versão nova de JS é outra coisa
// (a pílula "Nova versão do painel").
async function renovarCsrf() {
  const d = await (await fetch('/api/agente', { cache: 'no-store' })).json();
  if (typeof d?.csrf === 'string' && d.csrf) csrf = d.csrf;
}
async function pedir(url, dados, signal, { junto = false, deNovo = false } = {}) {
  const resposta = await (!dados && junto ? lerJunto(url) : fetch(url, dados ? {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Painel-CSRF': csrf }, body: JSON.stringify(dados), signal,
  } : { cache: 'no-store' }));
  let resultado;
  try { resultado = await resposta.json(); } catch { throw Object.assign(new Error(semJson(resposta.status)), { caminho: caiuNoCaminho(resposta.status), status: resposta.status }); }
  if (resposta.status === 401) { location.href = '/entrar'; throw new Error(resultado.erro || tx('Sessão encerrada.')); }
  if (resposta.status === 403 && resultado?.codigo === 'csrf' && dados && !deNovo) { await renovarCsrf(); return pedir(url, dados, signal, { deNovo: true }); }
  // O status fica no erro: a tela de voz fecha quando o servidor não conhece mais a chamada (403/404/410).
  if (!resposta.ok) throw Object.assign(new Error(resultado.erro || resultado.error || tx('Não foi possível concluir. Tente novamente.')), { status: resposta.status, ...(resultado.codigo && { codigo: resultado.codigo }) });
  return resultado;
}
// Estado vazio: os pedidos de exemplo vêm do servidor (skills que a pessoa vê); sem eles ficam os fixos do HTML.
function pintarTela() {
  const b = $('selo-tela'); b.hidden = !telaAtual;
  if (telaAtual) b.replaceChildren(elemento('span', telaAtual.selo, 'cv-projeto-nome'), elemento('span', '×'));
  if (telaAtual) b.setAttribute('aria-label', tx`Contexto: ${telaAtual.selo}. Tirar`);
  pintarExemplos(telaAtual ? telaAtual.chips.map(texto => ({ texto })) : exemplosGerais);
}
function pintarExemplos(exemplos) {
  // Conversa de agente: as sugestões são da Revy (pasta da Revy, criar skill ou rotina), então ficam de fora.
  if (agenteId) { if (!tarefas.ligado()) document.querySelector('.cv-sugestoes').replaceChildren(); return; }
  const lista = (Array.isArray(exemplos) ? exemplos : []).filter(e => e && typeof e.texto === 'string' && e.texto);
  if (!lista.length) return;
  document.querySelector('.cv-sugestoes').replaceChildren(...lista.map(e => {
    const b = elemento('button', e.texto); b.type = 'button'; b.dataset.texto = e.texto; return b;
  }));
}
const MOTIVO_APAGADO = tx('Esse agente foi apagado. A conversa fica aqui para consulta.');
const ID_DE_AGENTE = /^[a-z0-9][a-z0-9-]{0,40}$/;
// Quem é o agente desta página: o da conversa de ?abrir= (GET /api/conversas?id=, que vale mais que o endereço e acha
// até a de agente apagado) ou o do endereço (?agente=). Sem ser o dono (/api/agentes dá 403) tudo fica como hoje, Revy.
// Devolve {id, registro|null (apagado), lista} ou null.
// Os pedidos saem juntos: /api/agentes, a conversa de ?abrir= e a lista do agente do endereço não esperam um pelo outro
// (antes eram três idas e voltas em fila). Só a lista de um agente que a conversa de ?abrir= revelou espera a conversa.
// As tarefas da conversa de ?abrir= já vêm na mesma resposta: a abertura não as pede de novo (conferirConversa).
let lidasNaAbertura = null, popupPedido = 0;
async function resolverAgente(pedido, abrirId) {
  const doEndereco = pedido && pedido !== 'revy' && ID_DE_AGENTE.test(pedido) ? pedido : null;
  const registroP = pedir('/api/agentes', undefined, undefined, { junto: true });
  // undefined: a conversa não é desta pessoa (vale o endereço); null: conversa da Revy.
  const daConversaP = abrirId ? pedir(`/api/conversas?id=${encodeURIComponent(abrirId)}`).then(r => { if (Array.isArray(r.conversa.tarefas)) lidasNaAbertura = r.conversa; return r.conversa.agente ?? null; }, () => undefined) : null;
  const listaP = doEndereco ? lerHist(doEndereco, true) : null;
  let registro;
  try { registro = (await registroP).agentes; } catch { return null; }
  let id = doEndereco;
  if (daConversaP) { const daConversa = await daConversaP; if (daConversa !== undefined) id = daConversa; }
  if (!id || id === 'revy') return null;
  return { id, registro: registro.find(a => a.id === id && !a.revy) ?? null, lista: await (id === doEndereco ? listaP : lerHist(id, true)) };
}
// Cabeçalho do agente: avatar, nome, o que faz e o caminho para o Configurar. Agente apagado fica só com o nome.
// A cor dos balões do agente (--cv-cor): a escolhida na gaveta de ajustes; sem escolha, azul no Desenvolvedor e grafite no resto.
function pintarCor() { $('painel-chat').style.setProperty('--cv-cor', corDoAgente(agenteFixo ?? fichaDaRevy)); }
function pintarAgente() {
  pintarCor(); $('gv-configurar').href = `/agente?id=${encodeURIComponent(agenteFixo ? agenteId : 'revy')}`;
  const cab = $('cabeca-agente');
  cab.hidden = !agenteId;
  if (!agenteId) return;
  const a = agenteFixo ?? { nome: agenteId, personagem: 'revy', faz: '' };
  cab.innerHTML = `${avatarHtml(a, 56)}<div class="cv-ag-texto"><strong>${escapar(a.nome)}</strong><span>${escapar(a.faz)}</span></div>${agenteFixo?.esteira ? txHtml`<a class="cv-proj-botao" href="/quadro?agente=${encodeURIComponent(agenteId)}">Quadro</a>` : ''}${agenteFixo?.tipo === 'prospeccao' ? txHtml`<a class="cv-proj-botao" href="/prospeccao?agente=${encodeURIComponent(agenteId)}">Quadro</a>` : ''}`; // o Configurar mora na gaveta de ajustes (botão ao lado do sino)
  ajustarAvatares(cab);
  // Tela de abertura: o rosto e o nome do agente no lugar da marca da Revy.
  const inicio = $('chat-inicio');
  // O rosto pode já estar lá, pintado do guardado (conversa-cedo.js): troca pelo da rede.
  (inicio.querySelector('#inicio-av') ?? inicio.querySelector('.cv-marca-grande'))?.replaceWith(Object.assign(document.createElement('span'), { id: 'inicio-av', innerHTML: avatarHtml(a, 96) }));
  inicio.querySelector('h2').textContent = a.nome;
  ajustarAvatares(inicio);
  document.title = tx`${a.nome} · Conversa`;
}
// A conversa de um agente trocou de motor no seletor (gateway <-> Claude Code): são sessões diferentes, então o histórico do
// outro motor não segue. A linha só avisa; ela não vai para o banco.
const linhaDeMotor = () => elemento('p', tx`Daqui em diante, ${agenteFixo.nome} responde com ${nomeDoModelo(modeloAtual)}.`, 'cv-aviso-motor');
function avisarTrocaDeMotor(antes) {
  if (!agenteFixo || !antes || !modeloAtual || ehClaudeCode(antes) === ehClaudeCode(modeloAtual) || !atuais.some(m => m.role === 'user')) return;
  $('conversa').append(linhaDeMotor());
}
// A abertura pinta uma vez só: os pedidos saem juntos, e histórico, sugestões e conversa aparecem no mesmo quadro
// (antes, cada resposta repintava a tela: sugestões fixas, as do servidor, as da tela de origem, e o histórico por último).
// Toda leitura da abertura sai na primeira onda, junto: o agente do endereço já diz de quem é a lista, e o que a barra e o sino
// também leem (/api/agente, /api/agentes, andamento) vai uma vez só. Do Brasil à VPS cada ida e volta custa ~250 ms; antes eram
// quatro em fila até a conversa ficar pronta.
async function abrir() {
  try {
    const q0 = new URLSearchParams(location.search), comAgente = Boolean(q0.get('agente') || q0.get('abrir'));
    const agenteP = pedir('/api/agente' + (q0.get('de') ? location.search : ''), undefined, undefined, { junto: !q0.get('de') });
    const resolvidoP = comAgente ? resolverAgente(q0.get('agente'), q0.get('abrir')) : Promise.resolve(null);
    const skillsP = pedir('/api/skills/lista').then(r => r.skills, () => skills);
    // A lista da Revy só quando a página é dela; a de um agente vem do resolverAgente.
    const histP = comAgente ? null : lerHist(), projetosP = pedir('/api/projetos').then(r => r.projetos, () => null);
    const andamentoP = pedir('/api/agente/andamento', undefined, undefined, { junto: true });
    // Agente que tinha esteira na última visita (conversa-guardada.mjs): as opções do Novo pedido e os cards já saem agora.
    const doGuardado = { opcoes: '/api/esteira/opcoes', cards: `/api/esteira/cards?agente=${encodeURIComponent(q0.get('agente'))}` };
    for (const x of esteiraNaUltimaVisita()) lerJunto(doGuardado[x]).catch(() => {});
    // Sem isso, uma falha do /api/agente deixaria as outras promessas rejeitando sem ninguém ouvir.
    skillsP.catch(() => {}); histP?.catch(() => {}); resolvidoP.catch(() => {}); andamentoP.catch(() => {});
    const dados = await agenteP;
    csrf = dados.csrf; agente = dados.agente; skillsLigado = dados.guardarSkill === true;
    const resolvido = await resolvidoP;
    if (resolvido) { agenteId = resolvido.id; agenteFixo = resolvido.registro; agenteApagado = !resolvido.registro; }
    else pedir('/api/agentes', undefined, undefined, { junto: true }).then(r => { fichaDaRevy = r.agentes?.find(a => a.revy) ?? null; if (!agenteFixo) pintarCor(); }, () => {});
    ligarVoz(dados);
    exemplosGerais = dados.exemplos; pintarExemplos(dados.exemplos);
    estadoClaudeCode = dados.claudeCode ?? null; modelos = Array.isArray(dados.modelos) ? dados.modelos : []; padraoModelo = dados.padrao ?? padraoModelo;
    // Um seletor só para todo agente (servidor: seletorDoTipo): a lista, o que vem marcado e o aviso do topo do tipo deste
    // agente. O que não roda vem com `aviso` e aparece apagado; quem decide o motor de cada nome é o servidor.
    const doTipo = dados.seletores?.[agenteFixo?.tipo ?? 'comum'] ?? dados.seletores?.comum;
    seletorDoServidor = Boolean(doTipo);
    modelosNoMenu = doTipo ? doTipo.modelos : modelos;
    if (doTipo) { modelos = doTipo.modelos.filter(m => m.disponivel !== false); padraoModelo = doTipo.padrao ?? padraoModelo; }
    preferencias = dados.preferencias ?? preferencias; definirTecnico(preferencias.tecnico === true);
    usarModelo(null, null, { nova: true }); pintarAgente();
    // Agente de Prospecção: o Trabalho (o que ele fez hoje) no topo do chat, relido sozinho enquanto a aba está aberta.
    if (agenteFixo?.tipo === 'prospeccao' && !agenteApagado) montarTrabalho($('faixa-trabalho'), { agente: agenteId });
    // Microfone só existe em página segura (https ou localhost) e em navegador com MediaRecorder.
    const microfone = Boolean(navigator.mediaDevices?.getUserMedia && window.MediaRecorder);
    audioLigado = Boolean(dados.audio && microfone);
    // Sem botão, a tela diz por quê: senão parece que o áudio não foi feito.
    audioMotivo = audioLigado ? '' : !dados.audio ? tx('Áudio desligado: a transcrição ainda não foi configurada. Avise quem instalou o Revy Agents.') : tx('Áudio indisponível: este navegador não libera o microfone nesta página.');
    $('nome-agente').textContent = !agente.disponivel ? tx('Agente indisponível') : agente.donoNome ? tx`Agente de ${agente.donoNome}` : tx('Agente');
    // Aviso de modelo: o do seletor deste agente; sem ele (agente de teste), o aviso que o agente deu.
    const msg = agente.disponivel ? (doTipo && 'aviso' in doTipo ? doTipo.aviso : agente.aviso) : (agente.motivo || tx('O agente não está disponível.'));
    semModelo = Boolean(agente.disponivel && msg);
    $('agente-motivo').hidden = !msg;
    $('agente-motivo').textContent = msg ?? '';
    // Aviso de modelo faltando (só o dono recebe avisoPasso): o botão abre o assistente no passo que resolve.
    const passo = agente.disponivel && msg && ['claude', 'deepseek'].includes(agente.avisoPasso) ? agente.avisoPasso : null;
    if (passo) { const b = document.createElement('a'); b.className = 'agente-motivo-acao'; b.href = `/configuracoes?passo=${passo}`; b.textContent = tx('Conectar'); $('agente-motivo').append(' ', b); }
    if (agenteApagado) { $('agente-motivo').textContent = MOTIVO_APAGADO; $('agente-motivo').hidden = false; }
    // Retoma de onde parou, reusando o id: a conversa ativa volta para a tela.
    skills = await skillsP; // sem skills: o `/` não abre a lista
    hist = { ...(await (resolvido?.lista ?? histP ?? lerHist())), ativa: lerAtiva() };
    // Com o chat das tarefas, a que o endereço pede ou a que estava aberta pode não vir na lista: só aí há uma leitura a mais.
    const faltando = chatLigadoNa(agenteFixo) && [q0.get('abrir'), eraDeTarefa(hist.ativa) && hist.ativa].find(id => id && !hist.itens.some(e => e.id === id));
    if (faltando) { const { itens } = await lerHist(agenteId, true, faltando); if (itens.length) hist.itens = itens; }
    await adotarAndamento(andamentoP);
    const anterior = hist.ativa ? hist.itens.find(e => e.id === hist.ativa) : null;
    if (anterior) mostrar(anterior);
    else {
      conversa = hist.ativa || crypto.randomUUID(); marcarVendo();
      atuais = [];
      // Conversa ainda sem mensagem: as escolhas feitas antes do F5 só existem aqui na aba.
      const guardadas = lerEscolhas(conversa);
      if (guardadas.projeto) projetoAtual = guardadas.projeto;
      if (guardadas.contaClaude) contaFixa = guardadas.contaClaude;
      if (guardadas.modelo && modelos.length) usarModelo(guardadas.modelo, guardadas.esforco);
    }
    hist.ativa = conversa;
    try { projetos = Object.fromEntries((await projetosP).map(p => [p.slug, { nome: p.nome, icone: p.icone, cor: p.cor, contaClaude: p.contaClaude }])); } catch { /* sem projetos: tudo vira "sem projeto" no envio */ }
    gravarHist(); renderHist(); pintarProjeto();
    // Criação começa sempre em conversa nova: a que estava aberta vai para o histórico.
    const tipo = tipoDeCriacao(location.search), deTela = new URLSearchParams(location.search).get('de');
    const slug = new URLSearchParams(location.search).get('projeto'), abrirId = new URLSearchParams(location.search).get('abrir');
    // Vindo do sino (?abrir=<conversa>): abre a conversa do pedido de aprovação, se ela estiver no histórico.
    if (abrirId) {
      // O sino e a Equipe também mandam ?aprov=<id>&decisao=aceitar|recusar: depois de abrir a conversa, decide pelo cartão
      // (uma vez só, e só com o clique anotado na aba; decidirDeFora desenha o cartão que faltar ou diz por que não deu).
      const q = new URLSearchParams(location.search), aprov = q.get('aprov'), decisao = q.get('decisao');
      history.replaceState(null, '', enderecoLimpo()); tarefas.abrirCom(abrirId, Number(q.get('tarefa')));
      const achou = hist.itens.some(e => e.id === abrirId), popup = chatLigadoNa(agenteFixo) ? Number(q.get('popup')) : 0;
      // O aviso de uma tarefa cujo chat já não existe: o quadro mostra a mesma tarefa.
      if (popup > 0 && !achou) { location.replace(`/quadro?agente=${encodeURIComponent(agenteId)}&tarefa=${popup}`); return; }
      if (popup > 0) popupPedido = popup;
      if (abrirId !== conversa && achou) retomar(abrirId); inicio();
      if (aprov && (decisao === 'aceitar' || decisao === 'recusar') && usarClique(aprov, decisao)) decidirDeFora(abrirId, aprov, decisao);
    }
    else if (tipo) { nova(); abrirCriacao(tipo); } else if (deTela && dados.tela) {
      // Veio de uma tela: conversa nova com o contexto dela e os pedidos de exemplo daquela tela.
      nova(); const t = dados.tela; history.replaceState(null, '', enderecoLimpo());
      if (t.de === 'projeto') { projetoAtual = t.projeto; pintarProjeto(); exemplosGerais = t.chips.map(texto => ({ texto })); pintarExemplos(exemplosGerais); }
      else { telaAtual = { de: t.de, skill: t.skill, pessoa: t.pessoa, selo: t.selo, chips: t.chips }; pintarTela(); }
      inicio(); renderHist();
    } else if (slug && projetos[slug]) {
      // Conversa nova já no projeto; a URL volta ao normal para recarregar não abrir outra.
      nova(); projetoAtual = slug; history.replaceState(null, '', enderecoLimpo()); inicio(); renderHist(); pintarProjeto();
    } else if (new URLSearchParams(location.search).has('nova')) {
      // Nova conversa da barra lateral, vinda de outra página: abre em conversa nova e o endereço volta ao normal.
      nova(); history.replaceState(null, '', enderecoLimpo());
    } else inicio();
    rolar(true);
    trocouConversa();
    paginaPronta = true; lidasNaAbertura = null; lerBolinhas(true); guardarCedo();
    if (popupPedido) { tarefas.abrirPopup(abrirId, popupPedido); popupPedido = 0; }
    apresentar();
  } catch (e) { aberturaFalhou = true; avisar(e.message); }
  controles();
  for (const e of listaHist.querySelectorAll('.hist-esqueleto')) e.remove(); // se a abertura falhou antes do renderHist
  $('workspace').classList.remove('carregando');
}
// ---- esteira do Desenvolvedor: a conversa de um card (rotas em site/servidor/esteira.mjs) ----
// Com card aberto: faixa de etapas no topo, pergunta com botões, spec para aprovar e ações no fim da conversa. O envio vai
// para /api/esteira/mensagem. Sem conversa aberta, num agente com `esteira`, o campo vira "Novo pedido". Texto vindo do modelo
// entra sempre por textContent (renderTexto, elemento) ou escapado (esteira-conversa.mjs); nunca innerHTML cru.
const timersDeConfirmacao = new Set();
const comentariosDecididos = new Map(); // `numero:id` -> { d: comentário, decidido: 'atendido' | 'ignorado' }
let caraDaPonta = ''; // o que a ponta mostrava na última pintura
let numeroPintado = null; // card da última pintura da faixa
// A faixa do card é a peça de passos (passos-trilho.mjs). O nível do card é um botão só ("Normal" com seta) no lado dela; as três
// opções abrem no encaixe de baixo. Abrir o nível fecha a lista de passos e a lista fecha o nível. Os nós só são refeitos quando algo
// deles muda: a leitura de 3 s não fecha a lista nem as opções, não tira o foco e não reinicia a respiração do ponto.
let nivelAberto = false, nivelEnviando = false, nivelNo = null, nivelChave = '', opcoesNo = null, opcoesChave = '';
let passosAbertos = false, linksNo = null, linksChave = '', cancelarNo = null;
const comoNo = (html) => { const t = document.createElement('template'); t.innerHTML = html; return t.content.firstElementChild; };
const encaixe = (nome) => $('faixa-esteira').querySelector(`[data-encaixe="${nome}"]`);
function pintarNivel(foco = null) {
  const n = cardAtual ? nivelDoCard(cardAtual) : null, lado = encaixe('lado'), extra = encaixe('extra'), dentro = encaixe('lista');
  const destino = n?.pode ? lado : dentro; // trocável: botão no lado da faixa; fixo: a linha "Nível: Normal" na lista
  if (!n || !lado || !dentro) { nivelNo?.remove(); opcoesNo?.remove(); nivelNo = opcoesNo = null; nivelChave = opcoesChave = ''; nivelAberto = nivelEnviando = false; return; }
  const aberto = nivelAberto && n.pode, ativo = document.activeElement;
  const refoco = foco ?? (nivelNo?.contains(ativo) ? 'trocar' : opcoesNo?.contains(ativo) ? ativo.dataset.nivel : null);
  const chaveNivel = [n.valor, n.pode, aberto, nivelEnviando].join();
  if (chaveNivel !== nivelChave || !nivelNo?.isConnected || nivelNo.parentElement !== destino) {
    const novo = comoNo(nivelHtml(n, { aberto, enviando: nivelEnviando, emLinha: true })); // escapado em esteira-conversa.mjs
    novo.querySelector('.es-nivel-trocar')?.addEventListener('click', () => {
      if (nivelEnviando) return;
      nivelAberto = !nivelAberto; if (nivelAberto) passosAbertos = false;
      pintarFaixa(nivelAberto ? n.valor : 'trocar');
    });
    nivelNo?.remove(); destino.prepend(novo);
    nivelNo = novo; nivelChave = chaveNivel;
  }
  const chaveOpcoes = aberto ? [n.valor, nivelEnviando].join() : '';
  if (chaveOpcoes !== opcoesChave || (aberto && !opcoesNo?.isConnected)) {
    opcoesNo?.remove(); opcoesNo = null;
    if (aberto) {
      opcoesNo = comoNo(opcoesDeNivelHtml(n.valor, { enviando: nivelEnviando }));
      for (const b of opcoesNo.querySelectorAll('.es-nivel-opcao')) b.addEventListener('click', () => escolherNivel(b.dataset.nivel));
      extra.append(opcoesNo);
    }
    opcoesChave = chaveOpcoes;
  }
  if (refoco) (refoco === 'trocar' ? nivelNo.querySelector('.es-nivel-trocar') : opcoesNo?.querySelector(`[data-nivel="${refoco}"]`))?.focus({ preventScroll: true });
}
// O painel "Entregas do plano" embaixo do trilho (só com a lista da API; card antigo fica sem ele). Aberto no computador, recolhido
// no celular; a escolha da pessoa fica por card enquanto a página está aberta. Só redesenha quando algo muda, para a leitura de 3 s
// não tirar o foco do botão. Devolve o encaixe do link das mudanças no cabeçalho, ou null sem painel.
const entregasAbertas = new Map();
let entregasChave = '';
const noCelular = () => matchMedia('(max-width: 779px)').matches;
function pintarEntregas(c) {
  const sec = $('entregas-card'), numero = c?.card?.numero;
  if (!entregasAbertas.has(numero)) entregasAbertas.set(numero, !noCelular());
  const html = c ? entregasHtml(c.entregas, { aberto: entregasAbertas.get(numero), repo: c.card.repo }) : '';
  const chave = `${numero}|${html}`;
  if (chave !== entregasChave) {
    const tinhaFoco = sec.contains(document.activeElement) && document.activeElement.classList.contains('en-abre');
    // O link das mudanças que estava no cabeçalho sai junto; pintarFaixa o põe de novo (linksNo desconectado).
    sec.innerHTML = html; entregasChave = chave; sec.hidden = !html; // escapado em esteira-conversa.mjs
    if (tinhaFoco) sec.querySelector('.en-abre')?.focus({ preventScroll: true });
  }
  return html ? sec.querySelector('[data-encaixe="entregas-lado"]') : null;
}
$('entregas-card').addEventListener('click', (e) => {
  const b = e.target.closest('.en-abre'), numero = cardAtual?.card?.numero;
  if (!b || numero == null) return;
  entregasAbertas.set(numero, b.getAttribute('aria-expanded') !== 'true'); pintarFaixa();
});
// A peça de passos do card: passos, situação (cor e texto), "Em <lugar>", o link das mudanças ao lado e o Cancelar card no pé da lista.
// Embaixo do trilho, a linha "Fazendo a entrega 3 de 5 · Etapa 5 de 8" e o painel de entregas; o link das mudanças vai para o
// cabeçalho do painel quando ele existe.
function pintarFaixa(foco = null) {
  const faixa = $('faixa-esteira'), c = cardAtual, sub = $('faixa-sub');
  if (!c) { montarPassos(faixa, {}); nivelNo = opcoesNo = linksNo = cancelarNo = null; linksChave = ''; passosAbertos = false; pintarNivel(); sub.hidden = true; pintarEntregas(null); return; }
  const { card, arquivos } = c, { situacao, rotulo } = situacaoDoCard(c), lugar = ondeDoCard(card);
  const passos = passosDoCard(c.etapas, arquivos).map((p) => (situacao === 'pronto' ? { ...p, estado: 'feita' } : p));
  const nos = montarPassos(faixa, {
    id: 'passos-card', passos, situacao, rotulo, aberto: passosAbertos, linkAberto: arquivoAberto,
    onde: lugar.texto ? { frase: tx`Em ${lugar.texto}`, dica: lugar.dica } : { frase: tx('Lugar a escolher'), dica: tx('Onde este pedido vai ser feito') },
  }, {
    aoAlternar: (aberto) => { passosAbertos = aberto; if (aberto) nivelAberto = false; pintarFaixa(); },
    aoLink: (chave) => {
      arquivoAberto = arquivoAberto === chave ? null : chave; pintarEsteira();
      if (arquivoAberto) $('esteira-ponta').querySelector('.es-arquivo')?.scrollIntoView({ block: 'nearest' });
    },
  });
  if (!nos) { pintarNivel(); sub.hidden = true; pintarEntregas(null); return; }
  pintarNivel(foco);
  const linha = linhaDoTopo(passos, c.entregas);
  if (sub.textContent !== linha) sub.textContent = linha;
  sub.hidden = !linha;
  const ladoDoPainel = pintarEntregas(c);
  // O link das mudanças fica à vista com a lista fechada. O texto curto é o do celular; o nome acessível é sempre o longo (aria-label).
  const url = urlDaPr(card.pr);
  const destino = ladoDoPainel ?? nos.lado;
  const icone = !ladoDoPainel && Boolean(nivelDoCard(c)?.pode), chaveLink = `${url ?? ''}|${icone}`; // nível trocável e link juntos: o link vira só o ícone
  if (linksNo?.isConnected && linksNo.parentElement !== destino) destino.append(linksNo);
  if (chaveLink !== linksChave || (url && !linksNo?.isConnected)) {
    linksNo?.remove(); linksNo = null; linksChave = chaveLink;
    if (url) {
      const a = elemento('a', undefined, `es-link es-link-pr${icone ? ' es-link-icone' : ''}`); a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.setAttribute('aria-label', tx('Ver as mudanças'));
      const longo = elemento('span', tx('Ver as mudanças'), 'es-link-longo'), curto = elemento('span', tx('Mudanças'), 'es-link-curto'); curto.setAttribute('aria-hidden', 'true');
      const seta = comoNo('<svg class="es-link-svg" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M7 17 17 7M9 7h8v8"/></svg>');
      a.append(longo, curto, seta); destino.append(a); linksNo = a;
    }
  }
  // Cancelar card mora no pé da lista, longe da conversa: nela, parecia uma resposta do agente. Um botão por card, para o pedido de
  // confirmação (dois toques) não sumir quando o card se atualiza.
  const cancelavel = card.estado !== 'feito' && card.estado !== 'cancelado';
  if (!cancelavel) { cancelarNo?.remove(); cancelarNo = null; }
  else if (!cancelarNo) cancelarNo = botaoConfirmado(tx('Cancelar card'), tx('Confirmar: cancelar o card?'), 'es-link es-cancelar', () => agirNoCard('/api/esteira/cancelar'));
  if (cancelarNo && !cancelarNo.isConnected) nos.pe.append(cancelarNo);
}
// O esforço do card aberto: grava no servidor e vale a partir da próxima etapa. Recusado, o seletor volta ao do card.
let esforcoEnviando = false;
async function trocarEsforcoDoCard(valor) {
  const c = cardAtual; if (!c?.card) return;
  const outro = () => cardAtual?.card.numero !== c.card.numero;
  if (esforcoEnviando || valor === c.card.esforco) { chaveDaEsteira = ''; pintarModeloDaEsteira(); return; }
  esforcoEnviando = true;
  try {
    const r = await pedir('/api/esteira/esforco', { numero: c.card.numero, esforco: valor });
    if (outro()) return;
    $('chat-erro').hidden = true;
    c.card.esforco = typeof r?.card?.esforco === 'string' ? r.card.esforco : valor;
    await atualizarCard(true);
  } catch (e) { if (!outro()) erroDoChat(e.message); }
  finally { esforcoEnviando = false; }
  if (!outro()) { chaveDaEsteira = ''; pintarModeloDaEsteira(); }
}
async function escolherNivel(valor) {
  const c = cardAtual; if (!c || nivelEnviando) return;
  const outro = () => cardAtual?.card.numero !== c.card.numero; // trocou de card no meio: o resultado não mexe no que está na tela
  if (valor === c.nivel) { nivelAberto = false; pintarNivel('trocar'); return; }
  nivelEnviando = true; pintarNivel();
  try { await pedir('/api/esteira/nivel', { numero: c.card.numero, nivel: valor }); if (outro()) return; $('chat-erro').hidden = true; nivelAberto = false; nivelEnviando = false; await atualizarCard(true); }
  catch (e) { if (outro()) return; erroDoChat(e.message); nivelEnviando = false; }
  if (outro()) return;
  pintarNivel(nivelAberto ? valor : 'trocar');
}
document.addEventListener('keydown', (e) => {
  if (!nivelAberto || !(nivelNo || opcoesNo)) return;
  if (e.key === 'Escape') { e.preventDefault(); nivelAberto = false; pintarNivel('trocar'); return; }
  const alvo = e.target.closest?.('.es-nivel-opcao'), passo = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
  if (!alvo || !passo) return;
  e.preventDefault();
  const l = [...opcoesNo.querySelectorAll('.es-nivel-opcao')]; l[(l.indexOf(alvo) + passo + l.length) % l.length].focus({ preventScroll: true });
});
const blocosEscolhidos = new Map(); // `numero:etapa:rodada` -> { aberto, todos }: o que a pessoa fez com o QA e o Review
let planoEscolhido = null; // { numero, aberto }: o que a pessoa fez com o <details> do plano; só vale para o mesmo card
// `pedindoMudanca`: false, ou a etapa a que o pedido de mudança volta ('produto' ou 'design').
let cardAtual = null, relogioCard = null, assinaturaCard = '', atualizadoDoCard = null, respostasDoCard = null, arquivoAberto = null, pedindoMudanca = false;
const cartoes = new Set(); // conversas que são de card: o servidor grava as mensagens delas, a página não salva
// Conversa de um agente com esteira: 'carregando' até o GET do card voltar, 'erro' se ele falhou (não 404), 'nao' no 404.
// Enquanto não é 'nao', o envio nunca cai na rota comum: ela empurraria na branch padrão sem PR (revisão final, I2).
const situacaoCard = new Map();
const AVISO_CARD_CARREGANDO = tx('Ainda conferindo se esta conversa é de um card. Tente de novo em instantes.');
const AVISO_CARD_ERRO = tx('Não consegui conferir se esta conversa é de um card. Tente de novo.');
const ESTADOS_PARADOS = new Set(['feito', 'cancelado', 'spec-para-aprovar', 'pr-pronta', 'conferir', 'travou']);
// Todo agente com o bloco `esteira` (objeto) está no modo esteira; o `repos` de antes de 11 dez não conta mais.
const esteiraDoAgente = () => (agenteFixo?.esteira && typeof agenteFixo.esteira === 'object' && !Array.isArray(agenteFixo.esteira) ? agenteFixo.esteira : null);
const modoNovoPedido = () => Boolean(esteiraDoAgente() && !chatDeTarefas() && !cardAtual && atuais.length === 0 && !somenteLeitura && !agenteApagado);
// Modelo e esforço do card: escolhidos no Novo pedido; na conversa do card, os gravados na criação, travados. Os modelos do
// Novo pedido vêm de GET /api/esteira/opcoes, uma vez por página; até lá, os do Claude Code que o seletor da conversa já tem.
let opcoesDaEsteira = null, opcoesPedidas = false, escolhaDoPedido = { modelo: null, esforco: null }, chaveDaEsteira = '';
async function pedirOpcoesDaEsteira() {
  opcoesPedidas = true;
  try { opcoesDaEsteira = await pedir('/api/esteira/opcoes', undefined, undefined, { junto: true }); } catch { return; } // sem as opções, ficam as do seletor da conversa
  // App de desktop sem Acesso completo: o Desenvolvedor não roda; a frase do servidor explica como ligar.
  if (opcoesDaEsteira?.semAcesso) { const e = $('chat-erro'); e.textContent = opcoesDaEsteira.semAcesso; e.hidden = false; }
  pintarModeloDaEsteira();
}
// Com o seletor do servidor, a lista do Novo pedido é a mesma do seletor deste agente (seletorDoTipo); servidor antigo, a da esteira.
const modelosDaEsteira = (noMenu = false) => (!seletorDoServidor && Array.isArray(opcoesDaEsteira?.modelos) ? opcoesDaEsteira.modelos : noMenu ? modelosNoMenu : modelos)
  .filter(m => ehClaudeCode(m?.ref) && Array.isArray(m.esforcos));
function escolherNaEsteira() {
  const doCard = cardAtual?.card;
  if (doCard) { modeloAtual = ehClaudeCode(doCard.modelo) ? doCard.modelo : CLAUDE_CODE; esforcoAtual = doCard.esforco ?? null; return; }
  if (!modoNovoPedido()) { modeloAtual = CLAUDE_CODE; esforcoAtual = 'high'; return; }
  const lista = modelosDaEsteira(), livres = lista.filter(x => !avisoDoModelo(x));
  const lemb = escolhaDoPedido.modelo ? null : escolhaLembrada(preferencias.escolhas, chaveDaEscolha(), livres), pedido = lemb ? { modelo: lemb.modelo, esforco: lemb.esforco } : escolhaDoPedido;
  const escolhido = acharModelo(livres, pedido.modelo);
  const m = escolhido ?? livres.find(x => x.ref === CLAUDE_CODE) ?? livres[0] ?? lista.find(x => x.ref === CLAUDE_CODE) ?? lista[0];
  modeloAtual = escolhido ? pedido.modelo : m?.ref ?? CLAUDE_CODE;
  esforcoAtual = m?.esforcos.includes(pedido.esforco) ? pedido.esforco : m?.padrao ?? 'high';
}
// O que o seletor mostra no modo esteira: null esconde. O card só leva o que gravou (o nome vem do servidor).
function seletorDaEsteira() {
  const doCard = cardAtual?.card;
  if (doCard) {
    const ref = doCard.modelo ?? CLAUDE_CODE;
    // Card aberto: os esforços do modelo dele, para trocar no meio (POST /api/esteira/esforco). Fechado, só o gravado.
    const livre = doCard.podeTrocarEsforco === true && Array.isArray(doCard.esforcos) && doCard.esforcos.length > 1 && doCard.esforcos.includes(doCard.esforco);
    return { lista: [{ ref, nome: doCard.modeloNome ?? modelos.find(m => m.ref === ref)?.nome ?? tx('Claude') }], valor: ref, esforcos: livre ? doCard.esforcos : doCard.esforco ? [doCard.esforco] : [], fixo: true, esforcoLivre: livre };
  }
  if (!modoNovoPedido()) return null;
  const lista = modelosDaEsteira(true);
  return { lista, valor: modeloAtual, esforcos: acharModelo(lista, modeloAtual)?.esforcos ?? [], fixo: false };
}
// Roda a cada controles() (a cada tecla): só repinta quando o card, o modo ou a escolha mudam.
function pintarModeloDaEsteira() {
  if (!comEsteira()) { chaveDaEsteira = ''; return; }
  if (!opcoesPedidas && modoNovoPedido()) pedirOpcoesDaEsteira();
  escolherNaEsteira();
  const doCard = cardAtual?.card;
  const chave = JSON.stringify([doCard ? [doCard.numero, doCard.modelo, doCard.esforco, doCard.modeloNome, doCard.esforcos ?? null, doCard.podeTrocarEsforco === true] : null, modoNovoPedido(), modeloAtual, esforcoAtual, opcoesDaEsteira?.modelos ?? null, modelos.length]);
  if (chave === chaveDaEsteira) return;
  chaveDaEsteira = chave;
  pintarModelo();
}
// Só links do GitHub viram link; qualquer outra coisa que o servidor mande fica sem href.
function urlDaPr(pr) {
  try { const u = new URL(pr); return u.protocol === 'https:' && u.hostname === 'github.com' ? u.href : null; } catch { return null; }
}
function botaoDeAcao(texto, classe, aoClicar) {
  const b = elemento('button', texto, classe); b.type = 'button'; b.addEventListener('click', aoClicar); return b;
}
// Ação sem volta (main, cancelar): o primeiro clique pede confirmação no próprio botão por 5 s; só o segundo age.
function botaoConfirmado(texto, confirmar, classe, aoConfirmar) {
  let timer = null;
  const b = botaoDeAcao(texto, classe, () => {
    if (timer) { clearTimeout(timer); timersDeConfirmacao.delete(timer); timer = null; aoConfirmar(); return; }
    b.textContent = confirmar; b.classList.add('confirmando');
    timer = setTimeout(() => { timersDeConfirmacao.delete(timer); timer = null; b.textContent = texto; b.classList.remove('confirmando'); }, 5000);
    timersDeConfirmacao.add(timer);
  });
  return b;
}
// Guarda o que a pessoa já marcou ou escreveu na pergunta (e no pedido de mudança) para o repintar da leitura não apagar.
function estadoDosCampos() {
  const campos = [...$('esteira-ponta').querySelectorAll('.es-mudanca textarea, .es-discorda input')];
  return { numero: numeroPintado, valores: campos.map(c => ({ n: c.name || 'mudanca', v: c.value, marcado: c.checked, t: c.type })) };
}
function restaurarCampos(antes, raiz) {
  for (const c of raiz.querySelectorAll('.es-mudanca textarea, .es-discorda input')) {
    const nome = c.name || 'mudanca';
    for (const x of antes.valores) {
      if (x.n !== nome) continue;
      if (c.type === 'radio' || c.type === 'checkbox') { if (x.marcado && x.v === c.value) c.checked = true; }
      else if (x.v && !c.value) c.value = x.v;
    }
  }
}
// Dentro de um card, quem é o agente cabe na linha do topo: a conversa ganha a altura do cabeçalho grande.
function acomodarCabeca(noCard) {
  const pane = $('painel-chat'), cab = $('cabeca-agente');
  if (pane.classList.contains('com-card') === noCard) return;
  pane.classList.toggle('com-card', noCard);
  if (noCard) $('tamanho').before(cab); else $('faixa-esteira').before(cab);
}
// O relatório do QA e o do Review ficam na conversa na hora em que saíram: entram antes da primeira fala mais nova. Sem nada
// mais novo, ficam logo antes da ponta (e da bolha ao vivo). Sem hora (card antigo), entram antes da primeira mensagem do dono
// depois da última fala do agente. Sempre filhos da conversa, nunca da ponta, que guarda só o que pede uma ação.
function porNaHora(novo, quando, chave) {
  const c = $('conversa'), ponta = $('esteira-ponta'), vivo = emCurso.get(conversa)?.pendente;
  // O mesmo relatório da pintura anterior (a mesma chave) é o mesmo elemento, atualizado no lugar.
  const hora = quando ? Date.parse(quando) : NaN;
  novo.classList.add('es-relatorio');
  if (Number.isFinite(hora)) novo.dataset.quando = String(hora);
  const velho = relatoriosVelhos.get(chave); relatoriosVelhos.delete(chave);
  const bloco = velho ? noLugar(velho, novo) : novo; bloco._lugar = chave;
  const falas = [...c.querySelectorAll(':scope > .cv-msg')];
  let antes;
  // Os blocos já postos (QA, Review, linhas de andamento) também têm hora: o que chega entra na ordem certa entre eles.
  if (Number.isFinite(hora)) antes = [...c.querySelectorAll(':scope > .cv-msg, :scope > .es-relatorio[data-quando]')].find(m => m !== bloco && Number(m.dataset.quando ?? -1) > hora);
  else {
    const ultima = falas.findLastIndex(m => m.classList.contains('assistant') && !m.classList.contains('pending') && !m.classList.contains('digitando'));
    antes = falas.slice(ultima + 1).find(m => m.classList.contains('user'));
  }
  // A bolha ao vivo não tem hora. Sem fala mais nova, o bloco fica antes dela, a não ser que uma fala já esteja depois dela
  // (a mensagem mandada com a etapa rodando entra embaixo da bolha).
  const vivoNoFim = vivo?.isConnected && !falas.some(m => m.dataset.quando !== undefined && (vivo.compareDocumentPosition(m) & Node.DOCUMENT_POSITION_FOLLOWING));
  return porNoLugar(bloco, chave, antes ?? (vivoNoFim ? vivo : ponta));
}
// Os relatórios da pintura anterior, pela chave: o que a repintura não puser de novo sai no fim dela (desenharEsteira).
let relatoriosVelhos = new Map();
// Põe `el` antes de `ref`, a não ser que ele já esteja ali: entre os dois só pode haver o que não conta para a ordem (a hora entre
// falas, outro relatório sem hora). Mover tira o elemento da tela e o põe de novo, então só o que está fora do lugar se move.
const ORDEM_DA_CONVERSA = ':scope > .cv-msg, :scope > .es-relatorio[data-quando], :scope > .es-eco, #esteira-ponta';
function porNoLugar(novo, chave, ref) {
  const c = $('conversa'), velho = relatoriosVelhos.get(chave); relatoriosVelhos.delete(chave);
  const el = velho && velho !== novo ? noLugar(velho, novo) : novo; el._lugar = chave;
  let n = el.parentNode === c ? el.nextElementSibling : null;
  while (n && n !== ref && !n.matches(ORDEM_DA_CONVERSA)) n = n.nextElementSibling;
  if (el.parentNode !== c || n !== ref) c.insertBefore(el, ref);
  return el;
}
// O elemento da tela recebe o desenho novo sem sair dela: igual, nada muda (nem o que está dentro); diferente, os atributos e o
// conteúdo passam a ser os do novo, com os ouvintes dele. O foco (e o cursor) que estava lá dentro volta ao mesmo lugar; o que foi
// escrito, marcado, aberto ou fechado já vem no desenho novo (estadoDosCampos, planoEscolhido, blocosEscolhidos).
function noLugar(velho, novo) {
  if (velho === novo || velho.isEqualNode(novo)) return velho;
  const foco = velho !== document.activeElement && velho.contains(document.activeElement) ? document.activeElement : null, caminho = [];
  for (let n = foco; n && n !== velho; n = n.parentElement) caminho.unshift([...n.parentElement.children].indexOf(n));
  const cursor = foco?.matches('textarea, input[type=text]') ? [foco.selectionStart, foco.selectionEnd, foco.selectionDirection] : null;
  for (const a of [...velho.attributes]) if (!novo.hasAttribute(a.name)) velho.removeAttribute(a.name);
  for (const a of novo.attributes) if (velho.getAttribute(a.name) !== a.value) velho.setAttribute(a.name, a.value);
  velho.replaceChildren(...novo.childNodes);
  if (foco) {
    const mesmo = caminho.reduce((n, i) => n?.children[i], velho);
    if (mesmo?.tagName === foco.tagName && mesmo.className === foco.className) { mesmo.focus({ preventScroll: true }); if (cursor) mesmo.setSelectionRange(...cursor); }
  }
  return velho;
}
// Repintar o card não mexe no que a pessoa está lendo: a primeira fala à vista fica na mesma altura. No fim da conversa não há o
// que guardar: quem está lá continua lá.
function pintarEsteira() {
  const c = $('conversa'), noFim = segueOFim(), { top: topo, bottom: fundo } = c.getBoundingClientRect();
  const ancora = noFim ? null : [...c.querySelectorAll(':scope > .cv-msg')].find(m => { const r = m.getBoundingClientRect(); return r.bottom > topo + 1 && r.top < fundo; });
  const y = ancora?.getBoundingClientRect().top;
  desenharEsteira(); pintarSeparadores(); // os separadores de hora entram antes de medir, senão a leitura pula
  if (ancora?.isConnected) c.scrollTop += ancora.getBoundingClientRect().top - y;
  completarTraces(); // a etapa que acabou agora ganha o Trace na última fala dela
}
function desenharEsteira() {
  const c = cardAtual, faixa = $('faixa-esteira'), ponta = $('esteira-ponta');
  acomodarCabeca(Boolean(c)); tarefas.modo(chatDeTarefas());
  if (esteiraDoAgente()) pintarEstadoClaudeCode(); // a conta do seletor: a do card (travada) ou a da conversa
  const antes = estadoDosCampos();
  // A opção em foco pelo teclado continua em foco quando o card se atualiza sozinho.
  const focada = ponta.contains(document.activeElement) && document.activeElement.matches('.es-opcao') ? document.activeElement.dataset.chave : null;
  // Foco que a repintura apagaria: o campo de mudança (com o cursor), o botão que o abre ou o resumo do plano.
  const ativo = document.activeElement;
  antes.grupo = ativo?.classList?.contains('es-andamento-mais') ? ativo.dataset.grupo : null;
  const focoNaPonta = ponta.contains(ativo) ? (ativo.matches('.es-mudanca textarea') ? { campo: true, ini: ativo.selectionStart, fim: ativo.selectionEnd } : ativo.dataset?.mudar ? { mudar: ativo.dataset.mudar } : ativo.matches('.es-plano > summary') ? { resumo: true } : null) : null;
  // Botões de confirmação armados num card não passam para outro; os campos só passam dentro do mesmo card.
  if (numeroPintado !== (c?.card.numero ?? null)) { for (const x of timersDeConfirmacao) clearTimeout(x); timersDeConfirmacao.clear(); pedindoMudanca = false; planoEscolhido = null; antes.valores = []; nivelAberto = nivelEnviando = passosAbertos = false; cancelarNo = linksNo = null; }
  numeroPintado = c?.card.numero ?? null;
  faixa.hidden = !c;
  // O que a repintura põe: as peças da ponta (na ordem) e os relatórios na conversa (cada um na hora dele, porNaHora). Nada é
  // apagado antes: o que continua fica o mesmo elemento (card 21: a repintura de 3 s piscava a ponta, os relatórios e os ecos).
  const naPonta = [], poe = (chave, el) => naPonta.push([chave, el]);
  relatoriosVelhos = new Map([...$('conversa').querySelectorAll(':scope > .es-relatorio, :scope > .es-eco')].map(x => [x._lugar ?? x, x]));
  if (!c) { for (const x of [...ponta.children, ...relatoriosVelhos.values()]) x.remove(); relatoriosVelhos = new Map(); ponta.hidden = true; pintarFaixa(); controles(); return; }
  const { card, arquivos, perguntaAberta } = c;
  pintarFaixa();
  // O que a esteira disse sobre o trabalho (linhas de etapa, avisos que ela resolveu sozinha, QA e Review) vai para dentro dos
  // blocos de trabalho; fora deles fica só o que não achou bloco (a conversa ainda sem nenhum).
  const soltos = porNosBlocos(c, { pintando: true }), solto = (tipo, texto) => soltos.some(x => x.tipo === tipo && (texto === undefined || x.texto === texto));
  // Avisos do card que pedem o dono (skill faltando, permissão do gh, repo ambíguo, conta): já mascarados, sem repetir.
  const avisos = (Array.isArray(c.avisos) ? c.avisos : []).filter(a => typeof a?.texto === 'string' && a.texto && (!a.interno || solto('aviso', a.texto)));
  if (avisos.length) {
    const caixa = elemento('section', undefined, 'es-avisos'), lista = elemento('ul', undefined, 'es-avisos-lista');
    caixa.setAttribute('aria-label', tx('Avisos do card'));
    // Sem quadro: uma linha amarela cada, logo abaixo do bloco de trabalho (ou do resumo da etapa).
    for (const a of avisos) { const li = elemento('li'); li.append(icone('aviso', ''), elemento('span', a.texto)); lista.append(li); }
    caixa.append(elemento('h3', tx('Avisos'), 'visually-hidden'), lista); poe('avisos', caixa);
  }
  if (arquivoAberto && arquivos?.[arquivoAberto]) {
    const caixa = elemento('section', undefined, 'es-caixa es-arquivo'); caixa.setAttribute('aria-label', `${arquivoAberto}.md`);
    renderTexto(caixa, arquivos[arquivoAberto]); poe(`arquivo:${arquivoAberto}`, caixa);
  }
  // Travado pela pergunta de desfazer: ela mesma diz o que houve e é a ação (o Retomar, que vale como Desfazer, sai da frente).
  const travouPergunta = card.estado === 'travou' && temPerguntaAberta(conversa);
  // Parado pelo dono: o "Parado a pedido" da conversa já conta; embaixo fica só o Retomar.
  if (card.estado === 'travou' && !card.parado && !travouPergunta) poe('travou', elemento('p', tx`Travou: ${card.motivo || tx('sem motivo registrado')}`, 'es-aviso'));
  // QA, Review e Segurança: os arquivos do card já lidos pelo servidor; o HTML vem escapado de esteira-conversa.mjs.
  const html = (trecho) => { if (!trecho) return null; const t = document.createElement('template'); t.innerHTML = trecho; return t.content.firstElementChild; };
  // Aberto ou fechado e "Ver todos" são escolha da pessoa, guardada por card, etapa e rodada: a repintura de 3 s não a desfaz,
  // e a rodada nova (com falha) começa pelo padrão.
  const chaveDe = (etapa) => `${card.numero}:${etapa}:${c.relatorios?.[{ qa: 'rodadaQa', review: 'rodadaReview', seguranca: 'rodadaSeguranca' }[etapa]] ?? 1}`;
  const doQa = html(qaHtml({ criterios: c.criterios, prints: c.prints, numero: card.numero, ...blocosEscolhidos.get(chaveDe('qa')) }));
  const doReview = html(achadosHtml(c.achados, { existe: Boolean(arquivos?.review), ...blocosEscolhidos.get(chaveDe('review')) }));
  const daSeguranca = html(achadosHtml(c.achadosSeguranca, { existe: Boolean(arquivos?.seguranca), etapa: 'seguranca', ...blocosEscolhidos.get(chaveDe('seguranca')) }));
  const relatorios = [['qa', doQa], ['review', doReview], ['seguranca', daSeguranca]];
  for (const [etapa, bloco] of relatorios) {
    const chave = chaveDe(etapa), det = bloco?.querySelector('details'); if (!det) continue;
    det.querySelector('summary').addEventListener('click', () => blocosEscolhidos.set(chave, { ...blocosEscolhidos.get(chave), aberto: !det.open }));
    det.querySelector('[data-ver-todos]')?.addEventListener('click', () => { blocosEscolhidos.set(chave, { aberto: true, todos: true }); pintarEsteira(); $('conversa').querySelector(`.es-${etapa} summary`)?.focus({ preventScroll: true }); });
  }
  // Etapa rodando não é bloco (o cartão ao vivo já mostra): só o da rodada anterior, que tem hora, fica no lugar dele. Com bloco
  // de trabalho na conversa, o resultado vai para dentro dele (porNosBlocos) e não há cartão solto.
  for (const [etapa, bloco] of relatorios) {
    const hora = c.relatorios?.[etapa], rodando = c.etapas?.some(e => e.etapa === etapa && e.estado === 'agora');
    if (bloco && !(rodando && !hora) && (solto(etapa) || !hora)) porNaHora(bloco, hora, etapa);
  }
  pintarAndamento(c, (l) => !linhaDeEtapa(l) || solto('linha', l.texto));
  // Comentários de terceiros na PR: o texto entra escapado (esteira-conversa.mjs). Decidido, o bloco fica com "Atendido" ou "Ignorado"
  // até o card trocar de tela, mesmo depois de a leitura seguinte já não o listar como pendente.
  const doCard = [...comentariosDecididos].filter(([k]) => k.startsWith(`${card.numero}:`)).map(([, v]) => v);
  const pendentes = (Array.isArray(c.comentarios) ? c.comentarios : []).filter(x => !comentariosDecididos.has(`${card.numero}:${x.id}`));
  if (pendentes.length || doCard.length) {
    const caixa = elemento('section', undefined, 'es-caixa es-comentarios'); caixa.setAttribute('aria-label', tx('Comentários no GitHub'));
    caixa.append(elemento('h3', tx('Comentários no GitHub'), 'es-titulo'));
    for (const x of [...pendentes.map(d => ({ d, decidido: null })), ...doCard]) {
      const b = html(comentarioHtml(x.d, { decidido: x.decidido }));
      b.addEventListener('click', async e => {
        const botao = e.target.closest('button[data-acao]'); if (!botao) return;
        if (await agirNoCard('/api/esteira/comentario', { id: x.d.id, acao: botao.dataset.acao })) { comentariosDecididos.set(`${card.numero}:${x.d.id}`, { d: x.d, decidido: botao.dataset.acao === 'atender' ? 'atendido' : 'ignorado' }); pintarEsteira(); }
      });
      caixa.append(b);
    }
    poe('comentarios', caixa);
  }
  if (card.estado === 'travou' && Array.isArray(c.discordancias) && c.discordancias.length) {
    const caixa = elemento('section', undefined, 'es-caixa'); caixa.setAttribute('aria-label', tx('Achados em discordância'));
    caixa.append(elemento('h3', tx('O Dev discorda destes achados'), 'es-titulo'));
    for (const d of c.discordancias) {
      const f = html(discordanciaHtml(d));
      if (antes.numero === card.numero) restaurarCampos(antes, f);
      f.addEventListener('click', e => {
        const b = e.target.closest('button[data-decisao]'); if (!b) return;
        const texto = f.querySelector('input').value.trim();
        agirNoCard('/api/esteira/decidir', { achado: d.achado, decisao: b.dataset.decisao, ...(texto && { texto }) });
      });
      caixa.append(f);
    }
    poe('discordancias', caixa);
  }
  if (card.estado === 'travou' && c.podeRetomar && !travouPergunta) {
    const f = html(retomarHtml());
    f.querySelector('button').addEventListener('click', () => agirNoCard('/api/esteira/retomar', {}));
    poe('retomar', f);
  }
  if (card.estado === 'cancelado') poe('cancelado', elemento('p', tx('Card cancelado.'), 'es-nota'));
  if (card.estado === 'feito') poe('feito', elemento('p', tx('Card concluído.'), 'es-nota'));
  // Com a etapa na tela (emCurso), o cartão dela já mostra o trabalho.
  // Sem etapa do agente na tela, a fase do servidor (testes, PR, main) também é trabalho: o cartão dela ocupa o lugar do "Começando…".
  const espera = emCurso.has(conversa) ? null : esperaDoCard(card), fase = emCurso.has(conversa) || espera?.tipo === 'volta' ? null : faseViva(c.fase);
  // O "pensando" da fala que o dono acabou de mandar já diz que o agente começou: o "Começando…" não entra junto. Quando o card
  // diz outra coisa (a fase do servidor, a hora em que volta, uma pergunta), ela toma o lugar dele.
  const pensando = pensandoDoCard.get(conversa)?.el;
  if (pensando && (!pensando.isConnected || fase || espera?.tipo === 'volta' || temPerguntaAberta(conversa))) tirarPensandoDoCard(conversa);
  const comPensando = pensandoDoCard.has(conversa);
  if (fase) poe('fase', falaDaFase(fase)); else if (espera && !(comPensando && espera.tipo === 'trabalhando')) poe(`espera:${espera.tipo}`, falaDeEspera(espera));
  // Parada pela conta (limite ou login vencido): a troca fica logo abaixo do aviso.
  if (card.contaParada && card.podeTrocarConta) {
    const linha = elemento('div', undefined, 'es-acoes es-troca-conta');
    const troca = botaoDeAcao(tx('Trocar a conta'), 'primary-button', () => abrirContas(troca, card, (rota, corpo) => agirNoCard(`/api/esteira/${rota}`, corpo)));
    troca.setAttribute('aria-haspopup', 'menu'); linha.append(troca); poe('troca-conta', linha);
  }
  // A pergunta já respondida fica onde as falas dela vão entrar (antes dos passos ao vivo, que seguem trabalhando), até elas
  // chegarem à conversa.
  const eco = respondida?.numero === card.numero ? respondida : null, aberta = temPerguntaAberta(conversa) && perguntaAberta.id !== eco?.aberta.id ? perguntaAberta : null;
  const falasAntes = falasNaPonta; falasNaPonta = new Set();
  if (eco) { const vivo = emCurso.get(conversa)?.pendente; porNoLugar(ecoDaPergunta(card, eco, falasAntes), 'eco', vivo?.isConnected ? vivo : ponta); }
  if (aberta) poe(`pergunta:${aberta.id}`, pintarPergunta(card, aberta, respostasDaPergunta(aberta), falasAntes));
  if (card.estado === 'spec-para-aprovar') {
    // Uma fala do agente, sem caixa: a miniatura da tela (o clique abre inteira, em outra aba), a decisão e o plano num <details>, aberto só quando não há tela.
    const comTela = arquivos?.design === true;
    const bloco = elemento('section', undefined, 'es-conversa es-aprovacao'); bloco.setAttribute('aria-label', comTela ? tx('Tela e plano para aprovar') : tx('Plano para aprovar'));
    const { fala, corpo } = falaDoAgente(comTela ? tx('A tela está pronta. Dá uma olhada e me diz se posso fazer.') : tx('O plano está pronto. Posso fazer?'));
    const caixa = elemento('div', undefined, 'es-decidir'); corpo.append(caixa);
    if (comTela) caixa.append(html(designHtml(card.numero, arquivos.designVersao))); // escapado em esteira-conversa.mjs
    const plano = elemento('details', undefined, 'es-plano'), resumo = elemento('summary', card.noChat ? tx('O que vai ser feito') : tx('Ver o plano'));
    plano.open = planoEscolhido?.numero === card.numero ? planoEscolhido.aberto : !comTela;
    resumo.addEventListener('click', () => { planoEscolhido = { numero: card.numero, aberto: !plano.open }; });
    const spec = elemento('div', undefined, 'es-spec'); renderTexto(spec, arquivos?.spec || tx('O plano ainda não está na pasta do card.'));
    plano.append(resumo, spec);
    // Abrir ou trocar o campo não repinta a ponta: o texto e o plano aberto ficam como estão.
    const mudar = (etapa) => { pedindoMudanca = pedindoMudanca === etapa ? false : etapa; campoDeMudanca(caixa, comTela); };
    const pedido = (texto, etapa) => { const b = botaoDeAcao(texto, 'es-secundario', () => mudar(etapa)); b.dataset.mudar = etapa; return b; };
    if (comTela) { const linha = elemento('div', undefined, 'es-acoes'); linha.append(pedido(tx('Mudar o plano'), 'produto')); plano.append(linha); }
    const acoes = elemento('div', undefined, 'es-acoes');
    // A que nasceu no chat se aprova no popup, onde está tudo o que o Dev recebe; daqui, só o caminho até ele.
    const aprovar = card.noChat ? botaoDeAcao(tx('Ver o plano'), 'primary-button', () => verNoPopup(card, aprovar))
      : botaoDeAcao(tx('Aprovar'), 'primary-button', () => agirNoCard('/api/esteira/aprovar', c.plano ? { versao: c.plano.versao } : {}));
    acoes.append(aprovar, comTela ? pedido(tx('Mudar a tela'), 'design') : pedido(tx('Pedir mudança'), 'produto'));
    // Com tela, o plano é o detalhe: vai na fileira, depois dos botões. Sem tela, ele é o que se lê: vem antes da decisão.
    if (comTela) acoes.append(plano); else caixa.append(plano);
    caixa.append(acoes);
    bloco.append(fala); poe('aprovacao', bloco);
    campoDeMudanca(caixa, comTela, antes);
  }
  const gasto = card.estado === 'pr-pronta' || card.estado === 'feito' ? linhaDeGasto(c.gasto, { tecnico: tecnicoLigado() }) : null;
  if (gasto) poe('gasto', elemento('p', gasto, 'es-gasto'));
  const barreira = card.estado === 'feito' ? linhaDeBarreira(c.barrou) : '';
  if (barreira) poe('barreira', elemento('p', barreira, 'es-gasto'));
  const botoes = elemento('div', undefined, 'es-acoes');
  if (card.estado === 'pr-pronta' && c.podeMandarNaMain) botoes.append(botaoConfirmado(tx('Mandar na main'), tx('Confirmar: mandar na main?'), 'es-secundario', () => agirNoCard('/api/esteira/main')));
  if (card.estado === 'conferir') botoes.append(botaoDeAcao(tx('Conferido'), 'primary-button', () => agirNoCard('/api/esteira/conferido')));
  if (botoes.childElementCount) poe('botoes', botoes);
  // A ponta e os relatórios que já estavam ficam os mesmos elementos: o igual não muda, o diferente muda no lugar, o que sumiu sai.
  const postos = reconciliar(ponta, naPonta, { chave: ([k]) => k, criar: ([, el]) => el, atualizar: (velho, [, el]) => noLugar(velho, el) });
  for (const x of [...ponta.children]) if (!postos.includes(x)) x.remove();
  for (const x of relatoriosVelhos.values()) x.remove();
  relatoriosVelhos = new Map();
  ponta.hidden = ponta.childElementCount === 0;
  // A entrada só anima o que é novo: o card se atualiza a cada passo, e repintar a mesma coisa não pode parecer mudança.
  const cara = JSON.stringify([card.numero, card.estado, (eco ?? aberta) && (eco?.aberta ?? aberta).id, aberta ? respostasDaPergunta(aberta).textos.length : 0, fase ? 'trabalhando' : espera?.tipo ?? null]);
  ponta.classList.toggle('quieta', cara === caraDaPonta); caraDaPonta = cara;
  if (focada) [...ponta.querySelectorAll('.es-opcao')].find(b => b.dataset.chave === focada)?.focus({ preventScroll: true });
  if (antes.grupo) $('conversa').querySelector(`.es-andamento-mais[data-grupo="${CSS.escape(antes.grupo)}"]`)?.focus({ preventScroll: true });
  if (focoNaPonta?.campo) { const t = ponta.querySelector('.es-mudanca textarea'); if (t && t !== document.activeElement) { t.focus({ preventScroll: true }); t.setSelectionRange(focoNaPonta.ini, focoNaPonta.fim); } }
  else if (focoNaPonta?.mudar) ponta.querySelector(`button[data-mudar="${focoNaPonta.mudar}"]`)?.focus({ preventScroll: true });
  else if (focoNaPonta?.resumo) ponta.querySelector('.es-plano > summary')?.focus({ preventScroll: true });
  controles();
  if (perguntaNova(card, perguntaAberta)) return mostrarPergunta();
  if (aprovacaoNova(card)) return mostrarPergunta();
  if (!ponta.hidden && pertoDoFim()) rolar();
}
// ---- A pergunta do agente, como conversa: uma fala por vez, com o rosto dele. Clicar numa opção ou escrever no campo de baixo
// responde; a última resposta manda todas juntas. O que já foi respondido fica aqui até o servidor gravar as falas.
const respondendo = new Map(); // `numero:id` -> { textos, marcadas, enviando }
// A última resposta mandada, { numero, aberta, r, ultima }: a pergunta e as respostas ficam na tela (ecoDaPergunta, antes dos
// passos ao vivo) até as falas que o servidor grava entrarem na conversa (acrescentar). Sem isso, a leitura do card já sem a
// pergunta as tirava da tela antes de elas voltarem como mensagens, e a conversa piscava.
let respondida = null;
// As falas da pergunta na pintura anterior: a repintura não as faz entrar de novo; só a fala nova anima.
let falasNaPonta = new Set();
const temPerguntaAberta = (id) => id === conversa && Boolean(cardAtual?.perguntaAberta?.id) && Array.isArray(cardAtual.perguntaAberta.perguntas) && cardAtual.perguntaAberta.perguntas.length > 0;
// A pergunta aberta que ainda espera a pessoa: a que ela acabou de responder já não espera, mesmo antes de o servidor fechá-la.
const esperaResposta = (id) => temPerguntaAberta(id) && !(respondida?.numero === cardAtual.card.numero && respondida.aberta.id === cardAtual.perguntaAberta.id);
// Chegaram as falas da pergunta respondida (`novas`, as mensagens que acabaram de entrar): o eco sai na mesma pintura, sem um
// quadro com as duas nem sem nenhuma.
const ecoChegou = (novas) => Boolean(respondida) && novas.some(m => m.role === 'user' && [respondida.ultima, txPergunta(respondida.ultima)].includes(semMarca(m.texto).trim()));
function consumirEco(novas) { if (ecoChegou(novas)) { respondida = null; pintarEsteira(); } }
const chaveDaPergunta = (aberta = cardAtual.perguntaAberta) => `${cardAtual.card.numero}:${aberta.id}`;
function respostasDaPergunta(aberta) {
  const chave = chaveDaPergunta(aberta);
  if (!respondendo.has(chave)) respondendo.set(chave, { textos: [], marcadas: new Set(), enviando: false });
  return respondendo.get(chave);
}
let perguntaVista = null;
function perguntaNova(card, aberta) {
  const chave = temPerguntaAberta(conversa) ? `${card.numero}:${aberta.id}` : null;
  const nova = chave !== null && chave !== perguntaVista;
  perguntaVista = chave;
  return nova;
}
// A aprovação, como a pergunta, aparece uma vez: o começo da fala fica à vista e as repinturas seguintes não rolam de novo.
let aprovacaoVista = null;
function aprovacaoNova(card) {
  const chave = card.estado === 'spec-para-aprovar' ? card.numero : null;
  const nova = chave !== null && chave !== aprovacaoVista;
  aprovacaoVista = chave;
  return nova;
}
// Chegou pergunta: os passos se recolhem e o começo dela fica à vista, mesmo quando ela é mais alta que a tela.
function mostrarPergunta() {
  const passos = emCurso.get(conversa)?.pendente?.querySelector('.cv-cartao-passos'); if (passos) passos.open = false;
  emCurso.get(conversa)?.passos?.repintar?.();
  requestAnimationFrame(() => {
    const c = $('conversa'), fala = $('esteira-ponta').querySelector('.es-fala:last-of-type'); if (!fala) return;
    c.scrollTop += fala.getBoundingClientRect().top - c.getBoundingClientRect().top - 24;
  });
}
// O cartão de trabalho antes de a etapa ter passos, para a conversa nunca ficar parada sem sinal.
function falaDeEspera({ tipo, texto }) {
  const { fala, corpo } = falaDoAgente(tipo === 'volta' ? texto : '');
  fala.classList.add('es-espera'); fala.setAttribute('role', 'status');
  if (tipo === 'volta') return fala;
  corpo.replaceChildren(blocoVivo(texto));
  return fala;
}
// A fase do servidor: o mesmo cartão do agente trabalhando, com o texto da fase e o tempo desde que ela começou. Não anima ao
// entrar: ele toma o lugar do cartão da etapa (ou do "Começando…"), e a troca não pode parecer um piscar.
function falaDaFase({ texto, desde }) {
  const { fala, corpo } = falaDoAgente('');
  fala.classList.add('es-espera', 'fase-viva'); fala.setAttribute('role', 'status');
  corpo.replaceChildren(blocoVivo(txDado(texto), { desde, classe: 'fase' }));
  return fala;
}
setInterval(() => {
  if (document.hidden) return;
  for (const card of $('conversa').querySelectorAll('.cv-cartao.fase')) { const t = card.querySelector('.cv-cartao-tempo'), novo = tempoDoTurno(Date.now() - Number(card.dataset.desde)); if (t.textContent !== novo) t.textContent = novo; }
}, 1000);
// As linhas de andamento do servidor: pequenas, sem balão, cada uma na hora dela (porNaHora). Mais de 5 seguidas: ficam as 4
// últimas e as antigas recolhem em "Ver mais N" (nunca por uma linha só). A linha que ainda é a fase viva não entra (o cartão já a diz). A entrada só anima o que chegou depois
// da primeira pintura do card; o que a pessoa abriu fica aberto na repintura de 3 s.
const MAX_LINHAS = 4, linhasVistas = new Map(), gruposAbertos = new Set();
function pintarAndamento(c, naConversa = () => true) {
  const numero = c.card.numero, lista = linhasDeAndamento(c.andamento, emCurso.has(conversa) ? null : c.fase).filter(naConversa), vistas = linhasVistas.get(numero);
  // "Publicar agora": na linha da espera ("Sobe às", "Esperando os testes"...) mais nova, só enquanto o servidor diz que a espera do deploy vale (esperaAoVivo).
  const sobe = lista.findLast(l => /sobe às \d{1,2}:\d{2}\.?$|^Esperando os testes para subir|^Os testes (falharam|não rodaram) e não subiu|Voltei para a versão anterior\.$/i.test(l.texto));
  const doPublicar = avisoDoPublicar?.numero === numero ? avisoDoPublicar.texto : null;
  for (const l of lista) {
    const linha = elemento('div', undefined, 'es-andamento'), texto = elemento('span', txDado(l.texto), 'es-linha-texto');
    linha.dataset.id = l.id; linha.title = l.hora;
    // Sem balão: uma linha do trabalho, com o sinal na coluna do rosto (o check verde no que deu certo, como o selo do grupo).
    const certo = l.noAr || linhaDeResultado(l.texto), ruim = !certo && !resultadoBom(l.texto);
    if (l.noAr) linha.classList.add('no-ar');
    linha.classList.toggle('certo', certo); linha.classList.toggle('ruim', ruim);
    const sinal = elemento('span', undefined, 'es-linha-sinal'); sinal.setAttribute('aria-hidden', 'true');
    sinal.append(icone(certo ? 'check' : ruim ? 'aviso' : 'ponto', ''));
    linha.append(sinal, texto);
    if (l.link) { const a = elemento('a', l.link.texto, 'es-linha-link'); a.href = l.link.href; if (/^https?:/.test(l.link.href)) { a.target = '_blank'; a.rel = 'noopener noreferrer'; } linha.append(a); }
    if (l === sobe && c.esperaAoVivo) linha.append(botaoDePublicar(numero));
    if (vistas && !vistas.has(l.id)) linha.classList.add('nova');
    const posta = porNaHora(linha, new Date(l.ms).toISOString(), `linha:${l.id}`);
    if (l === sobe && doPublicar) { const aviso = elemento('p', doPublicar, 'es-relatorio es-publicar-aviso'); aviso.setAttribute('role', 'status'); porNoLugar(aviso, 'publicar-aviso', posta.nextElementSibling); }
  }
  // Vistas são todas as linhas que já chegaram, também as que foram para dentro de um bloco: a que sai dele e vem para a
  // conversa (a conversa ainda sem bloco) não anima como se fosse nova.
  linhasVistas.set(numero, new Set([...(vistas ?? []), ...linhasDeAndamento(c.andamento, null).map(l => l.id)]));
  const grupos = []; let atual = [];
  // O "Ver mais" da pintura anterior fica no meio do grupo dele: não corta o grupo.
  for (const x of $('conversa').children) { if (x.classList.contains('es-andamento-mais')) continue; if (x.classList.contains('es-andamento')) atual.push(x); else { if (atual.length) grupos.push(atual); atual = []; } }
  if (atual.length) grupos.push(atual);
  for (const g of grupos) {
    if (g.length <= MAX_LINHAS + 1) continue;
    const velhas = g.slice(0, g.length - MAX_LINHAS), chave = `${numero}:${g[0].dataset.id}`;
    // O mesmo botão da pintura anterior (a mesma chave) segue na tela; o clique usa as linhas desta pintura.
    const velho = relatoriosVelhos.get(`mais:${chave}`); relatoriosVelhos.delete(`mais:${chave}`);
    const botao = velho ?? botaoDeAcao('', 'es-relatorio es-andamento-mais', () => botao._alternar());
    botao._lugar = `mais:${chave}`;
    const pintar = () => { const aberto = gruposAbertos.has(chave); for (const x of velhas) x.hidden = !aberto; const rotulo = aberto ? tx('Ver menos') : tx`Ver mais ${velhas.length}`; if (botao.textContent !== rotulo) botao.textContent = rotulo; botao.setAttribute('aria-expanded', String(aberto)); };
    botao._alternar = () => { if (gruposAbertos.has(chave)) gruposAbertos.delete(chave); else gruposAbertos.add(chave); pintar(); };
    botao.dataset.grupo = chave; pintar();
    if (botao.nextElementSibling !== g[0]) g[0].before(botao);
  }
}
// Um clique, sem confirmação (o dono já sabe que pula a janela do revert). Trava até a resposta; a repintura de 3 s no meio
// não o destrava. O 409 ("Não há nada esperando.") e o disparo que falhou viram o aviso logo abaixo da linha.
let publicandoNo = null, avisoDoPublicar = null;
function botaoDePublicar(numero) {
  const b = botaoDeAcao(publicandoNo === numero ? tx('Publicando…') : tx('Publicar agora'), 'es-publicar', async () => {
    publicandoNo = numero; avisoDoPublicar = null;
    b.disabled = true; b.textContent = tx('Publicando…');
    try { const r = await pedir('/api/esteira/publicar', { numero }); if (r.aviso) avisoDoPublicar = { numero, texto: r.aviso }; }
    catch (e) { avisoDoPublicar = { numero, texto: e.message }; }
    publicandoNo = null;
    await atualizarCard(true);
  });
  b.disabled = publicandoNo === numero;
  return b;
}
function falaDoAgente(texto) {
  const fala = elemento('div', undefined, 'es-fala'), corpo = elemento('div', undefined, 'cv-corpo');
  renderTexto(corpo, semMarca(texto)); fala.append(marca(), corpo);
  return { fala, corpo };
}
// A pergunta respondida desenhada como as falas que o servidor grava (a pergunta do agente e a resposta sem a marca de
// recomendada): quando as de verdade chegam, a troca não muda nada na tela. Só a resposta nova entra com animação.
function ecoDaPergunta(card, { aberta, r }, falasAntes) {
  const bloco = elemento('div', undefined, 'es-eco');
  r.textos.forEach((texto, i) => {
    const p = aberta.perguntas[i]; if (!p) return;
    for (const [role, t, chave] of [['assistant', txPergunta(p.question), `${i}`], ['user', txPergunta(semMarca(texto).trim()), `${i}=${texto}`]]) {
      const d = montarFala(role, t), k = `${card.numero}:${aberta.id}:${chave}`;
      falasNaPonta.add(k); if (falasAntes.has(k)) d.classList.add('sem-entrada');
      bloco.append(d);
    }
  });
  return bloco;
}
// `falasAntes`: as chaves das falas da pintura anterior (falasNaPonta); a fala que já estava lá não entra de novo.
function pintarPergunta(card, aberta, r, falasAntes) {
  const bloco = elemento('section', undefined, 'es-conversa');
  bloco.setAttribute('aria-label', tx('Pergunta do agente')); bloco.setAttribute('aria-live', 'polite');
  const vista = (no, chave) => { chave = `${card.numero}:${aberta.id}:${chave}`; falasNaPonta.add(chave); if (falasAntes.has(chave)) no.classList.add('vista'); };
  const atual = Math.min(r.textos.length, aberta.perguntas.length - 1);
  aberta.perguntas.slice(0, atual + 1).forEach((p, i) => {
    const { fala, corpo } = falaDoAgente(txPergunta(p.question)); bloco.append(fala); vista(fala, i);
    // Logo abaixo dos passos ao vivo, o rosto já está na linha de cima.
    if (i === 0 && emCurso.get(conversa)?.pendente?.isConnected) fala.classList.add('segue');
    if (i < r.textos.length) {
      const dita = elemento('div', undefined, 'es-dita'); dita.append(elemento('div', txPergunta(semMarca(r.textos[i])), 'cv-corpo'));
      if (!r.enviando) { const mudar = botaoDeAcao(tx('Mudar'), 'es-mudar', () => { r.textos.length = i; r.marcadas.clear(); pintarEsteira(); $('pedido').focus(); }); mudar.setAttribute('aria-label', tx`Mudar a resposta: ${txPergunta(semMarca(r.textos[i]))}`); dita.prepend(mudar); }
      vista(dita, `${i}=${r.textos[i]}`); bloco.append(dita); return;
    }
    const opcoes = opcoesDaPergunta(p); if (!opcoes.length) return;
    const lista = elemento('div', undefined, 'es-opcoes'), varias = p.multiSelect === true;
    lista.setAttribute('role', 'group'); lista.setAttribute('aria-label', varias ? tx('Escolha uma ou mais') : tx('Escolha uma'));
    const enviar = varias ? botaoDeAcao(tx('Enviar'), 'primary-button es-enviar', () => responderPergunta(opcoes.filter(o => r.marcadas.has(o.valor)).map(o => o.valor).join(', '))) : null;
    if (enviar) enviar.disabled = !r.marcadas.size;
    for (const o of opcoes) {
      const b = botaoDeAcao('', 'es-opcao', () => {
        if (!varias) return responderPergunta(o.valor);
        if (!r.marcadas.delete(o.valor)) r.marcadas.add(o.valor);
        b.setAttribute('aria-pressed', String(r.marcadas.has(o.valor))); enviar.disabled = !r.marcadas.size;
      });
      b.dataset.chave = `${aberta.id}:${i}:${o.valor}`;
      if (varias) b.setAttribute('aria-pressed', String(r.marcadas.has(o.valor)));
      const titulo = elemento('span', o.rotulo, 'es-opcao-rotulo');
      if (o.recomendada) titulo.append(elemento('span', tx('recomendado'), 'es-recomendada'));
      b.append(titulo); if (o.descricao) b.append(elemento('span', o.descricao, 'es-opcao-desc'));
      lista.append(b);
    }
    lista.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); andarNasOpcoes(e.key === 'ArrowDown' ? 1 : -1); }
      // Em múltipla, Espaço marca e Enter envia o que está marcado.
      else if (e.key === 'Enter' && enviar && !enviar.disabled && e.target.matches('.es-opcao')) { e.preventDefault(); enviar.click(); }
      // Começou a escrever: a letra vai para o campo da conversa.
      else if (e.key.length === 1 && e.key !== ' ' && !e.ctrlKey && !e.metaKey && !e.altKey) $('pedido').focus();
    });
    corpo.append(lista);
    const pe = elemento('div', undefined, 'es-pe');
    pe.append(elemento('span', varias ? tx('↑ ↓ para andar, Espaço marca, Enter envia') : tx('↑ ↓ para andar, Enter escolhe'), 'es-teclas'));
    if (enviar) pe.append(enviar);
    corpo.append(pe);
  });
  return bloco;
}
// Setas nas opções da pergunta, em volta. Sem opção em foco, a seta para baixo entra na primeira e a para cima, na última.
function andarNasOpcoes(passo) {
  const opcoes = [...$('esteira-ponta').querySelectorAll('.es-opcao:not(:disabled)')];
  if (!opcoes.length) return false;
  const i = opcoes.indexOf(document.activeElement);
  opcoes[i < 0 ? (passo > 0 ? 0 : opcoes.length - 1) : (i + passo + opcoes.length) % opcoes.length].focus();
  return true;
}
// Devolve true quando a resposta foi aceita (ou só guardada, à espera das próximas perguntas).
async function responderPergunta(texto, { anexos = pend.map(a => ({ nome: a.salvo })) } = {}) {
  if (!temPerguntaAberta(conversa)) return false;
  // Clicar numa opção também leva o que está anexado no campo.
  if (pend.some(a => a.estado === 'enviando' || a.estado === 'erro')) { erroDoChat(tx('Espere o anexo terminar de subir, ou tire ele, e responda de novo.')); return false; }
  const r = respostasDaPergunta(), { id, perguntas } = cardAtual.perguntaAberta, chave = chaveDaPergunta();
  if (r.enviando || !texto.trim()) return false;
  r.textos.push(texto.trim()); r.marcadas.clear(); somDeEnvio();
  // Anexo no meio das perguntas fica no campo e vai com a última resposta.
  if (r.textos.length < perguntas.length) { pintarEsteira(); mostrarPergunta(); return true; }
  r.enviando = true; respondida = { numero: cardAtual.card.numero, aberta: cardAtual.perguntaAberta, r, ultima: semMarca(r.textos.at(-1)).trim() };
  pintarEsteira(); emCurso.get(conversa)?.passos?.repintar?.(); rolar(true);
  const eco = respondida;
  const ok = await agirNoCard('/api/esteira/responder', { id, respostas: respostasEmOrdem(perguntas, r.textos), ...(anexos.length && { anexos: anexos.map(a => a.nome) }) });
  // Recusada (repo que não existe, por exemplo): a pergunta volta a ficar aberta, com o motivo na tela.
  if (!ok) { r.enviando = false; if (respondida === eco) respondida = null; r.textos.pop(); pintarEsteira(); emCurso.get(conversa)?.passos?.repintar?.(); return false; }
  respondendo.delete(chave);
  if (anexos.length) limparAnexos();
  await recarregarMensagens();
  // As falas não vieram (gravação que falhou no servidor): o eco sai assim mesmo, para não ficar para sempre.
  if (respondida === eco) { respondida = null; pintarEsteira(); }
  await atualizarCard(true);
  return true;
}
// O campo do pedido de mudança no pacote de aprovação: um só, aberto por [Pedir mudança] ou, com tela, por [Mudar o plano] e
// [Mudar a tela]. Trocar de botão mantém o texto. A etapa só vai junto com tela; sem ela a rota volta ao Produto, como antes.
// `antes`: os campos da pintura anterior (repintar a ponta); sem ele, foi um clique, e o campo ganha o foco.
function campoDeMudanca(caixa, comTela, antes) {
  const velho = caixa.querySelector('.es-mudanca'), texto = velho?.querySelector('textarea').value ?? '';
  velho?.remove();
  for (const b of caixa.querySelectorAll('button[data-mudar]')) b.setAttribute('aria-expanded', String(pedindoMudanca === b.dataset.mudar));
  if (!pedindoMudanca) return;
  const etapa = pedindoMudanca, oQue = etapa === 'design' ? tx('O que mudar na tela') : tx('O que mudar no plano');
  const f = elemento('form', undefined, 'es-mudanca'), t = elemento('textarea'); t.rows = 3; t.maxLength = 4000; t.setAttribute('aria-label', oQue); t.placeholder = `${oQue}?`; t.value = texto;
  const ok = elemento('button', tx('Enviar mudança'), 'primary-button'); ok.type = 'submit';
  // Fechar só fecha o campo e devolve o foco ao botão que o abriu; não mexe no card.
  const fechar = botaoDeAcao(tx('Fechar'), 'es-secundario', () => { pedindoMudanca = false; campoDeMudanca(caixa, comTela); caixa.querySelector(`button[data-mudar="${etapa}"]`)?.focus(); });
  const linha = elemento('div', undefined, 'es-acoes es-aprovar'); linha.append(fechar, ok);
  f.append(t, linha);
  f.addEventListener('submit', e => { e.preventDefault(); if (t.value.trim()) { pedindoMudanca = false; agirNoCard('/api/esteira/mudar', { texto: t.value.trim(), ...(comTela && { etapa }) }); } });
  if (antes) restaurarCampos(antes, f);
  caixa.append(f);
  if (!antes) t.focus();
}
// Ação sobre o card: o servidor decide; o resultado volta pela leitura seguinte (que também repinta os botões).
// Estas fazem o agente voltar a trabalhar: o cartão aparece no clique, sem esperar o servidor. Deu erro, a tela volta como estava.
const RECOMECA = new Set(['/api/esteira/aprovar', '/api/esteira/mudar', '/api/esteira/retomar']);
async function verNoPopup(card, volta) {
  try { await (await import('/tarefa-popup.mjs')).abrirTarefa(card.numero, { volta, aba: 'plano', aoMudar: () => atualizarCard(true) }); }
  catch { location.href = `/quadro?agente=${encodeURIComponent(card.agente)}&tarefa=${card.numero}`; }
}
async function agirNoCard(rota, extra = {}) {
  const c = cardAtual; if (!c) return;
  const ponta = $('esteira-ponta'), filhos = [...ponta.children];
  for (const b of ponta.querySelectorAll('button')) b.disabled = true;
  let ok = false, sinal = null;
  if (RECOMECA.has(rota)) { for (const x of filhos) x.hidden = true; sinal = falaDeEspera({ tipo: 'trabalhando', texto: tx('Começando…') }); sinal._lugar = 'espera:trabalhando'; ponta.append(sinal); ponta.hidden = false; rolar(true); }
  try { await pedir(rota, { numero: c.card.numero, ...extra }); $('chat-erro').hidden = true; ok = true; avisarSino(); }
  catch (e) {
    erroDoChat(e.message);
    if (sinal) { sinal.remove(); for (const x of filhos) x.hidden = false; for (const b of ponta.querySelectorAll('button')) b.disabled = false; }
  }
  await atualizarCard(true);
  return ok;
}
async function atualizarCard(forcar = false) {
  const id = conversa;
  if (!id || !esteiraDoAgente() || enviandoAoCard.has(id)) return;
  let r;
  if (!cardAtual && situacaoCard.get(id) !== 'nao') situacaoCard.set(id, 'carregando');
  try { r = await pedir(`/api/esteira/card?conversa=${encodeURIComponent(id)}`); } catch (e) {
    if (e.status !== 404) { if (situacaoCard.get(id) === 'carregando') situacaoCard.set(id, 'erro'); return; }
    situacaoCard.set(id, 'nao');
    if (!cardAtual && !forcar) return;
    r = null;
  }
  if (r) situacaoCard.set(id, 'card');
  // O card andou: as mensagens novas e a ponta mudam juntas, numa pintura só. Sem etapa ao vivo, a resposta de quem só lê (card
  // travado, na fila) entra na conversa sem mudar o card: o número de respostas dele avisa. Com etapa ao vivo, a resposta já vem
  // pelos passos.
  const respondeu = r && respostasDoCard !== null && r.respostas !== respostasDoCard && !emCurso.has(id);
  const novo = r && cardAtual && atualizadoDoCard !== null && (r.card.atualizado !== atualizadoDoCard || respondeu) ? await lerHist(agenteId, true) : null;
  if (conversa !== id) return;
  if (novo && await fecharEtapaAcabada(id, novo)) return;
  if (conversa !== id) return;
  if (novo) aplicarMensagens(id, novo, { aoVivo: true });
  // Sem etapa ao vivo, a mensagem cinza sai quando a resposta chega ou quando nada mais roda no card.
  if (r && !emCurso.has(id) && (respondeu || !r.podeParar)) tirarDaFila(id);
  definirCard(r, forcar);
}
function definirCard(r, forcar = false) {
  const { csrf: _, ...dados } = r ?? {};
  const ass = r ? JSON.stringify([dados, esperaDoCard(dados.card), emCurso.has(conversa)]) : ''; // a espera muda com a hora, e a etapa na tela troca o cartão da fase, sem o card mudar
  const mudouTudo = Boolean(r) !== Boolean(cardAtual);
  cardAtual = r ? dados : null;
  if (mudouTudo) travarPerguntas(); // na conversa de tarefa a pergunta fecha por outra regra
  if (r) { cartoes.add(conversa); if (marcarBolinha(conversa, dados.card)) renderHist(); }
  if (!r) { clearInterval(relogioCard); relogioCard = null; arquivoAberto = null; pedindoMudanca = false; }
  else if (!relogioCard) relogioCard = setInterval(tiqueDoCard, 3000);
  if (ass !== assinaturaCard || mudouTudo || forcar) { assinaturaCard = ass; pintarEsteira(); } else controles();
  if (r) { atualizadoDoCard = dados.card.atualizado; respostasDoCard = Number.isFinite(dados.respostas) ? dados.respostas : null; }
  if (r && !ESTADOS_PARADOS.has(dados.card.estado) && !emCurso.has(conversa)) adotarAndamento();
}
async function tiqueDoCard() {
  if (document.hidden || !cardAtual) return;
  await atualizarCard();
}
// O sino (notificacoes.js) relê sozinho só a cada 45 s e ao voltar à aba: o card que esta página viu mudar (cancelado, respondido,
// retomado, aqui ou em outro lugar) pede a releitura na hora, para o item não ficar no sino até recarregar.
const avisarSino = () => document.dispatchEvent(new Event('painel-sino'));
// A bolinha de cada card na lista. O card aberto muda na hora (definirCard); os outros, na releitura de 10 s. A primeira leitura de
// um card só marca; a mudança depois dela avisa o sino.
const bolinhas = new Map(); // conversa -> trabalhando | voce | fila | null
function marcarBolinha(id, card) {
  const b = bolinhaDoCard(card); if (bolinhas.has(id) && bolinhas.get(id) === b) return false;
  if (bolinhas.has(id)) avisarSino();
  bolinhas.set(id, b); return true;
}
// O chat de onde saiu uma tarefa que espera o dono (`origem`, com esteira.chat): a bolinha dele também acende.
let chatsEsperando = new Set();
function marcarChats(cards) {
  const novos = new Set(cards.filter(c => chatLigadoNa(agenteFixo) && c.origem && bolinhaDoCard(c) === 'voce').map(c => c.origem.toLowerCase()));
  const mudou = novos.size !== chatsEsperando.size || [...novos].some(id => !chatsEsperando.has(id));
  chatsEsperando = novos; return mudou;
}
// `junto`: a da abertura, que pode já estar no ar (abrir); a do relógio vai sempre à rede.
async function lerBolinhas(junto = false) {
  if (document.hidden || !esteiraDoAgente()) return;
  let cards; try { ({ cards } = await pedir(`/api/esteira/cards?agente=${encodeURIComponent(agenteId)}`, undefined, undefined, { junto })); } catch { return; /* fica a última */ }
  let mudou = marcarChats(Array.isArray(cards) ? cards : []);
  for (const c of Array.isArray(cards) ? cards : []) if (typeof c.conversa === 'string' && c.conversa.toLowerCase() !== (cardAtual ? conversa : null)) mudou = marcarBolinha(c.conversa.toLowerCase(), c) || mudou;
  bolinhasLidas = true;
  if (mudou) renderHist();
  contarNoQuadro();
}
let bolinhasLidas = false;
const contarNoQuadro = () => tarefas.pintarQuantos([...bolinhas.values()].filter(b => b === 'voce').length);
setInterval(lerBolinhas, 10_000);
// O servidor grava as falas do card (esteira.mjs); aqui só relê a lista e acrescenta o que chegou.
async function recarregarMensagens() {
  const id = conversa, novo = await lerHist(agenteId, true);
  if (conversa === id && !await fecharEtapaAcabada(id, novo) && conversa === id) aplicarMensagens(id, novo, { aoVivo: true });
}
// O que já está na tela não é refeito: refazer piscava, pulava a rolagem e desligava a escrita por um instante. A que continua a da
// tela só acrescenta; a que mudou em outro lugar é acertada fala a fala (mostrar, pintarFalas). Leitura mais velha não tira nada.
// `aoVivo`: a leitura que acompanha um card rodando; a de voltar à aba não soa.
function aplicarMensagens(id, novo, { aoVivo = false } = {}) {
  if (!novo.itens.length) return;
  const resumo = itens => JSON.stringify(itens.map(e => [e.id, e.titulo, e.quando, e.doChat])), mudou = resumo(novo.itens) !== resumo(hist.itens);
  hist.itens = novo.itens;
  const daqui = novo.itens.find(e => e.id === id);
  if (daqui) {
    const novas = mensagensDe(daqui), ambas = Math.min(novas.length, atuais.length);
    const ditas = lista => lista.filter(m => m.role === 'assistant' && !m.andamento && !m.voz);
    // Só quando a conversa termina numa fala: a pergunta respondida traz a fala dela antes da resposta do dono.
    const fim = novas.findLast(m => !m.andamento);
    if (aoVivo && fim?.role === 'assistant' && ditas(novas).length > ditas(atuais).length) somDeResposta(id, fim.texto);
    const continua = novas.slice(0, ambas).every((m, i) => m.role === atuais[i].role && m.texto === atuais[i].texto);
    if (!continua) { assinaturaCard = ''; mostrar(daqui); consumirEco(atuais.slice(-2 * (respondida?.r.textos.length ?? 0))); inicio(); controles(); rolar(); }
    else if (novas.length > atuais.length) acrescentar(novas.slice(atuais.length));
  }
  if (mudou) renderHist();
}
// A fala do dono que está na tela sem estar em `atuais`: uma leitura tirada antes do envio chegou depois e a deixou de fora. A
// gravada é ela, não outra. Bolhas a mais que falas com o mesmo texto dizem que há uma assim; a mesma frase mandada de novo, não.
function falaSolta(m) {
  if (m.role !== 'user') return null;
  const base = baseDaFala(m.role, m.texto), els = [...$('conversa').querySelectorAll(':scope > .cv-msg.user')].filter(el => el._base === base);
  return els.length > atuais.filter(a => a.role === 'user' && baseDaFala(a.role, a.texto) === base).length ? els.findLast(el => !el._salva) ?? null : null;
}
function acrescentar(novas) {
  // Chegou fala do agente: o "pensando" da fala do dono já respondeu. Fala do dono (de outro aparelho) entra antes dele.
  if (novas.some(m => m.role === 'assistant')) tirarPensandoDoCard(conversa);
  const fechando = turnoFechando.get(conversa); if (fechando && !fechando.resposta) fechando.resposta = novas.findLast(m => m.role === 'assistant' && !m.andamento) ?? null;
  const pensando = pensandoDoCard.get(conversa)?.el;
  const vivo = emCurso.get(conversa)?.pendente ?? (pensando?.isConnected ? pensando : null), perguntava = $('conversa').querySelector('.es-conversa, .es-eco') !== null;
  // As falas da pergunta respondida tomam o lugar do eco: ele sai antes, para a altura da conversa não mudar.
  trocandoEco = ecoChegou(novas);
  if (trocandoEco) { respondida = null; $('conversa').querySelector(':scope > .es-eco')?.remove(); }
  try {
    for (const m of novas) {
      const solta = falaSolta(m);
      atuais.push(m);
      if (solta) { atualizarSalva(solta, m); continue; }
      const aVista = m.role === 'assistant' && emCurso.get(conversa)?.passos?.mostra?.(m.texto);
      // A resposta do passo que acabou de fechar é a fala ao vivo dele, no mesmo elemento (terminarEtapa).
      const fechando = turnoFechando.get(conversa);
      if (fechando?.el.isConnected && m === fechando.resposta) { noLugarDaFala(fechando.el, montarSalva(m)); fechando.virou = true; separarDepois(); rolar(); continue; }
      // Os passos ao vivo ficam por último, sem sair do lugar: a fala entra direto antes deles (o relatório, ancorado na hora, vem na repintura).
      const d = desenharSalva(m, vivo?.isConnected ? vivo : fechando?.el.isConnected && !fechando.virou ? fechando.el : $('esteira-ponta'));
      // A pergunta e a resposta já estavam na tela, e o texto ao vivo também: só mudam de lugar, sem entrar de novo.
      if (perguntava || m.role === 'user' || aVista) d.classList.add('sem-entrada');
      if (!perguntava && m.role === 'assistant' && !m.voz) escritas.nova(d, { de: vivo, quando: m.quando });
    }
  } finally { if (trocandoEco) { trocandoEco = false; pintarEsteira(); } completarTraces(); acertarDitos(); emCurso.get(conversa)?.passos?.repintar?.(); repintarCartoes(); }
  inicio(); controles(); pintarContexto();
  // A fala que chegou pela leitura (a página recarregou no meio do turno) pode ser o aviso com Continuar ou vir seguida das
  // mensagens que o agente não leu (Mandar).
  pintarContinuar();
}
// Trocou de conversa (abrir, retomar, nova): zera o card e vê se a nova é de card.
function trocouConversa() {
  pintarPropostas({ trocou: true });
  cardAtual = null; assinaturaCard = ''; atualizadoDoCard = null; respostasDoCard = null; arquivoAberto = null; pedindoMudanca = false; respondida = null;
  clearInterval(relogioCard); relogioCard = null;
  pintarEsteira();
  tarefas.trocar();
  if (esteiraDoAgente() && conversa && hist.itens.some(e => e.id === conversa)) conferirConversa();
}
// De card ou de chat? Com o chat desligado, ou num card que a página já conhece, é a leitura do card, como sempre. Senão a leitura das
// tarefas responde: ela diz quando a conversa é de um card (`deCard`). É uma ida só, no lugar da do card.
async function conferirConversa() {
  // Os cards do agente saíram na primeira onda (abrir): eles já dizem se a conversa é de um, sem perguntar duas vezes.
  if (chatDeTarefas() && !bolinhasLidas && !lidasNaAbertura && esteiraNaUltimaVisita().length) { const id = conversa; await lerBolinhas(true); if (conversa !== id) return; }
  if (!chatDeTarefas() || bolinhas.has(conversa)) return atualizarCard(true);
  const id = conversa, prontas = lidasNaAbertura?.id === id ? lidasNaAbertura : null;
  if (situacaoCard.get(id) !== 'nao') situacaoCard.set(id, 'carregando');
  let r;
  try { r = prontas ?? await pedir(`/api/esteira/conversa?conversa=${encodeURIComponent(id)}`); } catch { if (situacaoCard.get(id) === 'carregando') situacaoCard.set(id, 'erro'); return; }
  if (r.deCard) { situacaoCard.set(id, 'card'); if (conversa === id) { pintarEsteira(); await atualizarCard(true); } return; }
  situacaoCard.set(id, 'nao');
  if (conversa === id) { tarefas.receber(id, r); controles(); }
}
// Os encaixes do chat do Desenvolvedor. Só o dono recebe a ficha do agente com `esteira` (/api/agentes), e as rotas conferem de novo.
const tarefas = criarChatDeTarefas({
  $, pedir, lendoNoLugar, tocar, jaVisto, avisar: mostrarAviso,
  agente: () => agenteFixo, conversa: () => conversa, turno: () => emCurso.get(conversa) ?? null, vivo: () => emCurso.get(conversa)?.pendente ?? null,
  cortada: () => atuais.length >= MAX_MSGS, focar: focarSemTeclado, aoLigar: () => controles(),
  // O que ele está escrevendo no campo fica: a mensagem do botão entra na fila, como qualquer outra.
  mandar(texto, tarefa) { const id = conversa; soltarFila(id); filas.por(id, { texto, skill: null, tarefa, anexos: [] }); somDeEnvio(); pintarFila(); controles(); rolar(true); seguirFila(id); },
  // A lista e o número do Quadro mudam na hora, e o sino relê (é ele que soa): sem esperar a volta do relógio de 10 s.
  aoLer(lista, abriu) {
    let mudou = false; const id = conversa, espera = lista.some(t => bolinhaDoCard(t) === 'voce');
    if (espera !== chatsEsperando.has(id)) { mudou = true; if (espera) chatsEsperando.add(id); else chatsEsperando.delete(id); }
    for (const t of lista) {
      if (!t.conversa) continue;
      if (!abriu && !bolinhas.has(t.conversa) && bolinhaDoCard(t) === 'voce') avisarSino(); // já nasceu esperando
      mudou = marcarBolinha(t.conversa, t) || mudou;
    }
    if (mudou) { renderHist(); contarNoQuadro(); }
  },
});
// O "pensando" da conversa de card sem etapa na tela: entra com a fala do dono (mensagem ao card ou pedido novo) e fica até a
// etapa abrir (adotarEtapa o usa como o cartão dela, o mesmo elemento), uma fala do agente chegar, o card mostrar outra coisa
// no lugar (fase, pergunta, a hora em que volta) ou o prazo passar, para nunca ficar girando sem ninguém trabalhando.
const pensandoDoCard = new Map(); // conversa -> { el, prazo }
const PENSANDO_PRAZO_MS = 180_000;
function pensarNoCard(id, el = blocoPensando(digitando(false))) {
  tirarPensandoDoCard(id);
  pensandoDoCard.set(id, { el, prazo: setTimeout(() => tirarPensandoDoCard(id), PENSANDO_PRAZO_MS) });
  return el;
}
// O mesmo bloco "Pensando…" (rosto respirando e o tempo correndo) que toda conversa mostra no começo do turno, antes do primeiro
// passo. A etapa que abrir depois atualiza esse bloco no lugar (acompanhar o adota).
function blocoPensando(el) {
  const vivo = el.querySelector('.cv-vivo');
  if (!vivo || vivo.querySelector(':scope > .cv-cartao')) return el;
  const card = cartaoDoTurno({ passos: [], fim: false, desde: Number(el.dataset.desde) || Date.now() });
  if (!card) return el;
  card._soPensando = true; vivo.replaceChildren(card); el.classList.add('com-cartao');
  el._relogio = setInterval(() => { if (card.isConnected) pintarTempo(card); }, 1000);
  return el;
}
// `manter`: só deixa de ser o "pensando" do card (a etapa o adotou); sem ele, sai da tela.
function tirarPensandoDoCard(id, { manter = false } = {}) {
  const p = pensandoDoCard.get(id); if (!p) return null;
  clearTimeout(p.prazo); pensandoDoCard.delete(id);
  clearInterval(p.el._relogio); p.el._relogio = null;
  const bloco = p.el.querySelector('.cv-cartao'); if (bloco) bloco._soPensando = false; // adotado, vira o bloco da etapa
  if (!manter) p.el.remove();
  return p.el;
}
// Envios ao card ainda sem resposta, por conversa: a releitura do card espera por eles, para a conversa gravada (ainda sem a
// fala) não redesenhar a tela por cima da fala que acabou de entrar.
const enviandoAoCard = new Map();
// `daFila`: o item que esperava na fila desta conversa; não mexe no campo e, se falhar, volta para a fila.
// `doCartao`: a resposta dada num cartão de pergunta; o campo também fica como está, e recusada ela só abre o cartão de novo.
async function enviarAoCard(texto, agora = false, daFila = null, doCartao = false) {
  const c = cardAtual, id = conversa; if (!c) return;
  $('chat-erro').hidden = true;
  const anexos = doCartao ? [] : daFila ? anexosParaEnviar(daFila.anexos) : pend.map(a => ({ nome: a.salvo, formato: a.formato, bytes: a.bytes }));
  // Com pergunta na tela, o que se escreve é a resposta dela.
  if (!daFila && temPerguntaAberta(id)) { if (doCartao) { await responderPergunta(texto, { anexos }); return; } $('pedido').value = ''; controles(); if (!(await responderPergunta(texto, { anexos })) && conversa === id && !$('pedido').value) $('pedido').value = texto; controles(); return; }
  // A fala entra na hora, com o campo vazio e, sem etapa na tela, o "pensando" logo embaixo (o mesmo de toda conversa). O servidor
  // só confirma: a resposta traz o id da mensagem, a marca "Na fila" e o "ele leu". Recusada, ela sai e volta ao campo (ou à fila).
  const guardados = daFila || doCartao ? [] : pend;
  if (!daFila && !doCartao) { $('pedido').value = ''; pend = []; pintarAnexos(); }
  const quando = Date.now(), m = { role: 'user', texto, quando, ...(anexos.length && { anexos }) };
  atuais.push(m); inicio(); if (!daFila) somDeEnvio();
  const fala = desenhar('user', texto, false, null, anexos); fala.dataset.quando = quando; fala.dataset.hora = String(quando);
  const pensando = emCurso.has(id) ? null : pensarNoCard(id);
  if (pensando) { fala.after(pensando); rolar(true); }
  enviandoAoCard.set(id, (enviandoAoCard.get(id) ?? 0) + 1);
  const enviando = { id, el: fala }; if (emCurso.has(id)) falasEnviando.push(enviando);
  controles();
  let r;
  try { r = await pedir('/api/esteira/mensagem', { numero: c.card.numero, texto, ...(agora && { agora: true }), ...(anexos.length && { anexos: anexos.map(a => a.nome) }) }); }
  catch (e) {
    if (pensando && pensandoDoCard.get(id)?.el === pensando) tirarPensandoDoCard(id);
    fala.remove(); separarDepois(); const k = atuais.indexOf(m); if (k >= 0) atuais.splice(k, 1);
    if (daFila) devolverAFila(id, daFila);
    else if (doCartao) { if (conversa === id) travarPerguntas(); }
    else if (conversa === id) voltarAoCampo(texto, guardados);
    else falhas.set(id, { texto, skill: null, guardados, motivo: e.message });
    if (conversa === id) { inicio(); controles(); erroDoChat(e.message); }
    return;
  } finally { const n = (enviandoAoCard.get(id) ?? 1) - 1; if (n > 0) enviandoAoCard.set(id, n); else enviandoAoCard.delete(id); const k = falasEnviando.indexOf(enviando); if (k >= 0) falasEnviando.splice(k, 1); }
  for (const a of guardados) if (a.previa) URL.revokeObjectURL(a.previa);
  // Ele já leu (o `lida` chegou antes desta resposta): a fala já está no lugar, fora da fila.
  if (lidasNaTela.has(fala)) {
    if (typeof r?.id !== 'string' || r.id === fala.dataset.meio) { atualizarCard(true); return; }
    // O `lida` era de outra mensagem (o aviso de tirar, outro aparelho): esta ainda espera, depois do bloco vivo.
    lidasNaTela.delete(fala); lidasAntes.add(fala.dataset.meio);
    const vivo = emCurso.get(id)?.pendente; if (vivo?.isConnected && fala.isConnected) vivo.after(fala);
  }
  // O id da mensagem (o mesmo do passo `lida` da etapa): lida, ela fica embaixo do que ele fez até ali, não do bloco inteiro.
  if (typeof r?.id === 'string') fala.dataset.meio = r.id;
  // Sem etapa ao vivo no servidor (a fase do servidor, a etapa abrindo): cinza até a resposta chegar, e o Esc para o que roda e a
  // responde. Vale também com a tela ainda mostrando a etapa que acabou de fechar: quem sabe que ninguém a lê é o servidor.
  const semLeitor = r?.entregue !== true && (r?.respondendo === true || r?.comecando === true || (agora && r?.reaberta === true));
  if (emCurso.has(id) && !semLeitor) {
    marcarNaFila(id, fala, r?.entregue === true, { texto, anexos }); if (agora && r?.entregue === true) parouParaOuvir(id);
    if (typeof r?.id === 'string' && lidasAntes.delete(r.id)) leuNoCard(id, r.id, fala); // ele leu antes de a resposta do envio chegar
  } else if (semLeitor) {
    marcarNaFila(id, fala, true, { texto, anexos, soAgora: true }); if (agora && r?.reaberta === true) parouParaOuvir(id);
  }
  atualizarCard(true);
}
// Mensagem mandada com a etapa rodando: fica tracejada, "Na fila", até o agente ler (entre um passo e outro). Esc ou o clique passa
// na frente: o agente para o que faz e lê já. Não entregue (a etapa está fechando): fica para a próxima.
let semId = 0;
const esperandoLeitura = new Map(); // conversa -> [{ el, fim }]
const esperandoFala = new Set(); // conversas em que ele já leu a mensagem e a primeira fala dele é a resposta
// O item usa o mesmo desenho da fila do chat comum (fila-lista.mjs): clicar abre Rodar agora, Editar e Tirar. Rodar agora é o Esc
// (no toque, tocar no item). Os anexos vão na mesma linha discreta da fila comum, dentro da bolha.
const DICA_NA_FILA_CARD = dicaRodarAgora();
const anexosDoItem = x => (x.anexos ?? []).map(a => ({ nome: nomeAmigavel(a.nome), formato: a.formato }));
// `soAgora`: nenhuma etapa a tem (o servidor roda os testes, a etapa abre): só o Rodar agora, que para o que roda e a responde.
function marcarNaFila(id, el, entregue, { texto = '', anexos = [], soAgora = false } = {}) {
  if (!el.isConnected) return;
  const x = { el, fim: false, texto, anexos };
  el.classList.add('na-fila');
  itemDaFila(el, {
    dica: entregue ? DICA_NA_FILA_CARD : tx('Guardada para a próxima etapa'), anexos: anexosDoItem(x),
    // Não entregue (a etapa fechava): vale para a próxima etapa, e já não há o que tirar desta.
    acoes: !entregue ? {} : soAgora ? { agora: () => passarNaFrente(id) } : { agora: () => passarNaFrente(id), editar: () => tirarDoCard(id, x, true), tirar: () => tirarDoCard(id, x, false) },
  });
  // Entregue sem o id do servidor: um daqui serve para o bloco fechar em cima dela na leitura (lidaPelosPassos).
  if (entregue && !soAgora) el.dataset.meio ??= `daqui-${++semId}`;
  if (entregue) esperandoLeitura.set(id, [...(esperandoLeitura.get(id) ?? []), x]);
}
// A dica da mensagem que espera vira só um aviso: as ações saem (parou, ele parou para ouvir, ou foi tirada).
function soAviso(x, texto) {
  x.el.classList.remove('aberto'); x.el.querySelector('.cv-fila-acoes')?.remove();
  const d = x.el.querySelector('.cv-fila-card'); if (d) { d.disabled = true; d.removeAttribute('aria-expanded'); d.textContent = texto; }
}
// O Esc valeu: ele parou e lê já. A mensagem deixa a fila e fica onde ele a leu, com o bloco vivo logo embaixo, sem esperar o
// passo `lida` (que, quando vem, acha a leitura já feita). Ela fica na espera da resposta (parou), que a primeira fala dele traz.
function parouParaOuvir(id) {
  for (const x of esperandoLeitura.get(id) ?? []) {
    if (x.tirada) continue;
    x.parou = true;
    if (x.el.dataset.meio) { lidasNaTela.add(x.el); emCurso.get(id)?.passos?.ler?.(x.el.dataset.meio); virarFala(id, { id: x.el.dataset.meio, el: x.el }); }
    else virarFala(id, x);
    // Nenhuma etapa ao vivo a lê (a fase do servidor, a etapa que fechava): o "pensando" entra já embaixo dela e vira o bloco da que abrir.
    if (conversa === id && x.el.isConnected && !proximaFala(x.el)?.matches('.digitando, .na-fila')) x.el.after(pensarNoCard(id));
  }
}
// Editar e Tirar no card. A mensagem já está com o agente (a esteira a entrega na hora, e ele lê no fim do passo): não dá para
// desmandá-la. Vai então, pelo mesmo caminho, um aviso para ele desconsiderá-la, e os dois chegam juntos no fim do passo. A
// mensagem fica riscada na conversa. Editar devolve texto e anexos ao campo; o que se mandar depois é uma mensagem nova.
// Só com a etapa rodando e sem pergunta aberta: fora disso a esteira lê a mensagem como resposta, retomada ou mudança.
// Da resposta de um cartão, o aviso leva a pergunta e a resposta numa linha.
const semCitacao = texto => { const c = lerCitada(texto); return c ? `${c.pergunta} ${c.resposta}` : texto; };
const notaDeTirada = (dita, texto = semCitacao(dita)) => tx`Tirei da fila a mensagem anterior${texto ? `: «${texto.length > 300 ? `${texto.slice(0, 300)}…` : texto}»` : ''}. Desconsidere o que ela pedia.`;
async function tirarDoCard(id, x, editar) {
  const c = cardAtual;
  if (id !== conversa || !c || x.tirada || x.parou || !emCurso.has(id) || temPerguntaAberta(id) || !(esperandoLeitura.get(id) ?? []).includes(x)) return;
  x.tirada = true; soAviso(x, tx('Tirando…'));
  const nota = notaDeTirada(x.texto);
  try { await pedir('/api/esteira/mensagem', { numero: c.card.numero, texto: nota }); }
  catch (e) { x.tirada = false; x.el.querySelector('.cv-fila-card')?.remove(); marcarDeNovo(id, x); return erroDoChat(e.message); }
  x.el.classList.remove('na-fila'); x.el.classList.add('tirada');
  const d = x.el.querySelector('.cv-fila-card'); if (d) d.textContent = tx('Tirada · ele vai desconsiderar');
  if (conversa === id) {
    const quando = Date.now();
    atuais.push({ role: 'user', texto: nota, quando }); inicio();
    const el = desenhar('user', nota, false, null, []); el.dataset.quando = quando; el.dataset.hora = String(quando);
    if (editar) {
      const campo = $('pedido');
      if (x.texto) campo.value = campo.value.trim() ? `${campo.value.trimEnd()}\n${x.texto}` : x.texto;
      devolverAnexosAoCampo((x.anexos ?? []).map(a => ({ salvo: a.nome, formato: a.formato, bytes: a.bytes })));
      controles(); campo.focus();
    }
    rolar(true);
  }
}
// O aviso não foi: a mensagem volta a esperar com as ações.
function marcarDeNovo(id, x) {
  x.el.querySelector('.cv-fila-acoes')?.remove();
  itemDaFila(x.el, { dica: DICA_NA_FILA_CARD, anexos: anexosDoItem(x), acoes: { agora: () => passarNaFrente(id), editar: () => tirarDoCard(id, x, true), tirar: () => tirarDoCard(id, x, false) } });
}
// ---- mensagem no meio do turno (Claude Code no chat comum, qualquer agente) ----
// Com o turno do Claude Code em curso, o Enter manda a mensagem ao processo (/api/claude-code/no-meio): ela entra na próxima pausa
// entre passos sem parar o trabalho, como no Claude Code, com o recado de respondê-la já (OUVIU_NO_MEIO, claude-code.mjs). Até ele
// ler, fica tracejada depois do bloco do turno, com o mesmo item da fila do card (fila-lista.mjs). Lida (o passo `lida` do
// servidor), vira fala normal onde foi lida: o bloco do que ele fez até ali fecha em cima dela e o trabalho segue num bloco novo,
// embaixo (partes-do-turno.mjs; a conversa gravada fica na mesma ordem). Rodar agora e Esc cortam o passo
// (/api/claude-code/na-frente). Editar e Tirar mandam um aviso para desconsiderar, como no card. A que ele não leu volta para a
// fila e roda como o próximo turno; o servidor que já não ouve (o turno fechava) também a devolve para a fila.
// `noMeio` (conversa -> itens) mora junto do emCurso, no topo. Cada item: { id, el, texto, anexos, quando, lida, parou, tirada, aviso }.
function itensNoMeio(id) { return noMeio.get(id) ?? []; }
function esperandoNoMeio(id) { return itensNoMeio(id).filter(x => !x.lida && !x.tirada && !x.aviso); }
// O gateway (os outros modelos, `ouve`) também ouve: a mensagem vai ao turno em curso e ele a lê na próxima fronteira entre
// ferramentas (site/servidor/agente.mjs, mensagemNoMeio). Lá não há como cortar só o passo: o Rodar agora e o Esc param o turno
// (chat.abort) e a mensagem roda em seguida, como o próximo turno.
function ouveNoMeio(id) { const t = emCurso.get(id); return Boolean((t?.claudeCode || t?.ouve) && t.card === undefined && !t.cancelado); }
const rotaNoMeio = (id) => (emCurso.get(id)?.claudeCode ? '/api/claude-code/no-meio' : '/api/agente/no-meio');
const cortaNoMeio = (id) => emCurso.get(id)?.claudeCode === true;
// A que o Claude lê entre um passo e outro não espera a vez numa fila: ele a lê no próximo passo.
const DICA_NO_MEIO = tx('Lida no próximo passo');
// Rodar agora: no Claude Code corta o passo para ele ler; no gateway para o turno e a mensagem roda em seguida (agoraJa).
const acoesNoMeio = (id, x) => ({ agora: () => (cortaNoMeio(id) ? naFrenteNoMeio(id) : id === conversa && pararTurno({ seguir: true })), editar: () => tirarNoMeio(id, x, true), tirar: () => tirarNoMeio(id, x, false) });
// Só na conversa aberta; a que chegou com outra aberta é desenhada quando ela volta (mostrar).
function desenharNoMeio(id, x) {
  if (conversa !== id || x.el) return;
  const el = desenhar('user', x.texto, false, null, x.anexos); el.dataset.quando = x.quando; el.dataset.hora = String(x.quando);
  el.classList.add('na-fila', 'no-meio');
  itemDaFila(el, x.aviso ? { dica: tx('Na fila'), anexos: anexosDoItem(x) } : { dica: DICA_NO_MEIO, anexos: anexosDoItem(x), acoes: acoesNoMeio(id, x) });
  x.el = el;
}
function marcarNoMeioDeNovo(id, x) {
  if (!x.el || x.lida) return;
  x.el.querySelector('.cv-fila-card')?.remove(); x.el.querySelector('.cv-fila-acoes')?.remove();
  x.el.classList.add('na-fila');
  itemDaFila(x.el, { dica: DICA_NO_MEIO, anexos: anexosDoItem(x), acoes: acoesNoMeio(id, x) });
}
// O que está no campo vai ao turno em curso. `agora`: corta o passo (Esc com texto escrito).
function enviarCampoNoMeio(agora = false) {
  const id = conversa, texto = $('pedido').value.trim();
  const anexos = pend.filter(a => a.estado === 'ok' && a.salvo).map(a => ({ nome: a.salvo, formato: a.formato, bytes: a.bytes }));
  if (!texto && !anexos.length) return;
  $('pedido').value = ''; fecharSlash(); if (pend.length) limparAnexos();
  controles(); somDeEnvio();
  enviarNoMeio(id, { texto, anexos, agora });
}
// O passo `lida` que chegou antes da resposta do no-meio (ids do servidor, únicos); e, por conversa, as que o último turno leu.
const lidasAntes = new Set(), lidasDoFim = new Map();
async function enviarNoMeio(id, { texto, anexos = [], agora = false, doCartao = false }) {
  $('chat-erro').hidden = true;
  const caminho = { id, texto };
  if (doCartao) { respostasACaminho.add(caminho); travarPerguntas(); }
  const turno = emCurso.get(id);
  const refs = anexos.map(a => ({ salvo: a.nome, formato: a.formato, bytes: a.bytes }));
  let r;
  if (!cortaNoMeio(id)) agora = false;
  try { r = await pedir(rotaNoMeio(id), { conversa: id, texto, ...(anexos.length && { anexos: anexos.map(a => a.nome) }), ...(agora && { agora: true }) }); }
  catch (e) {
    // Texto recusado volta ao campo; rede ou servidor fora: vai para a fila, que tenta de novo como o próximo turno.
    if (e.status === 400 && doCartao) {
      respostasACaminho.delete(caminho);
      if (conversa === id) { travarPerguntas(); erroDoChat(e.message); } else falhas.set(id, { texto: '', skill: null, guardados: [], motivo: e.message });
      return;
    }
    if (e.status === 400 && conversa === id) {
      const campo = $('pedido'); if (texto) campo.value = campo.value.trim() ? `${texto}\n${campo.value}` : texto;
      devolverAnexosAoCampo(refs); controles(); return erroDoChat(e.message);
    }
    r = { entregue: false };
  } finally { respostasACaminho.delete(caminho); } // daqui ela já está na conversa ou na fila
  if (!r?.entregue) {
    // O Parar veio com ela a caminho: roda em seguida, como a que já estava no turno (fecharNoMeio).
    if (emCurso.get(id) === turno && turno?.cancelado) soltarFila(id);
    if (agora) filas.adiantar(id, { texto, skill: null, anexos: refs }); else filas.por(id, { texto, skill: null, anexos: refs });
    if (conversa === id) { pintarFila(); rolar(true); }
    if (!emCurso.has(id)) seguirFila(id);
    else if (agora && conversa === id && !emCurso.get(id).cancelado) pararTurno({ seguir: true });
    controles(); return;
  }
  const x = { id: r.id, texto, anexos, quando: Date.now(), lida: false };
  // O turno acabou antes de esta resposta chegar: o fim dele já disse se ela foi lida. Lida, ela entra na conversa antes da
  // última resposta, como o servidor gravou; não lida, vai para a fila.
  if (emCurso.get(id) !== turno) {
    if (!lidasDoFim.get(id)?.has(x.id)) { filas.por(id, { texto, skill: null, anexos: refs }); if (conversa === id) pintarFila(); if (!emCurso.has(id)) seguirFila(id); controles(); return; }
    if (conversa === id) {
      const i = atuais.findLastIndex(m => m.role === 'assistant');
      atuais.splice(i < 0 ? atuais.length : i, 0, { role: 'user', texto, quando: x.quando, ...(anexos.length && { anexos }) });
      persistir(); const e = hist.itens.find(h => h.id === id); if (e) mostrar(e);
    }
    return;
  }
  noMeio.set(id, [...itensNoMeio(id), x]);
  desenharNoMeio(id, x);
  if (agora) ouvindoNoMeio(id);
  if (lidasAntes.delete(x.id)) { x.lida = true; virarFala(id, x); }
  controles(); rolar(true);
}
// O passo `lida`: ele leu. A mensagem deixa de estar na fila e fica logo depois do bloco que a leitura fechou (acompanhar).
function leuNoMeio(id, eventos) {
  for (const e of eventos) {
    if (e.tipo !== 'lida') continue;
    const x = itensNoMeio(id).find(y => y.id === e.id);
    if (x) { if (!x.lida) { x.lida = true; virarFala(id, x); } continue; }
    // A do card (enviarAoCard, ou gravada e redesenhada): deixa a fila e fica logo depois do bloco que a leitura fechou.
    let el = conversa === id ? falaDoMeio(e.id) : null;
    // Lida antes de a resposta do envio chegar: é a fala mais antiga que ainda espera essa resposta.
    if (!el && conversa === id && cardAtual) { const k = falasEnviando.findIndex(f => f.id === id && f.el.isConnected); if (k >= 0) { el = falasEnviando[k].el; falasEnviando.splice(k, 1); el.dataset.meio = e.id; esperandoFala.add(id); } }
    if (el) leuNoCard(id, e.id, el); else lidasAntes.add(e.id);
  }
}
// A parte fechada `d` entra na conversa. A mensagem que a fechou (`seguinte`) já está antes do bloco vivo (a do card, gravada e
// redesenhada, com a resposta dela logo embaixo): a parte vai logo acima dela. Senão, antes do bloco vivo, e a mensagem desce para
// baixo dela quando a leitura passa (virarFala).
function porParte(d, seguinte, vivo) {
  d.classList.add('sem-entrada'); // o que ele traz já estava à vista no bloco vivo: esmaecer de novo é piscar
  const fechou = seguinte?.tipo === 'meio' ? falaDoMeio(seguinte.id) : null;
  if (fechou && fechou.parentNode === vivo.parentNode && fechou.compareDocumentPosition(vivo) & Node.DOCUMENT_POSITION_FOLLOWING) fechou.before(d);
  else vivo.before(d);
}
// A fala do dono que o card leu no meio da etapa: a `meio` é o id que o passo `lida` leva (esteira.mjs, mensagem).
const falaDoMeio = (idm) => [...$('conversa').querySelectorAll(':scope > .cv-msg.user[data-meio]')].find(d => d.dataset.meio === idm) ?? null;
function leuNoCard(id, idm, el) {
  lidasNaTela.add(el);
  if (tirarDaFila(id, x => x.el === el)) trazerResposta(id);
  emCurso.get(id)?.passos?.ler?.(idm);
  virarFala(id, { id: idm, el });
}
// As falas do dono que ele já leu (a fila não as marca de novo quando a resposta do envio chega depois da leitura).
const lidasNaTela = new WeakSet();
// As falas mandadas ao card cuja resposta do envio ainda não chegou: o `lida` que chega antes dela é de uma destas.
const falasEnviando = [];
// O card leu sem o passo `lida` (o servidor antigo, ou o passo perdido): os passos mostram onde (ondeLeu) e a leitura entra ali,
// antes do evento que a mostra, como se o passo `lida` tivesse vindo.
function lidaPelosPassos(id, eventos) {
  for (const x of esperandoLeitura.get(id) ?? []) {
    const idm = x.el.dataset.meio;
    if (x.parou || x.tirada || !idm || lidasNaTela.has(x.el) || eventos.some(e => e.tipo === 'lida' && e.id === idm)) continue;
    const i = ondeLeu({ fim: x.fim }, eventos);
    if (i >= 0) eventos.splice(i, 0, { tipo: 'lida', id: idm });
  }
}
function virarFala(id, x) {
  const el = x.el; if (!el?.isConnected) return;
  el.classList.remove('na-fila', 'aberto'); el.querySelector('.cv-fila-acoes')?.remove(); el.querySelector('.cv-fila-card')?.remove();
  // Logo depois do bloco que ela fechou; sem bloco (ele a leu antes de qualquer passo da parte), antes do bloco vivo. Já no
  // lugar, não se move (mover tira da tela e põe de novo).
  const bloco = [...el.parentNode.querySelectorAll(':scope > .cv-msg[data-corte]')].find(d => d.dataset.corte === x.id);
  const vivo = emCurso.get(id)?.pendente;
  const mover = fazer => { el.classList.add('sem-entrada'); fazer(); }; // já estava à vista: muda de lugar sem entrar de novo
  if (bloco) { if (proximaFala(bloco) !== el) mover(() => bloco.after(el)); }
  else if (vivo?.isConnected && vivo.parentNode === el.parentNode && el.compareDocumentPosition(vivo) & Node.DOCUMENT_POSITION_PRECEDING) mover(() => vivo.before(el));
}
// A fala seguinte, sem contar a hora entre falas nem o que o chat das tarefas põe entre elas.
function proximaFala(el) { let n = el.nextElementSibling; while (n?.matches('.cv-quando, .ch-criadas, .ch-nota, .ch-main, .ch-ponta')) n = n.nextElementSibling; return n; }
// O Esc valeu no Claude Code: ele corta o passo e lê já. A mensagem fica onde ele a leu, como no passo `lida` (que vem depois).
function ouvindoNoMeio(id) {
  for (const x of esperandoNoMeio(id)) { x.parou = true; x.lida = true; emCurso.get(id)?.passos?.ler?.(x.id); virarFala(id, x); }
}
async function naFrenteNoMeio(id) {
  const esperando = esperandoNoMeio(id).filter(x => !x.parou);
  if (id !== conversa || !esperando.length || !cortaNoMeio(id)) return;
  for (const x of esperando) { x.el?.classList.remove('aberto'); const d = x.el?.querySelector('.cv-fila-card'); if (d) d.disabled = true; }
  let r = null;
  try { r = await pedir('/api/claude-code/na-frente', { conversa: id }); } catch (e) { erroDoChat(e.message); }
  if (r?.entregue) ouvindoNoMeio(id); else for (const x of esperando) marcarNoMeioDeNovo(id, x);
}
async function tirarNoMeio(id, x, editar) {
  if (id !== conversa || x.lida || x.tirada || x.parou || !ouveNoMeio(id)) return;
  x.tirada = true; soAviso(x, tx('Tirando…'));
  const nota = notaDeTirada(x.texto);
  let r = null;
  try { r = await pedir(rotaNoMeio(id), { conversa: id, texto: nota }); } catch (e) { erroDoChat(e.message); }
  if (!r?.entregue) { x.tirada = false; return marcarNoMeioDeNovo(id, x); }
  if (x.el) { x.el.classList.remove('na-fila'); x.el.classList.add('tirada'); const d = x.el.querySelector('.cv-fila-card'); if (d) d.textContent = tx('Tirada · ele vai desconsiderar'); }
  const aviso = { id: r.id, texto: nota, anexos: [], quando: Date.now(), lida: false, aviso: true };
  noMeio.set(id, [...itensNoMeio(id), aviso]);
  desenharNoMeio(id, aviso);
  if (editar && conversa === id) {
    const campo = $('pedido');
    if (x.texto) campo.value = campo.value.trim() ? `${campo.value.trimEnd()}\n${x.texto}` : x.texto;
    devolverAnexosAoCampo(x.anexos.map(a => ({ salvo: a.nome, formato: a.formato, bytes: a.bytes })));
    controles(); campo.focus();
  }
  rolar(true);
}
// Fim do turno. `lidas`: os ids que o servidor diz que ele leu (sem a resposta dele, vale o passo `lida` visto ao vivo). As lidas
// ficam como falas e voltam para entrar na conversa antes da resposta; as que ele não leu saem da tela e voltam para a frente da
// fila (o aviso de tirar e a tirada não voltam). `falhou`: o turno deu erro e nada do meio vale; a fila para, como a pergunta que
// volta ao campo.
function fecharNoMeio(id, { lidas = null, falhou = false } = {}) {
  const itens = itensNoMeio(id); noMeio.delete(id);
  const foi = x => !falhou && (lidas ? lidas.has(x.id) : x.lida);
  const voltam = itens.filter(x => !foi(x) && !x.tirada && !x.aviso && !x.adotada).map(x => ({ texto: x.texto, skill: null, anexos: x.anexos.map(a => ({ salvo: a.nome, formato: a.formato, bytes: a.bytes })) }));
  for (const x of itens) { if (!foi(x)) x.el?.remove(); else if (!x.lida) { x.lida = true; virarFala(id, x); } }
  for (const item of voltam.reverse()) { if (falhou) filas.devolver(id, item); else filas.adiantar(id, item); }
  tirarDaConversa(id, voltam.map(x => x.texto));
  // Mandou no meio e parou: a mensagem é o que ele quer agora, então roda em seguida; a fila só espera quando não há nenhuma.
  if (voltam.length && !falhou) soltarFila(id);
  if (voltam.length && conversa === id) pintarFila();
  return itens.filter(foi).map(x => ({ id: x.id, role: 'user', texto: x.texto, quando: x.quando, ...(x.anexos.length && { anexos: x.anexos }) }));
}
// As lidas que outra aba mandou: esta só as conhece pela resposta do servidor. Sem elas, gravar a troca apagaria a mensagem do dono.
function comAsDeOutraAba(minhas, doServidor) {
  const porId = new Map(minhas.map(m => [m.id, m])), delas = (Array.isArray(doServidor) ? doServidor : []).filter(m => typeof m?.id === 'string' && typeof m.texto === 'string');
  const todas = delas.map(m => porId.get(m.id) ?? { id: m.id, role: 'user', texto: m.texto, ...(Number.isFinite(m.quando) && { quando: m.quando }), ...(m.anexos?.length && { anexos: anexosValidos(m.anexos.map(a => (typeof a === 'string' ? { nome: a } : a))) }) });
  const ids = new Set(delas.map(m => m.id));
  return [...minhas.filter(m => !ids.has(m.id)), ...todas];
}
const lidasDoServidor = r => (Array.isArray(r?.noMeio) || Array.isArray(r?.naoLidas) ? new Set((r.noMeio ?? []).map(m => m.id)) : null);
// A resposta a quem interrompeu o servidor grava na hora em que ela sai; se a leitura chegar antes da gravação, tenta mais uma vez.
async function trazerResposta(id) {
  const antes = atuais.length;
  for (const espera of [200, 1500]) { await new Promise(ok => setTimeout(ok, espera)); if (conversa !== id) return; await recarregarMensagens(); if (atuais.length > antes) { esperandoFala.delete(id); return; } }
}
// Devolve true quando saiu alguma que esperava a resposta dele (Esc).
function tirarDaFila(id, leu = () => true) {
  let respondeu = false;
  const ficam = (esperandoLeitura.get(id) ?? []).filter(x => {
    if (!leu(x)) return true;
    respondeu ||= x.parou === true; if (!x.parou) esperandoFala.add(id);
    x.el.classList.remove('na-fila', 'aberto');
    x.el.querySelector('.cv-fila-card')?.remove(); x.el.querySelector('.cv-fila-acoes')?.remove(); return false;
  });
  if (ficam.length) esperandoLeitura.set(id, ficam); else esperandoLeitura.delete(id);
  return respondeu;
}
async function passarNaFrente(id) {
  if (id !== conversa || !cardAtual || !(esperandoLeitura.get(id) ?? []).some(x => !x.parou && !x.tirada)) return;
  const esperando = esperandoLeitura.get(id).filter(x => !x.tirada), dicas = esperando.map(x => x.el.querySelector('.cv-fila-card')).filter(Boolean);
  for (const x of esperando) x.el.classList.remove('aberto');
  for (const d of dicas) d.disabled = true;
  try {
    const r = await pedir('/api/esteira/na-frente', { numero: cardAtual.card.numero });
    if (r.entregue) parouParaOuvir(id); else for (const x of esperando) soAviso(x, tx('Guardada para a próxima etapa'));
  } catch (e) { for (const d of dicas) d.disabled = false; erroDoChat(e.message); }
}
// A conversa aberta pode ser de card mas o card ainda não chegou (carregando) ou o GET falhou: devolve o aviso, ou null.
function cardIncerto() {
  if (cardAtual || !conversa || !esteiraDoAgente()) return null;
  if (cartoes.has(conversa)) return AVISO_CARD_CARREGANDO;
  const s = situacaoCard.get(conversa);
  if (s === 'carregando' || s === 'card') return AVISO_CARD_CARREGANDO;
  if (s === 'erro') { conferirConversa(); return AVISO_CARD_ERRO; }
  return null;
}
// Conta e modelo vão na criação e ficam no card até o fim. O repo sai do texto do pedido ou da pergunta do repo.
// O pedido entra na hora como fala do dono, com o "pensando" e o campo vazio; o card é criado por trás e o mesmo "pensando" segue
// na conversa do card até a etapa abrir. Falhou: a fala sai, texto e anexos voltam ao campo e o motivo aparece.
let criandoCard = false;
async function criarPedido(pedido) {
  if (criandoCard) return;
  // O card grava a versão que o menu mostra marcada, mesmo a de fábrica: ele fica nela até o fim.
  const modelo = $('escolher-versao').value || modeloAtual, esforco = esforcoAtual, anexos = pend.map(a => ({ nome: a.salvo, formato: a.formato, bytes: a.bytes })), guardados = pend;
  $('chat-erro').hidden = true; $('enviar').disabled = true; criandoCard = true;
  $('pedido').value = ''; pend = []; pintarAnexos(); $('chat-inicio').hidden = true;
  const fala = desenhar('user', pedido, false, null, anexos), pensando = blocoPensando(digitando(false));
  fala.after(pensando); rolar(true); somDeEnvio();
  let id = null;
  try {
    // O DeepSeek não usa conta: ela nem vai.
    const { card } = await pedir('/api/esteira/criar', { agente: agenteId, pedido, ...(usaConta(modelo) && { conta: contaAtual }), modelo, esforco, ...(anexos.length && { anexos: anexos.map(a => a.nome) }) });
    if (typeof card?.conversa !== 'string') throw new Error(tx('O servidor não devolveu a conversa do card.'));
    id = card.conversa.toLowerCase();
    const lista = (await lerHist(agenteId, true)).itens; if (lista.length) hist.itens = lista;
    if (!hist.itens.some(e => e.id === id)) hist.itens = [{ id, titulo: tituloDe([{ role: 'user', texto: pedido }]), quando: new Date().toISOString(), agente: agenteId, mensagens: [{ role: 'user', texto: pedido, ...(anexos.length && { anexos }) }] }, ...hist.itens];
    cartoes.add(id); for (const a of guardados) if (a.previa) URL.revokeObjectURL(a.previa); escolhaDoPedido = { modelo: null, esforco: null };
    pensarNoCard(id, pensando);
    retomar(id);
    // A conversa do card redesenha a mesma fala no mesmo lugar: ela não entra de novo.
    fala.remove(); [...$('conversa').querySelectorAll(':scope > .cv-msg.user')].at(-1)?.classList.add('sem-entrada');
  } catch (e) {
    if (id && pensandoDoCard.get(id)?.el === pensando) tirarPensandoDoCard(id);
    fala.remove(); pensando.remove(); clearInterval(pensando._relogio); separarDepois(); inicio();
    voltarAoCampo(pedido, guardados);
    erroDoChat(e.message);
  } finally { criandoCard = false; }
  controles();
}
// Etapa rodando (andamento do servidor): os passos entram ao vivo na conversa do card, como os de uma conversa comum.
function adotarEtapa(t) {
  // O "pensando" que entrou com a fala do dono vira o cartão da etapa: o mesmo elemento, sem sair da tela e entrar de novo.
  const ja = tirarPensandoDoCard(t.conversa, { manter: true }), adotado = ja?.isConnected === true;
  if (ja && !adotado) ja.remove();
  const id = t.conversa, pendente = adotado ? ja : digitando(false);
  if (adotado) { pendente.dataset.desde = String(Date.now()); pendente.classList.add('sem-entrada'); }
  cartoes.add(id);
  const turno = { abortar: null, pendente, remoto: true, claudeCode: true, card: t.card };
  turno.passos = acompanhar(pendente, id, { retomar: true, card: true, aoVirar: () => terminarEtapa(id, turno) });
  emCurso.set(id, turno);
  if (id === conversa) {
    const ponta = $('esteira-ponta'), espera = ponta.querySelector('.es-espera'); if (espera) { espera.remove(); pendente.classList.add('sem-entrada'); } if (!ponta.childElementCount) ponta.hidden = true;
    // O "pensando" adotado que já é a última fala não sai do lugar.
    if (!adotado || proximaFala(pendente)?.matches('.cv-msg')) $('conversa').insertBefore(pendente, ponta);
    rolar(); controles();
  }
}
const etapasFechando = new Set();
// A releitura do card pode trazer a última fala da etapa antes de a tela ver o `fim` dela: a etapa fecha primeiro, e a fala entra
// no bloco ao vivo em vez de entrar ao lado dele. Devolve true quando quem fecha é que relê a conversa.
async function fecharEtapaAcabada(id, novo) {
  if (etapasFechando.has(id)) return true;
  const t = emCurso.get(id), daqui = novo.itens.find(e => e.id === id);
  if (t?.card === undefined || !t.passos || !daqui) return false;
  if (!mensagensDe(daqui).slice(atuais.length).some(m => m.role === 'assistant' && !m.andamento)) return false;
  if (!await t.passos.acabou()) return false;
  await terminarEtapa(id, t);
  return true;
}
async function terminarEtapa(id, t) {
  if (emCurso.get(id) !== t) return;
  emCurso.delete(id);
  etapasFechando.add(id);
  try { await t.passos.parar(); } finally { etapasFechando.delete(id); }
  // O cartão só sai quando o que vem depois dele já está na tela. O turno que acabou de terminar é lido agora: com a leitura
  // de menos de 20 s guardada, a fala nova ficava sem o bloco dela e ele entrava depois, empurrando a conversa.
  turnosLidos.delete(id);
  // A fala gravada do passo entra no bloco ao vivo dele (turnoFechando), sem um quadro sem ela nem com ela duas vezes.
  if (conversa === id) await fecharNoLugar(id, t.pendente, async () => {
    // A resposta é gravada logo depois do fim da etapa: se a leitura chegar antes dela, o texto ao vivo espera na tela.
    for (const espera of [0, 400, 1500]) {
      if (espera) await new Promise(ok => setTimeout(ok, espera));
      if (conversa !== id) return;
      await recarregarMensagens();
      if (turnoFechando.get(id)?.virou || !t.passos.temTexto()) break;
    }
    // Cortado por mensagens do meio: a conversa se repinta a partir do turno gravado (o mesmo corte, em completarTraces), como
    // depois de recarregar; o que já está na tela fica onde está.
    const entrada = t.passos.estado.cortes?.length ? hist.itens.find(e => e.id === id) : null;
    if (entrada && conversa === id) { assinaturaCard = ''; mostrar(entrada); inicio(); controles(); rolar(); }
    await atualizarCard(true);
  });
  else t.pendente.remove();
  controles();
}
// A mensagem que não chegou a ir ao servidor (a tela falhou, ou a conferência da conta recusou): a fala e o "pensando" saem, e o
// que foi escrito volta ao campo, com os anexos e a skill (ou o item volta à fila), com o motivo à vista. Fora da conversa
// (a pessoa abriu outra no meio), o texto volta ao campo quando ela retomar esta.
function desfazerEnvio({ id, pergunta, usuario, pendente, passos, daFila, texto, skill, guardados, tarefa }, motivo) {
  emCurso.delete(id); passos?.parar?.(); pendente?.remove(); usuario?.remove(); separarDepois(); // a hora da fala que saiu sai junto
  const k = atuais.lastIndexOf(pergunta); if (k >= 0) atuais.splice(k, 1);
  try {
    if (daFila?.doCartao) { if (conversa === id) travarPerguntas(); else if (motivo) falhas.set(id, { texto: '', skill: null, guardados: [], motivo }); }
    else if (daFila) devolverAFila(id, daFila);
    else if (conversa === id) { voltarAoCampo(texto, guardados); if (skill) escolher(skill); if (tarefa) tarefas.ligar(tarefa); }
    else falhas.set(id, { texto, skill, guardados, motivo, tarefa });
    if (conversa === id) inicio();
    controles();
  } catch { /* o texto já voltou ao campo; o aviso abaixo é o que importa */ }
  if (motivo && conversa === id) erroDoChat(motivo);
}
// Recusada antes de ir: o texto volta ao campo sem apagar o que a pessoa escreveu depois, e os anexos voltam na frente dos novos.
function voltarAoCampo(texto, guardados = []) {
  const campo = $('pedido');
  campo.value = campo.value.trim() ? `${texto}\n${campo.value}` : texto;
  if (guardados.length) { pend = [...guardados, ...pend]; pintarAnexos(); }
  controles();
}
// Quantas vezes o item da fila de cada conversa voltou por "ainda está respondendo" (ver o catch do enviar).
const tentativasOcupada = new Map();
// `daFila`: {texto, skill} que estava esperando na fila; não mexe no campo, que pode ter outra mensagem sendo escrita. Com
// `doCartao` é a resposta dada agora num cartão de pergunta: o campo também fica, e o resto é como a mensagem escrita nele.
async function enviar(evento, daFila) {
  evento?.preventDefault();
  const doCartao = daFila?.doCartao === true;
  if (!daFila) falaComPerguntas = null;
  // Com a tela de voz aberta a conversa é dela: nada de turno de texto por baixo.
  if (voz?.ocupada?.()) return;
  if (aberturaFalhou && !daFila) return erroDoChat(tx('A conversa não abriu direito, então a mensagem não foi enviada. Ela ficou no campo: recarregue a página e mande de novo.'));
  if (!daFila && (cardAtual || modoNovoPedido())) {
    const escrito = $('pedido').value.trim();
    if (!escrito || $('enviar').disabled || criandoCard) return;
    return cardAtual ? enviarAoCard(escrito) : criarPedido(escrito);
  }
  // Item da fila numa conversa de card vai para o card; card ainda incerto: nem rota comum nem fila andando.
  if (daFila && cardAtual) return enviarAoCard(daFila.texto, false, daFila);
  const incerto = cardIncerto();
  if (incerto) { if (daFila) devolverAFila(conversa, daFila); return erroDoChat(incerto); }
  const texto = daFila ? daFila.texto : $('pedido').value.trim();
  // "sim" digitado com um pedido esperando nesta conversa aprova pelo cartão (aprovarPeloSim); sem pedido, segue como mensagem.
  if (!daFila && !somenteLeitura && !skillEscolhida && !tarefas.ligada() && !pend.length && ehSim(texto) && await aprovarPeloSim()) return;
  // Turno do Claude Code em curso: a mensagem vai a ele e entra na próxima pausa entre passos. Com skill escolhida, a fila de
  // sempre (a skill abre um turno próprio).
  // O item que veio do Editar volta à fila no lugar dele (não vai ao turno em curso como mensagem do meio).
  const edicao = !daFila && edicaoDaFila?.conversa === conversa ? edicaoDaFila : null;
  if (!daFila && ocupada()) { if ((texto || pend.length) && !$('enviar').disabled) { if (ouveNoMeio(conversa) && !skillEscolhida && !tarefas.ligada() && !edicao) enviarCampoNoMeio(); else porNaFila(conversa, { texto, skill: skillEscolhida, anexos: refsDosPendentes(), tarefa: tarefas.ligada()?.numero }, edicao); } return; }
  if (ocupada() || !agente?.disponivel || (!texto && !(daFila ? daFila.anexos?.length : pend.length)) || (!daFila && $('enviar').disabled)) return;
  const criar = !daFila && criando ? criacao() : undefined;
  if (!daFila && criando && !criar) { $('criar-nome').focus(); return; }
  // Sem login (ou sem binário) o servidor nem executa. A conta ainda sem leitura boa é conferida depois de a fala e o "pensando"
  // estarem na tela (logo abaixo): a espera da conferência não segura a mensagem.
  const conferirConta = usaConta(modeloAtual) && !podeEnviar(estadoDaConta());
  // A resposta volta para esta conversa mesmo que a pessoa abra outra no meio.
  const id = conversa, abortar = new AbortController();
  $('chat-erro').hidden = true; falhas.delete(id);
  if (!daFila || doCartao) soltarFila(id);
  if (!daFila) edicaoDaFila = null;
  const skill = daFila ? (daFila.skill ?? null) : skillEscolhida, tarefa = (daFila ? daFila.tarefa : tarefas.ligada()?.numero) ?? undefined;
  // A conta sai antes de o chip da skill sumir, e a conversa fica nela dali em diante (o Claude retoma a sessão dela). Com a
  // conta em conferência, ela sai depois da conferência.
  const contaDaSkill = () => (usaConta(modeloAtual) && contasLigadas() ? contaPara(skill).conta : undefined);
  let contaDoEnvio = conferirConta ? undefined : contaDaSkill();
  if (contaDoEnvio) contaFixa = contaDoEnvio;
  // Item da fila leva os anexos que estavam no campo quando ele entrou na fila (só a referência do que já subiu).
  const anexos = daFila ? anexosParaEnviar(daFila.anexos) : pend.map(a => ({ nome: a.salvo, formato: a.formato, bytes: a.bytes })), guardados = daFila ? [] : pend;
  if (!daFila) { pend = []; pintarAnexos(); }
  // Conversa que continua outra: o primeiro envio leva o resumo, que o agente desta sessão nova não viu.
  const resumo = atuais.some(m => m.role === 'user') ? undefined : atuais.find(m => m.resumo)?.texto;
  const pergunta = { role: 'user', texto, skill: skill ?? undefined, anexos: anexos.length ? anexos : undefined, tarefa };
  let usuario, pendente, passos, turno;
  try {
    atuais.push(pergunta); inicio();
    if (!daFila) { $('pedido').value = ''; escolher(null); tarefas.soltar(); }
    if (atuais.length > MAX_MSGS) atuais = atuais.slice(-MAX_MSGS);
    $('conversa').querySelectorAll('.cv-continuar').forEach(n => n.remove());
    usuario = desenhar('user', texto, false, skill, anexos); tarefas.marcarFala(usuario, tarefa); pendente = digitando(); passos = acompanhar(pendente, id);
    turno = { abortar, pendente, passos, claudeCode: ehClaudeCode(modeloAtual), ouve: !ehClaudeCode(modeloAtual) };
    emCurso.set(id, turno); controles(); if (!conferirConta) persistir();
  } catch (e) {
    // A tela quebrou antes de a mensagem sair: nada foi ao servidor. Ela volta para o campo (ou para a fila), com o motivo
    // à vista, em vez de sumir (21 dez 2026: o envio apagava o campo e parava aqui).
    console.error(e);
    desfazerEnvio({ id, pergunta, usuario, pendente, passos, daFila, texto, skill, guardados, tarefa }, tx('A mensagem não foi enviada: a tela falhou ao mostrá-la. Ela ficou no campo; tente de novo ou recarregue a página.'));
    return;
  }
  if (conferirConta) {
    await atualizarEstadoClaudeCode();
    // Sem login, ou a pessoa trocou de conversa no meio da conferência (o modelo e o projeto já seriam os da outra): nada foi ao
    // servidor. A fala sai e o texto volta ao campo (ou o item à fila), com o motivo.
    if (conversa !== id || !podeEnviar(estadoDaConta())) {
      desfazerEnvio({ id, pergunta, usuario, pendente, passos, daFila, texto, skill, guardados, tarefa }, conversa === id ? bolinha(estadoDaConta()).dica : '');
      return;
    }
    contaDoEnvio = contaDaSkill();
    if (contaDoEnvio) contaFixa = contaDoEnvio;
    persistir();
  }
  if (!daFila || doCartao) somDeEnvio();
  try {
    const doContinuar = daFila?.continuar === true ? { continuar: true } : {};
    const envio = () => pedir(rotaDaMensagem(modeloAtual), { ...doContinuar, ...(ehClaudeCode(modeloAtual) ? corpoDoClaudeCode({ texto, conversa: id, esforco: esforcoAtual, conta: contaDoEnvio, anexos: anexos.map(a => a.nome), modelo: modeloAtual, agente: agenteId, skill, projeto: projetoAtual && projetos[projetoAtual] ? projetoAtual : undefined, resumo, tarefa }) : { texto, conversa: id, ...daConversa(), ...(anexos.length && { anexos: anexos.map(a => a.nome) }), ...(criar && { criar }), ...(projetoAtual && projetos[projetoAtual] && { projeto: projetoAtual }), ...(skill && { skill, chamada: true }), ...(telaAtual && { tela: { de: telaAtual.de, ...(telaAtual.skill && { skill: telaAtual.skill }), ...(telaAtual.pessoa && { pessoa: telaAtual.pessoa }) } }), ...(resumo && { resumo }), navegador, ...(modeloAtual && { modelo: modeloAtual, esforco: esforcoAtual }) }) }, abortar.signal);
    let r;
    r = await envio();
    limparFechando();
    // O servidor achou a conta pedida fora do registro e usou outra: a conversa segue nela, e o aviso fica à vista.
    if (r?.escolha?.avisoConta && conversa === id) { contaFixa = r.escolha.conta; pintarEstadoClaudeCode(); avisoConta = r.escolha.avisoConta; pintarConta(); }
    await concluir(id, r, { passos, pendente, guardados });
  } catch (e) {
    limparFechando();
    // Rede caiu (celular com a tela apagada) ou o túnel cortou o pedido longo: o agente segue no servidor. A página passa a perguntar por ele.
    if ((e instanceof TypeError || e.caminho) && emCurso.has(id)) { emCurso.get(id).remoto = true; vigiarRemotos(); return; }
    // Parar não apaga nada: a pergunta fica, com os passos que andaram. A fila só segue se o Parar foi para um item passar
    // (Rodar agora, Esc com texto); o Parar do dono a segura (pararTurno, segurarSeParou no finally).
    if (emCurso.get(id)?.cancelado && (e.name === 'AbortError' || e.status === 499)) { await concluir(id, { mensagem: '_Parado a pedido._', parado: true }, { passos, pendente, guardados }); return; }
    passos.parar(); pendente.remove(); emCurso.delete(id);
    // Item da fila que bateu no turno anterior ainda fechando (lint, teste, junção): volta para a frente sem parar a fila e
    // tenta de novo em 5 s, até 12 vezes; depois disso vale o comportamento de antes (a fila para).
    if (daFila && !doCartao && tentarDeNovo(e, tentativasOcupada.get(id) ?? 0)) {
      fecharNoMeio(id, { falhou: true });
      tentativasOcupada.set(id, (tentativasOcupada.get(id) ?? 0) + 1);
      hist.itens = hist.itens.map(x => x.id === id && x.mensagens.at(-1)?.role === 'user' ? { ...x, mensagens: x.mensagens.slice(0, -1) } : x);
      if (conversa === id) { atuais.pop(); (usuario.isConnected ? usuario : [...$('conversa').querySelectorAll('.cv-msg.user')].at(-1))?.remove(); inicio(); }
      filas.adiantar(id, daFila); pintarFila(); controles();
      setTimeout(() => seguirFila(id), ESPERA_OCUPADA_MS);
      return;
    }
    tentativasOcupada.delete(id);
    if ((!daFila || doCartao) && ehConversaOcupada(e) && await entrarNoTurnoEmCurso(id, { texto, skill, anexos, usuario, tarefa, doCartao })) { for (const a of guardados) if (a.previa) URL.revokeObjectURL(a.previa); return; }
    // As do meio não valem num turno que falhou: voltam para a fila, que para.
    fecharNoMeio(id, { falhou: true });
    // A pergunta fica na conversa, sem resposta, com o motivo e "Tentar de novo" (pintarMandar): nada do que o dono escreveu
    // some, nem o item da fila. A fila para, para os próximos não baterem no mesmo erro.
    const motivo = motivoDaFalha(e);
    for (const a of guardados) if (a.previa) URL.revokeObjectURL(a.previa);
    if (daFila && !doCartao) filas.parar(id);
    marcarSemResposta(id, pergunta, motivo, usuario, { encerrada: e?.codigo === 'conversa-encerrada' });
    if (conversa !== id) falhas.set(id, { texto: '', skill: null, guardados: [], motivo: '' });
    const tinha = conversa === id ? atuais.length : hist.itens.find(x => x.id === id)?.mensagens.length ?? 0;
    if (e.name !== 'AbortError') recuperar(id, tinha, texto);
  } finally { segurarSeParou(id, turno); renderHist(); controles(); if (conversa === id) { focarSemTeclado(); pintarFila(); } setTimeout(() => seguirFila(id), 0); }
}
// O servidor recusou porque a conversa já responde a outro envio (de outra tela, ou desta antes de recarregar), e esta tela não
// sabia. Não é falha: a tela passa a mostrar o turno em curso e a mensagem entra nele, como qualquer uma mandada no meio.
// Volta false, sem mexer em nada, quando o servidor não tem esse turno em andamento.
async function entrarNoTurnoEmCurso(id, { texto, skill, anexos, usuario, tarefa, doCartao }) {
  let lido;
  try { lido = await pedir('/api/agente/andamento'); } catch { return false; }
  if (emCurso.has(id) || !lido.andamento?.some(t => t.conversa === id && t.card === undefined && (t.agente ?? null) === agenteId)) return false;
  // A conversa gravada pode ter falas que esta tela não viu; sem banco, fica a da tela, sem a fala que acabou de ser recusada.
  const salva = (await lerHist(agenteId, true)).itens.find(x => x.id === id);
  if (emCurso.has(id)) return false;
  hist.itens = hist.itens.map(x => (x.id !== id ? x : salva ?? (x.mensagens.at(-1)?.role === 'user' ? { ...x, mensagens: x.mensagens.slice(0, -1) } : x)));
  if (conversa === id) { atuais.pop(); usuario?.remove(); }
  await adotarAndamento(lido);
  const entrada = hist.itens.find(x => x.id === id);
  if (conversa === id && entrada) mostrar(entrada);
  if (ouveNoMeio(id) && !skill && !tarefa) await enviarNoMeio(id, { texto, anexos, doCartao });
  else { filas.por(id, { texto, skill, tarefa, anexos: anexos.map(a => ({ salvo: a.nome, formato: a.formato, bytes: a.bytes })) }); pintarFila(); }
  if (conversa === id) rolar(true);
  return true;
}
// O motivo que vai ao pé da pergunta sem resposta: a frase do servidor, sem o "Tente novamente" (o botão está ao lado).
function motivoDaFalha(e) {
  if (e?.name === 'AbortError') return tx('Pedido cancelado.');
  const m = String(e?.message ?? '').trim().replace(/\s*Tente (?:novamente|de novo)( em um minuto)?\.?$/i, '');
  return m || tx('O agente não conseguiu responder.');
}
// A pergunta do turno que falhou fica onde está, marcada como sem resposta (`naoLida` + `motivo`), e vai ao banco assim.
// `div`: a bolha desenhada no envio (quem saiu e voltou tem outra; vale a última pergunta da tela).
// `encerrada`: a conversa não continua com este agente, e o pé leva a pergunta para uma nova em vez de tentar de novo.
function marcarSemResposta(id, pergunta, motivo, div = null, { encerrada = false } = {}) {
  const marca = { naoLida: true, motivo, ...(encerrada && { encerrada }) };
  Object.assign(pergunta, marca);
  if (conversa === id) {
    const el = div?.isConnected ? div : [...$('conversa').querySelectorAll(':scope > .cv-msg.user')].at(-1);
    if (el) { el._m = pergunta; el.classList.add('nao-lida'); }
    persistir(); pintarContinuar(); travarPerguntas(); rolar(true); // sem chegar ao agente ela não responde nada: o cartão abre de novo
  }
  const e = hist.itens.find(x => x.id === id);
  if (!e) return;
  const k = e.mensagens.findLastIndex(m => m.role === 'user');
  if (k >= 0 && e.mensagens[k] !== pergunta) e.mensagens = e.mensagens.map((m, n) => (n === k ? { ...m, ...marca } : m));
  // Só a marca mudou (o texto é o mesmo): sem `forcar` o arquivar acharia que nada mudou e o banco ficaria sem a pergunta.
  salvarEntrada(e, { forcar: true }); gravarHist(); renderHist();
}
const respostaAoMeioDe = r => (typeof r?.respostaAoMeio?.texto === 'string' && r.respostaAoMeio.texto.trim() ? { role: 'assistant', texto: r.respostaAoMeio.texto, respostaAoMeio: true, ...(r.modelo && { modelo: r.modelo }) } : null);
// Resposta (ou o "parado" do botão Parar) entra na conversa com os passos que andaram.
async function concluir(id, r, { passos, pendente, guardados }) {
  for (const a of guardados) if (a.previa) URL.revokeObjectURL(a.previa);
  const e = await passos.parar({ esperarFim: r.parado !== true });
  if (r.parado === true) r = { ...r, mensagem: comOQueDisse(passos.texto?.(), r.mensagem) };
  // As lidas no meio entram na conversa onde ele as leu (as partes do turno); as outras voltam à fila.
  let lidas = lidasDoServidor(r);
  if (!lidas && r.parado === true) {
    // O Parar do OpenClaw corta aqui, sem a resposta do servidor: a mesma regra dele (semRespostaAoParar).
    const voltam = semRespostaAoParar(itensDosPassos(e.passos, e.cortes), Boolean(String(e.parcial ?? '').trim()));
    if (voltam.size) lidas = new Set(itensNoMeio(id).filter(x => x.lida && !voltam.has(x.id)).map(x => x.id));
  }
  if (lidas) { lidasDoFim.set(id, lidas); if (r.parado === true && e.cortes?.length) e.cortes = e.cortes.filter(c => lidas.has(c.id)); }
  const doMeio = comAsDeOutraAba(fecharNoMeio(id, { lidas }), r.noMeio);
  const cortado = e.cortes?.length > 0;
  const extra = passosValidos({ passos: e.passos.map(paraGravar), t0: e.t0, trace: traceParaGravar(e), pensamento: e.pensamento, aprovacoes: e.aprovacoes, prints: e.prints, duracao: Date.now() - ((cortado && passos.inicioDaParte?.()) || (passos.desde?.() ?? Number(pendente.dataset.desde))), parado: r.parado === true });
  const custo = Number.isFinite(r.custo) ? { custo: r.custo, modelo: r.modelo ?? undefined } : {};
  const mensagem = { role: 'assistant', texto: r.mensagem, ...extra, ...custo, ...usoValido(r) };
  const pedindo = extra.aprovacoes?.findLast(a => a.estado === 'pendente');
  // Cortado por mensagens do meio: a troca vai na ordem do tempo (trocaCortada), com os textos que o servidor gravou.
  const troca = cortado ? trocaCortada(e, mensagem, doMeio, Array.isArray(r.partes) ? r.partes.filter(p => typeof p?.fala === 'string').map(p => p.fala) : null) : [...doMeio.map(({ id: _id, ...m }) => m), mensagem];
  // Ele leu uma mensagem do meio e seguiu calado: o servidor rodou um turno curto só para responder (respostaAoMeio), que entra
  // logo depois da final, como a conversa gravada (troca-do-turno.mjs).
  const aoMeio = respostaAoMeioDe(r);
  if (aoMeio) troca.push(aoMeio);
  // O pedido de aprovação soa no lugar da resposta que o trouxe.
  if (pedindo) chamarAtencao(pedindo, id); else if (r.parado !== true && r.mensagem) somDeResposta(id, r.mensagem);
  if (conversa !== id) { pendente.remove(); emCurso.delete(id); for (const m of troca) anexarFora(id, m); return; }
  if (cortado) {
    fecharCriacao();
    // A tela é redesenhada pela conversa gravada: o que fica é o que volta ao recarregar.
    if (r.aviso) { usarModelo(r.escolha?.modelo, r.escolha?.esforco); erroDoChat(r.aviso); }
    atuais.push(...troca);
    if (atuais.length > MAX_MSGS) atuais = atuais.slice(-MAX_MSGS);
    emCurso.delete(id); persistir();
    const entrada = hist.itens.find(h => h.id === id);
    await fecharNoLugar(id, pendente, () => { if (entrada) mostrar(entrada); });
    rolar(true); agendarSkills(); pintarPropostas();
    return;
  }
  fecharCriacao();
  // A resposta entra no bloco ao vivo, no mesmo lugar: o texto que estava sendo escrito vira o gravado sem sair da tela.
  const pronta = montarFala('assistant', r.mensagem, false, null, [], custo.custo != null ? { valor: custo.custo, modelo: custo.modelo } : null);
  pronta.dataset.hora = String(Date.now());
  anexarPassos(pronta, { ...extra, ...custo, texto: r.mensagem });
  const fala = pendente.isConnected ? noLugarDaFala(pendente, pronta) : (pendente.remove(), $('conversa').insertBefore(pronta, $('esteira-ponta')));
  separarDepois(); travarPerguntas(); rolar();
  if (aoMeio) escritas.nova(desenhar('assistant', aoMeio.texto));
  // Teto do Claude batido (ou banco fora): o servidor respondeu com o padrão; o seletor acompanha e avisa.
  if (r.aviso) { usarModelo(r.escolha?.modelo, r.escolha?.esforco); erroDoChat(r.aviso); }
  atuais.push(...troca);
  if (atuais.length > MAX_MSGS) atuais = atuais.slice(-MAX_MSGS);
  emCurso.delete(id); persistir(); pintarContexto();
  anexarAprovacoes(fala, extra.aprovacoes); rolar(); agendarSkills(); pintarPropostas();
}
// ---- propostas do agente de Prospecção (texto e nicho), decididas aqui no chat; o sino só avisa ----
// As da conversa aberta vão depois da última resposta; as de outra conversa, de rotina ou sem rodada, num bloco no topo. Relidas ao
// abrir, ao trocar de conversa e depois de cada resposta. Só o dono abre o chat do agente; a rota também só responde a ele.
let propostasPedido = 0;
const propostasEmAjuste = new Set();
async function pintarPropostas({ trocou = false } = {}) {
  const raiz = $('conversa');
  if (trocou) raiz.querySelectorAll('.cv-prop, .cv-props-topo').forEach(n => n.remove());
  if (agenteFixo?.tipo !== 'prospeccao' || agenteApagado) return;
  const pedido = ++propostasPedido, id = conversa;
  let pendencias;
  try {
    const r = await fetch('/api/prospeccao/pendencias', { cache: 'no-store' });
    if (!r.ok) return;
    pendencias = (await r.json()).pendencias ?? [];
  } catch { return; }
  if (pedido !== propostasPedido || id !== conversa) return;
  const { daConversa, outras } = separarPropostas(pendencias, { agente: agenteId, conversa: id });
  raiz.querySelectorAll('.cv-prop:not(.decidida), .cv-props-topo').forEach(n => n.remove());
  const abertos = new Set(pendencias.map(p => p.id));
  for (const x of propostasEmAjuste) if (!abertos.has(x)) propostasEmAjuste.delete(x);
  const cartao = p => cartaoDaProposta(p, {
    emAjuste: propostasEmAjuste.has(p.id),
    decidir: async decisao => { const r = await pedir('/api/prospeccao/pendencias/decidir', { id: p.id, decisao }); propostasEmAjuste.delete(p.id); return r; },
    ajustar: q => {
      propostasEmAjuste.add(q.id);
      const campo = $('pedido');
      if (!campo.value.trim()) campo.value = textoDoAjuste(q);
      ajustar(); controles(); campo.focus(); campo.setSelectionRange(campo.value.length, campo.value.length);
    },
    aoReabrir: q => propostasEmAjuste.delete(q.id),
  });
  if (outras.length) {
    const bloco = elemento('section', undefined, 'cv-props-topo'); bloco.setAttribute('aria-label', tx('Propostas esperando você'));
    bloco.append(elemento('h2', outras.length === 1 ? tx('Uma proposta espera você') : tx`${outras.length} propostas esperam você`, 'cv-props-titulo'), ...outras.map(cartao));
    $('criar').after(bloco);
  }
  const pendente = emCurso.get(id)?.pendente;
  for (const p of daConversa) { const c = cartao(p); if (pendente?.isConnected && pendente.parentNode === raiz) raiz.insertBefore(c, pendente); else raiz.append(c); }
  if (daConversa.length) rolar();
}

// ---- fila ----
// Os anexos do campo, como o item da fila os guarda: só a referência do que já subiu ao servidor, nunca o conteúdo.
const refsDosPendentes = () => pend.filter(a => a.estado === 'ok' && a.salvo).map(a => ({ salvo: a.salvo, formato: a.formato, bytes: a.bytes }));
// A referência guardada vira o anexo que vai na mensagem ({ nome: o salvo no servidor, formato, bytes }).
const anexosParaEnviar = (refs) => (refs ?? []).map(a => ({ nome: a.salvo, formato: a.formato, bytes: a.bytes }));
// Para mostrar no item: o nome sem o prefixo do servidor.
const anexosParaMostrar = (refs) => (refs ?? []).map(a => ({ nome: nomeAmigavel(a.salvo), formato: a.formato }));
// Editar: os anexos do item voltam ao campo, já enviados (sem subir de novo).
function devolverAnexosAoCampo(refs) {
  const cabem = Math.max(0, MAX_ANEXOS - pend.length), lista = refs ?? [];
  for (const a of lista.slice(0, cabem)) pend.push({ id: crypto.randomUUID(), nome: nomeAmigavel(a.salvo), salvo: a.salvo, bytes: a.bytes, formato: a.formato, estado: 'ok', pct: 100, previa: '' });
  pintarAnexos();
  if (lista.length > cabem) erroDoChat(tx`Máximo de ${MAX_ANEXOS} arquivos por mensagem.`);
}
// Rodar agora ou mensagem nova depois do Parar: a fila volta a andar, também quando o turno parado ainda está fechando.
function soltarFila(id) {
  const t = emCurso.get(id); if (t) t.segurarFila = false;
  if (filas.motivoDaParada(id) === 'parar') filas.retomar(id);
}
function porNaFila(id, item, edicao = null) {
  soltarFila(id);
  filas.por(id, item, { antesDe: edicao?.antesDe ?? [] });
  somDeEnvio();
  if (edicao) edicaoDaFila = null;
  // Os anexos foram com o item: o campo fica vazio (os arquivos continuam no servidor).
  $('pedido').value = ''; escolher(null); tarefas.soltar(); fecharSlash(); if (item.anexos?.length) limparAnexos();
  pintarFila(); controles(); rolar(true); // a bolha nova aparece no fim da conversa
}
function devolverAFila(id, item, motivo) {
  filas.devolver(id, item);
  if (motivo && conversa !== id) falhas.set(id, { texto: '', skill: null, guardados: [], motivo: tx`${motivo} A fila desta conversa parou.` });
  pintarFila();
}
// "Agora": o que está no campo vai para a frente da fila e o turno em curso é parado (o mesmo Parar dos dois agentes).
// Quando a resposta parada chega, `concluir` chama `seguirFila` e o primeiro item sai. Campo e fila vazios: só para.
function agoraJa() {
  if (cardAtual) {
    const texto = $('pedido').value.trim();
    // Sem nada escrito: a mensagem na fila passa na frente; sem fila, é o Parar (como no chat de todo agente).
    if (texto) { if (!$('enviar').disabled) enviarAoCard(texto, true); }
    else if ((esperandoLeitura.get(conversa) ?? []).some(x => !x.parou)) passarNaFrente(conversa);
    else $('cancelar').click();
    return;
  }
  if (!ocupada() || emCurso.get(conversa)?.cancelado) return;
  const texto = $('pedido').value.trim();
  if (texto || pend.length) falaComPerguntas = null;
  // Claude Code: o que está escrito corta o passo e abre o turno seguinte; sem nada escrito, as que esperam passam na frente.
  // Gateway (OpenClaw): ele não corta um passo, então o Esc para o turno (chat.abort) e o que espera roda já: as do meio que ele não
  // leu voltam para a frente da fila (fecharNoMeio) e o texto escrito vai junto, abaixo. Sem nenhuma das duas, é o Parar de sempre.
  if (ouveNoMeio(conversa) && !skillEscolhida && !tarefas.ligada()) {
    if (cortaNoMeio(conversa) && (texto || pend.length) && !$('enviar').disabled) return enviarCampoNoMeio(true);
    if (!texto && !pend.length && esperandoNoMeio(conversa).some(x => !x.parou)) return cortaNoMeio(conversa) ? naFrenteNoMeio(conversa) : pararTurno({ seguir: true });
  }
  if ((texto || pend.length) && !$('enviar').disabled) {
    const anexos = refsDosPendentes();
    edicaoDaFila = null; // o Rodar agora manda o campo para a frente: o lugar antigo do item editado não vale mais
    somDeEnvio(); filas.adiantar(conversa, { texto, skill: skillEscolhida, anexos, tarefa: tarefas.ligada()?.numero }); $('pedido').value = ''; escolher(null); tarefas.soltar(); fecharSlash(); if (anexos.length) limparAnexos(); pintarFila();
    return pararTurno({ seguir: true });
  }
  pararTurno();
}
// Manda a próxima da fila quando a conversa está aberta e livre.
function seguirFila(id) {
  if (conversa !== id || emCurso.has(id) || !agente?.disponivel || somenteLeitura || voz?.ocupada?.()) return;
  const item = filas.proxima(id);
  if (!item) return;
  pintarFila();
  enviar(null, item);
}
// "Rodar agora" de um item da fila: ele vai para a frente e o turno em curso para guardando o trabalho; quando a
// resposta parada chega, `concluir` chama `seguirFila` e ele sai. Sem turno em curso (fila parada), sai já.
function rodarAgora(idItem) {
  const item = filas.tirar(conversa, idItem); if (!item) { filaAberta = null; pintarFila(); return; }
  filas.adiantar(conversa, item); filaAberta = null;
  soltarFila(conversa);
  if (filas.parada(conversa)) { filas.retomar(conversa); $('chat-erro').hidden = true; }
  pintarFila(); controles();
  if (ocupada()) { if (!emCurso.get(conversa)?.cancelado) pararTurno({ seguir: true }); } else seguirFila(conversa);
}
// A fila aparece na conversa, como no Claude: cada item é uma bolha tracejada depois do turno em curso. Clique
// (ou Esc, no primeiro) abre nela Rodar agora, Editar e Tirar. `filaAberta` é o id do item aberto (null: nenhum). As ações acham
// o item pelo id, nunca pela posição: outra aba pode ter mandado, tirado ou editado um item desde o desenho; o que já não existe
// não faz nada. O desenho do item é o mesmo da mensagem que espera na conversa de card (fila-lista.mjs).
let filaAberta = null;
// Item da fila que foi para o campo pelo Editar: { conversa, antesDe } (os ids dos que vinham depois dele). O próximo envio do
// campo nesta conversa o devolve a esse lugar, não ao fim. Vale uma vez: qualquer envio do campo o consome.
let edicaoDaFila = null;
function editarDaFila(idItem) {
  const fila = filas.itens(conversa), pos = fila.findIndex(item => item.id === idItem);
  const tirado = filas.tirar(conversa, idItem); if (!tirado) { filaAberta = null; pintarFila(); return; }
  edicaoDaFila = { conversa, antesDe: fila.slice(pos + 1).map(item => item.id) };
  const campo = $('pedido');
  if (tirado.texto) campo.value = campo.value.trim() ? `${campo.value.trimEnd()}\n${tirado.texto}` : tirado.texto;
  if (tirado.skill && !skillEscolhida) escolher(tirado.skill);
  if (tirado.tarefa && tarefas.ligado()) tarefas.ligar(tirado.tarefa);
  devolverAnexosAoCampo(tirado.anexos);
  filaAberta = null; pintarFila(); controles(); campo.focus();
}
function pintarFila() {
  const lista = $('fila-envio'), fila = filas.itens(conversa);
  if (filaAberta !== null && !fila.some(item => item.id === filaAberta)) filaAberta = null;
  const botao = (texto, classe, acao) => { const b = elemento('button', texto, classe); b.type = 'button'; b.addEventListener('click', e => { e.stopPropagation(); acao(); }); return b; };
  const parada = filas.motivoDaParada(conversa);
  const itens = fila.map((item, i) => {
    const li = elemento('li', undefined, 'cv-fila-item');
    li.dataset.id = item.id;
    const citada = lerCitada(item.texto);
    itemDaFila(li, {
      texto: (item.skill ? `/${item.skill} ` : '') + (citada?.resposta ?? item.texto), citada: citada?.pergunta,
      anexos: anexosParaMostrar(item.anexos),
      // A dica do Esc (ou do toque) só no primeiro: é ele que o Rodar agora manda.
      dica: i === 0 && (ocupada() || parada) ? DICA_NA_FILA_CARD : tx('Na fila'),
      aberto: item.id === filaAberta,
      aoAlternar: () => { filaAberta = filaAberta === item.id ? null : item.id; pintarFila(); },
      acoes: {
        agora: () => rodarAgora(item.id),
        editar: () => editarDaFila(item.id),
        tirar: () => { filas.tirar(conversa, item.id); filaAberta = null; pintarFila(); controles(); },
      },
    });
    return li;
  });
  if (fila.length && parada) {
    const li = elemento('li', undefined, 'cv-fila-item cv-fila-parada aberto');
    const bolha = elemento('div', undefined, 'cv-fila-bolha'); bolha.append(elemento('span', parada === 'parar' ? tx('Você parou. A fila espera.') : tx('A fila parou depois de um erro.'), 'cv-fila-texto'));
    const acoes = elemento('div', undefined, 'cv-fila-acoes');
    acoes.append(botao(tx('Retomar'), 'cv-fila-editar', () => { const id = conversa; filas.retomar(id); $('chat-erro').hidden = true; pintarFila(); seguirFila(id); }));
    li.append(bolha, acoes);
    itens.unshift(li);
  }
  lista.replaceChildren(...itens);
  lista.hidden = !fila.length;
  if (lista.nextElementSibling) $('conversa').append(lista);
  travarPerguntas(); // a resposta que espera na fila responde; tirada dela, a pergunta abre de novo
}
// Esc com fila: abre (ou fecha) o primeiro item e leva o foco ao "Rodar agora".
function mostrarFila(abrir) {
  filaAberta = abrir ? (filas.itens(conversa)[0]?.id ?? null) : null; pintarFila();
  if (abrir) $('fila-envio').querySelector('.cv-fila-item.aberto .cv-fila-agora')?.focus();
}
// A ponta do card (pergunta, avisos, ações) e a fila ficam sempre depois da última mensagem. O que entra depois da ponta vai
// para antes dela e a fila volta para o fim.
new MutationObserver((mudancas) => {
  const raiz = $('conversa'), ponta = $('esteira-ponta'), lista = $('fila-envio');
  for (const m of mudancas) for (const n of m.addedNodes) {
    if (n === ponta || n === lista || n.parentNode !== raiz) continue;
    if (ponta.compareDocumentPosition(n) & Node.DOCUMENT_POSITION_FOLLOWING) raiz.insertBefore(n, ponta);
  }
  if (lista.nextElementSibling) raiz.append(lista);
  travarPerguntas(); // a fala que saiu da conversa leva a resposta que dava
}).observe($('conversa'), { childList: true });
// A resposta pode ter se perdido no caminho (celular com a tela apagada) depois que o servidor já
// gravou a troca no histórico. Se o banco tem mais do que a tela, a tela adota a versão de lá; sem isso,
// o próximo salvar regravaria a conversa sem a troca.
async function recuperar(id, tinha, texto) {
  const { itens } = await lerHist();
  const salva = itens.find(e => e.id === id);
  if (!salva || salva.mensagens.length <= tinha || emCurso.has(id)) return;
  // Troca só esta: as outras da lista podem ter pergunta em andamento que o banco ainda não tem.
  hist.itens = hist.itens.some(e => e.id === id) ? hist.itens.map(e => e.id === id ? salva : e) : [salva, ...hist.itens];
  falhas.delete(id);
  if (conversa !== id) { prontas.add(id); renderHist(); return; }
  mostrar(salva); renderHist(); rolar(true);
  $('chat-erro').hidden = true;
  if ($('pedido').value.trim() === texto) { $('pedido').value = ''; ajustar(); pend = []; pintarAnexos(); }
}
function erroDoChat(texto) { $('chat-erro').textContent = texto; $('chat-erro').hidden = false; }
function emBase64(blob) {
  return new Promise((ok, falha) => {
    const leitor = new FileReader();
    leitor.onload = () => ok(String(leitor.result).split(',')[1] ?? '');
    leitor.onerror = () => falha(new Error(tx('Não foi possível ler o arquivo.')));
    leitor.readAsDataURL(blob);
  });
}
async function transcreverGravacao(pedacos, tipo) {
  transcrevendo = true; controles();
  try {
    const r = await pedir('/api/agente/audio', { audio: await emBase64(new Blob(pedacos, { type: tipo })), tipo });
    // O texto vai para o campo, não para o agente: a pessoa confere e envia.
    const campo = $('pedido');
    campo.value = (campo.value.trim() ? campo.value.trimEnd() + ' ' : '') + r.texto; ajustar();
  } catch (e) { erroDoChat(e.message); }
  finally { transcrevendo = false; controles(); $('pedido').focus(); }
}
async function gravar() {
  if (gravador) { gravador.stop(); return; }
  if (ocupada() || transcrevendo) return;
  $('chat-erro').hidden = true;
  let fluxo;
  try { fluxo = await navigator.mediaDevices.getUserMedia({ audio: true }); }
  catch { erroDoChat(tx('Não foi possível usar o microfone. Libere o acesso no navegador ou escreva a mensagem.')); return; }
  const pedacos = [];
  try { gravador = new MediaRecorder(fluxo, { audioBitsPerSecond: 24000 }); }
  catch { fluxo.getTracks().forEach(t => t.stop()); erroDoChat(tx('Este navegador não grava áudio. Escreva a mensagem.')); return; }
  const atual = gravador, inicio = Date.now();
  atual.addEventListener('dataavailable', e => { if (e.data.size) pedacos.push(e.data); });
  atual.addEventListener('stop', () => {
    clearInterval(relogio); gravador = null;
    fluxo.getTracks().forEach(t => t.stop());
    controles();
    if (pedacos.length) transcreverGravacao(pedacos, atual.mimeType || 'audio/webm');
  });
  const marcar = () => {
    const s = Math.floor((Date.now() - inicio) / 1000);
    $('gravar').querySelector('.cv-mic-t').textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    if (s >= MAX_GRAVACAO_S && atual.state === 'recording') atual.stop();
  };
  atual.start(); controles(); marcar(); relogio = setInterval(marcar, 500);
}
// Turnos que seguem no servidor sem pedido aberto nesta página (ela foi recarregada, ou a rede caiu no meio).
// A pergunta volta para o fim da conversa e a bolha mostra os passos ao vivo até o servidor largar o turno.
// `lido`: a leitura que a abertura já pôs no ar.
async function adotarAndamento(lido = null) {
  let andamento;
  try { ({ andamento } = await (lido ?? pedir('/api/agente/andamento'))); } catch { return; }
  for (const t of andamento) {
    const id = t.conversa;
    if (typeof id !== 'string' || typeof t.texto !== 'string' || emCurso.has(id) || (t.agente ?? null) !== agenteId) continue;
    // Etapa da esteira rodando: só os passos ao vivo. O texto de `andamento` é o prompt da etapa, não uma fala da pessoa.
    if (t.card !== undefined) { adotarEtapa(t); continue; }
    // O servidor já manda só o texto do dono; a marca sai aqui também, para nada da instrução do painel virar fala dele.
    // Com a hora em que ela foi feita: sem hora, a pergunta ia para cima de tudo o que a conversa já tinha (os cartões das tarefas).
    const comecou = new Date(t.desde ?? NaN).getTime();
    const pergunta = { role: 'user', texto: semFormatoDoPainel(t.texto), skill: typeof t.skill === 'string' ? t.skill : undefined, anexos: anexosValidos((t.anexos ?? []).map(nome => ({ nome }))), ...(comecou > 0 && { quando: comecou }) };
    let entrada = hist.itens.find(e => e.id === id);
    // Modelo, esforço, conta e projeto do turno que está rodando: sem eles a conversa reabria no padrão (primeiro turno,
    // ainda fora do banco) ou na escolha antiga (o banco só grava a nova quando o turno acaba).
    const escolhas = escolhasDoAndamento(t);
    if (!entrada) { entrada = { id, titulo: tituloDe([pergunta]), quando: new Date().toISOString(), mensagens: [], ...escolhas }; hist.itens = [entrada, ...hist.itens]; }
    else Object.assign(entrada, escolhas);
    if (entrada.mensagens.at(-1)?.role !== 'user') entrada.mensagens = [...entrada.mensagens, pergunta];
    // As mensagens do meio deste turno: entram tracejadas e a leitura de cada uma (o passo `lida`, relido desde o começo do turno)
    // as põe onde ele as leu. São de outra página (ou desta antes do F5): as que ele não ler ficam com o servidor, não voltam à fila.
    if (Array.isArray(t.meio) && !itensNoMeio(id).length) noMeio.set(id, t.meio.filter(m => typeof m?.id === 'string' && typeof m.texto === 'string').map(m => ({ id: m.id, texto: m.texto, anexos: anexosValidos((m.anexos ?? []).map(nome => ({ nome }))) ?? [], quando: Number.isFinite(m.quando) ? m.quando : Date.now(), lida: false, adotada: true })));
    const pendente = digitando(false);
    emCurso.set(id, { abortar: null, pendente, passos: acompanhar(pendente, id, { retomar: true }), remoto: true, claudeCode: t.claudeCode === true, ouve: t.ouve === true });
    if (conversa === id) for (const x of itensNoMeio(id)) desenharNoMeio(id, x);
  }
  vigiarRemotos();
}
let relogioRemoto = null;
function vigiarRemotos() {
  if (relogioRemoto || ![...emCurso.values()].some(t => t.remoto)) return;
  relogioRemoto = setInterval(async () => {
    const remotos = [...emCurso].filter(([, t]) => t.remoto);
    if (!remotos.length) { clearInterval(relogioRemoto); relogioRemoto = null; return; }
    let vivos, motivos;
    try {
      const r = await pedir('/api/agente/andamento');
      vivos = new Set(r.andamento.map(a => a.conversa));
      motivos = new Map((r.falhas ?? []).map(f => [f.conversa, f.motivo]));
    } catch { return; }
    for (const [id, t] of remotos) if (!vivos.has(id.toLowerCase())) { if (t.card !== undefined) terminarEtapa(id, t); else terminarRemoto(id, t, motivos.get(id.toLowerCase())); }
  }, 2000);
}
// O servidor largou o turno: com resposta, ela já está no banco (conversas.registrar); sem, foi cancelado ou falhou
// (`falha`: o motivo que o servidor guardou, ver site/servidor/falhas.mjs).
async function terminarRemoto(id, t, falha) {
  if (emCurso.get(id) !== t) return;
  emCurso.delete(id);
  const e = await t.passos.parar({ esperarFim: true });
  // Com a resposta, a conversa gravada já traz as do meio que ele leu (vista ao vivo pelo passo `lida`); as outras voltam à fila.
  const restoDoMeio = itensNoMeio(id);
  const local = hist.itens.find(x => x.id === id), pergunta = local?.mensagens.at(-1)?.role === 'user' ? local.mensagens.at(-1) : null;
  let salva = null;
  try { await gravando; salva = (await lerHist()).itens.find(x => x.id === id) ?? null; } catch { /* sem banco: trata como sem resposta */ }
  // As que o servidor gravou como pendentes depois da resposta (`naoLida`) e esta página tem: voltam à fila, não ficam na conversa.
  const pendentes = new Set();
  while (salva?.mensagens.at(-1)?.naoLida) {
    const m = salva.mensagens.at(-1), x = restoDoMeio.findLast(y => !pendentes.has(y.id) && y.texto === m.texto);
    if (!x) break;
    pendentes.add(x.id); salva = { ...salva, mensagens: salva.mensagens.slice(0, -1) };
  }
  const respondeu = salva && salva.mensagens.at(-1)?.role === 'assistant' && salva.mensagens.length > (local?.mensagens.length ?? 1) - 1;
  if (restoDoMeio.length) { noMeio.set(id, restoDoMeio); fecharNoMeio(id, { falhou: !respondeu, ...(pendentes.size && { lidas: new Set(restoDoMeio.filter(x => x.lida && !pendentes.has(x.id)).map(x => x.id)) }) }); if (respondeu && pendentes.size) t.segurarFila = false; }
  if (respondeu) {
    // Os passos vistos ao vivo vão junto da fala, como no envio normal.
    const extra = passosValidos({ passos: e.passos.map(paraGravar), t0: e.t0, trace: traceParaGravar(e), pensamento: e.pensamento, aprovacoes: e.aprovacoes, prints: e.prints, duracao: Date.now() - ((e.cortes?.length && t.passos.inicioDaParte?.()) || Number(t.pendente.dataset.desde)) });
    // A resposta do turno curto à mensagem do meio (respostaAoMeio) fica no fim, sem os passos: eles são da resposta final.
    const nSobra = salva.mensagens.length - 1 - salva.mensagens.findLastIndex(m => !m.respostaAoMeio);
    const gravadas = salva.mensagens.slice(0, salva.mensagens.length - nSobra), sobra = salva.mensagens.slice(gravadas.length);
    let mensagens = [...gravadas.slice(0, -1), { ...gravadas.at(-1), ...extra }];
    const fim = mensagens.at(-1), junto = comOQueDisse(t.passos.texto?.(), fim.texto);
    if (junto !== fim.texto) mensagens[mensagens.length - 1] = { ...fim, texto: junto, parado: true }; // parado: o que ele já tinha escrito fica
    // Turno cortado por mensagens do meio: o servidor já gravou as partes na ordem; cada fala delas ganha os passos do bloco dela.
    const k0 = (local?.mensagens.length ?? 1) - 1, cauda = gravadas.slice(k0 + 1);
    if (e.cortes?.length && cauda.filter(m => m.role === 'assistant').length > 1) {
      const minhas = trocaCortada(e, { ...gravadas.at(-1), ...extra }, []).filter(m => m.role === 'assistant');
      const delas = cauda.filter(m => m.role === 'assistant');
      if (minhas.length === delas.length) { let k = 0; mensagens = [...gravadas.slice(0, k0 + 1), ...cauda.map(m => (m.role === 'assistant' ? { ...m, ...minhas[k++], texto: m.texto } : m))]; }
    }
    mensagens.push(...sobra);
    const entrada = { ...salva, mensagens };
    hist.itens = hist.itens.some(x => x.id === id) ? hist.itens.map(x => x.id === id ? entrada : x) : [entrada, ...hist.itens];
    if (Object.keys(extra).length) enfileirar('/api/conversas/salvar', { id, titulo: entrada.titulo, projeto: entrada.projeto ?? null, modelo: entrada.modelo ?? null, esforco: entrada.esforco ?? null, contaClaude: entrada.contaClaude ?? null, ...daConversa(), mensagens, ...levarTiradas(id) });
    // A resposta entra no bloco ao vivo, no mesmo lugar (turnoFechando): o texto que estava sendo escrito não some.
    if (conversa === id) await fecharNoLugar(id, t.pendente, () => { mostrar(entrada); inicio(); rolar(true); }); else { t.pendente.remove(); prontas.add(id); }
    const pedindo = extra.aprovacoes?.findLast(a => a.estado === 'pendente');
    if (pedindo) chamarAtencao(pedindo, id); else if (!t.cancelado && !mensagens.at(-1).parado) somDeResposta(id, mensagens.at(-1).texto);
  } else {
    t.pendente.remove();
    // Sem resposta: a pergunta fica na conversa, marcada, com o motivo e "Tentar de novo" (como no envio desta página).
    const motivo = t.cancelado ? tx('Pedido cancelado.') : motivoDaFalha({ message: falha || '' });
    const alvo = conversa === id ? (atuais.at(-1)?.role === 'user' ? atuais.at(-1) : null) : pergunta;
    if (alvo) marcarSemResposta(id, alvo, motivo);
    if (conversa === id) inicio(); else if (pergunta) falhas.set(id, { texto: '', skill: null, guardados: [], motivo: '' });
  }
  segurarSeParou(id, t);
  renderHist(); controles(); if (conversa === id) pintarFila();
  setTimeout(() => seguirFila(id), 0);
}
function nova() {
  persistir(); escritas.terminarTudo();
  conversa = crypto.randomUUID(); marcarVendo(); contaFixa = null; projetoAtual = null; if (telaAtual) { telaAtual = null; pintarTela(); } somenteLeitura = false; canalAtual = null; aprovZap = []; aprovVivo = []; pintarCanal(); pintarProjeto(); usarModelo(null, null, { nova: true }); navegadoresDisp = []; navegadorAtual = 'nenhum'; atualizarEscrita();
  atuais = []; fecharTroca(); pintarContexto(); pintarFila();
  $('conversa').querySelectorAll('.cv-msg, .cv-aprov, .cv-skill, .cv-aviso-motor, .cv-quando, .cv-continuar').forEach(n => n.remove()); limparAnexos();
  fecharCriacao(); inicio(); $('chat-erro').hidden = true; $('pedido').value = ''; grudado = true; $('rolar-fim').hidden = true; fecharBarra();
  hist.ativa = conversa; gravarHist(); renderHist();
  trocouConversa();
  controles(); focarSemTeclado();
}
// No celular, focar a caixa abre o teclado e cobre a conversa: lá ela só ganha foco quando a pessoa toca.
// Quem está renomeando uma conversa na barra segue no campo: a resposta que chega não leva o foco embora. Nem o de quem está num
// cartão de pergunta: escolhendo, escrevendo nele ou, só no teclado, a caminho da próxima pergunta aberta.
function noCartaoDePergunta() { const a = document.activeElement, card = a?.closest('.cv-perg'); return Boolean(card) && (a !== card || (a.matches(':focus-visible') && faltaPergunta())); }
function focarSemTeclado() { if (!matchMedia('(pointer:coarse)').matches && !document.activeElement?.classList.contains('hist-renomear-campo') && !noCartaoDePergunta()) $('pedido').focus(); }
// O pedido de uma rotina (ops/rotinas/no-chat.mjs): o nome e o título dela, só texto.
const rotinaValida = (r) => (r && typeof r === 'object' && typeof r.nome === 'string' && typeof r.titulo === 'string'
  ? { id: typeof r.id === 'string' ? r.id.slice(0, 80) : '', nome: r.nome.slice(0, 80), titulo: r.titulo.slice(0, 80) } : null);
// Desenha uma conversa do histórico na tela, trocando a que estava.
const mensagensDe = (entrada) => entrada.mensagens
  .filter(m => m && (m.role === 'user' || m.role === 'assistant') && typeof m.texto === 'string')
  .map(m => ({ role: m.role, texto: m.texto, skill: typeof m.skill === 'string' ? m.skill : undefined, anexos: anexosValidos(m.anexos), ...passosValidos(m), ...custoValido(m), ...usoValido(m), ...(Number.isFinite(m.quando) && { quando: m.quando }), ...(m.role === 'user' && Number.isSafeInteger(m.tarefa) && { tarefa: m.tarefa }), ...(m.role === 'assistant' && m.resumo === true && { resumo: true }), ...(m.voz === true && { voz: true }), ...(m.role === 'assistant' && m.andamento === true && { andamento: true }), ...(m.role === 'assistant' && m.interrompido === true && { interrompido: true, continuar: typeof m.continuar === 'string' && m.continuar.trim() ? m.continuar.slice(0, 8000) : 'Continue de onde parou.' }), ...(m.role === 'assistant' && typeof m.sessao === 'string' && { sessao: m.sessao, ...(Number.isSafeInteger(m.trecho) && m.trecho > 0 && { trecho: m.trecho }) }), ...(m.role === 'user' && rotinaValida(m.rotina) && { rotina: rotinaValida(m.rotina) }), ...(m.role === 'user' && typeof m.meio === 'string' && /^[\w-]{1,64}$/.test(m.meio) && { meio: m.meio }), ...(m.role === 'user' && m.naoLida === true && { naoLida: true, ...(typeof m.motivo === 'string' && m.motivo.trim() && { motivo: m.motivo.trim().slice(0, 300) }), ...(m.encerrada === true && { encerrada: true }) }) }));
function desenharSalva(m, antes = $('esteira-ponta')) {
  const d = montarSalva(m);
  $('conversa').insertBefore(d, antes);
  travarPerguntas();
  if (!trocandoEco) rolar(m.role === 'user');
  if (m.role === 'assistant') anexarAprovacoes(d, m.aprovacoes);
  return d;
}
// A fala gravada pronta, fora da tela: entra direto no lugar dela (entrar e depois mudar de lugar é sair da tela e voltar).
function montarSalva(m) {
  const d = montarFala(m.role, m.texto, false, m.skill, m.anexos, m.custo != null ? { valor: m.custo, modelo: m.modelo } : null);
  separarDepois();
  d.dataset.quando = Number.isFinite(m.quando) ? m.quando : 0; d.dataset.hora = d.dataset.quando;
  d._salva = true; d._sig = JSON.stringify(m);
  if (m.resumo) marcarResumo(d);
  if (m.rotina) marcarRotina(d, m.rotina);
  if (m.tarefa) tarefas.marcarFala(d, m.tarefa);
  if (m.naoLida) { d._m = m; d.classList.add('nao-lida'); }
  if (m.meio) d.dataset.meio = m.meio; // a mensagem que o card leu no meio da etapa: a parte de antes vai acima dela (completarTraces)
  if (m.role === 'assistant') { d._m = m; marcarSoBloco(d, m); if (m.andamento) d.classList.add('andamento'); if (m.interrompido) d.classList.add('interrompido'); anexarPassos(d, m); pintarDitos(d); }
  return d;
}
// O bloco ao vivo do turno que acabou de terminar, à espera da fala gravada dele: ela entra nele, no mesmo lugar, e a tela
// nunca fica um quadro sem o texto que estava ao vivo nem com ele duas vezes. Por conversa: { el, resposta, virou }.
const turnoFechando = new Map();
async function fecharNoLugar(id, pendente, fazer) {
  turnoFechando.set(id, { el: pendente, resposta: null, virou: false });
  try { await fazer(); } finally {
    const f = turnoFechando.get(id); turnoFechando.delete(id);
    if (!f?.virou) pendente.remove();
  }
}
// A fala que já está na tela recebe a gravada no mesmo elemento. A que entrou ao vivo (a do dono no envio, a resposta no fim do
// turno) só ganha o que a gravada sabe a mais; a gravada que mudou é redesenhada dentro dele.
function atualizarSalva(el, m) {
  const sig = JSON.stringify(m);
  if (el._vivo) { el._vivo = false; const f = turnoFechando.get(conversa); if (f) f.virou = true; noLugarDaFala(el, montarSalva(m)); if (m.role === 'assistant') anexarAprovacoes(el, m.aprovacoes); return; }
  if (el._sig === sig) return;
  if (el._sig === undefined) {
    el._salva = true; el._sig = sig;
    if (Number.isFinite(m.quando)) el.dataset.quando = String(m.quando);
    if (m.meio) el.dataset.meio = m.meio;
    if (m.naoLida) { el._m = m; el.classList.add('nao-lida'); }
    if (m.role === 'assistant') {
      el._m = m; marcarSoBloco(el, m); if (m.andamento) el.classList.add('andamento'); if (m.interrompido) el.classList.add('interrompido');
      if (!el.querySelector('.cv-cartao') && m.passos?.length) anexarPassos(el, m);
    }
    return;
  }
  // O bloco de trabalho lido do turno gravado (completarTraces) não vem na fala: ele fica.
  const turno = el._turno, bloco = turno ? el.querySelector(':scope > .cv-cartao') : null, novo = montarSalva(m);
  if (bloco && !novo.querySelector(':scope > .cv-cartao')) { noLugarDaFala(el, novo, bloco); el._turno = turno; } else noLugarDaFala(el, novo);
  if (m.role === 'assistant') anexarAprovacoes(el, m.aprovacoes);
}
// `el` passa a ser a fala `novo` sem sair da tela (a fala ao vivo vira a gravada; a gravada que mudou se redesenha).
function noLugarDaFala(el, novo, bloco = null) {
  // Parado (o servidor grava só o aviso): o que ele já tinha escrito fica na fala, acima do aviso.
  const m = novo._m, junto = m && (!el.classList.contains('digitando') || el.querySelector('.cv-parcial')?.hasChildNodes()) ? comOQueDisse(el._escrita?.texto, m.texto) : m?.texto;
  if (junto !== m?.texto) { novo = montarSalva({ ...m, texto: junto, parado: true }); novo._m = m; novo._base = baseDaFala(m.role, m.texto); novo._sig = JSON.stringify(m); }
  // O cartão de pergunta que já estava na fala é o mesmo: o que a pessoa marcou ou escreveu nele, e o foco, ficam.
  const foco = document.activeElement, jaTem = [...el.querySelectorAll('.cv-perg')], comFoco = jaTem.some(c => c.contains(foco));
  for (const c of novo.querySelectorAll('.cv-perg')) { const k = jaTem.findIndex(x => x._chave === c._chave); if (k >= 0) c.replaceWith(...jaTem.splice(k, 1)); }
  const voltarSelecao = escritas.trocar(el, novo);
  clearInterval(el._relogio); el._relogio = null;
  // O bloco de passos que a pessoa abriu (ou fechou) ao vivo fica como ela deixou.
  const antes = el.querySelector(':scope > .cv-cartao .cv-cartao-passos'), depois = novo.querySelector(':scope > .cv-cartao .cv-cartao-passos');
  if (antes && depois) depois.open = antes.open;
  el.className = novo.className; el.classList.add('sem-entrada'); // a mesma fala, no mesmo lugar: não entra de novo
  for (const k of Object.keys(el.dataset)) delete el.dataset[k];
  Object.assign(el.dataset, novo.dataset);
  if (bloco) { // `bloco` segue na tela: o resto entra em volta dele, que fica logo acima do balão
    for (const n of [...el.childNodes]) if (n !== bloco) n.remove();
    const filhos = [...novo.childNodes], k = filhos.findIndex(n => n.matches?.('.cv-corpo'));
    bloco.before(...filhos.slice(0, k)); bloco.after(...filhos.slice(k));
  } else el.replaceChildren(...novo.childNodes);
  voltarSelecao();
  if (comFoco && foco.isConnected) foco.focus({ preventScroll: true });
  for (const k of ['_m', '_base', '_texto', '_sig', '_salva', '_parte', '_ditos']) el[k] = novo[k];
  el._turno = undefined;
  return el;
}
// O que `fazer` põe ou muda acima da vista não empurra quem lê: a primeira fala à vista fica na mesma altura. No fim, segue o fim.
function lendoNoLugar(fazer) {
  const c = $('conversa'), { top: topo, bottom: fundo } = c.getBoundingClientRect();
  const ancora = segueOFim() ? null : [...c.querySelectorAll(':scope > .cv-msg')].find(m => { const r = m.getBoundingClientRect(); return r.bottom > topo + 1 && r.top < fundo; });
  const y = ancora?.getBoundingClientRect().top, r = fazer();
  if (ancora?.isConnected) c.scrollTop += ancora.getBoundingClientRect().top - y;
  return r;
}
// A conversa relida é a mesma da tela: cada fala gravada acha a dela (a mesma chave) e fica; a nova entra no lugar dela, a que
// saiu da conversa gravada sai da tela. O que não é fala gravada (o bloco ao vivo, as do meio que esperam, os blocos das partes do
// card) fica onde está. Devolve as falas, na ordem.
function pintarFalas(msgs) {
  const c = $('conversa'), vivo = emCurso.get(conversa)?.pendente, pensando = pensandoDoCard.get(conversa)?.el;
  const chaves = chavesDasFalas(msgs, m => baseDaFala(m.role, m.texto)), bases = new Set(chaves.map(k => k.slice(0, k.lastIndexOf('#'))));
  const esperam = new Set(itensNoMeio(conversa).map(x => x.el).filter(Boolean)), vezes = new Map();
  const atuaisNaTela = [...c.querySelectorAll(':scope > .cv-msg:not(.digitando)')].filter(el => el._base !== undefined && !esperam.has(el) && (el._salva || bases.has(el._base)));
  for (const el of atuaisNaTela) { const n = vezes.get(el._base) ?? 0; vezes.set(el._base, n + 1); el._lugar = `${el._base}#${n}`; }
  // O bloco ao vivo do turno que fechou vira a última fala do agente que a tela ainda não tem.
  const f = turnoFechando.get(conversa);
  if (f?.el.isConnected && !f.virou && !atuaisNaTela.includes(f.el)) {
    const tem = new Set(atuaisNaTela.map(el => el._lugar));
    const k = chaves.findLast((c, i) => msgs[i].role === 'assistant' && !msgs[i].andamento && !tem.has(c));
    if (k) { f.el._lugar = k; f.el._vivo = true; atuaisNaTela.push(f.el); }
  }
  // A fala do dono que acabou de sair e a leitura ainda não traz: o que veio nela foi dito antes, e entra acima.
  const saindo = [...c.querySelectorAll(':scope > .cv-msg.user')].find(el => el._base !== undefined && !el._salva && !bases.has(el._base));
  const fim = vivo?.isConnected ? vivo : saindo ?? (pensando?.isConnected ? pensando : $('esteira-ponta'));
  const novas = [];
  const pares = msgs.map((m, i) => ({ m, k: chaves[i] }));
  const els = reconciliar(c, pares, { chave: x => x.k, atuais: atuaisNaTela, fim, criar: x => { const d = montarSalva(x.m); if (x.m.role === 'assistant' && emCurso.get(conversa)?.passos?.mostra?.(x.m.texto)) d.classList.add('sem-entrada'); novas.push([d, x.m]); return d; }, atualizar: (el, x) => atualizarSalva(el, x.m) });
  separarDepois(); travarPerguntas();
  for (const [d, m] of novas) if (m.role === 'assistant') anexarAprovacoes(d, m.aprovacoes);
  return els;
}
// O painel reiniciou no meio de uma resposta e não deu para retomar sozinho (site/servidor/retomar-chat.mjs): o aviso é a última
// fala e ganha Continuar, que manda o pedido de continuar (com o que o dono escreveu no meio e ele não leu) como uma mensagem.
// Só a última fala tem o botão: depois de qualquer mensagem nova ele some.
function pintarContinuar() {
  const raiz = $('conversa');
  raiz.querySelectorAll('.cv-continuar').forEach(n => n.remove());
  const falas = [...raiz.querySelectorAll(':scope > .cv-msg:not(.digitando)')], ultima = falas.at(-1);
  if (ultima?._m?.naoLida && !somenteLeitura) return pintarMandar(falas);
  if (!ultima?._m?.interrompido || emCurso.has(conversa) || somenteLeitura) return;
  const pe = elemento('div', undefined, 'cv-continuar'), botao = elemento('button', tx('Continuar'), 'cv-continuar-botao');
  botao.type = 'button';
  botao.addEventListener('click', () => {
    // A bolha diz só o pedido; as do meio que o agente não leu o servidor junta (`continuar: true`).
    const item = { texto: ultima._m.continuar, skill: null, anexos: [], continuar: true };
    pe.remove(); somDeEnvio();
    if (ocupada()) { filas.adiantar(conversa, item); pintarFila(); controles(); } else enviar(null, item);
  });
  pe.append(botao);
  ultima.querySelector('.cv-corpo')?.append(pe);
}
// Mensagens do meio do turno que o agente não chegou a ler, gravadas pelo servidor depois da resposta (`naoLida`): a página que
// esperava a resposta recarregou e não pôde pô-las na fila. Ficam no fim da conversa com Mandar, que as tira da conversa e as
// põe na fila (saem uma por vez, como qualquer item). A página viva nunca as vê: ela as põe na fila e o salvar diz ao banco para tirá-las (tirarDaConversa).
// A pergunta de um turno que falhou também fica assim (`motivo`, marcarSemResposta): "Sem resposta", o motivo e Tentar de novo.
// As duas voltam para a frente da fila, na ordem, e a fila anda (o dono pediu).
function pintarMandar(falas) {
  const doFim = [];
  for (let i = falas.length - 1; i >= 0 && falas[i]._m?.naoLida; i--) doFim.unshift(falas[i]);
  const ultima = doFim.at(-1), motivo = doFim.findLast(d => d._m.motivo)?._m.motivo;
  const pe = elemento('div', undefined, 'cv-continuar cv-mandar');
  const dica = motivo ? `${doFim.length === 1 ? tx('Sem resposta') : tx('Sem resposta para estas')}: ${txMotivo(motivo)}` : doFim.length === 1 ? tx('Esta mensagem não chegou ao agente.') : tx('Estas mensagens não chegaram ao agente.');
  pe.append(elemento('p', dica, `cv-nao-lida-dica${motivo ? ' sem-resposta' : ''}`));
  const encerrada = doFim.some(d => d._m.encerrada);
  const botao = elemento('button', encerrada ? tx('Nova conversa') : motivo ? tx('Tentar de novo') : tx('Mandar'), 'cv-continuar-botao');
  botao.type = 'button';
  botao.addEventListener('click', () => {
    if (encerrada) { const texto = doFim.map(d => d._m.texto).join('\n\n'); nova(); $('pedido').value = texto; $('pedido').dispatchEvent(new Event('input', { bubbles: true })); return; }
    const id = conversa, saem = doFim.map(d => d._m);
    pe.remove(); somDeEnvio();
    for (const d of doFim) d.remove();
    atuais = atuais.filter(m => !saem.includes(m)); tirarDaConversa(id, saem.map(m => m.texto));
    for (const m of [...saem].reverse()) filas.adiantar(id, { texto: m.texto, skill: m.skill ?? null, tarefa: m.tarefa, anexos: (m.anexos ?? []).map(a => ({ salvo: a.nome, formato: a.formato, bytes: a.bytes })) });
    soltarFila(id); if (filas.parada(id)) filas.retomar(id);
    $('chat-erro').hidden = true; falhas.delete(id);
    persistir();
    pintarFila(); controles(); seguirFila(id);
  });
  pe.append(botao);
  ultima.after(pe);
}
function mostrar(entrada) {
  // A mesma conversa de novo (releitura, fim do turno): acrescenta ou atualiza no lugar. Outra conversa: desenha do zero.
  const mesma = Boolean(conversa) && entrada.id === conversa && $('conversa').querySelector(':scope > .cv-msg') !== null;
  if (telaAtual) { telaAtual = null; pintarTela(); }
  conversa = entrada.id; marcarVendo(); contaFixa = typeof entrada.contaClaude === 'string' ? entrada.contaClaude : null; projetoAtual = entrada.projeto ?? null; somenteLeitura = canalDeZap(entrada.canal); canalAtual = somenteLeitura ? entrada.canal : null; aprovZap = []; aprovVivo = []; pintarCanal(); pintarProjeto(); navegadoresDisp = []; navegadorAtual = 'nenhum';
  atuais = mensagensDe(entrada);
  let divs;
  if (mesma) divs = lendoNoLugar(() => pintarFalas(atuais));
  else { escritas.terminarTudo(); $('conversa').querySelectorAll('.cv-msg, .cv-aprov, .cv-skill, .cv-aviso-motor, .cv-quando').forEach(n => n.remove()); abrindoConversa = true; try { divs = atuais.map(m => desenharSalva(m)); } finally { abrindoConversa = false; } travarPerguntas(); }
  pintarContinuar();
  completarTraces(entrada.id);
  agendarSkills();
  lerAprovacoesDaConversa(entrada.id, divs);
  // Ainda respondendo: a bolha com os passos ao vivo volta para baixo da pergunta, já antes da ponta (o observador moveria de
  // novo). Pôr de volta zera a rolagem da caixa de passos aberta: ao vivo, ela volta para o fim, como ao abrir.
  const vivo = emCurso.get(entrada.id)?.pendente;
  if (vivo && !vivo.isConnected) { $('conversa').insertBefore(vivo, $('esteira-ponta')); for (const d of vivo.querySelectorAll('.cv-cartao-dentro')) d.scrollTop = d.scrollHeight; }
  // O "pensando" da fala do dono num card (ainda sem etapa) volta com ela; com a resposta já na conversa, ele sai.
  const pensando = vivo ? null : pensandoDoCard.get(entrada.id)?.el;
  if (pensando) { if (atuais.at(-1)?.role !== 'user') tirarPensandoDoCard(entrada.id); else if (!pensando.isConnected) { pensando.classList.add('sem-entrada'); $('conversa').insertBefore(pensando, $('esteira-ponta')); } }
  // As do meio do turno em curso voltam com ele: as lidas e os blocos que elas fecharam antes do bloco vivo, na ordem em que
  // aconteceram (acompanhar, repor); as que esperam, depois dele.
  const repostas = vivo ? emCurso.get(entrada.id)?.passos?.repor?.(vivo) : false;
  for (const x of itensNoMeio(entrada.id)) {
    if (!x.el) { if (!x.lida) desenharNoMeio(entrada.id, x); continue; }
    if (x.el.isConnected) continue; // já no lugar: não sai da tela para voltar
    if (x.lida && vivo) { if (!repostas || !x.el.isConnected) vivo.before(x.el); } else $('conversa').insertBefore(x.el, $('esteira-ponta'));
  }
  acertarDitos();
  if (mesma) emCurso.get(entrada.id)?.passos?.repintar?.(); // a fala que entrou agora não repete no bloco ao vivo
  fecharTroca();
  if (modelos.length || comEsteira()) usarModelo(entrada.modelo, entrada.esforco);
  // Só depois de o modelo da conversa valer: antes, modeloAtual ainda era o da tela anterior e a lista de navegadores era zerada.
  atualizarEscrita();
  pintarContexto();
}
// O resumo que abre uma conversa continuada: etiqueta acima do texto, para não parecer resposta.
function marcarResumo(div) {
  div.classList.add('cv-resumo');
  div.querySelector('.cv-corpo').prepend(elemento('span', tx('Resumo da conversa anterior'), 'cv-resumo-rotulo'));
}
// O pedido que uma rotina mandou: etiqueta acima do texto, para não parecer que o dono escreveu.
function marcarRotina(div, r) {
  div.classList.add('cv-da-rotina');
  div.querySelector('.cv-corpo')?.prepend(elemento('span', tx`Rotina · ${r.nome}`, 'cv-resumo-rotulo cv-rotina-rotulo'));
}
const custoValido = m => ({ ...(Number.isFinite(m.custo) && { custo: m.custo }), ...(typeof m.modelo === 'string' && /^[a-z0-9.:/-]{1,80}$/i.test(m.modelo) && { modelo: m.modelo }) });
function retomar(id) {
  if (id === conversa) return;
  const entrada = hist.itens.find(e => e.id === id);
  if (!entrada) return;
  persistir();
  mostrar(entrada);
  fecharCriacao(); limparAnexos(); escolher(null);
  $('chat-erro').hidden = true; $('pedido').value = '';
  prontas.delete(id);
  const falha = falhas.get(id);
  if (falha) { falhas.delete(id); if (falha.texto) { $('pedido').value = falha.texto; escolher(falha.skill); if (falha.tarefa) tarefas.ligar(falha.tarefa); pend = falha.guardados; pintarAnexos(); } if (falha.motivo) erroDoChat(falha.motivo); }
  inicio();
  hist.ativa = id; gravarHist(); renderHist();
  fecharBarra(); pintarFila(); controles(); rolar(true); focarSemTeclado();
  trocouConversa();
  seguirFila(id);
}
// Apagar some da lista na hora e só vai ao banco (que só esconde: a linha fica) quando o aviso com Desfazer vai embora,
// em 6 s; outro aviso que chegue espera na fila (toast.mjs). Sair da página ou esconder a aba antes disso grava na hora,
// com keepalive e fora da corrente `gravando`. Enquanto espera, a releitura não traz de volta (`ocultando`, lá em cima).
// Foco: o botão apertado sumiu, então o foco vai para o Desfazer; quando o aviso sai, volta para a lista, na posição
// `pos` (ou no campo de escrever, se a lista ficou vazia).
function apagarComDesfazer(texto, ids, antes, pos = 0) {
  for (const id of ids) ocultando.add(id);
  const soltar = () => { for (const id of ids) ocultando.delete(id); };
  const ocultarJa = () => fetch('/api/conversas/ocultar', { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json', 'X-Painel-CSRF': csrf }, body: JSON.stringify({ ids }) })
    .then(r => { if (!r.ok) throw new Error(String(r.status)); }).catch(() => naoSalvo({ antes, ids })).finally(soltar);
  mostrarAviso(texto, { ms: 6000, focar: true,
    acao: { texto: tx('Desfazer'), fazer: () => { soltar(); devolver(antes, ids); } },
    aoSumir: (motivo) => { if (motivo === 'saida') ocultarJa(); else enfileirar('/api/conversas/ocultar', { ids }).finally(() => { soltar(); if (chatLigadoNa(agenteFixo)) recarregar(); }); }, // as conversas das tarefas dele voltam à lista
    voltarFoco: () => { const itens = listaHist.querySelectorAll('.hist-item .hist-abrir'); return itens[Math.min(pos, itens.length - 1)] ?? $('pedido'); } });
}
// A gravação da saída falhou: as conversas seguem no banco. Com a aba escondida, ninguém veria o aviso; ele espera a
// aba voltar. Na volta, as conversas voltam à lista e o aviso diz que não deu.
const semGravar = [];
function naoSalvo(apagado) {
  semGravar.push(apagado);
  if (document.visibilityState === 'visible') avisarNaoSalvo();
}
function avisarNaoSalvo() {
  if (!semGravar.length) return;
  for (const { antes, ids } of semGravar.splice(0)) devolver(antes, ids);
  mostrarAviso(tx('Histórico não salvo. Tente apagar de novo.'), { ms: 6000 });
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') avisarNaoSalvo(); });
// Desfazer: as conversas voltam ao lugar de antes; as que chegaram nesse meio-tempo ficam no topo.
function devolver(antes, ids) {
  const voltam = new Set(ids), agora = new Map(hist.itens.map(e => [e.id, e]));
  hist.itens = [...hist.itens.filter(e => !antes.some(a => a.id === e.id)), ...antes.filter(e => voltam.has(e.id) || agora.has(e.id)).map(e => agora.get(e.id) ?? e)];
  renderHist();
  if (document.activeElement === document.body) listaHist.querySelector(`li[data-id="${ids[0]}"] .hist-abrir`)?.focus();
}
// Lixeira de cada item. Se for a aberta, a tela vai para uma conversa nova antes.
function apagarConversa(id) {
  if (emCurso.has(id)) return;
  const antes = hist.itens.slice(), pos = Math.max(0, [...listaHist.querySelectorAll('.hist-item')].findIndex(li => li.dataset.id === id));
  falhas.delete(id); prontas.delete(id);
  if (id === conversa) nova();
  hist.itens = hist.itens.filter(e => e.id !== id);
  gravarHist(); renderHist();
  apagarComDesfazer(tx('Conversa apagada'), [id], antes, pos);
}
// Renomear no lugar: o título vira campo. Enter salva, Esc cancela; sair do campo também salva (como nos outros chats).
// Vazio ou igual ao de antes: só fecha. O nome aparece na hora; recusado, volta o de antes e o aviso diz por quê.
function comecarRenomear(id) {
  const e = hist.itens.find(x => x.id === id);
  if (!e || emCurso.has(id)) return;
  renomeando = { id, valor: e.titulo };
  renderHist();
  const c = listaHist.querySelector('.hist-renomear-campo');
  c?.focus({ preventScroll: true }); c?.select();
}
function campoDeRenomear(e) {
  const campo = elemento('input', undefined, 'hist-renomear-campo');
  campo.type = 'text'; campo.value = renomeando.valor; campo.maxLength = 80; campo.enterKeyHint = 'done';
  campo.setAttribute('aria-label', tx`Novo nome da conversa ${e.titulo}. Enter salva, Esc cancela.`);
  campo.addEventListener('input', () => { if (renomeando?.id === e.id) renomeando.valor = campo.value; });
  campo.addEventListener('keydown', ev => {
    if (ev.key === 'Enter' && !ev.isComposing) { ev.preventDefault(); terminarRenomear(true); }
    else if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); terminarRenomear(false); }
  });
  // O blur da repintura (o campo saiu da lista e outro igual entrou) não conta; o de quem clicou fora, sim.
  campo.addEventListener('blur', () => { if (!repintandoHist && campo.isConnected && renomeando?.id === e.id) terminarRenomear(true, false); });
  return campo;
}
async function terminarRenomear(salvar, focar = true) {
  if (!renomeando) return;
  const { id, valor } = renomeando, e = hist.itens.find(x => x.id === id);
  renomeando = null;
  const titulo = valor.replace(/\s+/g, ' ').trim();
  const antes = e && { titulo: e.titulo, tituloProprio: e.tituloProprio };
  const muda = Boolean(salvar && e && titulo && titulo !== e.titulo);
  if (muda) { e.titulo = titulo; e.tituloProprio = true; }
  renderHist();
  if (focar) listaHist.querySelector(`li[data-id="${id}"] .hist-abrir`)?.focus({ preventScroll: true });
  if (!muda) return;
  try { const r = await pedir('/api/conversas/renomear', { id, titulo }); if (typeof r?.titulo === 'string' && r.titulo !== e.titulo) { e.titulo = r.titulo; renderHist(); } }
  catch (err) { Object.assign(e, antes); if (!antes.tituloProprio) delete e.tituloProprio; renderHist(); mostrarAviso(tx`Não renomeei a conversa: ${err.message}`, { ms: 6000 }); }
}
// De volta à aba: outro aparelho pode ter gravado depois. Recarrega a lista e, se a conversa aberta mudou lá, redesenha.
async function recarregar() {
  // Com pergunta em andamento o banco ainda não tem a pergunta: trocar a lista agora a apagaria da tela.
  // Antes de a abertura acabar ainda não se sabe de quem é a página: a lista lida aqui seria a da Revy, por cima da do agente.
  if (document.hidden || emCurso.size || !paginaPronta) return;
  await gravando;
  const novo = await lerHist();
  if (!emCurso.size) aplicarMensagens(conversa, novo);
}
$('chat-form').addEventListener('submit', enviar);
$('pedido').addEventListener('input', () => { controles(); atualizarSlash(); });
$('chip-skill').querySelector('button').addEventListener('click', () => { escolher(null); $('pedido').focus(); });
for (const [valor, rotulo] of DIAS) $('criar-dias').append(new Option(rotulo, valor));
for (const id of ['criar-nome', 'criar-hora', 'criar-dias']) $(id).addEventListener('input', () => { notaDaCriacao(); controles(); });
$('criar-nome').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); $('pedido').focus(); } });
$('pedido').addEventListener('keydown', e => {
  if (achadas.length) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); destaque = (destaque + (e.key === 'ArrowDown' ? 1 : achadas.length - 1)) % achadas.length; return pintarSlash(); }
    if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); const nome = achadas[destaque].nome; $('pedido').value = ''; escolher(nome); return; }
    if (e.key === 'Escape') { e.preventDefault(); return fecharSlash(); }
  }
  if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !$('pedido').value && temPerguntaAberta(conversa) && andarNasOpcoes(e.key === 'ArrowDown' ? 1 : -1)) { e.preventDefault(); return; }
  if (e.key === 'Escape' && tarefas.ligada()) { e.preventDefault(); e.stopPropagation(); return tarefas.soltar(); }
  if (e.key === 'Backspace' && skillEscolhida && !$('pedido').value) { e.preventDefault(); return escolher(null); }
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('chat-form').requestSubmit(); }
});
$('pedido').addEventListener('blur', fecharSlash);
// Foco em lugar nenhum (depois de clicar na conversa): as setas ainda acham a pergunta.
document.addEventListener('keydown', e => {
  if (e.target === document.body && (e.key === 'ArrowDown' || e.key === 'ArrowUp') && temPerguntaAberta(conversa) && andarNasOpcoes(e.key === 'ArrowDown' ? 1 : -1)) e.preventDefault();
});
// Parar avisa o servidor (é o único jeito de cortar o agente) e solta o pedido desta página, se houver.
// O Parar do dono segura a fila: depois dele nada roda sozinho, até ele tocar Rodar agora ou mandar outra mensagem (segurarFila,
// aplicado quando o turno fecha). `seguir`: o Parar que abre caminho para um item (Rodar agora, o Esc com texto), que sai em seguida.
$('cancelar').addEventListener('click', () => pararTurno());
function pararTurno({ seguir = false } = {}) {
  const t = emCurso.get(conversa);
  if (!t) { if (cardParavel()) pararCard(); return; }
  if (t.cancelado) return;
  if (!seguir && t.card === undefined) { t.segurarFila = true; filas.parar(conversa, 'parar'); }
  else if (seguir && filas.parada(conversa)) filas.retomar(conversa);
  // Etapa da esteira: o mesmo Parar de todo agente. O servidor corta a etapa e o card fica parado esperando você, sem cancelar
  // nada; a próxima mensagem (ou o Retomar) segue na mesma sessão. Cancelar o card mora no menu do card (a lista de passos).
  if (t.card !== undefined) {
    t.cancelado = true; controles();
    const id = conversa;
    pedir('/api/esteira/parar', { numero: t.card })
      .then(() => { for (const x of esperandoLeitura.get(id) ?? []) if (!x.tirada) soAviso(x, tx('Guardada: ele lê quando seguir')); })
      .catch(e => { t.cancelado = false; if (conversa === id) { erroDoChat(e.message); controles(); } })
      .then(() => { if (conversa === id) atualizarCard(true); });
    return;
  }
  t.cancelado = true; controles();
  const id = conversa;
  const enviado = pedir(rotaDeCancelar(t.claudeCode), { conversa }).catch(e => { erroDoChat(e.message); return null; });
  // O agente devolve 499 e não tem o que esperar: corta já.
  if (!t.claudeCode) { t.abortar?.abort(); return; }
  // O Claude Code responde ao parar, depois de salvar o que estava feito (e diz onde): espera essa resposta, com um
  // limite. Se ele já terminou e está no lint, teste e junção (`fechando`), não há o que parar: segue esperando o fim.
  enviado.then(r => {
    if (r?.fechando) { t.cancelado = false; t.segurarFila = false; if (filas.motivoDaParada(id) === 'parar') filas.retomar(id); if (conversa === id) { controles(); avisar(NOTA_FECHANDO); pintarFila(); } return; }
    setTimeout(() => t.abortar?.abort(), 30_000);
  });
}
// O card sem etapa ao vivo na tela (a fase do servidor: testes, PR; a fila): o mesmo Parar do card, que corta o que roda no servidor.
function pararCard() {
  const id = conversa, numero = cardAtual?.card.numero;
  if (numero === undefined || parandoCard === id) return;
  parandoCard = id; controles();
  pedir('/api/esteira/parar', { numero })
    .then(() => { for (const x of esperandoLeitura.get(id) ?? []) if (!x.tirada) soAviso(x, tx('Guardada: ele lê quando seguir')); })
    .catch(e => { if (conversa === id) erroDoChat(e.message); })
    .finally(() => { if (parandoCard === id) parandoCard = null; if (conversa === id) atualizarCard(true); controles(); });
}
// O turno parado pelo dono fechou: o que voltou para a fila no fim dele (as do meio que ele não leu) também espera.
function segurarSeParou(id, t) { if (t?.segurarFila) filas.parar(id, 'parar'); }
// Com a conversa respondendo: Esc sem fila (ou Ctrl/Cmd+C sem nada selecionado) para e manda a próxima já;
// Esc com fila mostra "Rodar agora" no primeiro item (e de novo esconde), como no Claude.
document.addEventListener('keydown', e => {
  if (e.defaultPrevented || !(ocupada() || cardParavel()) || e.target.closest?.('dialog, select, #troca-modelo')) return;
  if (!$('lista-projetos').hidden || document.documentElement.classList.contains('sb-gaveta')) return;
  const selecionado = Boolean(window.getSelection()?.toString()) || (e.target.selectionStart != null && e.target.selectionStart !== e.target.selectionEnd);
  const acao = atalhoDeEnvio(e, { selecionado, ocupada: true, temFila: filas.itens(conversa).length > 0, mostrando: filaAberta !== null });
  if (acao === 'agora') { e.preventDefault(); agoraJa(); }
  else if (acao === 'mostrar' || acao === 'esconder') { e.preventDefault(); mostrarFila(acao === 'mostrar'); }
});
// Nova conversa e Ctrl K da barra lateral (trilho.js): conversa nova com o agente aberto. Antes de a página abrir, a
// barra segue sozinha para /conversa?nova=1.
document.addEventListener('revy-nova', e => { if (paginaPronta) { e.preventDefault(); nova(); } });
// A lista já entra na barra, embaixo do agente do endereço, com o esqueleto; ?abrir= só diz o agente depois de ler a conversa.
if (!new URLSearchParams(location.search).has('abrir')) mostrarConversas({ agente: new URLSearchParams(location.search).get('agente') || 'revy', caixa: caixaHist, trabalhando: false });
$('escolher-projeto').addEventListener('click', () => ($('lista-projetos').hidden ? abrirMenuProjetos() : fecharMenuProjetos()));
document.addEventListener('click', e => { if (!e.target.closest('.cv-proj-escolha')) fecharMenuProjetos(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('lista-projetos').hidden) { e.stopPropagation(); fecharMenuProjetos(); $('escolher-projeto').focus(); } }, true);
$('chip-projeto').querySelector('button').addEventListener('click', () => { escolherProjeto(null); $('pedido').focus(); });
// "Usar uma skill": o "/" no começo do campo abre a lista de skills, como digitar.
$('usar-skill').addEventListener('click', () => { menuMais.fechar(); if (!$('pedido').value.startsWith('/')) $('pedido').value = `/${$('pedido').value}`; $('pedido').focus(); controles(); atualizarSlash(); });
$('anexar').addEventListener('click', () => menuMais.fechar());
// Escolher a conta à mão fixa a conta na conversa: skill e projeto não mudam mais o seletor.
$('escolher-conta').addEventListener('change', e => { if (cardAtual?.card) { agirNoCard('/api/esteira/conta', { conta: e.target.value }); return; } contaFixa = e.target.value; pintarEstadoClaudeCode(); persistir({ escolha: true }); });
$('escolher-versao').addEventListener('change', e => {
  if (!comEsteira()) { pedirTroca(e.target.value); return; }
  escolhaDoPedido = { modelo: e.target.value, esforco: esforcoAtual }; pintarModeloDaEsteira(); lembrarEscolha();
});
// No Novo pedido a troca não tem contexto a perder: vale na hora, sem o aviso nem a conversa guardada.
$('escolher-modelo').addEventListener('change', e => {
  if (comEsteira()) { escolhaDoPedido = { modelo: e.target.value, esforco: null }; pintarModeloDaEsteira(); if (!cardAtual?.card) lembrarEscolha(); relerUso(); return; }
  pedirTroca(e.target.value); if (ehClaudeCode(e.target.value)) { atualizarEstadoClaudeCode(); atualizarEscrita(); }
});
$('troca-sim').addEventListener('click', () => fecharTroca(true));
document.addEventListener('vb-tecnico', pintarContexto);
$('troca-nao').addEventListener('click', () => fecharTroca(false));
$('troca-modelo').addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); fecharTroca(false); } });
$('escolher-esforco').addEventListener('change', e => {
  if (comEsteira() && cardAtual?.card) { trocarEsforcoDoCard(e.target.value); return; }
  if (comEsteira()) { escolhaDoPedido = { ...escolhaDoPedido, esforco: e.target.value }; pintarModeloDaEsteira(); lembrarEscolha(); return; }
  esforcoAtual = e.target.value; persistir({ escolha: true }); lembrarEscolha();
});
maisHist.addEventListener('click', () => {
  histTudo = !histTudo;
  try { localStorage.setItem(CHAVE_TUDO, histTudo ? '1' : '0'); } catch { /* modo privado: vale só nesta página */ }
  renderHist();
});
$('gravar').addEventListener('click', gravar);
// Solta do fim só quando a pessoa sobe. O evento de scroll chega um quadro depois: se nesse meio um cartão cresceu no fim,
// a posição parece longe do fim sem ninguém ter subido; e a rolagem animada passa por posições longe do fim a caminho dele.
// Nos dois casos o topo não diminuiu, então a conversa continua presa ao fim. E o topo também diminui sem ninguém subir: um bloco
// se recolhe, ou a área encolhe, e o navegador o traz para trás. Então só vale com um gesto, ou sem nada ter mudado de tamanho.
// Com a fala sendo escrita, ou qualquer coisa crescendo, a conversa volta ao fim a cada quadro e cancela a rolagem que o gesto
// começou: o gesto para cima solta na hora, mesmo perto do fim.
let ultimoTopo = 0, ultimoTamanho = '';
const subindo = vigiarSubida($('conversa'), { aoSubir: () => { if (crescendo()) grudado = false; } });
$('conversa').addEventListener('scroll', () => {
  const c = $('conversa'), topo = c.scrollTop, perto = pertoDoFim(), tamanho = `${c.scrollHeight}/${c.clientHeight}`;
  if (perto && !(crescendo() && subindo())) grudado = true; else if (topo < ultimoTopo - 1 && (subindo() || tamanho === ultimoTamanho)) grudado = false;
  ultimoTopo = topo; ultimoTamanho = tamanho;
  if (perto && faltaPergunta() && perguntasQueFaltam().at(-1).getBoundingClientRect().bottom <= c.getBoundingClientRect().top) falaComPerguntas = null;
  $('rolar-fim').hidden = grudado && (perto || !faltaPergunta()); if (grudado) $('rolar-fim').classList.remove('novo');
}, { passive: true });
vigiarAltura($('conversa')); vigiarRecolhiveis($('conversa'));
$('rolar-fim').addEventListener('click', () => { falaComPerguntas = null; escritas.terminarTudo(); rolar(true); $('rolar-fim').hidden = true; $('rolar-fim').classList.remove('novo'); });
document.querySelector('.cv-sugestoes').addEventListener('click', e => {
  const b = e.target.closest('button[data-texto]');
  if (!b || b.disabled) return;
  $('pedido').value = b.dataset.texto; controles(); $('pedido').focus();
});
$('selo-tela').addEventListener('click', () => { telaAtual = null; pintarTela(); });
$('anexar').addEventListener('click', () => $('arquivo').click());
$('arquivo').addEventListener('change', () => { adicionarArquivos([...$('arquivo').files]); $('arquivo').value = ''; });
$('pedido').addEventListener('paste', e => {
  const arquivos = [...(e.clipboardData?.files ?? [])];
  if (!arquivos.length || e.clipboardData.getData('text/plain')) return;
  e.preventDefault(); if (!$('anexar').disabled) adicionarArquivos(arquivos);
});
{
  const pane = $('painel-chat'), aviso = elemento('div', tx('Solte para anexar'), 'cv-soltar'); aviso.hidden = true; pane.append(aviso);
  let fundo = 0;
  const comArquivo = e => [...(e.dataTransfer?.types ?? [])].includes('Files');
  pane.addEventListener('dragenter', e => { if (comArquivo(e)) { e.preventDefault(); fundo++; aviso.hidden = false; } });
  pane.addEventListener('dragover', e => { if (comArquivo(e)) e.preventDefault(); });
  pane.addEventListener('dragleave', () => { fundo = Math.max(0, fundo - 1); if (!fundo) aviso.hidden = true; });
  pane.addEventListener('drop', e => { if (!comArquivo(e)) return; e.preventDefault(); fundo = 0; aviso.hidden = true; if (!$('anexar').disabled) adicionarArquivos([...e.dataTransfer.files]); });
  window.addEventListener('dragover', e => { if (comArquivo(e)) e.preventDefault(); });
  window.addEventListener('drop', e => { if (comArquivo(e)) e.preventDefault(); });
}
$('lightbox-fechar').addEventListener('click', () => $('lightbox').close());
$('lightbox').addEventListener('click', e => { if (e.target === $('lightbox') || e.target === $('lightbox-img')) $('lightbox').close(); });
document.addEventListener('visibilitychange', recarregar);
abrir();
// Voz: só existe com o módulo ligado (o /api/agente traz `voz` só para o dono). Sem ela, nada é pedido nem pintado.
let vigiaDaVoz = null;
function pararVigiaDaVoz() { if (vigiaDaVoz) { clearInterval(vigiaDaVoz); vigiaDaVoz = null; } }
// Depois da chamada: a fala já entrou em `atuais`; se ficou consulta preparando, a resposta escrita chega depois
// (até 20 min) e precisa ser buscada enquanto a pessoa está na mesma conversa, senão o próximo save a apagaria.
function aoFecharDaVoz(motivo, { pendente } = {}) {
  const id = conversa, antes = atuais.length;
  recarregar();
  pararVigiaDaVoz();
  if (!pendente) return;
  const fim = Date.now() + 20 * 60_000;
  vigiaDaVoz = setInterval(() => {
    if (document.hidden) return;
    if (conversa !== id || Date.now() > fim) { pararVigiaDaVoz(); return; }
    recarregar().then(() => { if (conversa !== id || atuais.length > antes || Date.now() > fim) pararVigiaDaVoz(); }, () => {});
  }, 15_000);
}
function ligarVoz(dados) {
  if (!dados.voz) return;
  if (voz) { voz.atualizar(dados.voz); return; }
  import('./voz-tela.js').then(m => {
    voz = m.montarVoz({
      estado: dados.voz, pedir, conversaAtual: () => conversa, csrf: () => csrf, aoErro: erroDoChat,
      // A fala finalizada entra na conversa escrita na hora: o próximo save completo leva a transcrição junto.
      aoFalar: (role, texto, id) => {
        if (id !== conversa) return;
        atuais.push({ role, texto, voz: true });
        if (atuais.length > MAX_MSGS) atuais = atuais.slice(-MAX_MSGS);
        desenhar(role, texto);
      },
      aoFechar: aoFecharDaVoz,
    });
    controles();
  }).catch(() => {});
}
