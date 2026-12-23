// Arquivos do painel com a versão no endereço. Sem isto, todo JS, CSS e fonte saía com `no-store`: a cada página o
// navegador pedia tudo de novo, e os `import` encadeados viravam várias idas e voltas em série até a VPS (~280 ms cada,
// do Brasil à Alemanha, em 14 dez 2026). O HTML, o JS e o CSS servidos levam `?v=<versão>` em cada endereço local, e o
// que chega com a versão atual fica guardado no navegador até a versão mudar.
// A versão é POR ARQUIVO: o hash do conteúdo dele mais as versões dos arquivos locais que ele cita (import, src, href,
// url()). Como o pai é servido com o `?v=` do filho dentro, mudar um módulo muda a versão dele e a de quem o importa
// (direto ou não), e só deles: um deploy que mexe num arquivo não faz o navegador baixar o resto de novo. Arquivos que se
// importam em ciclo dividem uma versão só (a do conjunto).
// A conta refaz no máximo uma vez por `validadeMs` e só relê o conteúdo de quem mudou de tamanho ou data.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, join, relative, sep } from 'node:path';

const EXTENSOES = 'm?js|css|svg|png|ttf|ico|webp|jpe?g';
// Endereço local entre aspas ou no url(...) do CSS: "/x.js", './x.mjs', url(/fonts/x.ttf). Fica de fora o que já tem
// query, endereço de outro site (//) e o service worker, que precisa do mesmo endereço sempre para não ser trocado.
const ENDERECO = new RegExp(`(["'(])((?:\\./|/)(?!/)(?!sw\\.js)[A-Za-z0-9_\\-./]+\\.(?:${EXTENSOES}))(?=["')])`, 'g');
// Só estes saem do servidor com os endereços marcados; os outros (imagem, fonte) não citam ninguém.
const MARCADOS = /\.(m?js|css)$/;
export const GUARDAR = 'private, max-age=31536000, immutable';
// O que o navegador busca sozinho ao ler o arquivo: o `import`/`export ... from` do módulo e o `@import` do CSS. O
// `import()` fica de fora (só roda se o código chegar nele); entre o nome e o `from` só cabe lista de nomes. Só `./` e `/`,
// como em ENDERECO: `../x.mjs` sai sem `?v=`, e pedi-lo antes com a versão seria outro módulo.
const IMPORT = /^[ \t]*(?:import|export)\b\s*(?:[\w$*\s{},]*?\bfrom\s*)?(['"])((?:\.\/|\/)[^'"\n]+)\1/gm;
const IMPORT_CSS = /@import\s+(?:url\(\s*)?(['"]?)([^'")\s;]+)\1/g;
const IMPORT_TARDIO = /\bimport\(\s*(['"])([^'"\n]+)\1\s*\)/g;

function arquivosDe(pasta) {
  const saida = [];
  for (const item of readdirSync(pasta, { withFileTypes: true })) {
    const caminho = join(pasta, item.name);
    if (item.isDirectory()) saida.push(...arquivosDe(caminho));
    else if (item.isFile() && !item.name.includes('.test.')) saida.push(caminho);
  }
  return saida;
}

const hash = (texto) => createHash('sha256').update(texto).digest('hex');
// O endereço como o navegador o pede, a partir da pasta de quem cita (`pasta`, um endereço que começa e acaba com /).
function resolver(endereco, pasta) {
  try { return new URL(endereco, `http://x${pasta}`).pathname; } catch { return null; }
}
const semCodigo = (caminho) => { try { return decodeURIComponent(caminho); } catch { return caminho; } };

// Componentes fortemente conexos (Tarjan), já em ordem de dependência: cada um sai depois de todos os que ele cita.
function componentes(nos, vizinhos) {
  let indice = 0;
  const idx = new Map(), baixo = new Map(), naPilha = new Set(), pilha = [], saida = [];
  const visitar = (v) => {
    idx.set(v, indice); baixo.set(v, indice); indice++; pilha.push(v); naPilha.add(v);
    for (const w of vizinhos(v)) {
      if (!idx.has(w)) { visitar(w); baixo.set(v, Math.min(baixo.get(v), baixo.get(w))); }
      else if (naPilha.has(w)) baixo.set(v, Math.min(baixo.get(v), idx.get(w)));
    }
    if (baixo.get(v) === idx.get(v)) {
      const comp = [];
      let w;
      do { w = pilha.pop(); naPilha.delete(w); comp.push(w); } while (w !== v);
      saida.push(comp);
    }
  };
  for (const v of nos) if (!idx.has(v)) visitar(v);
  return saida;
}

// `pastas`: pastas inteiras, servidas na raiz (/); `arquivos`: { '/endereco': caminho } de arquivos soltos (os módulos
// de ops/comum que o navegador também usa) ou uma lista de caminhos, servidos em /<nome>.
export function criarVersaoEstatica({ pastas = [], arquivos = {}, agora = () => Date.now(), validadeMs = 1000 } = {}) {
  const soltos = Array.isArray(arquivos) ? Object.fromEntries(arquivos.map((a) => [`/${basename(a)}`, a])) : arquivos;
  const lidos = new Map(); // endereço -> { arquivo, tamanho, data, conteudo, refs, estaticos, tardios }
  let versoes = new Map(), ate = 0;
  let fechos = new Map(); // entradas + idioma -> a lista pronta; vale enquanto nenhum arquivo muda

  const listar = () => {
    const todos = new Map();
    for (const p of pastas) for (const a of arquivosDe(p)) todos.set(`/${relative(p, a).split(sep).join('/')}`, a);
    for (const [e, a] of Object.entries(soltos)) todos.set(e, a);
    return todos;
  };
  const calcular = () => {
    let mudou = false;
    const todos = listar();
    for (const e of lidos.keys()) if (!todos.has(e)) { lidos.delete(e); mudou = true; }
    for (const [e, arquivo] of todos) {
      let s;
      try { s = statSync(arquivo); } catch { if (lidos.delete(e)) mudou = true; continue; }
      const velho = lidos.get(e);
      if (velho && velho.arquivo === arquivo && velho.tamanho === s.size && velho.data === s.mtimeMs) continue;
      let bruto;
      try { bruto = readFileSync(arquivo); } catch { if (lidos.delete(e)) mudou = true; continue; }
      const pasta = e.slice(0, e.lastIndexOf('/') + 1);
      const texto = MARCADOS.test(e) ? bruto.toString('utf8') : '';
      const achar = (re) => [...new Set([...texto.matchAll(re)].map((m) => resolver(m[2], pasta)).filter(Boolean))];
      const css = e.endsWith('.css');
      lidos.set(e, { arquivo, tamanho: s.size, data: s.mtimeMs, conteudo: hash(bruto), refs: achar(ENDERECO).sort(), estaticos: achar(css ? IMPORT_CSS : IMPORT), tardios: css ? [] : achar(IMPORT_TARDIO) });
      mudou = true;
    }
    if (!mudou) return;
    const novas = new Map();
    for (const comp of componentes([...lidos.keys()].sort(), (e) => lidos.get(e).refs.filter((r) => lidos.has(r)))) {
      const dentro = new Set(comp), h = createHash('sha256');
      for (const e of comp.sort()) {
        h.update(`${e}\0${lidos.get(e).conteudo}\n`);
        // Quem é citado e não existe entra como `-`: se aparecer depois, quem o cita passa a sair com outro `?v=`.
        for (const r of lidos.get(e).refs) if (!dentro.has(r)) h.update(`>${r}\0${novas.get(r) ?? '-'}\n`);
      }
      const v = h.digest('hex').slice(0, 12);
      for (const e of comp) novas.set(e, v);
    }
    versoes = novas; fechos = new Map();
  };
  const atualizar = () => { if (agora() >= ate) { calcular(); ate = agora() + validadeMs; } return versoes; };

  return {
    // A versão de um endereço (/x.mjs), ou null se ele não é um arquivo servido daqui.
    versao: (caminho) => atualizar().get(semCodigo(caminho)) ?? null,
    // Põe em cada endereço local do texto (HTML, JS ou CSS) o `?v=` DAQUELE arquivo. `base`: o endereço de quem é o
    // texto, para resolver o `./x.mjs`. Endereço que não existe fica como está (e sai `no-store`).
    marcar: (texto, base = '/') => {
      const v = atualizar(), pasta = base.slice(0, base.lastIndexOf('/') + 1) || '/';
      return String(texto).replace(ENDERECO, (tudo, aspa, endereco) => {
        const n = v.get(resolver(endereco, pasta));
        return n ? `${aspa}${endereco}?v=${n}` : tudo;
      });
    },
    // Tudo o que o navegador buscaria em cascata a partir destes arquivos (os `import` dos `import`, o `@import` do CSS), sem
    // eles mesmos: a página pede isso de uma vez (pagina-adiantada.mjs). Os textos do idioma são import() no idioma.mjs:
    // entram só os do idioma da pessoa, na frente, porque todo módulo com texto espera por eles.
    fecho: (entradas, idioma = null) => {
      atualizar();
      const chave = `${idioma}|${entradas.join('|')}`;
      if (fechos.has(chave)) return fechos.get(chave);
      const vistos = new Set(entradas), saida = [], doIdioma = [];
      const visitar = (lista, onde) => {
        const novos = lista.filter((e) => !vistos.has(e) && lidos.has(e));
        for (const e of novos) { vistos.add(e); onde.push(e); }
        for (const e of novos) seguir(e, onde);
      };
      const seguir = (e, onde) => {
        const a = lidos.get(e); if (!a) return;
        visitar(a.estaticos, onde);
        if (idioma) visitar(a.tardios.filter((t) => t.startsWith(`/idiomas/${idioma}.`) || t.startsWith(`/idiomas/${idioma}-`)), doIdioma);
      };
      for (const e of entradas) seguir(e, saida);
      const lista = [...doIdioma, ...saida];
      fechos.set(chave, lista);
      return lista;
    },
    // Uma versão para o painel inteiro: muda quando muda qualquer arquivo servido. A página aberta a guarda (trilho.html)
    // e pergunta a de agora em /api/versao-painel: diferente, o servidor subiu outra versão e a página ficou velha.
    geral: () => {
      const h = createHash('sha256');
      for (const [e, n] of [...atualizar()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) h.update(`${e}\0${n}\n`);
      return h.digest('hex').slice(0, 12);
    },
    // O pedido deste arquivo veio com a versão de agora? Só então pode ficar guardado.
    daVersaoAtual: (caminho, query) => {
      const n = atualizar().get(semCodigo(caminho));
      return Boolean(n) && new URLSearchParams(query ?? '').get('v') === n;
    },
  };
}
