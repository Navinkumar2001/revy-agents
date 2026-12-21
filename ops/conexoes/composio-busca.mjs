// Modo busca do adaptador da Composio (composio-mcp.mjs, BRAIN_COMPOSIO_BUSCA=1): no lugar de uma tool por ação dos apps,
// duas. O Claude Code adia as tools dos MCPs, mas manda o NOME de cada uma em toda chamada: com as contas da Revy eram 426
// nomes da Composio, uns 20 mil caracteres por chamada (20 dez 2026). Aqui vão dois nomes e a instrução do servidor, que diz
// quais apps estão ligados. O resto é o mesmo adaptador: a lista é a de `listar()` (só o que a entrada pode usar, com o
// parâmetro `conta`) e a execução é `executar()` (lista fechada e contas conferidas de novo).
// O "sim" continua por ação: o hook de aprovação do Claude Code troca `usar_ferramenta` pela tool de verdade
// (ops/claude-code/aprovacao-espera.mjs, chamadaDeVerdade) antes da regra de sempre.
// Módulo puro, sem rede nem disco: o hook o importa só pelos nomes.

export const BUSCAR = 'buscar_ferramenta';
export const USAR = 'usar_ferramenta';
export const ACHADOS_PADRAO = 6;
export const MAX_ACHADOS = 15;

const toolkitPeloNome = (tool) => String(tool).split('_')[0].toLowerCase();
const palavras = (s) => String(s ?? '').toLowerCase().split(/[^a-z0-9]+/).filter((p) => p.length >= 2);
// "email" acha "emails" e "issue" acha "issues": prefixo comum de 4 letras ou mais vale como a mesma palavra.
const casa = (p, termo) => p === termo || (p.length >= 4 && termo.length >= 4 && (p.startsWith(termo) || termo.startsWith(p)));

// Os apps da entrada, a partir da lista que ela pode usar: o mesmo corte das contas que a lista já fez.
export const appsDaLista = (lista, toolkitDe = toolkitPeloNome) => [...new Set(lista.map((t) => toolkitDe(t.name)))].sort();

export function ferramentasDaBusca(apps) {
  if (!apps.length) return [];
  return [
    {
      name: BUSCAR,
      description: `Acha a ferramenta de um app conectado pela Composio (${apps.join(', ')}) e devolve o nome, o que faz e os parâmetros. Somente leitura.`,
      inputSchema: {
        type: 'object',
        properties: {
          consulta: { type: 'string', description: 'O que fazer, em inglês, com as palavras do nome da ferramenta: "fetch emails", "send email", "list issues", "create event".' },
          app: { type: 'string', enum: apps, description: 'Procura só neste app.' },
          limite: { type: 'integer', minimum: 1, maximum: MAX_ACHADOS, description: `Quantas devolver (padrão ${ACHADOS_PADRAO}).` },
        },
        required: ['consulta'],
      },
      annotations: { readOnlyHint: true, destructiveHint: false },
    },
    {
      name: USAR,
      description: `Roda uma ferramenta que ${BUSCAR} achou. Ação com efeito pede o "sim" da pessoa antes.`,
      inputSchema: {
        type: 'object',
        properties: {
          ferramenta: { type: 'string', description: `O nome exato que ${BUSCAR} devolveu.` },
          argumentos: { type: 'object', description: 'Os parâmetros da ferramenta, no formato que a busca mostrou ("conta" inclusive, quando ela pede).' },
        },
        required: ['ferramenta', 'argumentos'],
      },
      annotations: { readOnlyHint: false, destructiveHint: true },
    },
  ];
}

export const instrucoesDaBusca = (apps) => apps.length
  ? `Apps conectados pela Composio: ${apps.join(', ')}. Para usar um deles: ${BUSCAR} com o que fazer (em inglês), depois ${USAR} com o nome e os argumentos que a busca devolveu. Ação com efeito pede o "sim" da pessoa.`
  : null;

// As tools da lista que casam com a consulta, das que mais casam para as que menos: palavra no nome vale 3, só na descrição
// vale 1. Sem palavra na consulta, as do app (ou da lista) em ordem. Cada achado leva o esquema inteiro, para o modelo chamar
// `usar_ferramenta` sem outra volta.
export function buscarFerramentas(lista, { consulta, app, limite } = {}, toolkitDe = toolkitPeloNome) {
  const termos = [...new Set(palavras(consulta))];
  const n = Number.isInteger(limite) ? Math.min(Math.max(limite, 1), MAX_ACHADOS) : ACHADOS_PADRAO;
  const doApp = typeof app === 'string' && app.trim() ? app.trim().toLowerCase() : null;
  const pontuadas = lista.filter((t) => !doApp || toolkitDe(t.name) === doApp).map((t) => {
    const nome = palavras(t.name), descricao = palavras(t.description);
    let pontos = 0;
    for (const termo of termos) pontos += nome.some((p) => casa(p, termo)) ? 3 : descricao.some((p) => casa(p, termo)) ? 1 : 0;
    return { t, pontos };
  }).filter((x) => x.pontos > 0 || !termos.length);
  pontuadas.sort((a, b) => b.pontos - a.pontos || a.t.name.length - b.t.name.length || a.t.name.localeCompare(b.t.name));
  const achadas = pontuadas.slice(0, n).map(({ t }) => ({
    ferramenta: t.name,
    efeito: t.annotations?.readOnlyHint === false ? 'pede sim' : 'leitura',
    descricao: t.description,
    parametros: t.inputSchema,
  }));
  return achadas.length ? { achadas } : { achadas, dica: 'Nada casou. Tente outras palavras em inglês, ou passe só o app para ver as dele.' };
}
