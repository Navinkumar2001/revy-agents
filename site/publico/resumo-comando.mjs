// O comando de shell de um passo ("Rodando um comando") dito em palavras de gente, para a linha do bloco de trabalho e a frase
// viva do topo: `node --test a b c` vira "Rodando testes · 3 arquivos". O comando inteiro continua no Trace e no "ver comando"
// da linha. Só cálculo, sem `document`. Vale para todo agente: olha só o texto do comando.

import { tx } from './idioma.mjs';
const MAX_CRU = 60;
const TESTE = /\.(test|spec)\.[cm]?[jt]sx?$/;

// Divide o comando nas partes de cima (`;`, `&&`, `||`, quebra de linha), sem entrar em aspas, $(...) nem heredoc. O que vem
// depois de um `<<'EOF'` até a linha EOF é o corpo do heredoc: não é comando.
function partes(cmd) {
  const fora = [];
  let atual = '', aspa = null, fundo = 0, heredoc = null;
  const linhas = String(cmd).split('\n');
  for (let n = 0; n < linhas.length; n++) {
    const linha = linhas[n];
    if (heredoc) { if (linha.trim() === heredoc) heredoc = null; continue; }
    for (let i = 0; i < linha.length; i++) {
      const ch = linha[i], dois = linha.slice(i, i + 2);
      if (aspa) { atual += ch; if (ch === '\\' && aspa === '"') { atual += linha[++i] ?? ''; } else if (ch === aspa) aspa = null; continue; }
      if (ch === '\\') { atual += ch + (linha[++i] ?? ''); continue; }
      if (ch === '"' || ch === "'") { aspa = ch; atual += ch; continue; }
      if (dois === '$(') { fundo++; atual += dois; i++; continue; }
      if (ch === ')' && fundo) { fundo--; atual += ch; continue; }
      if (!fundo && (dois === '&&' || dois === '||')) { fora.push(atual); atual = ''; i++; continue; }
      if (!fundo && ch === ';') { fora.push(atual); atual = ''; continue; }
      atual += ch;
    }
    const doc = /<<-?\s*['"]?(\w+)['"]?/.exec(linha);
    if (doc && !aspa) heredoc = doc[1];
    if (!aspa && !fundo) { fora.push(atual); atual = ''; } else atual += '\n';
  }
  fora.push(atual);
  return fora.map((p) => p.trim()).filter(Boolean);
}

// Uma parte sem o que é ruído para quem lê: o pipe e o que vem depois, os redirecionamentos, as variáveis na frente
// (`FOO=1 node`), os prefixos `timeout 300`, `env -u X`, `sudo`, `time`, `nice`.
function limpar(parte) {
  let p = parte;
  const pipe = cortarNoPipe(p); if (pipe != null) p = pipe;
  p = p.replace(/\s*\d?>>?\s*&?\s*\S+/g, '').replace(/\s*<<-?\s*['"]?\w+['"]?/g, '').replace(/\s*<\s*\S+/g, '');
  for (let antes = ''; antes !== p;) {
    antes = p;
    p = p.replace(/^(?:export\s+)?[A-Za-z_][A-Za-z0-9_]*=(?:"[^"]*"|'[^']*'|\S*)\s*/, '')
      .replace(/^timeout\s+(?:-\S+\s+)*\d+\w?\s+/, '')
      .replace(/^env(?:\s+-u\s+\S+|\s+-i|\s+[A-Za-z_]\w*=\S+)*\s+/, '')
      .replace(/^(?:sudo|time|nice|command|exec)\s+/, '');
  }
  return p.trim();
}
function cortarNoPipe(p) {
  let aspa = null;
  for (let i = 0; i < p.length; i++) {
    const ch = p[i];
    if (aspa) { if (ch === aspa) aspa = null; continue; }
    if (ch === '"' || ch === "'") { aspa = ch; continue; }
    if (ch === '|' && p[i + 1] !== '|') return p.slice(0, i);
  }
  return null;
}
const palavras = (p) => p.match(/"[^"]*"|'[^']*'|\S+/g) ?? [];
const semAspas = (w) => w.replace(/^["']|["']$/g, '');
const nome = (caminho) => semAspas(caminho).split('/').pop();
const arquivosDeTeste = (ws) => ws.map(semAspas).filter((w) => TESTE.test(w) || /\*/.test(w) && /test/.test(w));

// O que conta como "não é o trabalho": entrar na pasta, exportar, ecoar um separador, esperar.
const RUIDO = /^(cd|pushd|popd|export|echo|printf|true|:|sleep|set|source|\.|clear)\b/;

// Cada regra lê uma parte limpa e devolve { frase, detalhe?, peso }. O peso escolhe a principal quando há várias: o teste
// ganha da instalação, que ganha do resto (o primeiro na ordem, entre os do mesmo peso).
function ler(p) {
  const ws = palavras(p), [c0 = '', c1 = '', c2 = ''] = ws.map(semAspas);
  if (!c0) return null;
  // for f in a.test.mjs b.test.mjs; do ... — o laço de arquivos de teste
  if (c0 === 'for') {
    const lista = ws.slice(3).map(semAspas).filter((w) => w !== 'do' && !w.startsWith('do ') && w !== ';');
    const fim = lista.findIndex((w) => w === 'do' || w.endsWith(';'));
    const itens = (fim >= 0 ? lista.slice(0, fim + 1) : lista).map((w) => w.replace(/;$/, '')).filter(Boolean);
    const testes = arquivosDeTeste(itens);
    if (testes.length && /node\s+--test|npm\s+(run\s+)?test|vitest|jest|mocha|playwright/.test(p) || testes.length === itens.length && testes.length) return testesDe(testes, 3);
    return null;
  }
  if (c0 === 'node' && ws.some((w) => w === '--test' || w.startsWith('--test'))) return testesDe(arquivosDeTeste(ws), 3);
  if ((c0 === 'npm' || c0 === 'pnpm' || c0 === 'yarn') && (c1 === 'test' || c1 === 't' || (c1 === 'run' || c1 === '-s') && /^test/.test(ws.map(semAspas).find((w, i) => i > 1 && !w.startsWith('-')) ?? ''))) return { frase: tx('Rodando testes'), peso: 3 };
  if ((c0 === 'npx' || c0 === 'pnpx') && c1 === 'playwright' && c2 === 'test') return testesDe(arquivosDeTeste(ws), 3, tx('Rodando testes de tela'));
  if (/^(vitest|jest|mocha|pytest)$/.test(c0) || c0 === 'python3' && c1 === '-m' && c2 === 'pytest') return testesDe(arquivosDeTeste(ws), 3);
  if ((c0 === 'npm' || c0 === 'pnpm' || c0 === 'yarn') && /^(ci|i|install|add)$/.test(c1)) return { frase: tx('Instalando dependências'), peso: 2 };
  if (c0 === 'pip' || c0 === 'pip3' || c0 === 'python3' && c1 === '-m' && c2 === 'pip') return /install/.test(p) ? { frase: tx('Instalando dependências'), peso: 2 } : null;
  if ((c0 === 'npm' || c0 === 'pnpm') && (c1 === 'run' || c1 === '-s')) {
    const script = ws.map(semAspas).slice(2).find((w) => !w.startsWith('-')) ?? '';
    if (/lint/.test(script)) return { frase: tx('Conferindo o estilo do código'), peso: 1 };
    if (/build/.test(script)) return { frase: tx('Montando o projeto'), peso: 1 };
    return script ? { frase: tx('Rodando um script'), detalhe: script, peso: 1 } : null;
  }
  if (c0 === 'eslint' || c0 === 'npx' && c1 === 'eslint') return { frase: tx('Conferindo o estilo do código'), peso: 1 };
  if ((c0 === 'ls' || c0 === 'test') && ws.some((w) => /node_modules/.test(w))) return { frase: tx('Conferindo as dependências'), peso: 0 };
  if (c0 === 'git') {
    const sub = ws.map(semAspas).slice(1).find((w, i, l) => !w.startsWith('-') && l[i - 1] !== '-C') ?? '';
    if (/^(diff|status|log|show|ls-files|rev-parse|merge-base|shortlog|blame)$/.test(sub)) return { frase: tx('Conferindo o que mudou'), peso: 1 };
    if (/^(fetch|pull)$/.test(sub)) return { frase: tx('Atualizando do GitHub'), peso: 1 };
    if (/^(add|commit|stash|restore|reset|checkout|switch|worktree|cherry-pick|revert|rebase|merge)$/.test(sub)) return { frase: tx('Mexendo no git'), detalhe: sub, peso: 1 };
    if (sub === 'push') return { frase: tx('Mandando para o GitHub'), peso: 1 };
    if (sub === 'clone') return { frase: tx('Baixando o repositório'), peso: 1 };
    return { frase: tx('Usando o git'), detalhe: sub, peso: 0 };
  }
  if (c0 === 'gh') {
    if (c1 === 'pr' && c2 === 'create') return { frase: tx('Abrindo a PR'), peso: 1 };
    if (c1 === 'pr' || c1 === 'run' || c1 === 'api') return { frase: tx('Olhando o GitHub'), peso: 1 };
    return { frase: tx('Olhando o GitHub'), peso: 0 };
  }
  if (/^(grep|rg|find|fd|ag)$/.test(c0)) return { frase: tx('Procurando nos arquivos'), peso: 0 };
  if (/^(cat|head|tail|sed|less|wc|awk|jq|nl|stat|file)$/.test(c0) || c0 === 'ls') return { frase: tx('Lendo arquivos'), peso: 0 };
  if (c0 === 'python3' || c0 === 'python') return { frase: tx('Rodando um script'), detalhe: ws.length > 1 && c1 !== '-' && c1 !== '-c' ? nome(c1) : tx('Python'), peso: 0 };
  if (c0 === 'node' && (c1 === '-e' || c1 === '--eval' || c1 === '-p')) return { frase: tx('Rodando um script'), detalhe: tx('Node'), peso: 0 };
  if (/^(systemctl|journalctl|ps|pgrep|free|df|uptime|top)$/.test(c0)) return { frase: tx('Olhando o servidor'), peso: 0 };
  if (c0 === 'curl' || c0 === 'wget') return { frase: tx('Chamando um endereço'), peso: 0 };
  if (/^(rm|mkdir|cp|mv|touch|ln|chmod)$/.test(c0)) return { frase: tx('Mexendo nos arquivos'), peso: 0 };
  return null;
}
function testesDe(arquivos, peso, frase = tx('Rodando testes')) {
  const unicos = [...new Set(arquivos)];
  if (!unicos.length) return { frase, peso, arquivos: [] };
  return { ...contarTestes(unicos, frase), peso, arquivos: unicos };
}
function contarTestes(unicos, frase) {
  if (unicos.length === 1 && !/\*/.test(unicos[0])) return { frase, detalhe: nome(unicos[0]) };
  if (unicos.some((a) => /\*/.test(a))) return { frase, detalhe: unicos.length === 1 ? nome(unicos[0]) : tx`${unicos.length} grupos de arquivos` };
  return { frase, detalhe: tx`${unicos.length} arquivos` };
}

// `cmd`: o comando como o passo o guardou. Devolve { frase, detalhe } (detalhe pode ser ''). Comando que nenhuma regra lê: a
// frase fica "Rodando um comando" e o detalhe é o primeiro comando de verdade, sem redirecionamento nem pipe, cortado.
export function resumirComando(cmd) {
  const texto = typeof cmd === 'string' ? cmd.trim() : '';
  if (!texto) return { frase: tx('Rodando um comando'), detalhe: '' };
  const limpas = partes(texto).map(limpar).filter(Boolean);
  // O laço `for` cai em partes ("for f in a b", "do node --test $f", "done"): junta de volta para a regra do laço ler.
  const juntas = [];
  for (let i = 0; i < limpas.length; i++) {
    if (/^for\s/.test(limpas[i])) { let j = i; const bloco = []; while (j < limpas.length) { bloco.push(limpas[j]); if (/^done\b/.test(limpas[j])) break; j++; } juntas.push(bloco.join('; ')); i = j; }
    else if (!/^(do|done|then|fi|else)\b/.test(limpas[i])) juntas.push(limpas[i]);
    else juntas.push(limpas[i].replace(/^(do|then|else)\s+/, ''));
  }
  const uteis = juntas.filter((p) => p && !RUIDO.test(p) && !/^(done|fi)$/.test(p));
  const lidas = uteis.map(ler).filter(Boolean);
  // Leitura fraca (peso 0: ls, cat, grep) de uma parte do meio não toma o lugar do primeiro comando que nenhuma regra lê.
  const fraco = !lidas.some((l) => l.peso > 0) && uteis.length && !ler(uteis[0]);
  if (lidas.length && !fraco) {
    const melhor = lidas.reduce((a, b) => (b.peso > a.peso ? b : a));
    // Vários `node --test` seguidos: os arquivos de todos contam juntos.
    const todos = [...new Set(lidas.filter((l) => l.arquivos && l.frase === melhor.frase).flatMap((l) => l.arquivos))];
    if (melhor.arquivos && todos.length > 1) return contarTestes(todos, melhor.frase);
    return { frase: melhor.frase, detalhe: melhor.detalhe ?? '' };
  }
  // Só entrou numa pasta (o `cd` sozinho): diz qual.
  if (!uteis.length && /^cd\s+\S/.test(juntas[0] ?? '')) return { frase: tx('Entrando na pasta'), detalhe: nome(palavras(juntas[0])[1].replace(/\/+$/, '')) };
  const primeiro = (uteis[0] ?? juntas[0] ?? texto.split('\n')[0]).replace(/\s+/g, ' ').trim();
  return { frase: tx('Rodando um comando'), detalhe: primeiro.length > MAX_CRU ? `${primeiro.slice(0, MAX_CRU - 1).trimEnd()}…` : primeiro };
}
