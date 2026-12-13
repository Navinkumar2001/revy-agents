// Memória (só o dono): a lista do que o agente sabe dele. A lista em si vive em memoria-lista.js.
import '/trilho.js';
import { mostrarAviso } from '/toast.mjs';
import { montarMemoria } from '/memoria-lista.js';
import { esperarTela } from '/espera.mjs';
let csrf = '';
async function pedir(rota, corpo) {
  const r = await fetch(rota, { method: 'POST', headers: { 'content-type': 'application/json', 'x-painel-csrf': csrf }, body: JSON.stringify(corpo) });
  if (r.status === 401) { location.href = '/entrar'; throw new Error('Entre novamente.'); }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.erro || 'Não foi possível salvar. Tente de novo.');
  return d;
}
await esperarTela(async () => { try {
  const r = await fetch('/api/perfil', { cache: 'no-store' });
  if (r.status === 401) location.href = '/entrar';
  const perfil = await r.json();
  if (!r.ok) throw new Error(perfil.erro);
  csrf = perfil.csrf;
  await montarMemoria({ pedir, avisar: mostrarAviso, csrf: () => csrf });
  if (document.getElementById('mem').hidden) throw new Error('Não foi possível abrir a memória.');
} catch (e) { const x = document.getElementById('erro'); x.textContent = e.message || 'Não foi possível abrir a memória.'; x.hidden = false; } });
