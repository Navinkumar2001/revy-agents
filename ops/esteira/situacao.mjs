// O bloco "Situação agora" que vai no pedido de toda etapa: onde o agente roda, em que pé está a PR do card e, quando o trabalho já
// entrou na main do motor, o estado do deploy. É com ele que o agente responde "deployou?" sem adivinhar.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { pastaDeEstado } from "../aprovacao/crons.mjs";
import { mascarar, segredosPadrao } from "../comum/mascara.mjs";
import { raizDoMotor } from "../comum/raizes.mjs";
import { aHora, dia, hora, horaOuDia } from "./voz.mjs";

// O brain-deploy.json do checkout do motor, ou null onde não há deploy (instalação local).
export function arquivoDoDeploy() {
  try {
    const arquivo = join(pastaDeEstado(raizDoMotor()), "brain-deploy.json");
    return existsSync(arquivo) ? arquivo : null;
  } catch { return null; }
}

const SO_O_BOTAO = 'Se o dono pedir para publicar já, o caminho é o botão "Publicar agora" no card; você não publica, não mexe no deploy e não muda código por isso: responda numa frase apontando o botão';

function emPalavras(s, agora) {
  switch (s?.fase) {
    case "no-ar": return s.quando ? `no ar desde ${horaOuDia(s.quando, agora)}` : "já está no ar";
    case "caido": return `subiu, mas não voltou: ${s.servicos.join(", ")}`;
    case "falhou": return `não subiu: ${mascarar(s.motivo, segredosPadrao())}. O que estava no ar continua`;
    case "subindo": return "subindo agora";
    case "esperando-conversa": return "esperando outra conversa terminar para subir";
    case "segurando": return `sobe ${aHora(s.sobeAs, agora)}. ${SO_O_BOTAO}`;
    case "esperando-testes": return `sobe quando os testes passarem no GitHub. ${SO_O_BOTAO}`;
    case "testes-falharam": return `não subiu: os testes falharam no GitHub. O que estava no ar continua. ${SO_O_BOTAO}`;
    case "testes-nao-rodaram": return `não subiu: o GitHub não rodou os testes. O que estava no ar continua. ${SO_O_BOTAO}`;
    case "voltou": return `subiu, mas derrubou o painel ou o gateway, e o servidor voltou para a versão anterior. Só commit novo sobe. ${SO_O_BOTAO}`;
    case "proxima-versao": return "sobe na próxima versão";
    case "na-main": return "ainda não subiu";
    default: return null;
  }
}

// `lidos`: os eventos do card. `deploy`: o leitor do deploy ({ situacao(commit), repo() }), opcional: sem ele, ou se ele falhar, a
// linha do deploy some. `arquivo`: o brain-deploy.json, ou null.
export async function situacaoAgora({ card, lidos, deploy = null, agora = Date.now(), arquivo = arquivoDoDeploy() }) {
  const linhas = [];
  if (arquivo) linhas.push("Você roda na VPS, no mesmo servidor do painel.");
  const ultimo = lidos.findLast((e) => ["pr", "entrou", "main", "feito"].includes(e.tipo));
  if (!ultimo) linhas.push("O card ainda não tem PR.");
  else if (ultimo.tipo === "pr") linhas.push(`PR aberta desde ${horaOuDia(ultimo.quando, agora)}: ${ultimo.dados?.pr ?? card.pr}`);
  else linhas.push(`O trabalho deste card já entrou na main ${aHora(ultimo.quando, agora)}.`);
  let doMotor = true;
  const entrou = lidos.findLast((e) => e.tipo === "entrou")?.dados;
  if (deploy) {
    try {
      const motor = await deploy.repo();
      doMotor = Boolean(motor) && motor.toLowerCase() === String(card.repo).toLowerCase();
      const estado = doMotor && entrou?.commit ? emPalavras(await deploy.situacao(entrou.commit), agora) : null;
      if (estado) linhas.push(`Deploy do que entrou na main: ${estado}.`);
    } catch { /* sem o deploy, o resto da situação vale */ }
  }
  if (arquivo && doMotor) linhas.push(`Estado do deploy, para consultar: ${arquivo}`);
  return `Situação agora (${dia(agora)} às ${hora(agora)}, escrita pelo servidor; vale mais do que o que você lembra):\n${linhas.map((l) => `- ${l}`).join("\n")}`;
}
