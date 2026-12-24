// Adicionar fonte pelo painel: busca o app, leva ao login do próprio app e, depois, libera as tools (as de escrita saem como acao_ e pedem o "sim").
import { rmSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { erro } from './skills.mjs';
import { gravarAtomico } from '../../ops/comum/util.mjs';
import { lerIntegracoes, validarIntegracoes } from '../../ops/conexoes/integracoes.mjs';
import { chamarComposio, removerToolkit, removerConta, nomeToolkit, baixarMarcas, registrarApp } from '../../ops/conexoes/composio.mjs';
import { appDoCatalogo, semLoginPronto } from '../../ops/conexoes/composio-apps.mjs';
import { buscarNoRegistro, buscarNaComposio, conectarNaComposio, baixarMarcaFonte, marcaDaFonte, pastaFontes } from '../../ops/conexoes/fontes-busca.mjs';
import { buscaDoApp, iniciarLogin, trocarCodigo, lerConexao, gravarConexao, temConexao, arquivoConexao } from '../../ops/conexoes/mcp-login.mjs';
import { clienteMcp, cabecalhoDaConexao, listarTools, nomeExposto } from '../../ops/conexoes/mcp-conexao.mjs';
import { gravarTokenNavegador, apagarTokenNavegador, limparTokenNavegador, TOKEN_NAVEGADOR } from '../../ops/conexoes/navegador-mcp.mjs';
import { arquivoIntegracoes, NOMES_DO_PAINEL } from "../../ops/comum/caminhos.mjs";
import { moduloLigado } from '../../ops/comum/cliente.mjs';
import { EMPRESA, registrarPendente, desfazerPendente, apelidoLivre } from '../../ops/conexoes/composio-donas.mjs';

const ID = /^[a-z][a-z0-9_]{1,30}$/;
export const resumirTools = tools => {
  const nomes = tools.map(t => String(t.title ?? t.annotations?.title ?? t.name).replaceAll('_', ' ').toLowerCase());
  return nomes.length ? `O agente vai poder: ${nomes.slice(0, 4).join(', ')}${nomes.length > 4 ? ` e mais ${nomes.length - 4}` : ''}.` : '';
};

// Título da tool para a tela: o título do app quando existe, senão o nome com - e _ virando espaço.
export const humanizarTool = t => { const x = String(t.title ?? t.annotations?.title ?? t.name ?? '').trim().replace(/[-_]+/g, ' ').replace(/\s+/g, ' '); return x.charAt(0).toUpperCase() + x.slice(1); };

export function criarFontes({ raiz, env = process.env, buscar, buscarMarcas, agora = Date.now, pausa }) {
  const achados = new Map(), pendentes = new Map();
  const composio = () => chamarComposio({ raiz, env, buscar });
  const id = v => { if (typeof v !== 'string' || !ID.test(v) || NOMES_DO_PAINEL.has(v)) throw erro(400, 'Fonte inválida.'); return v; };
  const rpcDe = nome => { const c = lerConexao(raiz, nome); return { c, rpc: clienteMcp({ url: c.url, ...cabecalhoDaConexao({ raiz, nome, buscar, agora }) }) }; };
  const lerTools = async nome => { try { return await listarTools(rpcDe(nome).rpc); } catch (e) { throw erro(502, e.message || 'Não foi possível ler as ferramentas do app.'); } };

  async function procurar({ nome }) {
    if (typeof nome !== 'string' || nome.trim().length < 2 || nome.length > 40) throw erro(400, 'Digite o nome do app.');
    // Composio primeiro: se ela acha o app, o registro nem é consultado. Só cai no login direto quando ela não acha ou não está ligada.
    let c = null;
    try { const chamar = composio(); if (chamar) c = await buscarNaComposio({ nome, chamar }); } catch {}
    if (c) {
      achados.set(c.id, { tipo: 'composio', ...c });
      await baixarMarcas({ raiz, slugs: [c.id], buscar: buscarMarcas }).catch(() => {});
      return { achado: true, tipo: 'composio', id: c.id, nome: c.nome, selo: 'via Composio', ...(semLoginPronto(raiz, c.id) && { semLogin: true }), marca: marcaDaFonte(raiz, c.id) ?? `/marcas/composio/${c.id}.svg` };
    }
    const oficial = await buscarNoRegistro({ nome: nome.trim(), raiz, agora, buscar, pausa });
    if (oficial) {
      achados.set(oficial.id, { tipo: 'mcp', ...oficial, doCatalogo: true });
      return { achado: true, tipo: 'mcp', id: oficial.id, nome: oficial.nome, selo: 'oficial', marca: await baixarMarcaFonte({ raiz, id: oficial.id, icone: oficial.icone, dominio: oficial.dominio, buscar: buscarMarcas ?? buscar }) ?? null };
    }
    return { achado: false, mensagem: 'Ainda não dá para conectar este app pelo painel.' };
  }

  // Só o erro "apelido já usado" (400 de apelidoLivre) vale como ocupado; qualquer outro (registro ilegível) sobe.
  const apelidoDisponivel = (toolkit, apelido) => { try { apelidoLivre(raiz, toolkit, apelido); return true; } catch (e) { if (e?.status === 400) return false; throw e; } };

  async function entrar({ id: ident, url, nome, catalogo }, redirect, idioma) {
    let a;
    if (typeof url === 'string') {
      if (!/^https:\/\/[^\s]+$/.test(url) || typeof nome !== 'string' || !ID.test(ident) || NOMES_DO_PAINEL.has(ident)) throw erro(400, 'Endereço ou nome inválido.');
      a = { tipo: 'mcp', id: ident, nome, url };
      achados.set(ident, a);
    } else if (catalogo === true) {
      // "Conectar" do catálogo da tela: o app vem da lista da Composio que a tela mostrou, sem a busca por nome.
      const app = appDoCatalogo(raiz, ident, idioma);
      if (!app) throw erro(404, 'Este app saiu do catálogo. Busque pelo nome.');
      a = { tipo: 'composio', id: app.id, nome: app.nome };
      achados.set(app.id, a);
    } else a = achados.get(id(ident));
    if (!a) throw erro(404, 'Busque o app de novo.');
    if (a.tipo === 'composio') {
      const chamar = composio();
      if (!chamar) throw erro(400, 'A Composio não está configurada.');
      // App fora da lista conhecida (achado no catálogo ou na busca): entra nela, senão a conta ligada não aparece.
      registrarApp(raiz, a.id, a.nome);
      const pedido = { toolkit: a.id, chamar, semLogin: semLoginPronto(raiz, a.id) };
      if (!moduloLigado('pessoas', raiz)) return { url: await conectarNaComposio(pedido) };
      // Primeira ligação pelo "Conectar um app": conta da empresa, com o nome do app de apelido (o painel tem "Adicionar outra conta" para as pessoais).
      let apelido = nomeToolkit(a.id);
      for (let n = 2; !apelidoDisponivel(a.id, apelido); n++) {
        if (n > 50) throw erro(400, 'Já há contas demais neste app. Remova alguma antes de conectar outra.');
        apelido = `${nomeToolkit(a.id)} ${n}`;
      }
      registrarPendente(raiz, { toolkit: a.id, apelido, dona: EMPRESA });
      try { return { url: await conectarNaComposio({ ...pedido, apelido }) }; } catch (e) { desfazerPendente(raiz, { toolkit: a.id, apelido }); throw e; }
    }
    try {
      const l = await iniciarLogin({ url: a.url, doCatalogo: a.doCatalogo, redirect, buscar });
      if (l.oauth) { for (const [s, p] of pendentes) if (p.expira < agora()) pendentes.delete(s); pendentes.set(l.pendente.state, { ...l.pendente, id: a.id, nome: a.nome, expira: agora() + 600_000 }); return { url: l.url }; }
      if (l.aberto) { gravarConexao(raiz, a.id, { url: a.url, doCatalogo: a.doCatalogo, nome: a.nome }); return { conectado: true, id: a.id }; }
      return { pedeToken: true, id: a.id };
    } catch (e) { throw e.status ? e : erro(400, e.message); }
  }

  async function guardarToken({ id: ident, token }) {
    const a = achados.get(id(ident));
    if (a?.tipo !== 'mcp' || typeof token !== 'string' || !/^[^\s]{8,4096}$/.test(token)) throw erro(400, 'Token inválido.');
    gravarConexao(raiz, a.id, { url: a.url, doCatalogo: a.doCatalogo, nome: a.nome, bearer: token });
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

  async function ferramentas({ id: ident }) {
    const nome = id(ident);
    if (!temConexao(raiz, nome)) throw erro(404, 'Entre no app primeiro.');
    const tools = await lerTools(nome), atual = lerIntegracoes(raiz)[nome], ligadas = new Set(atual?.tools ?? []);
    return { id: nome, nome: String(lerConexao(raiz, nome).nome ?? nome), marca: marcaDaFonte(raiz, nome) ?? null, resumo: resumirTools(tools), ferramentas: tools.map(t => ({ nome: nomeExposto(t), titulo: humanizarTool(t), ligada: atual ? ligadas.has(nomeExposto(t)) : true })) };
  }

  async function confirmar({ id: ident }) {
    const nome = id(ident), tools = await lerTools(nome);
    if (!tools.length) throw erro(400, 'Este app não tem ferramentas para liberar.');
    const atual = lerIntegracoes(raiz);
    if (atual[nome] && atual[nome].login !== 'oauth') throw erro(409, 'Já existe uma integração com esse nome.');
    const novo = { ...atual, [nome]: { ativa: true, login: 'oauth', nome: String(lerConexao(raiz, nome).nome ?? nome).replace(/[\n<>]/g, '').slice(0, 40) || nome, url: lerConexao(raiz, nome).url, tools: tools.map(nomeExposto).sort() } };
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
        const r = await buscaDoApp({ ...c, buscar })(c.revogacao, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token, client_id: c.clientId, ...(c.clientSecret ? { client_secret: c.clientSecret } : {}) }), signal: AbortSignal.timeout(5000) });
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

  return { remover, descartar, procurar, entrar, guardarToken, guardarNavegador, retorno, ferramentas, confirmar };
}
