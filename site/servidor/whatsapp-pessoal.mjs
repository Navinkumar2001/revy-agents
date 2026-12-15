// Conexão "WhatsApp" da tela Conexões: o WhatsApp da própria pessoa, que os agentes marcados consultam como consultam o
// Gmail. Nada aqui é do canal WhatsApp da Revy (canal-whatsapp.mjs). Quem chama (server.mjs) já conferiu que é o dono; a
// pessoa vem da sessão, nunca do navegador.
//
// O serviço (ops/conexoes/whatsapp-pessoal/servico.mjs) só roda com alguém conectado: conectar liga o módulo na primeira
// vez (config/cliente.json) e sobe o serviço; desconectar tira o aparelho no celular, apaga a sessão e desmarca a conta de
// todos os agentes. As mensagens guardadas só saem com o pedido à parte.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { lerAgentes, marcarConta, REVY } from '../../ops/agente/agentes.mjs';
import { moduloLigado } from '../../ops/comum/cliente.mjs';
import { erro, gravarAtomico } from '../../ops/comum/util.mjs';
import { lerPessoas } from '../../ops/pessoas/pessoa.mjs';
import { apagarSessao, CONTA, donoDoWhatsapp, chamarServico, gravarSituacao, lerServico, lerSituacoes, MODULO, pastaDoServico, SERVICO, temSessao } from '../../ops/conexoes/whatsapp-pessoal/comum.mjs';
import { guardaDe } from '../../ops/conexoes/whatsapp-pessoal/guarda.mjs';
import { servicoVivo } from '../../ops/conexoes/whatsapp-pessoal/manter.mjs';
import { subir as subirServico } from '../../ops/operacao/servico.mjs';

export const ROTAS_POST_WHATSAPP_PESSOAL = ['/api/whatsapp-pessoal/conectar', '/api/whatsapp-pessoal/agentes', '/api/whatsapp-pessoal/desconectar', '/api/whatsapp-pessoal/apagar-mensagens'];
const ARQUIVO_CLIENTE = join('config', 'cliente.json');
const CONECTAR_POR_MINUTO = 4;

function clienteCru(raiz) {
  try { return JSON.parse(readFileSync(join(raiz, ARQUIVO_CLIENTE), 'utf8')); } catch (e) { if (e.code === 'ENOENT') return {}; throw erro(409, 'O config/cliente.json está com erro. Corrija antes de conectar.'); }
}
// `false` escrito à mão esconde a conexão; ausente, ela aparece e liga ao conectar.
export const whatsappEscondido = (raiz) => { try { return clienteCru(raiz)?.modulos?.[MODULO] === false; } catch { return true; } };

function ligarModulo(raiz) {
  if (moduloLigado(MODULO, raiz)) return null;
  const c = clienteCru(raiz);
  if (!c || typeof c !== 'object' || Array.isArray(c)) throw erro(409, 'O config/cliente.json está com erro. Corrija antes de conectar.');
  gravarAtomico(join(raiz, ARQUIVO_CLIENTE), JSON.stringify({ ...c, modulos: { ...(c.modulos ?? {}), [MODULO]: true } }, null, 2) + '\n');
  return ARQUIVO_CLIENTE.split('\\').join('/');
}

