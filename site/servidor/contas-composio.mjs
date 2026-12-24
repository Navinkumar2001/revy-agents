// Contas da Composio no painel: várias por app, cada uma da empresa ou de um dono (ops/conexoes/composio-donas.mjs).
// Só dono mexe. A dona pessoal é quem está logado e clicou. Quem não é dono não passa daqui (o servidor barra antes).
import { erro } from '../../ops/comum/util.mjs';
import { CATALOGO, chamarComposio, garantirCatalogo, listarContas, lerContasSalvas, salvarContas, baixarMarcas, renomearConta, nomeToolkit } from '../../ops/conexoes/composio.mjs';
import { conectarNaComposio } from '../../ops/conexoes/fontes-busca.mjs';
import { semLoginPronto } from '../../ops/conexoes/composio-apps.mjs';
import { EMPRESA, atualizarConta, esquecerConta, validarApelido, apelidoLivre, registrarPendente, desfazerPendente, lerDonas } from '../../ops/conexoes/composio-donas.mjs';

// O que cada dono vê: as da empresa, as próprias e as que ainda não têm dona (para decidir). Pessoal de outro dono não aparece.
export const visiveisPara = (lista, eu) => lista.filter(c => c.dona === EMPRESA || c.dona === null || c.dona === eu).map(c => ({ ...c, meu: c.dona === eu }));

