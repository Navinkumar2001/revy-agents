// O dono cola a chave do DeepSeek (direto ou pela assinatura do OpenCode Go) no painel, no passo de Configurações.
// O mesmo caminho do composio-ligar.mjs: confere com o provedor antes de gravar, guarda no .env (0600, atômico), põe no
// ambiente do painel, acerta o modelo padrão se o atual ficou sem chave, regenera a config e reinicia o gateway.
// A chave nunca sai daqui: nem na resposta, nem no erro, nem no log, nem no commit (o .env não entra em `mexidos`).
import { chmodSync, existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { arquivoModelo, relativo } from '../../ops/comum/caminhos.mjs';
import { definirVariavel } from '../../ops/comum/env-arquivo.mjs';
import { erro, gravarAtomico } from '../../ops/comum/util.mjs';
import { CHAVES_MODELO, credencialDoPrimario, modeloDoConectado, salvarModelo } from '../../ops/agente/modelo.mjs';
import { conferirChave } from '../../ops/agente/provedor.mjs';
import { naFila } from './agentes.mjs';

// Só os provedores do DeepSeek: o Claude entra pela assinatura (login do Claude Code), não por chave.
export const PROVEDORES_DA_CHAVE = Object.freeze(['opencode-go', 'deepseek']);
// O bash lê o .env sem aspas: nada de espaço, `$`, crase, aspas, `;`, `&` ou `#`. A mesma regra do modelos.mjs.
const CHAVE_SEGURA = /^[A-Za-z0-9._+/=:-]{8,512}$/;
const MARCA = { 'opencode-go': 'OpenCode', deepseek: 'DeepSeek' };
const NOME = { 'opencode-go': 'O OpenCode', deepseek: 'O DeepSeek' };

const lerOuNull = (arquivo) => existsSync(arquivo) ? readFileSync(arquivo, 'utf8') : null;
function devolver(arquivo, texto, modo) {
  if (texto === null) return rmSync(arquivo, { force: true });
  if (!modo) return gravarAtomico(arquivo, texto);
  const temporario = arquivo + '.tmp';
  writeFileSync(temporario, texto, { mode: modo });
  if (process.platform !== 'win32') chmodSync(temporario, modo);
  renameSync(temporario, arquivo);
}

export async function ligarChaveDeModelo({ raiz, env, provedor, chave, buscar = fetch, conferir = conferirChave, regenerar, reiniciar }) {
  if (!PROVEDORES_DA_CHAVE.includes(provedor)) throw erro(400, 'Escolha onde você tem o DeepSeek.');
  if (typeof chave !== 'string' || !CHAVE_SEGURA.test(chave.trim())) throw erro(400, 'Essa chave não confere. Copie de novo, sem espaço, e cole aqui.');
  const valor = chave.trim(), variavel = CHAVES_MODELO[provedor];
  let estado;
  try { estado = await conferir({ provedor, chave: valor, buscar }); } catch { estado = 'sem-resposta'; }
  if (estado === 'chave-recusada') throw erro(400, `${NOME[provedor]} recusou a chave. Copie de novo e cole aqui.`);
  if (estado !== 'ok' && estado !== 'sem-saldo') throw erro(502, `${NOME[provedor]} não respondeu agora. Tente de novo em instantes.`);
  return naFila(raiz, async () => {
    const arqEnv = join(raiz, '.env'), arqModelo = arquivoModelo(raiz);
    const guardado = { env: lerOuNull(arqEnv), modelo: lerOuNull(arqModelo), valor: env[variavel] };
    const mexidos = [];
    try {
      definirVariavel(raiz, variavel, valor);
      env[variavel] = valor;
      // O modelo padrão só muda se o atual ficou sem chave (primeira chave, ou troca de provedor); escolha do dono fica.
      if (credencialDoPrimario(raiz, env).estado !== 'ok') {
        const novo = modeloDoConectado(env);
        if (novo) { salvarModelo(raiz, novo); mexidos.push(relativo.modelo); }
      }
      await regenerar();
    } catch (e) {
      try { devolver(arqEnv, guardado.env, 0o600); devolver(arqModelo, guardado.modelo); }
      catch (falha) { console.error(`chave-modelo: não foi possível desfazer (${falha?.code ?? 'erro'})`); }
      if (guardado.valor === undefined) delete env[variavel]; else env[variavel] = guardado.valor;
      // A mensagem de quem falhou pode citar o ambiente: para fora sai só a genérica.
      console.error(`chave-modelo: não foi possível ligar (${e?.code ?? 'erro'})`);
      throw erro(500, 'Não deu para guardar a chave. Nada mudou; tente de novo.');
    }
    const aviso = estado === 'sem-saldo' ? `Chave ligada, mas a conta do ${MARCA[provedor]} está sem saldo ou sem cota.` : null;
    try { await reiniciar(); } catch { return { mexidos, aviso, erroAoReiniciar: true }; }
    return { mexidos, aviso };
  });
}