export function criarWhatsappPessoal({ raiz, pasta = pastaDoServico(raiz), abrirBanco, subir = () => subirServico(SERVICO, { raiz }), chamar = chamarServico, vivo = servicoVivo, paraSvg, agora = Date.now, dormir = (ms) => new Promise((ok) => setTimeout(ok, ms)), esperaMs = 20_000 }) {
  const tentativas = new Map();

  // Liga o serviço e espera ele atender. Lança 503 com frase fixa se não subir.
  async function servico() {
    if (vivo(pasta) && lerServico(pasta)) return;
    if (!subir()) throw erro(503, 'Não consegui ligar o serviço do WhatsApp. Confira os serviços do brain e tente de novo.');
    for (let t = 0; t < esperaMs; t += 500) {
      await dormir(500);
      if (lerServico(pasta)) { try { await chamar(pasta, '/estado', { pessoa: '' }, { prazoMs: 2000 }); return; } catch (e) { if (e.status === 403) return; } }
    }
    throw erro(503, 'O serviço do WhatsApp não respondeu. Tente de novo em um minuto.');
  }

  function agentesDe() {
    const registro = lerAgentes(raiz);
    return Object.entries(registro).map(([id, a]) => ({
      id, nome: a.nome, personagem: a.personagem,
      marcado: (id === REVY ? a.maisContas ?? [] : Array.isArray(a.contas) ? a.contas : []).includes(CONTA),
    })).sort((a, b) => (b.id === REVY) - (a.id === REVY));
  }

  async function estado(pessoa) {
    if (whatsappEscondido(raiz) || !donoDoWhatsapp(lerPessoas(raiz), pessoa)) return { disponivel: false };
    const s = lerSituacoes(raiz)[pessoa] ?? null;
    let vivoAgora = null;
    if (moduloLigado(MODULO, raiz) && vivo(pasta)) {
      try { vivoAgora = await chamar(pasta, '/estado', { pessoa }, { prazoMs: 3000 }); } catch { /* fora: vale a situação gravada */ }
    }
    const situacao = vivoAgora && vivoAgora.estado !== 'parada' ? vivoAgora.estado : s?.situacao ?? 'desconectada';
    const qr = vivoAgora?.qr && paraSvg ? await paraSvg(vivoAgora.qr) : null;
    let mensagens = null;
    try { mensagens = await guardaDe(await abrirBanco(), pessoa).quantas(); } catch { /* banco fora */ }
    return { disponivel: true, situacao, final: vivoAgora?.final ?? s?.final ?? null, qr, agentes: s ? agentesDe() : [], mensagens };
  }

  async function conectar(pessoa) {
    if (whatsappEscondido(raiz)) throw erro(404, 'Página não encontrada.');
    if (!donoDoWhatsapp(lerPessoas(raiz), pessoa)) throw erro(403, 'Por enquanto só o dono principal conecta o WhatsApp.');
    const recentes = (tentativas.get(pessoa) ?? []).filter((t) => agora() - t < 60_000);
    if (recentes.length >= CONECTAR_POR_MINUTO) throw erro(429, 'Muitas tentativas. Espere um minuto.');
    tentativas.set(pessoa, [...recentes, agora()]);
    const mexido = ligarModulo(raiz);
    await servico();
    const r = await chamar(pasta, '/conectar', { pessoa }, { prazoMs: 30_000 });
    return { situacao: r.estado, final: r.final, qr: r.qr && paraSvg ? await paraSvg(r.qr) : null, mexidos: mexido ? [mexido] : [] };
  }

  // Quem pode usar: só agentes que existem; nenhum vem marcado sozinho.
  async function escolherAgentes(pessoa, ids, regenerar) {
    if (!Array.isArray(ids) || ids.some((id) => typeof id !== 'string') || ids.length > 100) throw erro(400, 'Lista de agentes inválida.');
    if (lerSituacoes(raiz)[pessoa]?.situacao !== 'ligada') throw erro(409, 'Conecte o WhatsApp antes de escolher os agentes.');
    const arquivo = marcarConta(raiz, CONTA, [...new Set(ids)]);
    if (arquivo) await regenerar();
    return { agentes: agentesDe(), mexidos: arquivo ? [arquivo] : [] };
  }

  async function desconectar(pessoa, regenerar) {
    let celular = true;
    if (temSessao(pasta, pessoa) || vivo(pasta)) {
      try { await servico(); await chamar(pasta, '/desconectar', { pessoa }, { prazoMs: 30_000 }); }
      catch { celular = false; }
    }
    // Sem o serviço, a sessão sai daqui mesmo; o aparelho pode seguir na lista do celular até a pessoa tirar.
    apagarSessao(pasta, pessoa);
    gravarSituacao(raiz, pessoa, null);
    const arquivo = marcarConta(raiz, CONTA, []);
    if (arquivo) await regenerar();
    return { celular, mexidos: arquivo ? [arquivo] : [] };
  }

  async function apagarMensagens(pessoa) {
    await guardaDe(await abrirBanco(), pessoa).apagarTudo();
    return { apagadas: true };
  }

  return { estado, conectar, escolherAgentes, desconectar, apagarMensagens };
}