// `ligado` diz se o módulo de pessoas está ligado agora (lido a cada pedido). Desligado, o painel fica como antes:
// a lista sai como foi salva, sem dona, e as ações por conta não existem.
export function criarContasComposio({ raiz, env, buscar, buscarMarcas, ligado = () => true, garantir = garantirCatalogo }) {
  const estado = { lista: lerContasSalvas(raiz), lendo: null };
  const ler = () => estado.lendo ??= listarContas({ raiz, env, buscar })
    .then(async l => { await baixarMarcas({ raiz, slugs: l.map(c => c.toolkit), buscar: buscarMarcas }); return (estado.lista = salvarContas(raiz, l)); },
      () => { throw erro(502, 'Não foi possível consultar a Composio agora. Tente de novo em instantes.'); })
    .finally(() => { estado.lendo = null; });
  // Depois de ler as contas, descobre em segundo plano as tools dos apps que ainda não têm catálogo e, se veio `toolkit`,
  // refaz o desse app. Nunca segura a resposta nem lança: a falha vira uma linha de log sem dados da conta.
  const descobrirDepois = (lista, toolkit) => {
    try {
      const chamar = chamarComposio({ raiz, env, buscar });
      if (!chamar) return;
      const toolkits = [...new Set(lista.map(c => c.toolkit))], forcar = toolkits.includes(toolkit) ? [toolkit] : [];
      Promise.resolve().then(() => garantir({ raiz, chamar, toolkits, forcar })).catch(e => console.error('Composio: descoberta de tools falhou:', String(e?.message ?? e).slice(0, 120)));
    } catch (e) { console.error('Composio: descoberta de tools falhou:', String(e?.message ?? e).slice(0, 120)); }
  };
  const atualizar = (toolkit) => ler().then(l => { descobrirDepois(l, toolkit); return l; });
  // Primeira vez com a Composio no ar: migra as contas que já estavam ligadas para "empresa" sem esperar o clique.
  const migrarSePreciso = () => { if (ligado() && !lerDonas(raiz).migrado && !estado.lendo) atualizar().catch(() => {}); };

  // A lista guardada pode ser de antes de uma mudança de dona (botão, migração, correção à mão): a dona e o apelido
  // vêm do registro em disco na hora de mostrar.
  const comRegistro = lista => { const d = lerDonas(raiz); return lista.map(c => { const r = d.contas[c.id]; return r ? { ...c, dona: r.dona, apelido: r.apelido || c.apelido } : c; }); };
  // Desligado, a lista salva pode ser de quando o módulo estava ligado (com id, dona, apelido): sai uma entrada por app,
  // só com toolkit e conta, como a leitura de hoje; nada por conta chega ao painel.
  const comoAntes = lista => lista.filter((c, i) => lista.findIndex(x => x.toolkit === c.toolkit) === i).map(c => ({ toolkit: c.toolkit, conta: c.conta ?? '' }));
  // Ligado com uma lista salva por app (sem `id`), como a de antes de ligar o módulo: relê o disco (outro processo pode
  // ter migrado) e, se ainda faltar o id, dispara a mesma atualização do botão, uma de cada vez e no máximo uma por minuto.
  const SEM_ID_ESPERA_MS = 60_000;
  const semId = () => estado.lista.length > 0 && estado.lista.some(c => !c.id);
  const garantirPorConta = () => {
    if (!semId()) return;
    estado.lista = lerContasSalvas(raiz);
    if (!semId() || estado.lendo || Date.now() - (estado.tentouEm ?? 0) < SEM_ID_ESPERA_MS) return;
    estado.tentouEm = Date.now();
    atualizar().catch(() => {});
  };
  const vistas = eu => { if (!ligado()) return comoAntes(estado.lista); garantirPorConta(); return visiveisPara(comRegistro(estado.lista), eu); };
  const exigirLigado = () => { if (!ligado()) throw erro(404, 'Página não encontrada.'); };
  const cliente = () => { const c = chamarComposio({ raiz, env, buscar }); if (!c) throw erro(400, 'A Composio não está configurada.'); return c; };
  const daLista = (id, eu) => { const c = vistas(eu).find(x => x.id === id); if (!c) throw erro(404, 'Esta conta não está ligada na Composio.'); return c; };

  // Link de login de uma conta nova. `pessoal` = só o dono logado usa; senão é da empresa. O apelido vai como alias e casa a dona quando a conta nascer.
  async function adicionar({ toolkit, apelido, pessoal }, eu) {
    exigirLigado();
    if (typeof toolkit !== 'string' || !CATALOGO.includes(toolkit)) throw erro(400, 'App desconhecido.');
    const alias = validarApelido(apelido);
    apelidoLivre(raiz, toolkit, alias);
    const chamar = cliente(), dona = pessoal === true ? eu : EMPRESA;
    registrarPendente(raiz, { toolkit, apelido: alias, dona });
    try { return { url: await conectarNaComposio({ toolkit, chamar, apelido: alias, semLogin: semLoginPronto(raiz, toolkit) }), apelido: alias, dona }; }
    catch (e) { desfazerPendente(raiz, { toolkit, apelido: alias }); throw e; }
  }

  async function renomear({ id, apelido }, eu) {
    exigirLigado();
    const c = daLista(id, eu), alias = validarApelido(apelido);
    if (alias.toLowerCase() !== c.apelido.toLowerCase()) apelidoLivre(raiz, c.toolkit, alias, id);
    try { await renomearConta(cliente(), c.toolkit, id, alias); } catch (e) { throw e.status ? e : erro(502, e.message || 'A Composio não renomeou a conta.'); }
    atualizarConta(raiz, id, { apelido: alias });
    estado.lista = salvarContas(raiz, estado.lista.map(x => x.id === id ? { ...x, apelido: alias, alias } : x));
    return { id, apelido: alias };
  }

  // Conta sem dona (apareceu fora do painel) ou pessoal minha pode virar da empresa; sem dona também pode virar minha. Conta da empresa não vira pessoal.
  function definirDona({ id, pessoal }, eu) {
    exigirLigado();
    const c = daLista(id, eu);
    if (c.dona === EMPRESA || (c.dona !== null && c.dona !== eu)) throw erro(400, 'Esta conta já tem dona.');
    if (pessoal === true && c.dona === eu) throw erro(400, 'Esta conta já é sua.');
    const dona = pessoal === true ? eu : EMPRESA;
    atualizarConta(raiz, id, { dona });
    estado.lista = salvarContas(raiz, estado.lista.map(x => x.id === id ? { ...x, dona } : x));
    return { id, dona };
  }

  // Depois de a Composio apagar a conta (fontes.remover): some do registro e da lista mostrada.
  function esquecer(id) {
    if (!ligado()) return;
    esquecerConta(raiz, id);
    estado.lista = salvarContas(raiz, estado.lista.filter(c => c.id !== id));
  }

  return { estado, vistas, atualizar, migrarSePreciso, adicionar, renomear, definirDona, esquecer, visiveisPara, nomeToolkit };
}
