// Quantas vezes dá para errar a senha. Com o painel aberto na internet, dois cuidados puxam para lados opostos: quem tenta adivinhar
// não pode ter muitas chances, e quem erra de propósito não pode deixar o dono do lado de fora.
// - De um mesmo lugar: 5 erros por usuário e 20 no total, por minuto. Em IPv6, também 60 por minuto do /48 inteiro.
// - De todos os lugares somados: 30 erros por usuário a cada 10 minutos (rede de computadores tentando junto).
// - O navegador em que a pessoa já entrou uma vez tem conta à parte: o erro dos outros não o bloqueia.
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { chmodSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { isIPv6 } from 'node:net';
import { gravarAtomico } from '../../ops/comum/util.mjs';

const MINUTO = 60_000, MAIOR_JANELA = 10 * MINUTO, MUITAS_CHAVES = 5000;

// Em IPv6 cada casa recebe um bloco /64 inteiro: contar por endereço daria tentativas sem fim a um computador só.
// `bits`: 48 junta os 65 mil /64 que um provedor entrega a um cliente só; IPv4 não tem esse bloco (null).
export function lugarDe(ip, bits = 64) {
  const s = String(ip ?? '');
  if (!isIPv6(s) || /^::ffff:\d+\./i.test(s)) return bits === 64 ? s : null;
  const [antes, depois] = s.toLowerCase().split('::'), a = antes ? antes.split(':') : [], b = depois ? depois.split(':') : [];
  const grupos = s.includes('::') ? [...a, ...Array(Math.max(0, 8 - a.length - b.length)).fill('0'), ...b] : a;
  return `${grupos.slice(0, bits / 16).map((g) => g.replace(/^0+(?=.)/, '')).join(':')}::/${bits}`;
}

export function criarLimites({ agora = () => Date.now() } = {}) {
  const erros = new Map(); // chave -> horários dos erros
  const recentes = (chave, janela) => (erros.get(chave) ?? []).filter((q) => q > agora() - janela);
  const regras = {
    entrar: (usuario, ip, conhecido) => (conhecido
      ? [[`a:${usuario}|${lugarDe(ip)}`, 5, MINUTO], [`a:${usuario}`, 30, MAIOR_JANELA]]
      : [[`u:${usuario}|${lugarDe(ip)}`, 5, MINUTO], [`ip:${lugarDe(ip)}`, 20, MINUTO], [`u:${usuario}`, 30, MAIOR_JANELA], ...(lugarDe(ip, 48) ? [[`ip:${lugarDe(ip, 48)}`, 60, MINUTO]] : [])]),
    // O código de instalação tem 60 bits: ninguém o adivinha. Um teto só por lugar, para estranho nenhum impedir o dono de criar a conta.
    codigo: (ip) => [[`c:${lugarDe(ip)}`, 5, MINUTO]],
    // A volta do Google que não passou na conferência: cada uma custa uma conta de assinatura.
    google: (ip) => [[`g:${lugarDe(ip)}`, 10, MINUTO]],
    // A senha pedida de novo a quem já está dentro: a conta é da pessoa, e quem está de fora não mexe nela.
    dentro: (pessoa) => [[`s:${pessoa}`, 5, MINUTO]],
  };
  return {
    ...regras,
    cheio: (r) => r.some(([chave, teto, janela]) => recentes(chave, janela).length >= teto),
    errou(r) {
      if (erros.size > MUITAS_CHAVES) for (const chave of erros.keys()) if (!recentes(chave, MAIOR_JANELA).length) erros.delete(chave);
      for (const [chave] of r) erros.set(chave, [...recentes(chave, MAIOR_JANELA), agora()]);
    },
    // Só zera a conta de quem acertou: a do lugar inteiro e a da soma seguem.
    acertou: (r) => { erros.delete(r[0][0]); },
  };
}

// O navegador conhecido: um cookie assinado com a pessoa e a marca da senha dela (trocar a senha o apaga). Ele não abre nada.
export function criarAparelhos({ arquivo, marcaDe }) {
  let chave = null;
  const lerChave = () => {
    if (chave) return chave;
    try { const k = Buffer.from(JSON.parse(readFileSync(arquivo, 'utf8')).chave, 'base64url'); if (k.length === 32) return (chave = k); } catch { /* ainda não existe */ }
    chave = randomBytes(32);
    try { mkdirSync(dirname(arquivo), { recursive: true }); gravarAtomico(arquivo, JSON.stringify({ chave: chave.toString('base64url') }), 0o600); chmodSync(arquivo, 0o600); } catch { /* sem disco vale até reiniciar */ }
    return chave;
  };
  const valorDe = (pessoa) => createHmac('sha256', lerChave()).update(`aparelho\0${pessoa}\0${marcaDe(pessoa)}`).digest('base64url');
  return {
    valorDe,
    conhecido(pessoa, valor) {
      if (!valor) return false;
      const a = Buffer.from(String(valor)), b = Buffer.from(valorDe(pessoa));
      return a.length === b.length && timingSafeEqual(a, b);
    },
  };
}
