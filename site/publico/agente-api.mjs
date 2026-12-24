// Importado sob demanda: o caminho absoluto só resolve no navegador, e os testes de node carregam este arquivo por outros módulos.
import { tx } from './idioma.mjs';
import { lerJson } from './resposta.mjs';
const pegarRapido = (...a) => import('/pegar-rapido.mjs').then((m) => m.pegarRapido(...a));
// Chamadas das telas Novo agente e Configurar. `erro.status` leva o código; a mensagem é a do servidor.
async function ler(r) {
  const d = await lerJson(r);
  if (!r.ok) throw Object.assign(new Error(d.erro || tx('Não foi possível concluir.')), { status: r.status, codigo: d.codigo });
  return d;
}
const semResposta = () => { throw Object.assign(new Error(tx('O painel não respondeu.')), { status: 0 }); };
export const pegar = (url) => fetch(url, { cache: 'no-store' }).then(ler, semResposta);
// Como `pegar`, mas abre do guardado (pegar-rapido.mjs); `aoAtualizar(dados)` recebe o dado novo da rede, se mudou e
// se deu certo (erro depois do guardado fica com o guardado na tela).
export const pegarGuardado = (url, aoAtualizar) => pegarRapido(url, (r) => ler(r).then(aoAtualizar, () => {})).then(ler, semResposta);
// `csrf`: o valor ou uma função que o devolve (csrfDaRede).
export const enviar = async (url, csrf, corpo, sinal) => {
  const token = typeof csrf === 'function' ? await csrf() : csrf;
  return fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Painel-CSRF': token }, body: JSON.stringify(corpo), signal: sinal }).then(ler, semResposta);
};
