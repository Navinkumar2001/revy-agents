import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { lerAgentes } from '../../ops/agente/agentes.mjs';
import { gravarSituacao, lerSituacoes, pastaDaSessao } from '../../ops/conexoes/whatsapp-pessoal/comum.mjs';
import { criarWhatsappPessoal, whatsappEscondido } from './whatsapp-pessoal.mjs';
import { aplicarAgente, estadoAgentes, opcoesDoAgente } from './agentes.mjs';
import { nomeDaConta } from '../publico/nomes-contas.mjs';

function workspace(modulos) {
  const raiz = mkdtempSync(join(tmpdir(), 'wpp-painel-'));
  mkdirSync(join(raiz, 'config'));
  writeFileSync(join(raiz, 'config', 'pessoas.json'), JSON.stringify({ caio: { nome: 'Caio', dono: true } }));
  writeFileSync(join(raiz, 'config', 'cliente.json'), JSON.stringify({ nome: 'Teste', ...(modulos && { modulos }) }));
  writeFileSync(join(raiz, 'config', 'agentes.json'), JSON.stringify({ agentes: { recados: { nome: 'Recados', personagem: 'agenda', faz: '', instrucoes: '', contas: ['navegador'] } } }));
  return raiz;
}

// Um serviço de mentira: guarda as chamadas e responde como o de verdade.
function servicoFalso(raiz, { sobe = true } = {}) {
  const pasta = join(raiz, 'fora'), chamadas = [], apagadas = [];
  let vivo = false, estado = 'parada';
  const chamar = async (_pasta, rota, dados) => {
    chamadas.push([rota, dados.pessoa]);
    if (rota === '/conectar') { estado = 'qr'; return { estado, qr: 'LINK-QR', final: null }; }
    if (rota === '/desconectar') { estado = 'parada'; return { ok: true }; }
    return { estado, qr: estado === 'qr' ? 'LINK-QR' : null, final: null };
  };
  const subir = () => { if (sobe) { vivo = true; mkdirSync(pasta, { recursive: true }); writeFileSync(join(pasta, 'servico.json'), JSON.stringify({ porta: 1, token: 'x'.repeat(64), pid: 1 })); } return sobe; };
  const banco = { apagarTudo: () => apagadas.push(true) };
  const w = criarWhatsappPessoal({ raiz, pasta, subir, chamar, vivo: () => vivo, paraSvg: async (t) => `<svg>${t}</svg>`, dormir: async () => {}, esperaMs: 2000,
    abrirBanco: async () => ({ consultar: async (sql) => (/count/.test(sql) ? { rows: [{ n: 3 }] } : { rows: [] }), transacao: async (fn) => { apagadas.push(true); await fn(async () => ({ rows: [] })); } }) });
  return { w, pasta, chamadas, apagadas, banco };
}

test('false à mão esconde; ausente aparece desconectada e conectar liga o módulo e mostra o QR', async () => {
  const escondido = workspace({ whatsappPessoal: false });
  assert.equal(whatsappEscondido(escondido), true);
  assert.deepEqual(await servicoFalso(escondido).w.estado('caio'), { disponivel: false });
  await assert.rejects(servicoFalso(escondido).w.conectar('caio'), { status: 404 });

  const raiz = workspace();
  const { w, chamadas } = servicoFalso(raiz);
  const antes = await w.estado('caio');
  assert.deepEqual([antes.disponivel, antes.situacao, antes.agentes], [true, 'desconectada', []]);
  const r = await w.conectar('caio');
  assert.deepEqual(r, { situacao: 'qr', final: null, qr: '<svg>LINK-QR</svg>', mexidos: ['config/cliente.json'] });
  assert.deepEqual(JSON.parse(readFileSync(join(raiz, 'config', 'cliente.json'), 'utf8')), { nome: 'Teste', modulos: { whatsappPessoal: true } });
  assert.deepEqual(chamadas.at(-1), ['/conectar', 'caio']);
  assert.equal((await w.estado('caio')).qr, '<svg>LINK-QR</svg>');
  // Ligado, conectar de novo não regrava o arquivo.
  assert.deepEqual((await w.conectar('caio')).mexidos, []);
});

test('serviço que não sobe dá erro claro; muitas tentativas param', async () => {
  const raiz = workspace({ whatsappPessoal: true });
  await assert.rejects(servicoFalso(raiz, { sobe: false }).w.conectar('caio'), { status: 503 });
  const { w } = servicoFalso(raiz);
  for (let i = 0; i < 4; i++) await w.conectar('caio');
  await assert.rejects(w.conectar('caio'), { status: 429 });
});

test('agentes: nenhum marcado sozinho, só com o WhatsApp ligado, e a Revy vai em maisContas', async () => {
  const raiz = workspace({ whatsappPessoal: true });
  const { w } = servicoFalso(raiz);
  let regenerou = 0;
  const regenerar = async () => { regenerou++; };
  await assert.rejects(w.escolherAgentes('caio', ['recados'], regenerar), { status: 409 });
  gravarSituacao(raiz, 'caio', { final: '1234', desde: 1, situacao: 'ligada' });
  const e = await w.estado('caio');
  assert.deepEqual(e.agentes.map((a) => [a.id, a.marcado]), [['revy', false], ['recados', false]]);
  assert.equal(e.final, '1234');
  const r = await w.escolherAgentes('caio', ['recados', 'revy'], regenerar);
  assert.deepEqual(r.agentes.map((a) => [a.id, a.marcado]), [['revy', true], ['recados', true]]);
  assert.deepEqual(r.mexidos, ['config/agentes.json']);
  assert.deepEqual(lerAgentes(raiz).recados.contas, ['navegador', 'whatsapp']);
  assert.equal(regenerou, 1);
  assert.deepEqual((await w.escolherAgentes('caio', ['recados', 'revy'], regenerar)).mexidos, []);
  await assert.rejects(w.escolherAgentes('caio', 'recados', regenerar), { status: 400 });
  await assert.rejects(w.escolherAgentes('caio', ['sumiu'], regenerar), { status: 404 });
});

