// Fila de mensagens do chat: guardada no localStorage (sobrevive ao recarregar) e com dono por aba, para duas abas
// abertas na mesma conversa não mandarem o mesmo item. Sem `window`/`document` aqui: `guardar` e o relógio vêm de fora.
// Aba sem batida há mais que isso não existe mais: quem abrir a conversa adota os itens. Larga de propósito: aba
// escondida tem timer contido (cerca de 1 por minuto) e aba suspensa no celular para de vez.
const VIVA_MS = 180_000;

const lerJson = (guardar, chave) => { try { const t = guardar.getItem(chave); return t ? JSON.parse(t) : null; } catch { return null; } };

// Anexo que vai junto do item: só a referência do arquivo que já subiu ao servidor (o nome salvo lá, o formato e o tamanho),
// nunca o conteúdo. O localStorage guarda isto e nada mais; o que vier torto (de outra versão, ou mexido à mão) fica de fora.
const NOME_SALVO = /^[\w.-]{1,120}$/;
export function anexosDoItem(lista) {
  if (!Array.isArray(lista)) return [];
  return lista
    .filter(a => a && typeof a.salvo === 'string' && NOME_SALVO.test(a.salvo))
    .map(a => ({ salvo: a.salvo, formato: typeof a.formato === 'string' ? a.formato.slice(0, 5).toLowerCase() : '', bytes: Number.isFinite(a.bytes) && a.bytes > 0 ? a.bytes : 0 }));
}
// O item como ele é guardado: id, texto, skill, anexos (só a referência) e a aba dona.
// `id`: estável enquanto o item existe (tirar, editar e rodar agora o acham por ele, não pela posição, que outra aba pode
// mudar). Item que volta à fila (devolver, adiantar) guarda o id que já tinha.
// `tarefa`: o número da tarefa a que o dono ligou a mensagem (chat-tarefas.mjs).
// `continuar`: o Continuar do aviso de interrompido (o servidor junta as do meio que o agente não leu).
const ID_DO_ITEM = /^[\w-]{1,64}$/;
const novoId = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
const itemGuardado = ({ id, texto = '', skill = null, anexos, continuar, tarefa } = {}, aba) => ({ id: typeof id === 'string' && ID_DO_ITEM.test(id) ? id : novoId(), texto: String(texto ?? ''), skill: skill ?? null, anexos: anexosDoItem(anexos), aba, ...(continuar === true && { continuar: true }), ...(Number.isSafeInteger(tarefa) && tarefa > 0 && { tarefa }) });

