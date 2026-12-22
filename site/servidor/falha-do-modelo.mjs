// O provedor recusou o pedido de um jeito que repetir não resolve (400, 401, 403, 404, 410): o modelo saiu do ar, a chave não
// vale, o pedido não passa. A frase diz o nome do modelo que falhou, como o seletor o chama, e o que fazer. 429 e 5xx não
// entram: esses passam sozinhos e o motor repete. Vale para o chat no gateway, para o chat e para a etapa no Claude Code.
import { MODELOS, VERSOES_DO_CLAUDE, nomeDaVersao, seletoresDosTipos, versaoDoClaude } from '../../ops/agente/modelo.mjs';

// Os 4xx definitivos. O status vem no texto do erro de cada motor: "API Error: 410 …" (Claude Code), "… (model not found,
// HTTP 410)." (OpenClaw), "410 Model … has been deprecated" (o corpo cru do provedor).
// Só onde o número é o status da resposta do provedor, nunca um número solto no texto (o erro do Claude Code pode trazer a
// saída de uma ferramenta com "HTTP 404" de um site qualquer).
const DEFINITIVOS = new Set([400, 401, 403, 404, 410]);
const STATUS = [/^\s*(?:⚠️\s*)?(4\d\d)\b/, /\bAPI Error:?\s*(4\d\d)\b/i, /request (?:failed|rejected)\b[^\n]*\bHTTP (4\d\d)\b/i];
const SAIU_DO_AR = /\bmodel\b[^.\n]{0,80}?\b(?:not[\s_-]?found|has been (?:deprecated|retired|removed)|is no longer (?:available|supported)|does not exist)|\bmodel_not_found\b|\bunknown model\b/i;

// O que o `claude` diz, sem status, quando a conta não tem o modelo do --model (2.1.354). A segunda frase manda rodar /login: quem
// lê o login vencido confere esta antes.
const SEM_O_MODELO = /\bissue with the selected model\b|\bis not available with the Claude \w+ plan\b/i;
export const contaSemOModelo = (texto) => SEM_O_MODELO.test(String(texto ?? ''));

// `texto`: a mensagem de erro do motor. Devolve 'fora' (404, 410, modelo descontinuado), 'acesso' (401, 403), 'pedido' (400)
// ou null (não é 4xx definitivo: 429, 5xx, rede, ou nada que se leia).
export function falhaDefinitiva(texto) {
  const t = String(texto ?? '');
  if (!t) return null;
  if (contaSemOModelo(t)) return 'acesso';
  if (SAIU_DO_AR.test(t)) return 'fora';
  for (const re of STATUS) {
    const status = Number(t.match(re)?.[1]);
    if (!DEFINITIVOS.has(status)) continue;
    return status === 404 || status === 410 ? 'fora' : status === 400 ? 'pedido' : 'acesso';
  }
  return null;
}

// O nome do modelo como o seletor o mostra (DeepSeek, Ember, Claude), para qualquer motor. O Claude com versão, escolhida ou no
// alias que o card usa (modeloDaEtapa), diz qual. Fora do seletor, o nome da lista
// de modelos; sem nada, "modelo".
export function nomeDoModelo(ref, env = process.env) {
  if (typeof ref !== 'string' || !ref) return 'modelo';
  const versao = versaoDoClaude(ref)?.versao ?? VERSOES_DO_CLAUDE.find((v) => v === ref);
  if (versao) return nomeDaVersao(versao);
  for (const { modelos } of Object.values(seletoresDosTipos({ env, claudeCode: true }))) {
    const m = modelos.find((x) => x.ref === ref);
    if (m) return m.nome;
  }
  return MODELOS.find((m) => m.ref === ref)?.nome ?? 'modelo';
}

// A frase de produto da falha definitiva, ou null quando não é uma.
export function fraseDaFalhaDefinitiva(texto, ref, env = process.env) {
  const tipo = falhaDefinitiva(texto);
  if (!tipo) return null;
  const nome = nomeDoModelo(ref, env);
  if (tipo === 'fora') return `O ${nome} saiu do ar. Escolha outro no seletor.`;
  if (tipo === 'acesso') return `O ${nome} recusou o acesso. Confira a conexão em Configurações ou escolha outro no seletor.`;
  return `O ${nome} recusou o pedido. Tente de novo ou escolha outro no seletor.`;
}

// O texto que o OpenClaw põe no lugar da resposta quando o pedido ao modelo falhou ("⚠️ <provedor>/<modelo> request failed
// (…)."): vem como fala do agente, com o código 0. É erro, não resposta.
export const ehFalhaDoGateway = (texto) => /^\s*⚠️\s*(?:[\w./-]+ )?(?:LLM )?request (?:failed|rejected)\b/i.test(String(texto ?? ''));