test('desconectar tira o aparelho, apaga a sessão e desmarca todos; as mensagens só saem com o pedido à parte', async () => {
  const raiz = workspace({ whatsappPessoal: true });
  const { w, pasta, chamadas, apagadas } = servicoFalso(raiz);
  gravarSituacao(raiz, 'caio', { final: '1234', desde: 1, situacao: 'ligada' });
  mkdirSync(pastaDaSessao(pasta, 'caio'), { recursive: true });
  writeFileSync(join(pastaDaSessao(pasta, 'caio'), 'creds.json'), '{}');
  await w.escolherAgentes('caio', ['recados'], async () => {});
  const r = await w.desconectar('caio', async () => {});
  assert.deepEqual(r, { celular: true, mexidos: ['config/agentes.json'] });
  assert.deepEqual(chamadas.filter(([rota]) => rota === '/desconectar'), [['/desconectar', 'caio']]);
  assert.equal(existsSync(pastaDaSessao(pasta, 'caio')), false);
  assert.deepEqual(lerSituacoes(raiz), {});
  assert.deepEqual(lerAgentes(raiz).recados.contas, ['navegador']);
  assert.deepEqual(apagadas, []);
  await w.apagarMensagens('caio');
  assert.deepEqual(apagadas, [true]);
});

test('sem o serviço, desconectar ainda apaga a sessão daqui e avisa que o celular pode seguir com o aparelho', async () => {
  const raiz = workspace({ whatsappPessoal: true });
  const { w, pasta } = servicoFalso(raiz, { sobe: false });
  gravarSituacao(raiz, 'caio', { final: '1234', desde: 1, situacao: 'ligada' });
  mkdirSync(pastaDaSessao(pasta, 'caio'), { recursive: true });
  writeFileSync(join(pastaDaSessao(pasta, 'caio'), 'creds.json'), '{}');
  const r = await w.desconectar('caio', async () => {});
  assert.equal(r.celular, false);
  assert.equal(existsSync(pastaDaSessao(pasta, 'caio')), false);
});

test('Configurar: a conta aparece como "WhatsApp, final 1234" só para quem conectou, e marcar na Revy vai para maisContas', async () => {
  const raiz = workspace({ whatsappPessoal: true });
  writeFileSync(join(raiz, 'config', 'pessoas.json'), JSON.stringify({ caio: { nome: 'Caio', dono: true }, dora: { nome: 'Dora', dono: true } }));
  assert.equal(opcoesDoAgente({ raiz, env: {}, pessoa: 'caio' }).contas.some((c) => c.id === 'whatsapp'), false);
  gravarSituacao(raiz, 'caio', { final: '1234', desde: 1, situacao: 'ligada' });
  const conta = opcoesDoAgente({ raiz, env: {}, pessoa: 'caio' }).contas.find((c) => c.id === 'whatsapp');
  assert.equal(nomeDaConta(conta), 'WhatsApp, final 1234');
  assert.equal(opcoesDoAgente({ raiz, env: {}, pessoa: 'dora' }).contas.some((c) => c.id === 'whatsapp'), false);
  // "todas" da Revy não traz o WhatsApp; marcado, vem, e nunca vira semContas.
  const revy = () => estadoAgentes(raiz, 'caio', 'revy').agentes[0].contas.map((c) => c.id);
  assert.equal(revy().includes('whatsapp'), false);
  await aplicarAgente({ raiz, acao: 'salvar', id: 'revy', pessoa: 'caio', env: {}, dados: { nome: 'Revy', personagem: 'revy', faz: '', instrucoes: '', contas: ['whatsapp'] }, regenerar: async () => {} });
  assert.deepEqual([lerAgentes(raiz).revy.maisContas, lerAgentes(raiz).revy.semContas], [['whatsapp'], []]);
  assert.equal(revy().includes('whatsapp'), true);
  // A Dora é dona também, mas não é a dona do WhatsApp: a marca na Revy não chega a ela, e ela não conecta.
  assert.equal(estadoAgentes(raiz, 'dora', 'revy').agentes[0].contas.some((c) => c.id === 'whatsapp'), false);
  const { w } = servicoFalso(raiz);
  assert.deepEqual(await w.estado('dora'), { disponivel: false });
  await assert.rejects(w.conectar('dora'), { status: 403 });
  await aplicarAgente({ raiz, acao: 'salvar', id: 'revy', pessoa: 'caio', env: {}, dados: { nome: 'Revy', personagem: 'revy', faz: '', instrucoes: '', contas: [] }, regenerar: async () => {} });
  assert.deepEqual([lerAgentes(raiz).revy.maisContas, lerAgentes(raiz).revy.semContas], [[], []]);
});
