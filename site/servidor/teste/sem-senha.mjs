// Um painel de verdade, por HTTP, da instalação que nasce sem senha: com bilhete, código e o relógio do teste.
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { request } from 'node:http';
import { criarServidor } from '../server.mjs';
import { emMemoria } from '../../../ops/aprovacao/autonomia-banco.mjs';
import { arquivoPessoas } from '../../../ops/comum/caminhos.mjs';
import { hashDaProva, novoBilhete } from '../../../ops/docker/entrar.mjs';
import { definirSenha } from '../../../ops/pessoas/senha.mjs';

export const DOMINIO = 'painel.exemplo.com.br', MINUTO = 60_000;
const UID = process.getuid?.() ?? 0;
// O cookie, no nome de sempre ou no de https (__Host-): quem confere "sem sessão" confere os dois.
export const pote = (cookies, nome) => cookies.map((c) => c.split(';')[0]).find((c) => [`${nome}=`, `__Host-${nome}=`].some((n) => c.startsWith(n)) && !c.endsWith('='));

// `supervisor`: quem roda o painel, "desktop" (o app) ou "docker". `senhaAntiga`: o PAINEL_SENHA. `buscarGoogle`: google-de-mentira.mjs.
export async function subir(t, { supervisor = 'desktop', env = {}, senha, senhaAntiga, antes, buscarGoogle } = {}) {
  const raiz = await mkdtemp(join(tmpdir(), 'sem-senha-')), doContainer = await mkdtemp(join(tmpdir(), 'root-'));
  t.after(() => Promise.all([raiz, doContainer].map((p) => rm(p, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }))));
  await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true }); await writeFile(join(raiz, '.env'), '');
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true }, caio: {} }));
  if (senha) definirSenha(raiz, 'ana', senha);
  const relogio = { agora: Date.parse('2026-12-24T12:00:00Z') };
  const ambiente = { BRAIN_SUPERVISOR: supervisor, ...env, ...antes?.(relogio) };
  const abrir = async () => {
    const s = criarServidor({ raiz, senha: senhaAntiga, env: ambiente, doRoot: { pasta: doContainer, uid: UID }, agora: () => relogio.agora, sincronizar: () => ({ status: 'ok' }), pausaSync: 0, autonomia: emMemoria(), buscarGoogle });
    await new Promise((r) => s.listen(0, '127.0.0.1', r)); t.after(() => { s.closeAllConnections(); return new Promise((r) => s.close(r)); });
    return s;
  };
  const p = { raiz, relogio, s: await abrir(), ambiente };
  p.reabrir = async () => { p.s.closeAllConnections(); await new Promise((r) => p.s.close(r)); p.s = await abrir(); };
  p.pedir = (caminho, { metodo = 'GET', cabecalhos = {}, corpo, host } = {}) => new Promise((ok, falha) => {
    const porta = p.s.address().port, r = request({ host: '127.0.0.1', port: porta, path: caminho, method: metodo, headers: { host: host ?? `localhost:${porta}`, ...cabecalhos } }, (res) => {
      const partes = []; res.on('data', (d) => partes.push(d));
      res.on('end', () => ok({ status: res.statusCode, vai: res.headers.location, cab: res.headers, cookies: res.headers['set-cookie'] ?? [], texto: Buffer.concat(partes).toString('utf8') }));
    });
    r.on('error', falha); r.end(corpo);
  });
  // De fora: como o Caddy e o cloudflared entregam.
  p.fora = (caminho, o = {}) => p.pedir(caminho, { ...o, host: DOMINIO, cabecalhos: { 'cf-connecting-ip': '203.0.113.9', ...o.cabecalhos } });
  p.formulario = (por, caminho, campos, cabecalhos = {}) => por(caminho, { metodo: 'POST', corpo: new URLSearchParams(campos).toString(), cabecalhos: { origin: por === p.fora ? `https://${DOMINIO}` : `http://localhost:${p.s.address().port}`, 'content-type': 'application/x-www-form-urlencoded', ...cabecalhos } });
  p.bilheteDoApp = () => { const b = novoBilhete(); p.s.guardarBilhete(hashDaProva(b)); return b; };
  p.doRoot = async (nome, texto) => { const f = join(doContainer, nome); await writeFile(f, `${hashDaProva(texto)}\n`); await utimes(f, p.relogio.agora / 1000, p.relogio.agora / 1000); return texto; };
  p.trocar = (bilhete, por = p.pedir, cabecalhos) => p.formulario(por, '/entrar/bilhete', { bilhete }, cabecalhos);
  p.entrar = async (bilhete = p.bilheteDoApp()) => {
    const r = await p.trocar(bilhete); assert.equal(r.status, 303, r.texto.slice(0, 200));
    return p.dentro(pote(r.cookies, 'painel_sessao'));
  };
  p.dentro = async (cookie, por = p.pedir) => {
    const perfil = async () => JSON.parse((await por('/api/perfil', { cabecalhos: { cookie } })).texto), { csrf } = await perfil();
    return { cookie, perfil, status: async () => (await por('/api/perfil', { cabecalhos: { cookie } })).status,
      post: async (rota, corpo) => { const r = await por(rota, { metodo: 'POST', cabecalhos: { cookie, 'content-type': 'application/json', 'x-painel-csrf': csrf }, corpo: JSON.stringify(corpo) }); return { ...r, d: JSON.parse(r.texto || '{}') }; } };
  };
  return p;
}
