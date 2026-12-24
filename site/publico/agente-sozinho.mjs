// "Age sozinho" no Configurar (ops/aprovacao/autonomia.mjs): a chave, o "Tem certeza?" com a senha e a lista do "Sempre deixar".
// Grava na hora; o Salvar da página não toca nisto. Ligado, a tela avisa sem gritar: só o ícone, a linha e a chave levam a cor.
import { tx, txDado, txHtml } from './idioma.mjs';
import { escapar } from './personagens.mjs';
import { enviar, pegar } from './agente-api.mjs';
import { campoDeSenha, comEntradaNova } from './criar-senha.mjs';
import { mostrarAviso } from './toast.mjs';
import { criarJanela, ICONE } from './agente-janelas.mjs';
import { partesDaFrase, servicoDaAcao } from './agente-pecas.mjs';

// O "Tem certeza?" com o aviso de perigo e a senha do painel: o mesmo no Configurar do agente e em Ajustes.
// `perguntar(agente, confirmar)`: `confirmar(senha)` grava; o erro dele aparece na própria janela.
let janelaUnica = null;
export function janelaDeCerteza() {
  if (janelaUnica) return janelaUnica;
  let confirmar = null;
  const certeza = criarJanela({ id: 'dlg-certeza', classe: 'certeza', titulo: tx('Tem certeza?'), aoFechar: () => campo.limpar() });
  certeza.el.setAttribute('aria-describedby', 'dlg-certeza-p');
  certeza.titulo.insertAdjacentHTML('beforebegin', ICONE.alerta);
  certeza.meio.innerHTML = txHtml`<div id="dlg-certeza-p"></div><form id="f-certeza"><label class="cf-rot" for="cf-senha">Sua senha do painel</label><input type="password" id="cf-senha" autocomplete="current-password" required><p class="cf-erro" role="alert" hidden></p></form>`;
  certeza.pe.innerHTML = txHtml`<button type="submit" form="f-certeza" class="cf-bt risco" data-sim>Deixar agir sozinho</button><button type="button" class="cf-bt cheio" data-nao data-fechar>Cancelar</button>`;
  certeza.pe.hidden = false;
  const senha = certeza.meio.querySelector('input'), erro = certeza.meio.querySelector('.cf-erro'), sim = certeza.pe.querySelector('[data-sim]'), nao = certeza.pe.querySelector('[data-nao]');
  const campo = campoDeSenha(senha);
  const travar = (t) => { sim.disabled = nao.disabled = senha.readOnly = t; certeza.el.toggleAttribute('data-travado', t); };

  function perguntar({ nome, terminal }, aoConfirmar) {
    confirmar = aoConfirmar;
    certeza.meio.querySelector('#dlg-certeza-p').innerHTML = `<p>${escapar(tx`${nome} vai mandar mensagens, publicar e mexer nas suas contas sem perguntar. Um e-mail ou site mal-intencionado pode enganar ele. Só pergunta antes de gastar dinheiro, apagar de vez ou mudar senha e acesso.`)}</p>${terminal ? txHtml`<p class="cf-terminal">Este agente tem terminal. Pelo terminal ele pode tudo na máquina onde o Revy Agents roda, sem exceção e sem perguntar: gastar, apagar, trocar senhas e mudar esta própria escolha.</p>` : ''}`;
    travar(false); erro.hidden = true;
    certeza.abrir(nao);
    // Sem senha na instalação, é aqui que ela nasce. Até saber, o botão espera.
    sim.disabled = true;
    pegar('/api/perfil').then((p) => campo.pintar(p.semSenha), () => {}).finally(() => { sim.disabled = false; });
  }
  certeza.meio.querySelector('form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (sim.disabled) return;
    if (campo.falta()) { erro.textContent = campo.falta(); erro.hidden = false; return; }
    travar(true); erro.hidden = true;
    try { await comEntradaNova(() => confirmar(senha.value)); campo.limpar(); certeza.fechar(); } catch (e) { erro.textContent = e.message; erro.hidden = false; senha.select(); }
    travar(false);
  });
  janelaUnica = { perguntar, ocupada: () => certeza.el.hasAttribute('data-travado') };
  return janelaUnica;
}

