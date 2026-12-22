// O modelo como a pessoa entende: a marca de quem fez e um nome legível ("opencode-go/deepseek-v4.1-flash" -> DeepSeek V4.1 Flash).
import { tx } from './idioma.mjs';
import { marcaFonte } from '/galaxia.mjs';
const NOMES = { deepseek: 'DeepSeek', claude: tx('Claude'), gpt: 'GPT', gemini: tx('Gemini'), opus: tx('Opus'), sonnet: tx('Sonnet'), haiku: tx('Haiku'), flash: tx('Flash'), pro: tx('Pro') };
export function nomeDoModelo(ref) {
  const modelo = String(ref ?? '').split('/').pop();
  // Números seguidos são uma versão: claude-sonnet-5-5 -> Claude Sonnet 5.5.
  return modelo.replace(/(\d)-(?=\d)/g, '$1.').split('-').map(p => NOMES[p] ?? (/^v\d/.test(p) ? p.toUpperCase() : p[0]?.toUpperCase() + p.slice(1))).join(' ');
}
export function chipDoModelo(ref) {
  const marca = marcaFonte('modelo', ref), chip = document.createElement('span');
  chip.className = 'brand-chip' + (marca?.clara ? ' light' : '');
  chip.setAttribute('aria-hidden', 'true');
  if (marca) { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', marca.vb); s.innerHTML = marca.miolo; chip.append(s); }
  else chip.textContent = nomeDoModelo(ref)[0] ?? '?';
  return chip;
}
export const dolar = v => 'US$ ' + (v > 0 && v < 0.01 ? v.toFixed(3) : v.toFixed(2)).replace('.', ',');
