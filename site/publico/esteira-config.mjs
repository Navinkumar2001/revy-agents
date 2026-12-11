// Configurar do Desenvolvedor: etapas, repos e freios da esteira. `montarEsteira` desenha as três seções e devolve o que salvar.
import { escapar } from './personagens.mjs';

const ETAPAS = [['grill', 'Grill'], ['produto', 'Produto'], ['design', 'Design'], ['dev', 'Código'], ['qa', 'QA'], ['review', 'Review'], ['seguranca', 'Segurança']];
// Sem `opcoes.etapasNoAr` (servidor antigo), vale a lista de antes: design, QA, Review e Segurança chegam depois.
const NO_AR_ANTES = ['grill', 'produto', 'dev'];
const FREIOS = [['voltas', 'Voltas', 20], ['semProgresso', 'Voltas sem mudança', 20], ['mesmaFalha', 'Mesma falha', 20], ['processos', 'Cards ao mesmo tempo', 4]];
const LIMITE = 1000;

const opcaoHtml = (valor, rotulo, sel) => `<option value="${escapar(valor)}"${valor === sel ? ' selected' : ''}>${escapar(rotulo)}</option>`;
const comOQueTem = (lista, atual) => (atual && !lista.includes(atual) ? [atual, ...lista] : lista);

