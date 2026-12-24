// O lugar do Agendador de Tarefas no modo B: o app abre os serviços como filhos, vigia e fecha.
// Os sempre de pé (painel, gateway) voltam quando caem, com espera que dobra a cada queda seguida. Os periódicos
// (timer, timer lento, vigia) rodam uma rodada por vez, como a tarefa agendada com "ignorar a nova", e a rodada
// travada morre no limite. Os sob demanda (WhatsApp pessoal) só sobem quando o motor pede (servico.mjs `subir`, que no
// app deixa um arquivo em estado/servicos-pedidos/) e só voltam se caírem com erro, como o Restart=on-failure da VPS.
const MINUTO = 60_000;

export const SERVICOS_DO_APP = Object.freeze([
  { nome: "painel", sempre: true },
  { nome: "gateway", sempre: true },
  { nome: "timer", aCadaMs: MINUTO, atrasoMs: MINUTO, limiteMs: 70 * MINUTO },
  { nome: "timer-lento", aCadaMs: 15 * MINUTO, atrasoMs: 2 * MINUTO, limiteMs: 60 * MINUTO },
  // O gateway leva de 1 a 2 minutos para ficar pronto: a primeira conferência espera.
  { nome: "vigia", aCadaMs: 5 * MINUTO, atrasoMs: 5 * MINUTO, limiteMs: 10 * MINUTO },
  { nome: "whatsapp-pessoal", sobDemanda: true },
]);

export const esperaParaVoltar = (quedasSeguidas) => Math.min(1000 * 2 ** quedasSeguidas, MINUTO);
const DE_PE_ZERA_MS = MINUTO;

// `iniciar(nome)` devolve um processo (pid, evento "exit"); `matar(processo)` resolve quando pediu a morte da árvore.
export function criarSupervisor({ servicos = SERVICOS_DO_APP, iniciar, matar, relogio = globalThis, log = () => {} }) {
  const agora = () => (relogio.agora ? relogio.agora() : Date.now());
  const estado = Object.fromEntries(servicos.map((s) => [s.nome, { def: s, processo: null, quedas: 0, desde: 0, relogio: null, limite: null, reiniciando: false }]));
  let ligado = false;

  const agendar = (e, ms, fn) => {
    relogio.clearTimeout(e.relogio);
    e.relogio = relogio.setTimeout(fn, ms);
  };

  function abrir(e) {
    if (!ligado) return; // parado: nada sobe, nem de um relógio que escapou
    const { nome } = e.def;
    let p;
    try {
      p = iniciar(nome);
    } catch (err) {
      log(`${nome}: não subiu: ${err.message}`);
      return aoSair(e, null);
    }
    e.processo = p;
    e.desde = agora();
    log(`${nome}: subiu (pid ${p.pid})`);
    p.once("exit", (codigo) => aoSair(e, codigo));
    if (e.def.limiteMs) {
      e.limite = relogio.setTimeout(() => {
        if (e.processo !== p) return;
        log(`${nome}: passou de ${e.def.limiteMs / MINUTO} min; matando a rodada`);
        matar(p).catch(() => {});
      }, e.def.limiteMs);
    }
  }

  function aoSair(e, codigo) {
    const { nome } = e.def;
    relogio.clearTimeout(e.limite);
    const durou = e.processo ? agora() - e.desde : 0;
    e.processo = null;
    if (!ligado) return;
    if (e.def.sobDemanda && codigo === 0) return log(`${nome}: saiu sem erro; fica parado até o próximo pedido`);
    if (!e.def.sempre && !e.def.sobDemanda) return; // o periódico já tem a próxima rodada na agenda
    if (e.reiniciando) {
      e.reiniciando = false;
      e.quedas = 0;
      return agendar(e, 0, () => ligado && abrir(e));
    }
    if (durou >= DE_PE_ZERA_MS) e.quedas = 0;
    const espera = esperaParaVoltar(e.quedas++);
    log(`${nome}: saiu (${codigo ?? "sem código"}); volta em ${espera / 1000} s`);
    agendar(e, espera, () => ligado && abrir(e));
  }

  // Condição de um periódico (o backup do container só roda se falta o de hoje). Erro nela conta como não.
  function querRodar({ nome, se }) {
    try { return se(); } catch (err) { log(`${nome}: não conferi se é hora: ${err.message}`); return false; }
  }

  function rodada(e) {
    if (!ligado) return;
    agendar(e, e.def.aCadaMs, () => rodada(e));
    if (e.processo) return; // a anterior ainda roda
    if (e.def.se && !querRodar(e.def)) return;
    abrir(e);
  }

  return {
    ligar() {
      if (ligado) return;
      ligado = true;
      for (const e of Object.values(estado)) {
        if (e.def.sempre) abrir(e);
        else if (!e.def.sobDemanda) agendar(e, e.def.atrasoMs ?? 0, () => rodada(e));
      }
    },
    // Mata e espera todos saírem (até `prazoMs`). Nada sobe depois.
    async desligar({ prazoMs = 15_000 } = {}) {
      ligado = false;
      const vivos = [];
      for (const e of Object.values(estado)) {
        relogio.clearTimeout(e.relogio);
        relogio.clearTimeout(e.limite);
        const p = e.processo;
        if (!p || p.exitCode !== null) continue;
        vivos.push(new Promise((ok) => {
          if (p.exitCode !== null) return ok();
          p.once("exit", ok);
          matar(p).catch(() => {});
        }));
      }
      let relogioDoPrazo;
      const prazo = new Promise((ok) => { relogioDoPrazo = setTimeout(ok, prazoMs); });
      await Promise.race([Promise.all(vivos), prazo]);
      clearTimeout(relogioDoPrazo);
    },
    // Mata o processo de um sempre de pé; ele volta na hora, sem contar como queda.
    async reiniciar(nome) {
      const e = estado[nome];
      if (!e?.def.sempre || !ligado) return;
      if (!e.processo) return agendar(e, 0, () => ligado && !e.processo && abrir(e));
      e.reiniciando = true;
      await matar(e.processo);
    },
    // Sobe um sob demanda que não está de pé. true = está ou ficou de pé; false = desligado ou nome desconhecido.
    subir(nome) {
      const e = estado[nome];
      if (!ligado || !e?.def.sobDemanda) return false;
      if (!e.processo) { relogio.clearTimeout(e.relogio); e.quedas = 0; abrir(e); }
      return true;
    },
    // Uma linha na entrada padrão de um serviço de pé. Os agentes não alcançam esse cano. false = não havia quem ouvisse.
    enviar(nome, linha) {
      const entrada = estado[nome]?.processo?.stdin;
      if (!entrada?.writable) return false;
      entrada.write(`${linha}\n`);
      return true;
    },
    estado() {
      return Object.fromEntries(Object.entries(estado).map(([nome, e]) => [nome, { rodando: Boolean(e.processo), pid: e.processo?.pid ?? null, quedas: e.quedas }]));
    },
  };
}
