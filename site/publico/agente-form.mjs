// O que o Configurar (agente.js) e o Novo agente (agente-novo.js) dividem: marcas das contas, modelos e textos. Nada aqui toca o DOM.
import { tx } from './idioma.mjs';
import { escapar } from './personagens.mjs';
import { marcaFonte } from './galaxia.mjs';

export const limiteInstrucoes = 4000;
export const NOMES_DOS_PERSONAGENS = {
  revy: tx('Preto com a luzinha'), carreira: tx('Azul de gravata'), trabalho: tx('Laranja com o notebook'), financas: tx('Verde com a moeda'), prospeccao: tx('Roxo com o binóculo'),
  ideias: tx('Preto com a lâmpada'), atendimento: tx('Azul com o balão de conversa'), agenda: tx('Laranja com o calendário'), vendas: tx('Verde com o gráfico'), divulgacao: tx('Roxo com o megafone'),
  saude: tx('Verde-limão com a maçã'), professor: tx('Vermelho com o livro'), advogado: tx('Vinho com a balança'), medico: tx('Branco com o estetoscópio'), chef: tx('Creme com a colher de pau'), viagem: tx('Turquesa com a mala'), designer: tx('Rosa com o pincel'), dados: tx('Amarelo com a lupa'), economias: tx('Azul com o cofrinho'),
};
// Os modelos dos dois tipos especiais de agente, só com o módulo do tipo ligado; os outros vêm do servidor (modelos-de-agente/).
const MOLDES_DE_TIPO = [
  { id: 'desenvolvedor', tipo: 'desenvolvedor', personagem: 'trabalho', nome: tx('Desenvolvedor'), faz: tx('Leva um pedido de código até a PR: grill, spec, código e checagem.'), instrucoes: tx('Trabalhe por cards: cada pedido vira um card, com a conversa e os arquivos dele.\nSó pergunte com botões de resposta; nunca com texto solto.\nNunca empurre código nem faça merge: quem abre a PR é o servidor.\nOs arquivos do card ficam na pasta de trabalho, nunca no repo.'), contas: ['github', 'navegador'], aprende: true },
  { id: 'prospeccao', tipo: 'prospeccao', personagem: 'prospeccao', nome: tx('Prospecção'), faz: tx('Acha negócios no Google Maps, monta a fila e prepara a abordagem.'), instrucoes: '', contas: [], aprende: true },
];
// Primeiro os tipos especiais, depois o que serve no dia a dia de qualquer pessoa sem conectar nada (ou quase), e por fim o que é de trabalho.
export const PRIMEIROS = ['desenvolvedor', 'prospeccao', 'nutricionista', 'secretaria', 'lembretes', 'contas-do-mes', 'cardapio', 'pesquisador', 'professor', 'viagens', 'vagas', 'contratos',
  'atendimento', 'planilhas', 'tarefas', 'propostas', 'reunioes', 'apresentacoes', 'instagram', 'anuncios'];
// A lista de Modelos do Novo agente, na ordem de PRIMEIROS; o que não está nela vai para o fim, na ordem do servidor.
export function moldesDoNovo(opcoes) {
  const vez = (m) => { const i = PRIMEIROS.indexOf(m.id); return i < 0 ? PRIMEIROS.length : i; };
  return [...MOLDES_DE_TIPO.filter((m) => opcoes[m.tipo] === true), ...(opcoes.modelos ?? [])].sort((a, b) => vez(a) - vez(b));
}
// O bloco que torna o agente de um tipo: o servidor completa com o padrão dele.
const BLOCO_DO_TIPO = { desenvolvedor: 'esteira', prospeccao: 'prospeccao' };
// "O que ele deve fazer?" é um texto só; o cartão da Equipe usa a primeira frase dele (`faz`, até 160 caracteres).
export function primeiraFrase(texto, max = 160) {
  const linha = String(texto).trim().split('\n')[0].trim(), frase = /^.*?[.!?](?=\s|$)/.exec(linha)?.[0] ?? linha;
  if (frase.length <= max) return frase;
  const corte = frase.slice(0, max - 1), espaco = corte.lastIndexOf(' ');
  return `${(espaco > max / 2 ? corte.slice(0, espaco) : corte).trimEnd()}…`;
}
export const textoDoMolde = (m) => m.instrucoes || m.faz;
// O que o Novo agente manda em `dados`. Modelo com o texto intacto leva o `faz` e as instruções dele, sem adivinhar.
export function dadosDoNovo(e) {
  const texto = e.texto.trim(), intacto = e.molde && texto === textoDoMolde(e.molde).trim();
  // O texto que a IA escreveu, sem mexida depois, leva a frase curta que ela deu junto.
  const daIa = e.ia?.faz && texto === e.ia.texto.trim();
  return { nome: e.nome.trim(), personagem: e.personagem, faz: intacto ? e.molde.faz : daIa ? e.ia.faz : primeiraFrase(texto), instrucoes: intacto ? e.molde.instrucoes : texto, contas: [...e.contas], aprende: e.aprende,
    ...(e.molde?.tipo && { [BLOCO_DO_TIPO[e.molde.tipo]]: {} }) };
}

