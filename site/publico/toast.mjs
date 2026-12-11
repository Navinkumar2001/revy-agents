// Aviso que some sozinho (toast): o jeito único de o painel dizer que algo deu certo. Erro de campo fica junto do campo.
// O estilo `.toast` mora em casca.css; o contêiner é um `role="status"` para o leitor de tela anunciar texto e ação.
// `acao` ({ texto, fazer }) põe um botão no aviso (Desfazer); com o mouse em cima ou o foco nele, o prazo para.
// `aoSumir` roda quando o aviso vai embora no prazo, sem a ação.
// Aviso com `aoSumir` guarda algo pendente (o Desfazer de apagar): não é trocado. O que chega enquanto ele está na tela
// espera na fila e aparece depois, na ordem; sem pendência, o aviso novo troca o anterior na hora.
let atual = null;
let pendente = false;
const fila = [];

export function mostrarAviso(texto, opcoes = {}) {
  if (pendente || fila.length) { fila.push([texto, opcoes]); return; }
  mostrar(texto, opcoes);
}

function andar() {
  const proximo = fila.shift();
  if (proximo) mostrar(...proximo);
}

function mostrar(texto, { ms = 2600, acao, aoSumir } = {}) {
  let caixa = document.getElementById('avisos');
  if (!caixa) {
    caixa = document.createElement('div'); caixa.id = 'avisos';
    caixa.setAttribute('role', 'status'); caixa.setAttribute('aria-live', 'polite');
    document.body.append(caixa);
  }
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
  let prazo;
  const sumir = (motivo) => {
    if (!t.isConnected) return;
    clearTimeout(prazo); t.remove();
    if (atual === sumir) { atual = null; pendente = false; }
    if (motivo !== 'acao') aoSumir?.();
    if (motivo !== 'trocado') andar();
  };
  const esperar = () => { clearTimeout(prazo); prazo = setTimeout(() => sumir('prazo'), ms); };
  if (acao) {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'toast-acao'; b.textContent = acao.texto;
    b.addEventListener('click', () => { sumir('acao'); acao.fazer(); });
    t.append(b);
  }
  t.addEventListener('mouseenter', () => clearTimeout(prazo));
  t.addEventListener('mouseleave', () => { if (!t.contains(document.activeElement)) esperar(); });
  t.addEventListener('focusin', () => clearTimeout(prazo));
  t.addEventListener('focusout', (e) => { if (!t.contains(e.relatedTarget)) esperar(); });
  caixa.append(t); atual = sumir; pendente = !!aoSumir; esperar();
}
