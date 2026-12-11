// Aviso que some sozinho (toast). O estilo `.toast` mora em casca.css; o contêiner é um `role="status"` para o leitor de tela anunciar.
export function mostrarAviso(texto, { ms = 2600 } = {}) {
  let caixa = document.getElementById('avisos');
  if (!caixa) {
    caixa = document.createElement('div'); caixa.id = 'avisos';
    caixa.setAttribute('role', 'status'); caixa.setAttribute('aria-live', 'polite');
    document.body.append(caixa);
  }
  caixa.querySelector('.toast')?.remove();
  const t = document.createElement('div'); t.className = 'toast'; t.textContent = texto;
  caixa.append(t); setTimeout(() => t.remove(), ms);
}
