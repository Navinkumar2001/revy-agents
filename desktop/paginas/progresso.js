// A conta da barra da tela "preparando": de 0 a 100%, só para frente, 100% só quando o painel responde.
// Sem DOM: a página (preparando.js) chama `receber` a cada aviso do app e `andar` a cada quadro; os testes
// (desktop/progresso.test.mjs) carregam este arquivo num contexto à parte e chamam as mesmas funções.
//
// Cada passo tem um peso (a fatia da barra) e um tau (segundos típicos, para adiantar sozinho quando não há medida).
// O aviso do app traz, quando dá, `fracao` (quanto do passo andou de verdade, 0 a 1) e `teto` (até onde a barra pode
// adiantar sozinha antes do próximo marco). Sem eles a barra anda devagar até TETO_PADRAO do passo, cada vez mais devagar,
// e nunca chega ao fim dele. Passo que acaba pula para o fim da fatia.
//
// Passo que "já está aqui" (o primeiro aviso dele vem com fracao 1) ou que o app nem anunciou não gasta barra: a fatia
// dele é repartida entre os que faltam. Por isso na abertura de todo dia (só banco e painel de verdade) a barra não
// pula de 2% para 85% e depois se arrasta: ela vai de 0 a 100% no tempo do que roda.
(function (raiz) {
  "use strict";

  // Pesos pelo tempo da primeira instalação numa conexão de casa (~50 Mbit/s): o OpenClaw vem no instalador e só é extraído
  // (~8 s; sem o pacote, o npm de reserva leva ~80 s e a barra segue o progresso real dele), o Claude Code baixa ~160 MB
  // (~30 s), banco novo e migrações ~10 s, painel ~10 s, pasta ~3 s.
  const PASSOS = [
    { id: "workspace", peso: 0.02, tau: 2 },
    { id: "openclaw", peso: 0.2, tau: 8 },
    { id: "claude", peso: 0.6, tau: 30 },
    { id: "banco", peso: 0.08, tau: 5 },
    { id: "servicos", peso: 0.1, tau: 3 },
  ];
  const TETO_PADRAO = 0.92;
  const TETO_MAXIMO = 0.99;
  const ANTES_DO_FIM = 0.995;

  const numero = (x) => (typeof x === "number" && Number.isFinite(x) ? Math.max(0, Math.min(1, x)) : null);

  // `inicio`: segundos (o relógio que a página usar). Devolve { receber(aviso, t), andar(t) }; `andar` devolve a foto.
  function criarProgresso({ passos = PASSOS, inicio = 0 } = {}) {
    const n = passos.length;
    const estados = passos.map((_, i) => (i === 0 ? "agora" : "falta"));
    const textos = passos.map(() => "");
    let atual = 0;
    let base = 0; // a barra quando o passo atual começou
    let restante = passos.reduce((s, p) => s + p.peso, 0); // pesos do atual em diante
    let f = 0, fracao = 0, teto = TETO_PADRAO, visto = false, jaEstava = false;
    let t0 = inicio, ultimoT = inicio, fim = false, erro = null, voltar = false;
    let estimativa = null;

    const fatia = () => (atual < n ? passos[atual].peso / restante : 0);
    // Antes do "pronto" a barra não encosta no fim, nem com o último passo dizendo que acabou.
    const valor = () => (fim ? 1 : Math.min(ANTES_DO_FIM, base + (1 - base) * fatia() * f));

    // Fecha o passo atual. Passo que rodou pula para o fim da fatia; passo pulado fica onde está e a fatia dele some.
    function fechar() {
      if (visto && !jaEstava) f = 1;
      base = valor();
      estados[atual] = "feito";
      restante -= passos[atual].peso;
      atual++;
      f = 0; fracao = 0; teto = TETO_PADRAO; visto = false; jaEstava = false;
      if (atual < n) estados[atual] = "agora";
    }

    function receber(aviso, t) {
      if (t !== undefined) andar(t);
      if (!aviso || fim || erro) return;
      if (aviso.erro) {
        erro = String(aviso.erro);
        voltar = Boolean(aviso.voltar);
        if (atual < n) estados[atual] = "erro";
        return;
      }
      if (aviso.passo === "pronto") {
        while (atual < n) { if (!visto) jaEstava = true; fechar(); }
        fim = true;
        estimativa = null;
        return;
      }
      const i = passos.findIndex((p) => p.id === aviso.passo);
      if (i < atual) return; // desconhecido ou de trás: a barra não volta
      while (atual < i) fechar();
      const fr = numero(aviso.fracao);
      if (!visto) { visto = true; jaEstava = fr === 1; }
      if (typeof aviso.texto === "string") textos[atual] = aviso.texto;
      if (jaEstava) return; // não gasta barra: a fatia some quando o próximo passo chegar
      if (fr !== null) { fracao = Math.max(fracao, fr); f = Math.max(f, fracao); }
      const te = numero(aviso.teto);
      if (te !== null) teto = Math.max(fracao, fracao >= 1 ? 1 : Math.min(te, TETO_MAXIMO));
      else teto = Math.max(teto, Math.min(fracao, TETO_MAXIMO));
    }

    function andar(t) {
      const dt = Math.max(0, (t ?? ultimoT) - ultimoT);
      ultimoT = Math.max(ultimoT, t ?? ultimoT);
      if (!fim && !erro && atual < n && !jaEstava && f < teto && dt > 0) {
        f += (teto - f) * (1 - Math.exp(-dt / passos[atual].tau));
      }
      const v = valor();
      // Quanto falta: o tempo até aqui pelo que andou, suavizado. Só quando já há o que medir e não é a abertura rápida.
      const passou = ultimoT - t0;
      if (!fim && !erro && passou >= 8 && v >= 0.08 && v <= 0.97) {
        const agora = (passou * (1 - v)) / v;
        estimativa = estimativa === null ? agora : estimativa + (agora - estimativa) * (1 - Math.exp(-dt / 6));
      } else if (fim || erro || v > 0.97) estimativa = null;
      return {
        valor: v,
        fim,
        erro,
        voltar,
        atual: atual < n ? passos[atual].id : null,
        passos: passos.map((p, i) => ({ id: p.id, estado: fim ? "feito" : estados[i], texto: textos[i] })),
        faltaS: estimativa === null ? null : Math.max(0, estimativa),
      };
    }

    return { receber, andar };
  }

  // O que a barra mostra persegue o valor da conta sem nunca voltar: saltos viram um deslize curto.
  function suavizar(mostrado, alvo, dt, { tau = 0.18 } = {}) {
    if (alvo <= mostrado) return mostrado;
    const proximo = mostrado + (alvo - mostrado) * (1 - Math.exp(-Math.max(0, dt) / tau));
    return alvo - proximo < 0.0005 ? alvo : proximo;
  }

  // O número ao lado da barra: inteiro, para baixo, e 100 só no fim.
  function porcento(mostrado, fim) {
    if (fim && mostrado >= 0.995) return 100;
    return Math.min(99, Math.floor(mostrado * 100));
  }

  // "Falta cerca de 3 min": arredondado, sem segundos (é estimativa).
  function textoDaFalta(segundos) {
    if (segundos === null || segundos === undefined || !Number.isFinite(segundos)) return "";
    if (segundos < 45) return "Falta menos de 1 min";
    if (segundos < 90) return "Falta cerca de 1 min";
    return `Faltam cerca de ${Math.round(segundos / 60)} min`;
  }

  raiz.RevyProgresso = { PASSOS, TETO_PADRAO, criarProgresso, suavizar, porcento, textoDaFalta };
})(globalThis);
