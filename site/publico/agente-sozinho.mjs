// "Age sozinho" no Configurar (ops/aprovacao/autonomia.mjs): a chave, o "tem certeza?" de ligar e a lista do "Sempre deixar".
// Módulo fechado: devolve um elemento e quem chama põe onde quiser. Grava na hora; o Salvar da página não toca nisto.
import { tx, txDado, txHtml } from './idioma.mjs';
import { escapar } from './personagens.mjs';
import { enviar } from './agente-api.mjs';

export function montarSozinho({ agente, csrf }) {
  let ligado = agente.autonomia === 'sozinho', sempre = [...(agente.sempre ?? [])];
  const el = document.createElement('div');
  el.className = 'af-sozinho';
  el.innerHTML = txHtml`<ul class="linhas"><li><div class="linha fixa"><span class="txt"><strong>Age sozinho</strong><small id="sozinho-dica">Envia, cria e edita sem pedir o seu sim. É perigoso: ligue só em agente em que você confia.</small></span><button type="button" class="troca" role="switch" data-sozinho aria-checked="false" aria-label="Age sozinho" aria-describedby="sozinho-dica"></button></div></li></ul>
<div data-sempre-bloco hidden><h3 id="sozinho-sempre">Já faz sem perguntar</h3><ul class="linhas" aria-labelledby="sozinho-sempre"></ul></div>
<p class="erro" role="alert" hidden></p>
<dialog class="apagar vidro" aria-labelledby="sozinho-titulo" aria-describedby="sozinho-texto"><h2 id="sozinho-titulo">${escapar(tx`Deixar ${agente.nome} agir sozinho?`)}</h2>
<div id="sozinho-texto"><p><strong>É perigoso.</strong> ${escapar(tx`${agente.nome} passa a mandar e-mails e mensagens, criar eventos e editar o que está nas contas dele sem perguntar. Um erro dele sai antes de você ver.`)}</p><p><strong>Não é recomendado para todos os agentes.</strong></p><p>Apagar, dinheiro, acesso, publicar em rede social, o seu WhatsApp e destino novo continuam pedindo o seu sim.</p></div>
<p class="apagar-erro" role="alert" hidden></p>
<div class="apagar-bts"><button type="button" class="acao fantasma" data-nao>Cancelar</button><button type="button" class="acao perigo cheio" data-sim>Deixar agir sozinho</button></div></dialog>`;
  const chave = el.querySelector('[data-sozinho]'), dlg = el.querySelector('dialog'), sim = dlg.querySelector('[data-sim]'), nao = dlg.querySelector('[data-nao]');
  const bloco = el.querySelector('[data-sempre-bloco]'), erroFora = el.querySelector(':scope>.erro'), erroDentro = dlg.querySelector('.apagar-erro');
  const mostrar = (p, texto) => { p.textContent = texto; p.hidden = !texto; };
  function pintar() {
    chave.setAttribute('aria-checked', String(ligado));
    bloco.hidden = !sempre.length;
    bloco.querySelector('ul').innerHTML = sempre.map((a) => { const frase = txDado(a.frase); return `<li><div class="linha fixa"><span class="txt">${escapar(frase)}</span><button type="button" class="acao fantasma" data-tirar="${escapar(a.acao)}" aria-label="${escapar(tx`Voltar a perguntar: ${frase}`)}">${tx('Voltar a perguntar')}</button></div></li>`; }).join('');
  }
  // `agente` acompanha: a página se redesenha com ele quando a rede traz dado novo.
  async function gravar(corpo) {
    const r = await enviar('/api/agentes/autonomia', csrf, { id: agente.id, ...corpo });
    ligado = r.autonomia === 'sozinho'; agente.autonomia = r.autonomia;
    if (corpo.tirar) agente.sempre = sempre = sempre.filter((a) => a.acao !== corpo.tirar);
    pintar();
  }
  chave.addEventListener('click', async () => {
    mostrar(erroFora, '');
    if (!ligado) { mostrar(erroDentro, ''); sim.disabled = false; dlg.showModal(); nao.focus(); return; }
    chave.disabled = true;
    try { await gravar({ autonomia: 'pergunta' }); } catch (e) { mostrar(erroFora, e.message); }
    chave.disabled = false; chave.focus();
  });
  nao.addEventListener('click', () => dlg.close());
  sim.addEventListener('click', async () => {
    sim.disabled = true; mostrar(erroDentro, '');
    try { await gravar({ autonomia: 'sozinho', confirmo: true }); dlg.close(); } catch (e) { mostrar(erroDentro, e.message); sim.disabled = false; }
  });
  bloco.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-tirar]'); if (!b) return;
    b.disabled = true; mostrar(erroFora, '');
    try { await gravar({ tirar: b.dataset.tirar }); (bloco.querySelector('[data-tirar]') ?? chave).focus(); } catch (x) { mostrar(erroFora, x.message); b.disabled = false; }
  });
  pintar();
  return el;
}
