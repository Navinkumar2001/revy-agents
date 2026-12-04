// Adaptador HTTP da tela Pessoas -> ops/pessoas/pessoa.mjs e ops/aprovacao/permissoes.mjs: papel, marca desenvolvedor e
// exceções por tool. Só o dono chega aqui (o servidor confere antes). Número não sai:
// a tela só diz se a pessoa tem Telegram ligado.
import { definirPermissoes, lerPessoas, registrar } from '../../ops/pessoas/pessoa.mjs';
import { fotoDe, nomeDe, salvarNome } from './perfil.mjs';
import { hojeEmSaoPaulo, vigente } from '../../ops/aprovacao/permissoes.mjs';
import { lerIntegracoes, validarIntegracoes } from '../../ops/conexoes/integracoes.mjs';
import { erro } from './skills.mjs';
import { nomeToolkit, temMarca } from '../../ops/conexoes/composio.mjs';
import { marcaDaFonte } from '../../ops/conexoes/fontes-busca.mjs';
import { relativo } from "../../ops/comum/caminhos.mjs";
import { moduloLigado } from '../../ops/comum/cliente.mjs';
import { pessoasComWhatsapp, whatsappAtivo } from '../../ops/canal/whatsapp.mjs';

const SLUG = /^[a-z][a-z0-9-]*$/;
const MAX_LIBERACOES = 1000;

function registro(raiz) {
  try { return lerPessoas(raiz); } catch (e) { throw erro(500, `config/pessoas.json está inválido: ${e.message}`); }
}

const daPessoa = (raiz, id, perfil, agora) => ({
  id,
  nome: nomeDe(raiz, id),
  foto: Boolean(fotoDe(raiz, id)),
  papel: perfil.dono === true ? 'dono' : 'colaborador',
  desenvolvedor: perfil.desenvolvedor === true,
  telegram: Number.isSafeInteger(perfil.telegram?.id) && perfil.telegram.id > 0,
  // Só com o canal ativo (lido a cada pedido); o número em si nunca sai.
  ...(whatsappAtivo(raiz) && { whatsapp: pessoasComWhatsapp({ [id]: perfil }).length === 1 }),
  liberado: (perfil.liberado ?? []).map(({ tool, modo, ate }) => ({ tool, modo, ate: ate ?? null, vigente: vigente({ ate }, agora) })),
});

// As tools das integrações ligadas, agrupadas por aplicativo para a tela: na Composio o aplicativo é o
// toolkit guardado em integracoes.json; nas outras, a própria integração. Integração inválida não derruba a tela.
function aplicativos(raiz) {
  let integracoes;
  try { integracoes = validarIntegracoes(lerIntegracoes(raiz)); } catch { return []; }
  const marca = slug => temMarca(raiz, slug) ? `/marcas/composio/${slug}.svg` : marcaDaFonte(raiz, slug) ?? null;
  const apps = [];
  // Ligado, a Composio é um adaptador por dono: colaborador não recebe app dela nem por exceção.
  const semComposio = moduloLigado('pessoas', raiz);
  for (const [nome, i] of Object.entries(integracoes)) {
    if (semComposio && nome === 'composio') continue;
    const grupos = nome === 'composio' ? Object.entries(i.toolkits ?? {}) : [[nome, i.tools]];
    for (const [slug, tools] of grupos) apps.push({ id: `${nome}:${slug}`, slug, nome: nome === 'composio' ? nomeToolkit(slug) : (i.nome ?? nome[0].toUpperCase() + nome.slice(1)), marca: marca(slug), tools: tools.map(t => `${nome}__${t}`) });
  }
  return apps.sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
}

export function estadoPessoas(raiz, agora = Date.now()) {
  const pessoas = registro(raiz);
  return { pessoas: Object.keys(pessoas).sort().map(id => daPessoa(raiz, id, pessoas[id], agora)), apps: aplicativos(raiz), hoje: hojeEmSaoPaulo(agora) };
}

export function pessoaValida(raiz, pessoa) {
  if (typeof pessoa !== 'string' || !SLUG.test(pessoa) || !Object.hasOwn(registro(raiz), pessoa)) throw erro(404, 'Pessoa não encontrada.');
  return pessoa;
}

// { pessoa, papel, desenvolvedor, liberado: [{ tool, modo, ate? }] }. Validade vazia vira "sem validade".
export function salvarPessoa(raiz, dados, agora = Date.now()) {
  const pessoa = pessoaValida(raiz, dados.pessoa);
  if (!Array.isArray(dados.liberado) || dados.liberado.length > MAX_LIBERACOES) throw erro(400, 'Lista de liberações inválida.');
  const liberado = dados.liberado.map(l => {
    if (!l || typeof l !== 'object') throw erro(400, 'Liberação inválida.');
    const tool = String(l.tool ?? '').trim(), ate = String(l.ate ?? '').trim();
    return { tool, modo: l.modo, ...(ate ? { ate } : {}) };
  });
  if (typeof dados.desenvolvedor !== 'boolean') throw erro(400, 'Marca de desenvolvedor inválida.');
  try { definirPermissoes(raiz, pessoa, { papel: dados.papel, desenvolvedor: dados.desenvolvedor, liberado }); }
  catch (e) { throw erro(e.status ?? 400, e.message.replace(/^[a-z][a-z0-9-]*: /, '')); }
  return { pessoa: daPessoa(raiz, pessoa, lerPessoas(raiz)[pessoa], agora) };
}

// Cadastro pelo painel: nome como a pessoa é chamada e o celular. O perfil (slug) sai do nome sem acento;
export const slugDoNome = nome => String(nome ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').replace(/^[0-9-]+/, '').slice(0, 30).replace(/-+$/, '');
export function celularBr(texto) {
  const d = String(texto ?? '').replace(/\D/g, '');
  const com = d.length === 10 || d.length === 11 ? '55' + d : d;
  if (!/^55\d{10,11}$/.test(com)) throw erro(400, 'Confira o celular: DDD e número, como (51) 900000099.');
  return '+' + com;
}
export function adicionarPessoa(raiz, { nome, celular }, agora = Date.now()) {
  const limpo = String(nome ?? '').trim(), pessoa = slugDoNome(limpo);
  if (!pessoa) throw erro(400, 'Escreva o nome da pessoa.');
  if (Object.hasOwn(registro(raiz), pessoa)) throw erro(409, `Já existe alguém cadastrado como ${pessoa}.`);
  try { registrar(raiz, { pessoa, numero: celularBr(celular) }); }
  catch (e) { throw e.status ? e : erro(400, e.message.replace(/^[^:]+ já é de /, 'Este celular já é de ')); }
  salvarNome(raiz, pessoa, limpo);
  return { pessoa: daPessoa(raiz, pessoa, lerPessoas(raiz)[pessoa], agora), mexidos: [relativo.pessoas, relativo.perfis + '/'] };
}