export function criarFilas({
  guardar = globalThis.localStorage,
  chave = id => `vb:fila:${id}`,
  chaveAba = a => `vb:fila-aba:${a}`,
  sessao = globalThis.sessionStorage,
  aba: abaFixa,
  agora = () => Date.now(),
} = {}) {
  const gravar = (k, v) => { try { guardar.setItem(k, typeof v === 'string' ? v : JSON.stringify(v)); } catch { /* sem espaço ou bloqueado: a fila fica só na memória */ } };
  // Sem localStorage utilizável a fila vive em memória, para o chat não quebrar.
  const memoria = new Map();
  const abrir = id => {
    const guardado = lerJson(guardar, chave(id)) ?? memoria.get(id);
    const itens = Array.isArray(guardado?.itens) ? guardado.itens.filter(i => i && typeof i === 'object').map(i => ({ ...i, anexos: anexosDoItem(i.anexos) })) : [];
    // `parada`: false, true (um envio falhou) ou 'parar' (o dono apertou Parar: a fila espera ele tocar Rodar agora ou mandar outra).
    return { itens, parada: guardado?.parada === 'parar' ? 'parar' : Boolean(guardado?.parada) };
  };
  const salvar = (id, fila) => {
    memoria.set(id, fila);
    if (!fila.itens.length) { memoria.delete(id); try { guardar.removeItem(chave(id)); } catch { /* ok */ } return; }
    gravar(chave(id), fila);
  };
  // Batida: {t, nonce, saiu}. Texto puro (só o número) também vale.
  const batidaDe = outra => {
    const b = lerJson(guardar, chaveAba(outra));
    return typeof b === 'number' ? { t: b } : (b ?? {});
  };
  const viva = outra => { const { t } = batidaDe(outra); return Number.isFinite(t) && t > 0 && agora() - t <= VIVA_MS; };
  // O id da aba fica no sessionStorage: recarregar mantém o id (a fila volta a ser dela na hora), outra aba não o
  // compartilha. "Duplicar aba" copia o sessionStorage: se a batida do id é recente, de outra carga e a aba não disse
  // que saiu (pagehide), há duas abas vivas com o mesmo id, e esta ganha um id novo.
  const nonce = globalThis.crypto?.randomUUID?.() ?? String(Math.random());
  const aba = abaFixa ?? (() => {
    let id = null;
    try { id = sessao.getItem('vb:fila-aba-id'); } catch { /* sem sessionStorage */ }
    if (id) { const b = batidaDe(id); if (viva(id) && b.nonce && b.nonce !== nonce && !b.saiu) id = null; }
    id ??= novoId();
    try { sessao.setItem('vb:fila-aba-id', id); } catch { /* ok */ }
    return id;
  })();
  // Lê a fila já com os itens de abas mortas adotados por esta. Item sem id (de antes dos ids) ganha um e a fila é regravada,
  // para o id ser o mesmo na próxima leitura e nas outras abas.
  const ler = id => {
    const fila = abrir(id);
    let mudou = false;
    const vivas = new Map();
    for (const item of fila.itens) {
      if (typeof item.id !== 'string' || !ID_DO_ITEM.test(item.id)) { item.id = novoId(); mudou = true; }
      if (item.aba === aba) continue;
      if (!vivas.has(item.aba)) vivas.set(item.aba, item.aba ? viva(item.aba) : false);
      if (!vivas.get(item.aba)) { item.aba = aba; mudou = true; }
    }
    if (mudou) salvar(id, fila);
    return fila;
  };
  const bater = (saiu = false) => gravar(chaveAba(aba), { t: agora(), nonce, saiu });
  bater();

  return {
    aba,
    bater: () => bater(),
    // Página saindo (recarregar ou fechar): a próxima carga com este id pode reassumir a fila sem esperar.
    sair: () => bater(true),
    // `antesDe`: ids dos itens que vinham depois deste (o Editar devolve o item ao lugar dele). Entra antes do primeiro que
    // ainda está na fila; nenhum está mais (já rodaram ou saíram), vai para o fim, que é o lugar dele entre os que sobraram.
    por(id, item, { antesDe = [] } = {}) {
      const fila = ler(id);
      const ids = new Set(antesDe);
      const i = ids.size ? fila.itens.findIndex(x => ids.has(x.id)) : -1;
      if (i < 0) fila.itens.push(itemGuardado(item, aba)); else fila.itens.splice(i, 0, itemGuardado(item, aba));
      salvar(id, fila);
    },
    // Volta para a frente e para a fila: o envio falhou e a pessoa decide se segue.
    devolver(id, item) {
      const fila = ler(id);
      fila.itens.unshift(itemGuardado(item, aba));
      fila.parada = true;
      salvar(id, fila);
    },
    // Entra na frente sem parar a fila: é o "Agora", que sai assim que a resposta parada chegar.
    adiantar(id, item) {
      const fila = ler(id);
      fila.itens.unshift(itemGuardado(item, aba));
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
    itens: id => ler(id).itens.map(i => ({ ...i, anexos: i.anexos.map(a => ({ ...a })) })),
    // Tira o item pelo id dele. Já não existe (outra aba o mandou, tirou ou editou): não faz nada e devolve null.
    tirar(id, idDoItem) {
      const fila = ler(id);
      const i = fila.itens.findIndex(x => x.id === idDoItem);
      if (i < 0) return null;
      const [item] = fila.itens.splice(i, 1);
      if (!fila.itens.length) fila.parada = false;
      salvar(id, fila);
      return item;
    },
    // A chave do localStorage da fila de uma conversa: a página ouve o `storage` dela para redesenhar quando outra aba mexe.
    chaveDe: id => chave(id),
    retomar(id) { const fila = ler(id); fila.parada = false; salvar(id, fila); },
    // Segura a fila sem mexer nos itens. `motivo` 'parar': o Parar do dono; outro valor: um envio falhou. Fila vazia não guarda
    // nada (não há o que segurar).
    parar(id, motivo = true) { const fila = ler(id); fila.parada = motivo === 'parar' ? 'parar' : true; salvar(id, fila); },
    parada: id => { const fila = ler(id); return fila.itens.length > 0 && Boolean(fila.parada); },
    // Por que a fila parou: 'parar', 'erro' ou null (andando, ou vazia).
    motivoDaParada: id => { const fila = ler(id); return fila.itens.length && fila.parada ? (fila.parada === 'parar' ? 'parar' : 'erro') : null; },
  };
}

// O que uma tecla significa no campo: 'fila' (Enter com a conversa ocupada), 'agora' (Esc sem fila, ou Ctrl/Cmd+C
// sem texto selecionado com a conversa ocupada: parar e mandar já), 'mostrar'/'esconder' (Esc com fila: o botão
// "Rodar agora" no primeiro item, como no Claude), ou null.
export function atalhoDeEnvio(e, { selecionado = false, ocupada = false, temFila = false, mostrando = false } = {}) {
  if (e.isComposing) return null;
  if (e.key === 'Escape') return temFila ? (mostrando ? 'esconder' : 'mostrar') : 'agora';
  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && (e.key === 'c' || e.key === 'C')) return ocupada && !selecionado ? 'agora' : null;
  if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) return ocupada ? 'fila' : null;
  return null;
}

