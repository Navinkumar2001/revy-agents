// O dono cola a URL e a chave da Composio no painel. Confere com a Composio antes de gravar, guarda no .env
// (o gateway lê com `set -a; . .env`), cria a entrada `composio` se faltar, regenera a config e reinicia o gateway.
// A chave nunca sai daqui: nem na resposta, nem no erro, nem no commit (o .env não entra em `mexidos`).
import { chmodSync, existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { arquivoIntegracoes, relativo } from '../../ops/comum/caminhos.mjs';
import { definirVariavel } from '../../ops/comum/env-arquivo.mjs';
import { erro, gravarAtomico } from '../../ops/comum/util.mjs';
import { clienteComposio } from '../../ops/conexoes/composio-mcp.mjs';
import { lerIntegracoes } from '../../ops/conexoes/integracoes.mjs';
import { naFila } from './agentes.mjs';

// Lista de permitidos: o bash lê o .env sem aspas, então `&`, `;`, `$`, crase, aspas, espaço e `#` não podem entrar.
const URL_SEGURA = /^https:\/\/[A-Za-z0-9.-]+(:\d{1,5})?(\/[A-Za-z0-9._\-/%+=,:@]*)?(\?[A-Za-z0-9._\-/%+=,:@]*)?$/;
const CHAVE_SEGURA = /^[A-Za-z0-9._+/=-]{8,500}$/;
const ENTRADA = { ativa: true, url: '${COMPOSIO_MCP_URL}', headers: { 'x-consumer-api-key': '${COMPOSIO_MCP_TOKEN}' }, modo: 'leitura' };

function urlValida(url) {
  if (typeof url !== 'string' || !URL_SEGURA.test(url)) return false;
  let u;
  try { u = new URL(url); } catch { return false; }
  const host = u.hostname;
  return u.protocol === 'https:' && !u.username && !u.password && (host === 'composio.dev' || host.endsWith('.composio.dev'));
}

const lerOuNull = (arquivo) => existsSync(arquivo) ? readFileSync(arquivo, 'utf8') : null;
function devolver(arquivo, texto, modo) {
  if (texto === null) return rmSync(arquivo, { force: true });
  if (!modo) return gravarAtomico(arquivo, texto);
  const temporario = arquivo + '.tmp';
  writeFileSync(temporario, texto, { mode: modo });
  if (process.platform !== 'win32') chmodSync(temporario, modo);
  renameSync(temporario, arquivo);
}

export async function ligarComposio({ raiz, env, url, chave, buscar = fetch, regenerar, reiniciar }) {
  if (!urlValida(url)) throw erro(400, 'Confira o endereço: ele começa com https:// e é da Composio.');
  if (typeof chave !== 'string' || !CHAVE_SEGURA.test(chave)) throw erro(400, 'Confira a chave: copie de novo, sem espaço.');
  return naFila(raiz, async () => {
    try {
      const r = await clienteComposio({ url, headers: { 'x-consumer-api-key': chave }, buscar })('COMPOSIO_MANAGE_CONNECTIONS', { toolkits: [{ name: 'gmail', action: 'list' }] });
      if (r?.isError) throw new Error('recusada');
    } catch {
      throw erro(400, 'A Composio recusou o endereço ou a chave. Confira e cole de novo.');
    }
    // Lido só agora, depois da rede: outra rotina pode ter gravado o integracoes.json enquanto a Composio respondia.
    const integracoes = lerIntegracoes(raiz);
    const arqEnv = join(raiz, '.env'), arqInteg = arquivoIntegracoes(raiz);
    const guardado = { env: lerOuNull(arqEnv), integ: lerOuNull(arqInteg), url: env.COMPOSIO_MCP_URL, token: env.COMPOSIO_MCP_TOKEN };
    const voltarEnv = (nome, valor) => { if (valor === undefined) delete env[nome]; else env[nome] = valor; };
    const criou = !Object.hasOwn(integracoes, 'composio'), reativou = !criou && integracoes.composio?.ativa === false;
    try {
      definirVariavel(raiz, 'COMPOSIO_MCP_URL', url);
      definirVariavel(raiz, 'COMPOSIO_MCP_TOKEN', chave);
      env.COMPOSIO_MCP_URL = url; env.COMPOSIO_MCP_TOKEN = chave;
      if (criou || reativou) gravarAtomico(arqInteg, JSON.stringify({ ...integracoes, composio: criou ? ENTRADA : { ...integracoes.composio, ativa: true } }, null, 2) + '\n');
      await regenerar();
    } catch (e) {
      try { devolver(arqEnv, guardado.env, 0o600); devolver(arqInteg, guardado.integ); }
      catch (falha) { console.error(`composio-ligar: não foi possível desfazer (${falha?.code ?? 'erro'})`); }
      voltarEnv('COMPOSIO_MCP_URL', guardado.url); voltarEnv('COMPOSIO_MCP_TOKEN', guardado.token);
      throw e;
    }
    const mexidos = criou || reativou ? [relativo.integracoes] : [];
    // A config já foi gerada: se o gateway não reinicia, o arquivo mexido ainda precisa ir ao commit.
    try { await reiniciar(); } catch { return { mexidos, erroAoReiniciar: true }; }
    return { mexidos };
  });
}
