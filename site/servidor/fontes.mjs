// Adicionar fonte pelo painel: busca o app, leva ao login do próprio app e, depois, libera só as tools de leitura.
import { writeFileSync, renameSync, rmSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { erro } from './skills.mjs';
import { gravarAtomico } from '../../ops/comum/util.mjs';
import { lerIntegracoes, validarIntegracoes, ehLeituraComposio, ehEscritaComposio } from '../../ops/conexoes/integracoes.mjs';
import { descobrirEscritas, descobrirLeituras, lerCatalogo, salvarCatalogo, chamarComposio, removerToolkit, removerConta, CATALOGO, nomeToolkit, baixarMarcas } from '../../ops/conexoes/composio.mjs';
import { buscarNoRegistro, buscarNaComposio, conectarNaComposio, baixarMarcaFonte, marcaDaFonte, pastaFontes } from '../../ops/conexoes/fontes-busca.mjs';
import { iniciarLogin, trocarCodigo, lerConexao, gravarConexao, temConexao, arquivoConexao } from '../../ops/conexoes/mcp-login.mjs';
import { clienteMcp, cabecalhoDaConexao, listarTools, soLeitura } from '../../ops/conexoes/mcp-conexao.mjs';
import { gravarTokenNavegador, apagarTokenNavegador, limparTokenNavegador, TOKEN_NAVEGADOR } from '../../ops/conexoes/navegador-mcp.mjs';
import { arquivoIntegracoes } from "../../ops/comum/caminhos.mjs";
import { moduloLigado } from '../../ops/comum/cliente.mjs';
import { EMPRESA, registrarPendente, desfazerPendente, apelidoLivre } from '../../ops/conexoes/composio-donas.mjs';

const ID = /^[a-z][a-z0-9_]{1,30}$/;
export const resumirTools = tools => {
  const nomes = tools.map(t => String(t.title ?? t.annotations?.title ?? t.name).replaceAll('_', ' ').toLowerCase());
  return nomes.length ? `O agente vai poder: ${nomes.slice(0, 4).join(', ')}${nomes.length > 4 ? ` e mais ${nomes.length - 4}` : ''}.` : '';
};

// Título da tool para a tela: o título do app quando existe, senão o nome com - e _ virando espaço.
export const humanizarTool = t => { const x = String(t.title ?? t.annotations?.title ?? t.name ?? '').trim().replace(/[-_]+/g, ' ').replace(/\s+/g, ' '); return x.charAt(0).toUpperCase() + x.slice(1); };

export function criarFontes({ raiz, env = process.env, buscar = fetch, buscarMarcas, agora = Date.now, pausa }) {
  const achados = new Map(), pendentes = new Map();
  const composio = () => chamarComposio({ raiz, env, buscar });
  // 'navegador' é o arquivo do token da extensão (ops/conexoes/navegador-mcp.mjs): nenhuma fonte de login usa esse nome.
  const id = v => { if (typeof v !== 'string' || !ID.test(v) || v === 'navegador') throw erro(400, 'Fonte inválida.'); return v; };
  const rpcDe = nome => { const c = lerConexao(raiz, nome); return { c, rpc: clienteMcp({ url: c.url, buscar, ...cabecalhoDaConexao({ raiz, nome, buscar, agora }) }) }; };
  const lerTools = async nome => { try { return soLeitura(await listarTools(rpcDe(nome).rpc)); } catch (e) { throw erro(502, e.message || 'Não foi possível ler as ferramentas do app.'); } };

  async function procurar({ nome }) {
    if (typeof nome !== 'string' || nome.trim().length < 2 || nome.length > 40) throw erro(400, 'Digite o nome do app.');
    const chamar = composio();
    const [reg, com] = await Promise.allSettled([buscarNoRegistro({ nome: nome.trim(), raiz, agora, buscar, pausa }), chamar ? buscarNaComposio({ nome, chamar }) : null]);
    if (reg.status === 'rejected' && !com.value) throw reg.reason;
    const oficial = reg.value;
    if (oficial) {
      achados.set(oficial.id, { tipo: 'mcp', ...oficial });
      return { achado: true, tipo: 'mcp', id: oficial.id, nome: oficial.nome, selo: 'oficial', marca: await baixarMarcaFonte({ raiz, id: oficial.id, icone: oficial.icone, dominio: oficial.dominio, buscar: buscarMarcas ?? buscar }) ?? null };
    }
    const c = com.value;
    if (!c) return { achado: false, mensagem: 'Ainda não dá para conectar este app pelo painel.' };
    achados.set(c.id, { tipo: 'composio', ...c });
    await baixarMarcas({ raiz, slugs: [c.id], buscar: buscarMarcas });
    return { achado: true, tipo: 'composio', id: c.id, nome: c.nome, selo: 'via Composio', marca: marcaDaFonte(raiz, c.id) ?? `/marcas/composio/${c.id}.svg` };
  }

  // Só o erro "apelido já usado" (400 de apelidoLivre) vale como ocupado; qualquer outro (registro ilegível) sobe.
  const apelidoDisponivel = (toolkit, apelido) => { try { apelidoLivre(raiz, toolkit, apelido); return true; } catch (e) { if (e?.status === 400) return false; throw e; } };

  async function entrar({ id: ident, url, nome }, redirect) {
    let a;
    if (typeof url === 'string') {
      if (!/^https:\/\/[^\s]+$/.test(url) || typeof nome !== 'string' || !ID.test(ident)) throw erro(400, 'Endereço ou nome inválido.');
      a = { tipo: 'mcp', id: ident, nome, url };
      achados.set(ident, a);
    } else a = achados.get(id(ident));
    if (!a) throw erro(404, 'Busque o app de novo.');
    if (a.tipo === 'composio') {
      const chamar = composio();
      if (!chamar) throw erro(400, 'A Composio não está configurada.');
      if (!moduloLigado('pessoas', raiz)) return { url: await conectarNaComposio({ toolkit: a.id, chamar }) };
      // Primeira ligação pelo "Conectar um app": conta da empresa, com o nome do app de apelido (o painel tem "Adicionar outra conta" para as pessoais).
      let apelido = nomeToolkit(a.id);
      for (let n = 2; !apelidoDisponivel(a.id, apelido); n++) {
        if (n > 50) throw erro(400, 'Já há contas demais neste app. Remova alguma antes de conectar outra.');
        apelido = `${nomeToolkit(a.id)} ${n}`;
      }
      registrarPendente(raiz, { toolkit: a.id, apelido, dona: EMPRESA });
      try { return { url: await conectarNaComposio({ toolkit: a.id, chamar, apelido }) }; } catch (e) { desfazerPendente(raiz, { toolkit: a.id, apelido }); throw e; }
    }
    try {
      const l = await iniciarLogin({ url: a.url, redirect, buscar });
      if (l.oauth) { for (const [s, p] of pendentes) if (p.expira < agora()) pendentes.delete(s); pendentes.set(l.pendente.state, { ...l.pendente, id: a.id, nome: a.nome, expira: agora() + 600_000 }); return { url: l.url }; }
      if (l.aberto) { gravarConexao(raiz, a.id, { url: a.url, nome: a.nome }); return { conectado: true, id: a.id }; }
      return { pedeToken: true, id: a.id };
    } catch (e) { throw e.status ? e : erro(400, e.message); }
  }

  async function guardarToken({ id: ident, token }) {
    const a = achados.get(id(ident));
    if (a?.tipo !== 'mcp' || typeof token !== 'string' || !/^[^\s]{8,4096}$/.test(token)) throw erro(400, 'Token inválido.');
    gravarConexao(raiz, a.id, { url: a.url, nome: a.nome, bearer: token });
    return { id: a.id };
  }

  // Navegador (Playwright no modo extensão): fonte fixa, só o token que a extensão do Chrome mostra.
  // Fica por perfil dono, e só vale depois que o gateway sobe de novo (a config é gerada na subida).
  async function guardarNavegador({ token }, pessoa) {
    const t = limparTokenNavegador(token);
    if (!TOKEN_NAVEGADOR.test(t)) throw erro(400, 'Token inválido. Copie o token que a extensão mostra no Chrome.');
    gravarTokenNavegador(raiz, pessoa, t);
    return { id: 'navegador', reiniciar: true };
  }

  async function retorno({ code, state }) {
    const p = pendentes.get(state);
    pendentes.delete(state);
    if (!p || p.expira < agora() || typeof code !== 'string' || !code) throw erro(400, 'Login expirado. Comece de novo pelo painel.');
    try { gravarConexao(raiz, p.id, { nome: p.nome, ...await trocarCodigo({ pendente: p, code, buscar, agora }) }); } catch (e) { throw erro(502, e.message); }
    return p.id;
  }

  const gravarIntegracoes = novo => gravarAtomico(arquivoIntegracoes(raiz), JSON.stringify(novo, null, 2) + '\n');
  // Tools de um app da Composio: o catálogo local; sem ele (app novo), a descoberta pergunta à Composio e guarda.
  // Catálogo de antes de 23 out 2026 só tem leituras: as escritas são buscadas uma vez por app (lista `_escritas`).
  const doToolkit = async nome => {
    if (!CATALOGO.includes(nome)) throw erro(404, 'App não encontrado.');
    let catalogo = lerCatalogo(raiz);
    const buscadas = Array.isArray(catalogo._escritas) ? catalogo._escritas : [];
    if (!catalogo[nome]?.length || !buscadas.includes(nome)) {
      const chamar = composio();
      if (!chamar) throw erro(400, 'A Composio não está configurada.');
      const guardadas = (catalogo[nome] ?? []).filter(t => !t.escrita);
      const leituras = guardadas.length ? guardadas : await descobrirLeituras({ chamar, toolkit: nome });
      if (!leituras.length) throw erro(502, 'Não foi possível ler as ferramentas do app.');
      const escritas = await descobrirEscritas({ chamar, toolkit: nome });
      catalogo = salvarCatalogo(raiz, { ...catalogo, [nome]: [...leituras, ...escritas], _escritas: [...new Set([...buscadas, nome])] });
    }
    return catalogo[nome].map(t => t.slug);
  };
  const daComposio = (t, nome) => ehLeituraComposio(t, nome) || ehEscritaComposio(t, nome);
  const ligadasDoToolkit = (atual, nome) => validarIntegracoes(atual).composio?.toolkits?.[nome] ?? [];
  const tituloDeToolkit = (slug, toolkit) => humanizarTool({ name: slug.slice(toolkit.length + 1).toLowerCase() });

  async function ferramentas({ id: ident, tipo = 'oauth' }) {
    const nome = id(ident);
    if (tipo === 'composio') {
      const slugs = (await doToolkit(nome)).filter(t => daComposio(t, nome));
      // App que nunca teve escolha salva entra com tudo ligado e já gravado: o Gustavo quer o app completo ao conectar.
      // As escritas continuam pedindo "sim" na conversa (ops/aprovacao/aprovacao.mjs). Depois do primeiro save, vale o que ele marcar.
      let salvas = ligadasDoToolkit(lerIntegracoes(raiz), nome);
      if (!salvas.length && slugs.length) { await ligar({ id: nome, tipo, tools: slugs }); salvas = slugs; }
      const ligadas = new Set(salvas);
      return { id: nome, nome: nomeToolkit(nome), marca: marcaDaFonte(raiz, nome) ?? null, ferramentas: slugs.map(t => ({ nome: t, titulo: tituloDeToolkit(t, nome), ligada: ligadas.has(t), ...(ehLeituraComposio(t, nome) ? {} : { escrita: true }) })) };
    }
    if (!temConexao(raiz, nome)) throw erro(404, 'Entre no app primeiro.');
    const tools = await lerTools(nome), atual = lerIntegracoes(raiz)[nome], ligadas = new Set(atual?.tools ?? []);
    return { id: nome, nome: String(lerConexao(raiz, nome).nome ?? nome), marca: marcaDaFonte(raiz, nome) ?? null, resumo: resumirTools(tools), ferramentas: tools.map(t => ({ nome: t.name, titulo: humanizarTool(t), ligada: atual ? ligadas.has(t.name) : true })) };
  }

  // Quais tools de leitura de um app valem: grava só as que passam na regra de leitura (Composio) ou que o app oferece como leitura (login próprio).
  async function ligar({ id: ident, tipo = 'oauth', tools }) {
    const nome = id(ident);
    if (!Array.isArray(tools) || tools.length > 500 || tools.some(t => typeof t !== 'string')) throw erro(400, 'Lista de ferramentas inválida.');
    const atual = lerIntegracoes(raiz), escolhidas = [...new Set(tools)].sort();
    let novo;
    if (tipo === 'composio') {
      const validas = new Set(await doToolkit(nome));
      if (escolhidas.some(t => !validas.has(t) || !daComposio(t, nome))) throw erro(400, 'Só ferramentas do próprio app podem ser ligadas.');
      if (!atual.composio) throw erro(400, 'A Composio não está configurada.');
      const { tools: _, toolkits: __, ...resto } = atual.composio, toolkits = { ...(validarIntegracoes(atual).composio?.toolkits ?? {}), [nome]: escolhidas };
      if (!escolhidas.length) delete toolkits[nome];
      if (!Object.keys(toolkits).length) throw erro(400, 'Deixe ao menos uma ferramenta ligada.'); // a 3.2 troca este fluxo
      novo = { ...atual, composio: { ...resto, toolkits } };
    } else {
      if (tipo !== 'oauth' || atual[nome]?.login !== 'oauth') throw erro(400, 'Esta fonte não foi conectada pelo painel.');
      const validas = new Set((await lerTools(nome)).map(t => t.name));
      if (escolhidas.some(t => !validas.has(t))) throw erro(400, 'Só ferramentas de leitura do app podem ser ligadas.');
      novo = { ...atual, [nome]: { ...atual[nome], tools: escolhidas } };
    }
    try { validarIntegracoes(novo); } catch { throw erro(400, 'Deixe ao menos uma ferramenta ligada.'); }
    gravarIntegracoes(novo);
    return { id: nome, ligadas: escolhidas.length };
  }

  async function confirmar({ id: ident }) {
    const nome = id(ident), tools = await lerTools(nome);
    if (!tools.length) throw erro(400, 'Este app não tem ferramentas de leitura para liberar.');
    const atual = lerIntegracoes(raiz);
    if (atual[nome] && atual[nome].login !== 'oauth') throw erro(409, 'Já existe uma integração com esse nome.');
    const novo = { ...atual, [nome]: { ativa: true, login: 'oauth', nome: String(lerConexao(raiz, nome).nome ?? nome).replace(/[\n<>]/g, '').slice(0, 40) || nome, url: lerConexao(raiz, nome).url, tools: tools.map(t => t.name).sort() } };
    try { validarIntegracoes(novo); } catch { throw erro(400, 'Não foi possível liberar essas ferramentas.'); }
    const arq = arquivoIntegracoes(raiz);
    gravarAtomico(arq, JSON.stringify(novo, null, 2) + '\n');
    return { id: nome, liberadas: novo[nome].tools.length };
  }

  // Cancelar: joga fora só o token pendente; fonte já liberada em integracoes.json não se descarta por aqui.
  async function descartar({ id: ident }) {
    const nome = id(ident);
    if (lerIntegracoes(raiz)[nome]) throw erro(409, 'Esta fonte já está conectada.');
    rmSync(arquivoConexao(raiz, nome), { force: true });
    return { id: nome };
  }

  // Remover: tira só esta fonte (login oauth) do integracoes.json, apaga token e marca; revogar o token é só tentativa.
  // tipo 'composio': desconecta o app na Composio (id precisa estar em `lista`, as contas mostradas); 'integracao': tira do integracoes.json uma entrada que não é oauth.
  // 'navegador': apaga o token do perfil dono (`pessoa`); a fonte continua na lista, sem token.
  async function remover({ id: ident, tipo = 'oauth', conta }, lista = [], pessoa) {
    if (tipo === 'navegador') {
      if (ident !== 'navegador') throw erro(400, 'Fonte inválida.');
      if (!apagarTokenNavegador(raiz, pessoa)) throw erro(404, 'O navegador não tem token salvo.');
      return { id: 'navegador', tipo, reiniciar: true };
    }
    const nome = id(ident), atual = lerIntegracoes(raiz);
    if (tipo === 'composio') {
      // Com `conta` (lista por conta, módulo de pessoas ligado): uma conta só, pelo id; as outras do mesmo app ficam.
      // `lista` já vem filtrada para quem pede. Sem `conta`: o app inteiro, como antes.
      // Desligado, `conta` é ignorada: sempre o app inteiro.
      const porConta = conta !== undefined && moduloLigado('pessoas', raiz);
      if (!lista.some(c => c.toolkit === nome && (!porConta || c.id === conta))) throw erro(404, 'Esta conta não está ligada na Composio.');
      const chamar = composio();
      if (!chamar) throw erro(400, 'A Composio não está configurada.');
      if (porConta) {
        try { await removerConta(chamar, nome, conta); } catch (e) { throw erro(502, e.message || 'A Composio não removeu a conta.'); }
        return { id: nome, tipo, conta };
      }
      try { await removerToolkit(chamar, nome); } catch (e) { throw erro(502, e.message || 'A Composio não removeu a conta.'); }
      return { id: nome, tipo };
    }
    if (tipo === 'integracao') {
      if (!atual[nome] || atual[nome].login === 'oauth') throw erro(400, 'Esta fonte não pode ser removida.');
      const { [nome]: _, ...resto } = atual, arq = arquivoIntegracoes(raiz);
      gravarAtomico(arq, JSON.stringify(resto, null, 2) + '\n');
      return { id: nome, tipo };
    }
    if (tipo !== 'oauth') throw erro(400, 'Tipo inválido.');
    if (atual[nome]?.login !== 'oauth') throw erro(400, 'Esta fonte não foi conectada pelo painel.');
    let revogado = false;
    try {
      const c = lerConexao(raiz, nome), token = c.refresh ?? c.access;
      if (c.revogacao && token && c.clientId) {
        const r = await buscar(c.revogacao, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token, client_id: c.clientId, ...(c.clientSecret ? { client_secret: c.clientSecret } : {}) }), signal: AbortSignal.timeout(5000) });
        revogado = !!r?.ok;
      }
    } catch {}
    const { [nome]: _, ...resto } = atual;
    const arq = arquivoIntegracoes(raiz);
    gravarAtomico(arq, JSON.stringify(resto, null, 2) + '\n');
    rmSync(arquivoConexao(raiz, nome), { force: true });
    const marcas = pastaFontes(raiz);
    try { for (const f of readdirSync(marcas)) if (/^[a-z0-9_]+\.(svg|png|ico)$/.test(f) && f.slice(0, f.lastIndexOf('.')) === nome) rmSync(join(marcas, f), { force: true }); } catch {}
    return { id: nome, revogado };
  }

  return { remover, descartar, procurar, entrar, guardarToken, guardarNavegador, retorno, ferramentas, ligar, confirmar };
}