// Item da fila que bateu na conversa ainda respondendo (503 "ainda está respondendo": o turno anterior fecha lint, teste
// e junção depois de o Claude terminar). Não é falha do item: volta para a frente e tenta de novo, sem parar a fila.
export const MAX_TENTATIVAS_OCUPADA = 12;
export const ESPERA_OCUPADA_MS = 5000;
export const ehConversaOcupada = e => /ainda está respondendo/.test(String(e?.message ?? ''));
// `tentativas`: quantas vezes este item já voltou por isso. Passou do máximo, cai no comportamento de antes (parar a fila).
export const tentarDeNovo = (e, tentativas) => ehConversaOcupada(e) && tentativas < MAX_TENTATIVAS_OCUPADA;

// Conversa de card: a mensagem já entrou na etapa e o agente a lê entre um passo e outro. `espera` é { fim }; devolve true quando
// os eventos mostram que ele já leu: um passo terminou depois do envio e o agente fez outra coisa em seguida.
// `espera.parou` (Esc): ele já parou; a espera é pela resposta, a primeira fala dele.
export function jaLeu(espera, eventos) {
  if (espera.parou) return (eventos ?? []).some((e) => e.tipo === 'texto' || e.tipo === 'pergunta' || e.tipo === 'etapa');
  return ondeLeu(espera, eventos) >= 0;
}
// Onde ele leu: o índice do evento que mostra a leitura (o que ele fez depois de ler), ou -1. A leitura vai logo antes dele: o
// que veio antes fica no bloco de cima da mensagem, o resto no de baixo (card 21: a ordem certa desde o primeiro quadro).
export function ondeLeu(espera, eventos) {
  for (const [i, e] of (eventos ?? []).entries()) {
    if (e.tipo === 'passo' && e.fase === 'fim') espera.fim = true;
    else if (e.tipo === 'inicio' || e.tipo === 'etapa' || e.tipo === 'pergunta') return i;
    else if (espera.fim && ['passo', 'texto', 'pensamento'].includes(e.tipo)) return i;
  }
  return -1;
}
