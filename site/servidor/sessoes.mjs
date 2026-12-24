// Sessões do painel em disco, para o login sobreviver ao reinício (antes, um Map que morria com o processo).
// O arquivo guarda só o sha256 do token: quem lê o disco não ganha um cookie válido.
// Arquivo quebrado ou ausente vira lista vazia: no pior caso todo mundo entra de novo, como antes.
// `marcaDe(pessoa)`: o que identifica a senha de agora. A sessão guarda a marca de quando entrou; trocada a senha (no painel ou no
// terminal), ela não vale mais. `null` é "não sei" (arquivo ilegível): a sessão segue. `false` é "não entra mais". A gravada antes disso ganha a de agora.
// Quem entrou com bilhete (bilhete.mjs) ou com o Google leva a hora em `bilhete`: por uns minutos ela vale no lugar da senha.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { gravarAtomico } from '../../ops/comum/util.mjs';

const hash = (token) => createHash('sha256').update(String(token)).digest('hex');

export function criarSessoes(arquivo, agora = () => Date.now(), marcaDe = () => null) {
  const marca = (pessoa) => { try { return marcaDe(pessoa); } catch { return null; } };
  const vale = (s) => { const m = marca(s.pessoa); return m === null || (m !== false && ((s.marca ?? null) === null || s.marca === m)); };
  const sessoes = new Map();
  let semMarca = false;
  try {
    for (const [chave, s] of Object.entries(JSON.parse(readFileSync(arquivo, 'utf8')))) {
      if (/^[0-9a-f]{64}$/.test(chave) && Number.isFinite(s?.validade) && s.validade > agora() && (s.pessoa === null || typeof s.pessoa === 'string')) {
        semMarca ||= (s.marca ?? null) === null;
        sessoes.set(chave, { pessoa: s.pessoa, validade: s.validade, marca: s.marca ?? (marca(s.pessoa) || null), ...(Number.isFinite(s.bilhete) && { bilhete: s.bilhete }) });
      }
    }
  } catch { /* sem arquivo ou ilegível */ }

  const gravar = () => {
    try {
      gravarAtomico(arquivo, JSON.stringify(Object.fromEntries(sessoes)), 0o600);
    } catch { /* sem disco a sessão vale só neste processo */ }
  };
  // Já no disco: senão, uma troca de senha antes da próxima gravação daria à sessão velha a marca da senha nova.
  if (semMarca) gravar();

  return {
    get(token) {
      const s = token ? sessoes.get(hash(token)) : undefined;
      if (!s || vale(s)) return s;
      sessoes.delete(hash(token)); gravar();
      return undefined;
    },
    // Quem acabou de trocar a senha continua: só as outras sessões caem. O login antigo (sem pessoa) passa a ser o dela.
    renovar(token, pessoa) {
      const s = token ? sessoes.get(hash(token)) : undefined;
      if (s) { s.pessoa = pessoa; s.marca = marca(pessoa); gravar(); }
    },
    set(token, sessao) {
      for (const [chave, s] of sessoes) if (s.validade <= agora()) sessoes.delete(chave);
      sessoes.set(hash(token), { ...sessao, marca: marca(sessao.pessoa) });
      gravar();
    },
    delete(token) {
      if (token && sessoes.delete(hash(token))) gravar();
    },
    // Tira a pessoa de todos os aparelhos, menos o de agora (`menos` é o token dele).
    derrubar(pessoa, menos) {
      const fica = menos ? hash(menos) : null;
      let saiu = false;
      for (const [chave, s] of sessoes) if (s.pessoa === pessoa && chave !== fica) saiu = sessoes.delete(chave) || saiu;
      if (saiu) gravar();
    },
  };
}
