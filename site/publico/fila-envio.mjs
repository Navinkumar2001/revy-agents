// Fila de mensagens do chat: guardada no localStorage (sobrevive ao recarregar) e com dono por aba, para duas abas
// abertas na mesma conversa não mandarem o mesmo item. Sem `window`/`document` aqui: `guardar` e o relógio vêm de fora.
const VIVA_MS = 60_000; // aba sem batida há mais que isso não existe mais: quem abrir a conversa adota os itens

const lerJson = (guardar, chave) => { try { const t = guardar.getItem(chave); return t ? JSON.parse(t) : null; } catch { return null; } };

export function criarFilas({
  guardar = globalThis.localStorage,
  chave = id => `vb:fila:${id}`,
  chaveAba = a => `vb:fila-aba:${a}`,
  aba = globalThis.crypto?.randomUUID?.() ?? String(Math.random()),
  agora = () => Date.now(),
} = {}) {
  const gravar = (k, v) => { try { guardar.setItem(k, typeof v === 'string' ? v : JSON.stringify(v)); } catch { /* sem espaço ou bloqueado: a fila fica só na memória */ } };
  // Sem localStorage utilizável a fila vive em memória, para o chat não quebrar.
  const memoria = new Map();
  const abrir = id => {
    const guardado = lerJson(guardar, chave(id)) ?? memoria.get(id);
    return { itens: Array.isArray(guardado?.itens) ? guardado.itens : [], parada: Boolean(guardado?.parada) };
  };
  const salvar = (id, fila) => {
    memoria.set(id, fila);
    if (!fila.itens.length) { memoria.delete(id); try { guardar.removeItem(chave(id)); } catch { /* ok */ } return; }
    gravar(chave(id), fila);
  };
  const viva = outra => {
    const batida = Number(lerJson(guardar, chaveAba(outra)));
    return Number.isFinite(batida) && batida > 0 && agora() - batida <= VIVA_MS;
  };
  // Lê a fila já com os itens de abas mortas adotados por esta.
  const ler = id => {
    const fila = abrir(id);
    let mudou = false;
    const vivas = new Map();
    for (const item of fila.itens) {
      if (item.aba === aba) continue;
      if (!vivas.has(item.aba)) vivas.set(item.aba, item.aba ? viva(item.aba) : false);
      if (!vivas.get(item.aba)) { item.aba = aba; mudou = true; }
    }
    if (mudou) salvar(id, fila);
    return fila;
  };
  const bater = () => gravar(chaveAba(aba), String(agora()));
  bater();

  return {
    aba,
    bater,
    por(id, { texto, skill = null }) {
      const fila = ler(id);
      fila.itens.push({ texto, skill, aba });
      salvar(id, fila);
    },
    // Volta para a frente e para a fila: o envio falhou e a pessoa decide se segue.
    devolver(id, item) {
      const fila = ler(id);
      fila.itens.unshift({ texto: item.texto, skill: item.skill ?? null, aba });
      fila.parada = true;
      salvar(id, fila);
    },
    // Entra na frente sem parar a fila: é o "Agora", que sai assim que a resposta parada chegar.
    adiantar(id, { texto, skill = null }) {
      const fila = ler(id);
      fila.itens.unshift({ texto, skill, aba });
      salvar(id, fila);
    },
    // Tira o primeiro item, se for desta aba e a fila não estiver parada.
    proxima(id) {
      const fila = ler(id);
      if (fila.parada || !fila.itens.length || fila.itens[0].aba !== aba) return null;
      const [item] = fila.itens.splice(0, 1);
      salvar(id, fila);
      return item;
    },
    itens: id => ler(id).itens.map(i => ({ ...i })),
    tirar(id, i) {
      const fila = ler(id);
      const [item] = fila.itens.splice(i, 1);
      if (!fila.itens.length) fila.parada = false;
      salvar(id, fila);
      return item ?? null;
    },
    retomar(id) { const fila = ler(id); fila.parada = false; salvar(id, fila); },
    parada: id => { const fila = ler(id); return fila.itens.length > 0 && fila.parada; },
  };
}

// O que uma tecla significa no campo: 'fila' (Enter com a conversa ocupada), 'agora' (Esc, ou Ctrl/Cmd+C sem texto
// selecionado com a conversa ocupada: parar e mandar já), ou null.
export function atalhoDeEnvio(e, { selecionado = false, ocupada = false } = {}) {
  if (e.isComposing) return null;
  if (e.key === 'Escape') return 'agora';
  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && (e.key === 'c' || e.key === 'C')) return ocupada && !selecionado ? 'agora' : null;
  if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) return ocupada ? 'fila' : null;
  return null;
}