export function montarEsteira({ raiz, esteira, opcoes, aoMudar }) {
  const padrao = opcoes.esteiraPadrao ?? {};
  const etapas = { ...padrao.etapas, ...esteira?.etapas };
  // Ainda sem skill pronta (fora de etapasNoAr): aparecem desligadas e travadas.
  const noAr = new Set(Array.isArray(opcoes.etapasNoAr) ? opcoes.etapasNoAr : NO_AR_ANTES);
  const DEPOIS = new Set(ETAPAS.map(([id]) => id).filter((id) => !noAr.has(id)));
  for (const e of DEPOIS) etapas[e] = false;
  const freios = { ...padrao.freios, ...esteira?.freios };
  let repos = (esteira?.repos ?? padrao.repos ?? []).map((r) => ({ ...r }));
  const original = opcoes.comandos ?? {};
  // Checagem e Preparo por projeto; `base` é o que o painel leu, para só mandar o que mudou.
  const texto = {};
  const doProjeto = (p) => (texto[p] ??= { ...(original[p] ?? { checagem: '', preparo: '' }) });
  const contas = opcoes.contasClaude ?? [];

  raiz.classList.add('esteira-config');
  const linhaRepo = (r, i) => {
    const c = doProjeto(r.projeto);
    return `<li class="es-repo" data-i="${i}"><div class="es-repo-topo">
<label class="campo-m">Repo<input data-es="repo" maxlength="${LIMITE}" autocomplete="off" placeholder="dono/nome" value="${escapar(r.repo)}"></label>
<label class="campo-m">Projeto<select data-es="projeto">${opcaoHtml('', 'Escolha', r.projeto)}${comOQueTem(opcoes.projetos ?? [], r.projeto).map((p) => opcaoHtml(p, p, r.projeto)).join('')}</select></label>
<label class="campo-m">Conta do Claude<select data-es="conta">${opcaoHtml('', 'Padrão', r.conta ?? '')}${comOQueTem(contas, r.conta).map((n) => opcaoHtml(n, n, r.conta)).join('')}</select></label>
<button type="button" class="acao fantasma" data-tirar="${i}">Tirar</button></div>
<label class="campo-m">Checagem<input data-es="checagem" maxlength="${LIMITE}" autocomplete="off" placeholder="npm test" value="${escapar(c.checagem)}"></label>
<label class="campo-m">Preparo<input data-es="preparo" maxlength="${LIMITE}" autocomplete="off" placeholder="npm ci" value="${escapar(c.preparo)}"></label></li>`;
  };
  const etapaHtml = ([id, nome]) => {
    const travada = DEPOIS.has(id);
    return `<li><div class="linha fixa"><span class="txt"><strong>${nome}</strong><small class="es-skills">${escapar((opcoes.skills?.[id] ?? []).join(', '))}</small></span>`
      + `${travada ? '<span class="es-tag">chega depois</span>' : ''}<button type="button" class="troca" role="switch" data-etapa="${id}" aria-checked="${etapas[id] === true}" aria-label="${nome}"${travada ? ' disabled' : ''}></button></div></li>`;
  };
  raiz.innerHTML = `<p class="es-nota">Roda com shell livre na VPS, sem sandbox.</p>
<div class="af-bloco vidro"><h2>Como ele trabalha</h2><ul class="linhas">${ETAPAS.map(etapaHtml).join('')}</ul></div>
<div class="af-bloco vidro"><h2>Repos</h2><ul class="linhas es-repos" data-es-lista></ul><button type="button" class="acao fantasma" data-es-add>Adicionar repo</button></div>
<div class="af-bloco vidro"><h2>Freios</h2><div class="es-freios">${FREIOS.map(([k, nome, max]) => `<label class="campo-m">${nome}<input type="number" min="1" max="${max}" step="1" data-freio="${k}" value="${freios[k]}"></label>`).join('')}</div></div>`;
  const lista = raiz.querySelector('[data-es-lista]');
  const desenharRepos = () => { lista.innerHTML = repos.map(linhaRepo).join('') || '<li><p class="vazio">Nenhum repo ainda.</p></li>'; };
  desenharRepos();

  raiz.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b || b.disabled) return;
    if (b.dataset.etapa) { etapas[b.dataset.etapa] = b.getAttribute('aria-checked') !== 'true'; b.setAttribute('aria-checked', String(etapas[b.dataset.etapa])); }
    else if (b.dataset.tirar !== undefined) { repos.splice(Number(b.dataset.tirar), 1); desenharRepos(); }
    else if (b.hasAttribute('data-es-add')) { repos.push({ repo: '', projeto: '' }); desenharRepos(); lista.querySelector('li:last-child [data-es=repo]')?.focus(); }
    else return;
    aoMudar?.();
  });
  const pegar = (e) => {
    const campo = e.target.dataset?.es, linha = e.target.closest('.es-repo');
    if (e.target.dataset?.freio) {
      // Campo vazio não vira 0: o freio fica com o valor anterior e o campo é marcado.
      const vazio = e.target.value.trim() === '' || !Number.isInteger(Number(e.target.value));
      e.target.setAttribute('aria-invalid', String(vazio));
      if (!vazio) freios[e.target.dataset.freio] = Number(e.target.value);
      if (e.type === 'change' && vazio) { e.target.value = freios[e.target.dataset.freio]; e.target.removeAttribute('aria-invalid'); }
      aoMudar?.(); return;
    }
    if (!campo || !linha) return;
    const r = repos[Number(linha.dataset.i)], v = e.target.value;
    if (campo === 'repo') r.repo = v;
    else if (campo === 'conta') { if (v) r.conta = v; else delete r.conta; }
    else if (campo === 'projeto') {
      r.projeto = v; const c = doProjeto(v);
      linha.querySelector('[data-es=checagem]').value = c.checagem; linha.querySelector('[data-es=preparo]').value = c.preparo;
    } else doProjeto(r.projeto)[campo] = v;
    aoMudar?.();
  };
  raiz.addEventListener('input', pegar);
  raiz.addEventListener('change', pegar);

  const montado = () => repos.filter((r) => r.repo.trim() || r.projeto).map((r) => ({ repo: r.repo.trim(), projeto: r.projeto, ...(r.conta && { conta: r.conta }) }));
  return {
    // `esteira` vai no salvar do agente; `comandos` (só o que mudou) vai depois, um POST por projeto, porque a rota só aceita pares já salvos.
    estado: () => ({
      esteira: { etapas: { ...etapas }, repos: montado(), freios: { ...freios } },
      comandos: montado().filter((r) => r.projeto).flatMap((r) => {
        const base = original[r.projeto] ?? { checagem: '', preparo: '' }, c = doProjeto(r.projeto);
        return c.checagem === base.checagem && c.preparo === base.preparo ? [] : [{ projeto: r.projeto, repo: r.repo, checagem: c.checagem, preparo: c.preparo }];
      }).filter((c, i, todos) => todos.findIndex((x) => x.projeto === c.projeto) === i),
    }),
    mostrar: (sim) => { raiz.hidden = !sim; },
    // Depois de salvar, o que está na tela passa a ser o que o painel tem.
    salvo: () => { for (const [p, c] of Object.entries(texto)) original[p] = { ...c }; },
    travar: (sim) => raiz.querySelectorAll('button,input,select').forEach((x) => {
      if (sim) { x.dataset.travado = x.disabled ? '' : '1'; x.disabled = true; } else if (x.dataset.travado === '1') { x.disabled = false; delete x.dataset.travado; }
    }),
  };
}
