// "Entrar com Google" no Meu perfil: a janela que guarda a chave do Google Cloud, liga a conta e desliga. A ida ao Google sai
// daqui com a senha conferida; a volta cai em /perfil?google=..., que vira um aviso.
import { tx } from './idioma.mjs';
import { campoDeSenha, comEntradaNova } from './criar-senha.mjs';

const $ = (id) => document.getElementById(id);
const AVISOS = {
  ligado: tx('Google ligado. Agora dá para entrar com ele.'),
  falhou: tx('O Google não confirmou a sua conta. Tente de novo.'),
  ocupada: tx('Essa conta do Google já abre o perfil de outra pessoa.'),
};

export function montarGoogle({ pedir: pedirUma, avisar, semSenha }) {
  const pedir = (rota, corpo) => comEntradaNova(() => pedirUma(rota, corpo)), campo = campoDeSenha($('g-senha'));
  const janela = $('google-janela'), form = $('google-form'), arquivo = $('g-chave'), raiz = document.documentElement;
  let estado = null, trocando = false, ocupado = false, desceuFora = false;
  const dizer = (texto) => { $('google-msg').textContent = texto; $('google-msg').classList.toggle('erro', Boolean(texto)); };

  function desenhar() {
    const ligado = Boolean(estado.email), passos = !ligado && (!estado.chave || trocando);
    $('google-conta').hidden = !ligado; $('google-conta').textContent = estado.email ?? '';
    $('google-passos').hidden = !passos; $('google-retorno').textContent = estado.retorno;
    $('google-trocar').hidden = ligado || passos;
    $('google-ir').textContent = ligado ? tx('Desligar') : tx('Continuar com Google');
  }
  function fechar() { if (!ocupado) janela.close(); }

  $('google-abrir').addEventListener('click', () => {
    trocando = false; desenhar(); campo.pintar(semSenha());
    raiz.classList.toggle('com-barra', innerWidth > raiz.clientWidth); raiz.classList.add('janela-aberta');
    janela.showModal(); if ($('google-passos').hidden) $('g-senha').focus();
  });
  $('google-cancelar').addEventListener('click', fechar);
  $('google-trocar').addEventListener('click', () => { trocando = true; desenhar(); });
  $('google-copiar').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(estado.retorno); $('google-copiar').textContent = tx('Copiado'); setTimeout(() => { $('google-copiar').textContent = tx('Copiar'); }, 1500); }
    catch { getSelection().selectAllChildren($('google-retorno')); }
  });
  arquivo.addEventListener('change', () => { $('google-arquivo').textContent = arquivo.files[0]?.name ?? tx('Escolher arquivo'); dizer(''); });
  janela.addEventListener('cancel', (e) => { if (ocupado) e.preventDefault(); });
  janela.addEventListener('pointerdown', (e) => { desceuFora = e.target === janela; });
  janela.addEventListener('click', (e) => { if (e.target === janela && desceuFora) fechar(); });
  janela.addEventListener('close', () => {
    raiz.classList.remove('janela-aberta', 'com-barra'); form.reset(); dizer('');
    $('google-arquivo').textContent = tx('Escolher arquivo'); $('google-abrir').focus({ preventScroll: true });
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (ocupado) return;
    const comChave = !$('google-passos').hidden;
    if (comChave && !arquivo.files[0]) return dizer(tx('Escolha o arquivo da chave do Google.'));
    if (!$('g-senha').value) { dizer(tx('Preencha a sua senha.')); return $('g-senha').focus(); }
    if (campo.falta()) return dizer(campo.falta());
    ocupado = $('google-ir').disabled = true; dizer('');
    try {
      const senha = $('g-senha').value;
      if (estado.email) {
        const r = await pedir('/api/perfil/google-desligar', { senha });
        ocupado = false; janela.close(); pintar(r.google); avisar(tx('Google desligado. Os outros aparelhos saíram da conta.'));
      } else {
        const r = await pedir('/api/perfil/google', { senha, ...(comChave && { chave: (await arquivo.files[0].text()).slice(0, 8000) }) });
        location.assign(r.url);
      }
    } catch (err) { dizer(err.message); } finally { ocupado = $('google-ir').disabled = false; }
  });

  function pintar(novo) {
    estado = novo ?? null;
    $('google-abrir').hidden = !estado;
    if (!estado) return;
    $('google-estado').textContent = estado.email ? tx('Ligado') : tx('Ligar');
    $('google-estado').classList.toggle('ok', Boolean(estado.email));
  }
  const volta = new URLSearchParams(location.search).get('google');
  if (volta) {
    history.replaceState(null, '', location.pathname);
    if (Object.hasOwn(AVISOS, volta)) avisar(AVISOS[volta], { ms: 6000 });
  }
  return { pintar };
}