// `atual()` devolve o agente como a página o tem agora; `marca(toolkit)` desenha a pastilha do serviço. Devolve { chave, sempre }: os dois
// blocos, para quem chama pôr no lugar, e `receber`, para o dado que a rede traz depois.
export function montarSozinho({ atual, csrf, marca, aoMudar = () => {} }) {
  let ligado, sempre;
  const caixa = document.createElement('div'); caixa.className = 'cf-perigo'; caixa.id = 'sozinho';
  caixa.innerHTML = txHtml`${ICONE.alerta}<b id="r-soz">Age sozinho</b><button type="button" class="cf-chave" role="switch" data-sozinho aria-checked="false" aria-labelledby="r-soz" aria-describedby="r-soz2"></button><small id="r-soz2"></small>`;
  const lista = document.createElement('button'); lista.type = 'button'; lista.className = 'cf-lin'; lista.id = 'sempre';
  const chave = caixa.querySelector('[data-sozinho]');

  const janelaDoSim = janelaDeCerteza(), jSempre = criarJanela({ id: 'dlg-sempre', titulo: tx('Sempre deixar, do chat') });
  function pintar() {
    caixa.classList.toggle('on', ligado);
    chave.setAttribute('aria-checked', String(ligado));
    caixa.querySelector('small').textContent = ligado ? tx('Ligado: envia e publica sem perguntar a você.') : tx('Só pergunta antes de gastar dinheiro, apagar de vez ou mudar senha e acesso. É perigoso: ligue só em agente em que você confia.');
    const marcas = [...new Set(sempre.map((a) => servicoDaAcao(a.acao)))];
    lista.innerHTML = txHtml`<span>Sempre deixar, do chat</span>${sempre.length ? `<i class="cf-logos">${marcas.slice(0, 3).map(marca).join('')}${marcas.length > 3 ? `<b>+${marcas.length - 3}</b>` : ''}</i>` : txHtml('<small>Nenhuma</small>')}${ICONE.seta}`;
    lista.setAttribute('aria-label', sempre.length ? tx`Sempre deixar, do chat: ${sempre.length}` : tx('Sempre deixar, do chat: nenhuma'));
    jSempre.meio.innerHTML = sempre.length
      ? `<ul>${sempre.map((a) => { const { acao, conta } = partesDaFrase(a.frase), frase = txDado(acao); return `<li class="cf-item">${marca(servicoDaAcao(a.acao))}<span class="cf-txt"><b>${escapar(frase.charAt(0).toUpperCase() + frase.slice(1))}</b>${conta ? `<small>${escapar(conta)}</small>` : ''}</span><button type="button" class="cf-bt" data-tirar="${escapar(a.acao)}" aria-label="${escapar(tx`Voltar a perguntar: ${conta ? `${frase}, ${conta}` : frase}`)}">${tx('Voltar a perguntar')}</button></li>`; }).join('')}</ul>`
      : txHtml('<p class="cf-nota">Nada aqui. Quando você escolher “Sempre deixar” no chat, a ação aparece nesta lista.</p>');
  }
  const receber = (a) => { if (janelaDoSim.ocupada() || chave.disabled) return; ligado = a.autonomia === 'sozinho'; sempre = [...(a.sempre ?? [])]; pintar(); };
  // O agente da página acompanha: ela se redesenha com ele quando a rede traz dado novo.
  async function gravar(corpo) {
    const r = await enviar('/api/agentes/autonomia', csrf, { id: atual().id, ...corpo });
    ligado = r.autonomia === 'sozinho';
    if (corpo.tirar) sempre = sempre.filter((a) => a.acao !== corpo.tirar);
    Object.assign(atual(), { autonomia: r.autonomia, sempre });
    pintar(); aoMudar(ligado);
  }
  chave.addEventListener('click', async () => {
    if (!ligado) { janelaDoSim.perguntar(atual(), (senha) => gravar({ autonomia: 'sozinho', senha })); return; }
    chave.disabled = true;
    try { await gravar({ autonomia: 'pergunta' }); mostrarAviso(tx('Salvo')); } catch (e) { mostrarAviso(e.message, { ms: 8000 }); }
    chave.disabled = false; chave.focus();
  });
  lista.addEventListener('click', () => jSempre.abrir());
  jSempre.meio.addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-tirar]'); if (!b) return;
    b.disabled = true;
    try { await gravar({ tirar: b.dataset.tirar }); mostrarAviso(tx('Salvo')); (jSempre.meio.querySelector('[data-tirar]') ?? jSempre.el.querySelector('[data-fechar]')).focus(); } catch (x) { mostrarAviso(x.message, { ms: 8000 }); b.disabled = false; }
  });
  receber(atual());
  return { chave: caixa, sempre: lista, receber };
}
