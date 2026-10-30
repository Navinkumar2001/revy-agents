// Sessões do painel em disco, para o login sobreviver ao reinício (antes, um Map que morria com o processo).
// O arquivo guarda só o sha256 do token: quem lê o disco não ganha um cookie válido.
// Arquivo quebrado ou ausente vira lista vazia: no pior caso todo mundo entra de novo, como antes.
import { createHash } from 'node:crypto';
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const hash = (token) => createHash('sha256').update(String(token)).digest('hex');

export function criarSessoes(arquivo, agora = () => Date.now()) {
  const sessoes = new Map();
  try {
    for (const [chave, s] of Object.entries(JSON.parse(readFileSync(arquivo, 'utf8')))) {
      if (/^[0-9a-f]{64}$/.test(chave) && Number.isFinite(s?.validade) && s.validade > agora() && (s.pessoa === null || typeof s.pessoa === 'string')) sessoes.set(chave, { pessoa: s.pessoa, validade: s.validade });
    }
  } catch { /* sem arquivo ou ilegível */ }

  const gravar = () => {
    try {
      mkdirSync(dirname(arquivo), { recursive: true });
      writeFileSync(arquivo, JSON.stringify(Object.fromEntries(sessoes)), { mode: 0o600 });
      chmodSync(arquivo, 0o600);
    } catch { /* sem disco a sessão vale só neste processo */ }
  };

  return {
    get: (token) => (token ? sessoes.get(hash(token)) : undefined),
    set(token, sessao) {
      for (const [chave, s] of sessoes) if (s.validade <= agora()) sessoes.delete(chave);
      sessoes.set(hash(token), sessao);
      gravar();
    },
    delete(token) {
      if (token && sessoes.delete(hash(token))) gravar();
    },
  };
}
