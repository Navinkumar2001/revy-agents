// Quem avisa que o commit de um card chegou à produção. Roda a cada tique da esteira e guarda tudo no banco
// (o deploy reinicia o painel): cada linha sai uma vez por `entrou` e por conteúdo, o `no-ar` é um por `entrou`.
import { mascarar, segredosPadrao } from "../comum/mascara.mjs";
import { uma } from "./avisos.mjs";
import { esperandoDeploy, evento, eventos } from "./cards.mjs";
import { fuso } from "../comum/fuso.mjs";
import { tx } from "../comum/texto.mjs";

const LIMITE_MOTIVO = 200;

// Esperas sem hora marcada (estado-do-deploy.mjs). Só a linha no card: quem alerta o dono é o próprio deploy.
const SEM_HORA = {
  "esperando-testes": "Esperando os testes para subir.",
  "testes-falharam": "Os testes falharam e não subiu. O que estava no ar continua.",
  "testes-nao-rodaram": "Os testes não rodaram e não subiu. O que estava no ar continua.",
  voltou: "Subiu, mas não ficou de pé. Voltei para a versão anterior.",
};

const hora = (data) => new Intl.DateTimeFormat("pt-BR", { timeZone: fuso(), hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(data);

export function criarNoAr({ banco, deploy, avisos, anotar = (numero, tipo, dados) => evento(banco, numero, tipo, dados), agora = () => Date.now(), segredos = segredosPadrao }) {
  // `entrou` que já não precisa de olhar (no ar, ou de outro repo e já dito): evita reler o banco a cada tique.
  const encerrados = new Set();

  // `evento` (no-ar, deploy-falhou): com ele o aviso vai também ao push e ao sino (avisos.mjs, alemDoTelegram).
  async function telegram(texto, conversa, evento) {
    try { await avisos?.dizer(texto, conversa, { evento }); } catch (e) { console.error(`no-ar: aviso no Telegram falhou: ${e?.message ?? e}`); }
  }

  async function olharUma(card, entrou, motorRepo) {
    const doCard = (await eventos(banco, card.numero)).filter((e) => e.tipo === "andamento").map((e) => e.dados);
    const tem = (prefixo) => doCard.some((d) => String(d.chave).startsWith(prefixo));
    const base = `entrou:${entrou.id}:`;
    // Diz a linha uma vez. Devolve true só quando acabou de gravá-la.
    const dizer = async (chave, texto) => {
      if (doCard.some((d) => d.chave === base + chave)) return false;
      doCard.push({ chave: base + chave });
      await anotar(card.numero, "andamento", { chave: base + chave, texto });
      return true;
    };
    const motivo = (m) => {
      const limpo = uma(mascarar(m, segredos()));
      return limpo.length > LIMITE_MOTIVO ? `${limpo.slice(0, LIMITE_MOTIVO)}…` : limpo;
    };

    if (entrou.repo && motorRepo.toLowerCase() !== String(entrou.repo).toLowerCase()) {
      await dizer("outro-repo", `Entrou na main de ${entrou.repo}.`);
      encerrados.add(entrou.id);
      return;
    }
    const sit = await deploy.situacao(entrou.commit);
    await dizer("main", sit.fase === "proxima-versao" ? "Entrou na main. Sobe na próxima versão." : "Entrou na main.");
    if (sit.fase === "segurando") {
      const cedo = tem(`${base}segurando:`);
      await dizer(`segurando:${sit.sha}`, `${cedo ? "Entrou outra mudança. Agora sobe" : "Sobe"} às ${hora(sit.sobeAs)}.`);
    } else if (SEM_HORA[sit.fase]) await dizer(`${sit.fase}:${sit.sha}`, SEM_HORA[sit.fase]);
    else if (sit.fase === "esperando-conversa") await dizer("esperando", "Esperando outra conversa terminar para subir.");
    else if (sit.fase === "subindo") await dizer("subindo", "Subindo agora.");
    else if (sit.fase === "falhou") {
      const m = motivo(sit.motivo);
      if (await dizer(`falhou:${m}`, `Não subiu: ${m}. O que estava no ar continua.`)) await telegram(tx`Não subiu: ${uma(card.titulo)}: ${m}`, card.conversa, "deploy-falhou");
    } else if (sit.fase === "caido") {
      const quem = sit.servicos.map(uma).join(", ");
      if (await dizer(`caido:${quem}`, `Subiu, mas o ${quem} não voltou.`)) await telegram(tx`${uma(card.titulo)}: subiu, mas o ${quem} não voltou.`, card.conversa, "deploy-falhou");
    } else if (sit.fase === "no-ar") {
      const quando = sit.quando instanceof Date ? sit.quando.toISOString() : new Date(agora()).toISOString();
      if (await dizer("no-ar", "Está no ar.")) await telegram(tx`Está no ar: ${uma(card.titulo)}`, card.conversa, "no-ar");
      await anotar(card.numero, "no-ar", { commit: entrou.commit, quando, entrou: entrou.id });
      encerrados.add(entrou.id);
    }
  }

  return {
    // Nunca lança: roda dentro do tique e não pode atrasar o despacho.
    async olhar() {
      try {
        const pendentes = (await esperandoDeploy(banco, agora())).filter((p) => !encerrados.has(p.entrou.id));
        if (!pendentes.length) return;
        const motorRepo = await deploy.repo();
        if (!motorRepo) return;
        for (const { card, entrou } of pendentes) {
          try { await olharUma(card, entrou, motorRepo); } catch (e) { console.error(`no-ar: card ${card.numero} falhou: ${e?.message ?? e}`); }
        }
      } catch (e) { console.error(`no-ar: ${e?.message ?? e}`); }
    },
  };
}