// Modelo pronto -> `inicial` do Novo agente. As `contas` do modelo são tipos (gmail): marca as contas da pessoa desse tipo.
// `faltam` são os tipos que a pessoa ainda não conectou, para a tela avisar.
const NOMES_DE_TIPO = { gmail: tx('Gmail'), googlecalendar: tx('Google Agenda'), instagram: tx('Instagram'), metaads: tx('Meta Ads'), excel: tx('Excel'), googlesheets: tx('Google Sheets'), notion: tx('Notion'), trello: tx('Trello'), asana: tx('Asana'), clickup: 'ClickUp', googledrive: tx('Google Drive'), googledocs: tx('Google Docs'), one_drive: 'OneDrive', googleads: tx('Google Ads'), custom_plaud: tx('Plaud'), timesheet: tx('Timesheet') };
// Contas que não se conectam em Conexões: só existem em algumas instalações. Sem elas em `opcoes.contas`, o modelo nem as cita.
const ESPECIAIS = ['timesheet', 'navegador'];
export const citaveis = (tipos, opcoes) => (tipos ?? []).filter((t) => !ESPECIAIS.includes(t) || opcoes.contas.some((c) => c.id === t));
export const nomeDoTipo = (t) => NOMES_DE_TIPO[t] ?? t;
// `algumaDas` são tipos em que basta ter um: marca todas as contas da pessoa desses tipos; só é falta (`faltaAlguma`) se ela não tem nenhuma.
export function inicialDoModelo(modelo, opcoes) {
  const contas = [], faltam = [], dos = (tipo) => opcoes.contas.filter((c) => c.toolkit === tipo || c.id === tipo);
  for (const tipo of citaveis(modelo.contas, opcoes)) {
    const dele = dos(tipo);
    if (dele.length) contas.push(...dele.map((c) => c.id)); else faltam.push(tipo);
  }
  const opcoesDele = citaveis(modelo.algumaDas, opcoes), alguma = opcoesDele.flatMap(dos);
  contas.push(...alguma.map((c) => c.id));
  const faltaAlguma = opcoesDele.length && !alguma.length ? opcoesDele : [];
  return { inicial: { nome: modelo.nome, faz: modelo.faz, instrucoes: modelo.instrucoes, personagem: modelo.personagem, aprende: modelo.aprende, contas: [...new Set(contas)] }, faltam, faltaAlguma };
}
const listaOu = (l) => (l.length > 1 ? `${l.slice(0, -1).join(', ')} ou ${l.at(-1)}` : l[0]);
// O aviso de contas que faltam ao aplicar um modelo ('' quando não falta nada).
export function avisoDoModelo(faltam, faltaAlguma = []) {
  const fixa = faltam.length ? tx`Este modelo usa ${faltam.map(nomeDoTipo).join(tx(' e '))}. Conecte em Conexões para ele poder usar.` : '';
  const uma = faltaAlguma.length ? tx`Este modelo usa ${listaOu(faltaAlguma.map(nomeDoTipo))}. ${faltaAlguma.length > 1 ? tx('Conecte um deles em Conexões.') : tx('Conecte em Conexões para ele poder usar.')}` : '';
  return [fixa, uma].filter(Boolean).join(' ');
}

const svgDe = (m) => `<svg viewBox="${m.vb}" aria-hidden="true">${m.miolo}</svg>`;
const pastilha = (conteudo, classe = '') => `<span class="brand-chip${classe}" aria-hidden="true">${conteudo}</span>`;
// Marcas da Composio desenhadas em preto: pedem a pastilha clara, como as de galaxia.mjs.
const MARCAS_PRETAS = new Set(['github', 'notion']);
export function pastilhaDaConta(c) {
  if (c.marca) return pastilha(`<img src="${escapar(c.marca)}" alt="">`, MARCAS_PRETAS.has(c.toolkit) ? ' light' : '');
  const m = marcaFonte(c.toolkit);
  return m ? pastilha(svgDe(m), m.clara ? ' light' : '') : pastilha(escapar([...nomeDoTipo(c.toolkit)][0].toUpperCase()));
}
