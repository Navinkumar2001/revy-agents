// "Melhorar com IA" do Configurar, numa janela: a espera, a sugestão, "O que mudar?" e usar ou descartar. Nada grava aqui: usar o
// texto troca o que está nos campos, e o Salvar da página é que grava.
import { tx, txHtml } from './idioma.mjs';
import { criarJanela } from './agente-janelas.mjs';
import { mostrarAviso } from './toast.mjs';
import { anelHtml } from './espera.mjs';
import { limiteInstrucoes } from './agente-form.mjs';

const osso = (classe) => `<span class="osso ${classe}"></span>`;

// `melhorar(corpo, sinal)` chama a IA; `ler()` devolve { nome, faz, instrucoes }; `trocar({ faz, instrucoes })` escreve nos campos;
// `semTexto()` roda quando não há o que melhorar.
export function montarMelhorar({ botao, melhorar, ler, trocar, semTexto }) {
  let pedido = null, sugestao = null;
  const j = criarJanela({ id: 'dlg-melhorar', aoFechar: () => { parar(); sugestao = null; el('ajuste').value = ''; } });
  j.meio.innerHTML = txHtml`<div data-ai="espera" role="status"><p class="ai-linha"><span data-ai="anel"></span><span>Reescrevendo o seu texto.</span></p><div class="ai-ossos" aria-hidden="true">${osso('frase')}${osso('larga')}${osso('larga')}${osso('frase')}${osso('curto')}</div></div>
<div data-ai="sug" hidden><h3 class="cf-rot">O que ele faz</h3><p class="ai-caixa" data-ai="sug-faz"></p><h3 class="cf-rot" id="ai-instr">Instruções</h3><div class="ai-caixa ai-instr" data-ai="sug-instrucoes" role="group" aria-labelledby="ai-instr" tabindex="0"></div>
<label class="cf-rot" for="ai-ajuste">O que mudar?</label><div class="ai-outra"><input id="ai-ajuste" data-ai="ajuste" maxlength="300" autocomplete="off" enterkeyhint="send" placeholder="Mais curto, e me avise às 22h"><button type="button" class="cf-bt" data-ai="outra">Gerar outra</button></div></div>
<p class="cf-erro" role="alert" data-ai="erro" hidden></p>`;
  j.pe.innerHTML = txHtml`<button type="button" class="cf-bt" data-ai="cancelar" data-fechar>Cancelar</button><button type="button" class="cf-bt" data-ai="descartar" data-fechar hidden>Descartar</button><button type="button" class="cf-bt" data-ai="denovo" hidden>Tentar de novo</button><button type="button" class="cf-bt cheio" data-ai="usar" hidden>Usar este texto</button>`;
  j.pe.hidden = false;
  const el = (n) => j.el.querySelector(`[data-ai="${n}"]`);
  // Para o pedido em curso; a resposta atrasada dele é ignorada.
  function parar() { pedido?.abort(); pedido = null; }
  function pintar(erro = '') {
    const esperando = pedido !== null, tem = sugestao !== null && !esperando;
    j.titulo.textContent = esperando ? tx('Reescrevendo o seu texto…') : tem ? tx('É isso que você quer?') : tx('Melhorar com IA');
    el('espera').hidden = !esperando; el('anel').innerHTML = esperando ? anelHtml(22) : ''; // o anel só existe enquanto se espera
    el('sug').hidden = !tem;
    el('erro').textContent = erro; el('erro').hidden = !erro;
    el('cancelar').hidden = tem; el('descartar').hidden = el('usar').hidden = !tem; el('denovo').hidden = esperando || tem;
    if (tem) { el('sug-faz').textContent = sugestao.faz; el('sug-instrucoes').textContent = sugestao.instrucoes; }
  }
  async function gerar() {
    if (pedido) return;
    const e = ler(), ajuste = el('ajuste').value.trim(), meu = new AbortController();
    if (!e.faz.trim() && !e.instrucoes.trim()) { semTexto(); return; }
    pedido = meu; pintar();
    if (j.el.open) el('cancelar').focus(); else j.abrir(el('cancelar'));
    let erro = '';
    try {
      const d = await melhorar({ nome: e.nome, faz: e.faz, instrucoes: e.instrucoes, ...(sugestao && ajuste && { ajuste }), ...(sugestao && { anterior: sugestao }) }, meu.signal);
      if (pedido !== meu) return;
      if (typeof d.faz !== 'string' || typeof d.instrucoes !== 'string') throw new Error(tx('A IA respondeu de um jeito inesperado. Tente de novo.'));
      sugestao = { faz: d.faz.slice(0, 160), instrucoes: d.instrucoes.slice(0, limiteInstrucoes) };
      el('ajuste').value = '';
    } catch (x) { if (pedido !== meu) return; erro = x.message; }
    // Com sugestão na tela, o erro aparece embaixo dela e ela continua valendo.
    pedido = null; pintar(erro);
    el('sug-instrucoes').scrollTop = 0; j.meio.scrollTop = erro ? j.meio.scrollHeight : 0;
    el(sugestao ? 'usar' : 'denovo').focus({ preventScroll: true });
  }
  function usar() {
    if (!sugestao) return;
    const { faz, instrucoes } = ler(), novo = sugestao;
    trocar(novo); j.fechar();
    mostrarAviso(tx('Texto trocado.'), { ms: 10000, acao: { texto: tx('Desfazer'), fazer: () => {
      const agora = ler();
      // Quem já escreveu por cima não perde o que escreveu.
      if (agora.faz !== novo.faz || agora.instrucoes !== novo.instrucoes) { mostrarAviso(tx('O texto já mudou depois da troca.')); return; }
      trocar({ faz, instrucoes }); mostrarAviso(tx('Voltou o seu texto.')); botao.focus();
    } } });
  }
  botao.addEventListener('click', gerar);
  el('outra').addEventListener('click', gerar); el('denovo').addEventListener('click', gerar); el('usar').addEventListener('click', usar);
  el('ajuste').addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && !ev.isComposing) { ev.preventDefault(); gerar(); } });
}
