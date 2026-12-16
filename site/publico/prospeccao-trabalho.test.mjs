import test from 'node:test';
import assert from 'node:assert/strict';
import { fraseDoEvento, hora, linkDoLead, marcaDoEvento, quando, resumoDoDia, rotuloDoDia } from './prospeccao-trabalho.mjs';

const AGORA = new Date('2026-12-16T18:00:00Z'); // quarta, 15h em SP
const lead = { id: 7, nome: 'Clínica Bela' };
const texto = (partes) => partes.map((p) => (typeof p === 'string' ? p : `[${p.lead.nome}]`)).join('');

test('frase de cada evento, com o nome do lead como link', () => {
  const casos = [
    [{ tipo: 'enviado', envio: 'abertura', lead }, 'Mandei a abertura para [Clínica Bela]'],
    [{ tipo: 'enviado', envio: 'lembrete', lead }, 'Mandei o lembrete para [Clínica Bela]'],
    [{ tipo: 'enviado', envio: 'follow-up', lead }, 'Mandei a retomada para [Clínica Bela]'],
    [{ tipo: 'enviado', envio: 'resposta', lead }, 'Respondi [Clínica Bela]'],
    [{ tipo: 'enviado', envio: 'segunda', lead }, 'Mandei a apresentação para [Clínica Bela]'],
    [{ tipo: 'ensaio', envio: 'abertura', lead }, 'A abertura para [Clínica Bela] espera seu sim'],
    [{ tipo: 'respondeu', lead, previa: 'Quanto custa?', quantas: 1 }, '[Clínica Bela] respondeu: “Quanto custa?”'],
    [{ tipo: 'respondeu', lead, previa: 'Oi', quantas: 3 }, '[Clínica Bela] respondeu: “Oi” (3 mensagens)'],
    [{ tipo: 'etapa', lead, para: 'negociando', rotulo: 'negociando' }, '[Clínica Bela] passou a negociar'],
    [{ tipo: 'etapa', lead, para: 'viu-exemplo', rotulo: 'viu o exemplo' }, '[Clínica Bela] viu o exemplo'],
    [{ tipo: 'etapa', lead, para: 'perdido', motivo: 'pediu para parar' }, '[Clínica Bela] saiu da lista: pediu para parar'],
    [{ tipo: 'recusado', envio: 'abertura', lead, motivo: 'sem WhatsApp' }, 'Não mandei a abertura para [Clínica Bela]: sem WhatsApp'],
    [{ tipo: 'recusado', envio: 'lembrete', lead: null, motivo: 'o lead não existe mais' }, 'Não mandei o lembrete: o lead não existe mais'],
    [{ tipo: 'parado', motivo: 'horario', ate: '2026-12-17T12:00:00Z' }, 'Fora do horário: a fila volta amanhã às 9h'],
    [{ tipo: 'parado', motivo: 'teto', ate: '2026-12-18T12:30:00Z' }, 'Teto do dia atingido: a fila volta sex, 9h30'],
    [{ tipo: 'busca', fase: 'comecou', nicho: 'Estética', cidades: 1 }, 'Comecei a busca de Estética em 1 cidade'],
    [{ tipo: 'busca', fase: 'pronta', nicho: 'Estética', entraram: 289, lidas: 1919 }, 'Terminei a busca de Estética: 289 lojas entraram na fila, de 1919 lidas'],
    [{ tipo: 'busca', fase: 'falhou', nicho: 'Estética' }, 'A busca de Estética falhou'],
    [{ tipo: 'aviso', aviso: 'esperando', lead, motivo: 'quer fechar' }, '[Clínica Bela] passou para você (quer fechar)'],
    [{ tipo: 'aviso', aviso: 'desconectado', lead: null, texto: 'O WhatsApp da prospecção desconectou.' }, 'O WhatsApp da prospecção desconectou'],
  ];
  for (const [e, esperado] of casos) assert.equal(texto(fraseDoEvento(e, AGORA)), esperado, e.tipo);
  // Lead sem nome limpo: "um lead", ainda com link.
  assert.equal(texto(fraseDoEvento({ tipo: 'enviado', envio: 'abertura', lead: { id: 3, nome: null } }, AGORA)), 'Mandei a abertura para [um lead]');
});

test('marca: amarelo quando precisa do dono, vermelho em problema, cinza na fila parada', () => {
  assert.equal(marcaDoEvento({ tipo: 'aviso', aviso: 'esperando' }), 'voce');
  assert.equal(marcaDoEvento({ tipo: 'aviso', aviso: 'desistiu' }), 'erro');
  assert.equal(marcaDoEvento({ tipo: 'recusado' }), 'erro');
  assert.equal(marcaDoEvento({ tipo: 'busca', fase: 'falhou' }), 'erro');
  assert.equal(marcaDoEvento({ tipo: 'parado' }), 'pausa');
  assert.equal(marcaDoEvento({ tipo: 'enviado' }), null);
});

test('resumo do dia só com o que aconteceu', () => {
  assert.equal(resumoDoDia({ aberturas: 23, lembretes: 0, respostas: 0, responderam: 4, passaram: 1, naoSairam: 0 }), '23 aberturas, 4 responderam, 1 passou para você');
  assert.equal(resumoDoDia({ aberturas: 1, lembretes: 2, respostas: 1, responderam: 1, passaram: 2, naoSairam: 1 }), '1 abertura, 2 lembretes, 1 respondeu, 1 resposta minha, 2 passaram para você, 1 não saiu');
  assert.equal(resumoDoDia({ aberturas: 0 }), 'nada ainda');
  assert.equal(resumoDoDia(null), 'nada ainda');
});

test('dia, hora e link', () => {
  assert.equal(rotuloDoDia('2026-12-16', '2026-12-16'), 'Hoje');
  assert.equal(rotuloDoDia('2026-12-15', '2026-12-16'), 'Ontem');
  assert.match(rotuloDoDia('2026-12-14', '2026-12-16'), /^seg, 14 dez$/);
  assert.equal(hora('2026-12-16T17:32:00Z'), '14:32');
  assert.equal(quando('2026-12-16T21:00:00Z', AGORA), 'hoje às 18h');
  assert.equal(quando(null, AGORA), 'mais tarde');
  assert.equal(linkDoLead('vendas', 7), '/prospeccao?agente=vendas&lead=7');
});
