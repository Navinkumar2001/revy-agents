// Aviso que some sozinho (toast): o jeito único de o painel dizer que algo deu certo. Erro de campo fica junto do campo.
// O estilo `.toast` mora em casca.css; o contêiner é um `role="status"` para o leitor de tela anunciar texto e ação.
// `acao` ({ texto, fazer }) põe um botão no aviso (Desfazer); com o mouse em cima ou o foco nele, o prazo para e,
// quando os dois saem, recomeça.
// `aoSumir(motivo)` roda quando o aviso vai embora sem a ação: 'prazo', ou 'saida' quando a página sai ou a aba some
// (encerrarPendentes: quem grava nessa hora usa fetch com keepalive, porque a página pode não voltar).
// `focar`: se o foco se perdeu (o botão que apagou sumiu da tela), vai para o botão da ação; esse foco não para o prazo.
// `voltarFoco()`: devolve o elemento que recebe o foco quando o aviso sai com o foco dentro dele.
// Aviso com `aoSumir` guarda algo pendente (o Desfazer de apagar): não é trocado. O que chega enquanto ele está na tela
// espera na fila e aparece depois, na ordem; sem pendência, o aviso novo troca o anterior na hora, a não ser que o foco
// esteja dentro dele (o "Ver" do sino): aí o novo também espera, para o foco não cair no body.
let atual = null;
let pendente = false;
const fila = [];

export function mostrarAviso(texto, opcoes = {}) {
  if (pendente || fila.length || document.getElementById('avisos')?.contains(document.activeElement)) { fila.push([texto, opcoes]); return; }
  mostrar(texto, opcoes);
}

// Sair da página ou esconder a aba fecha a janela do Desfazer: o que estava pendente (na tela e na fila) grava agora.
export function encerrarPendentes() {
  const naFila = fila.filter(([, o]) => o.aoSumir);
  fila.splice(0, fila.length, ...fila.filter(([, o]) => !o.aoSumir));
  if (pendente) atual?.('saida');
  for (const [, o] of naFila) o.aoSumir('saida');
}
if (typeof document !== 'undefined') {
  addEventListener('pagehide', encerrarPendentes);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') encerrarPendentes(); });
}

function andar() {
  const proximo = fila.shift();
  if (proximo) mostrar(...proximo);
}

// O contêiner nasce com o módulo, antes do primeiro aviso: leitor de tela costuma calar a primeira mudança de uma
// região viva criada junto com ela.
function caixaDeAvisos() {
  let caixa = document.getElementById('avisos');
  if (!caixa) {
    caixa = document.createElement('div'); caixa.id = 'avisos';
    caixa.setAttribute('role', 'status'); caixa.setAttribute('aria-live', 'polite');
    document.body.append(caixa);
  }
  return caixa;
}
if (typeof document !== 'undefined' && document.body) caixaDeAvisos();

function mostrar(texto, { ms = 2600, acao, aoSumir, focar, voltarFoco } = {}) {
  const caixa = caixaDeAvisos();
  // Com um diálogo modal aberto (a ficha da rotina), só a camada de cima aparece: o contêiner vira popover e sobe acima dele.
  if ('popover' in caixa) {
    caixa.popover ||= 'manual';
    if (caixa.matches(':popover-open') && document.querySelector('dialog:modal')) caixa.hidePopover();
    if (!caixa.matches(':popover-open')) caixa.showPopover();
  }
  atual?.('trocado');
  caixa.querySelector('.toast')?.remove();
  const t = document.createElement('div'); t.className = 'toast';
  const frase = document.createElement('span'); frase.className = 'toast-texto'; frase.textContent = texto;
  t.append(frase);
  let prazo, b, nosso = false;
  const sumir = (motivo) => {
    if (!t.isConnected) return;
    const tinhaFoco = t.contains(document.activeElement);
    clearTimeout(prazo); t.remove();
    if (atual === sumir) { atual = null; pendente = false; }
    if (motivo !== 'acao') aoSumir?.(motivo);
    if (tinhaFoco && motivo !== 'acao') voltarFoco?.()?.focus();
    if (motivo !== 'trocado') andar();
  };
  const esperar = () => { clearTimeout(prazo); prazo = setTimeout(() => sumir('prazo'), ms); };
  if (acao) {
    b = document.createElement('button'); b.type = 'button'; b.className = 'toast-acao'; b.textContent = acao.texto;
    b.addEventListener('click', () => { sumir('acao'); acao.fazer(); });
    t.append(b);
  }
  // O prazo para enquanto o mouse está em cima ou o foco posto pela pessoa está dentro, e recomeça quando os dois acabam.
  // O foco posto pelo código (`focar`) não conta: senão, depois de apagar com o mouse, o aviso nunca mais sairia.
  // Só o mouse em cima segura: no toque, o mouseenter emulado só sairia no próximo toque fora.
  let mouse = false, foco = false;
  const marcar = (m, f) => {
    const antes = mouse || foco; mouse = m; foco = f;
    if (antes && !(mouse || foco)) esperar(); else if (!antes && (mouse || foco)) clearTimeout(prazo);
  };
  t.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') marcar(true, foco); });
  t.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') marcar(false, foco); });
  t.addEventListener('focusin', () => { if (!nosso) marcar(mouse, true); });
  t.addEventListener('focusout', (e) => { if (!t.contains(e.relatedTarget)) marcar(mouse, false); });
  caixa.append(t); atual = sumir; pendente = !!aoSumir; esperar();
  if (b && focar && (!document.activeElement || document.activeElement === document.body)) { nosso = true; b.focus(); nosso = false; }
}
