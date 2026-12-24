// Push do painel (PWA, spec do banco, seção 3): pedido de aprovação novo e resposta pronta chegam
// ao celular ou ao computador mesmo com a aba fechada. Só funciona em https ou localhost.
//
// As chaves VAPID são geradas uma vez e ficam em estado/conexoes/vapid.json (0600, fora do git). As
// inscrições ficam no banco (push_inscricoes), por pessoa; endpoint que responde 404 ou 410 morreu
// (a pessoa tirou a permissão ou trocou de aparelho) e é apagado. A presença é o ping do painel visível,
// gravado na inscrição daquele aparelho: ele fica sem push por PRESENCA_MS (a página avisa sozinha) e
// os outros aparelhos da pessoa recebem.
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { arquivoConexao } from "../comum/caminhos.mjs";
import { gravarAtomico } from "../comum/util.mjs";
import { filaMultipessoa } from "../empresa/fila-multipessoa.mjs";
import { lerFato } from "../empresa/fatos.mjs";
import { memoriaProjetosLigada } from "../empresa/memoria-projetos.mjs";
import { emSilencio } from "./silencio.mjs";

// Só quando há o que mandar: o instalador e o gateway.sh importam este arquivo (pelo timer) antes de o node_modules existir.
const webpush = () => createRequire(import.meta.url)("web-push");

export const PRESENCA_MS = 90_000;
const GUARDA_AVISOS_MS = 7 * 24 * 3600_000;
const RECENTE_MS = 3600_000;
const MAX_AVISOS = 10;
const MAX_ENDPOINT = 1000;
const CONVERSA = /^[0-9a-f-]{8,64}$/i;

export function chavesVapid(raiz) {
  const arquivo = arquivoConexao(raiz, "vapid");
  if (existsSync(arquivo)) return JSON.parse(readFileSync(arquivo, "utf8"));
  const chaves = webpush().generateVAPIDKeys();
  gravarAtomico(arquivo, JSON.stringify(chaves, null, 2) + "\n", 0o600);
  return chaves;
}

// Quem manda: o serviço de push exige um contato. O endereço público do painel, se houver; senão o do alerta.
function contato(env) {
  const dominio = String(env.PAINEL_DOMINIO ?? "").trim();
  if (dominio) return `https://${dominio}`;
  const email = String(env.ALERTA_PARA ?? "").trim();
  return email ? `mailto:${email}` : "mailto:brain@localhost.invalid";
}

export function validarInscricao(i) {
  const endpoint = typeof i?.endpoint === "string" ? i.endpoint : "";
  let url;
  try { url = new URL(endpoint); } catch { url = null; }
  const { p256dh, auth } = i?.keys ?? {};
  if (!url || url.protocol !== "https:" || endpoint.length > MAX_ENDPOINT || typeof p256dh !== "string" || typeof auth !== "string" || p256dh.length > 200 || auth.length > 100) {
    throw Object.assign(new Error("Inscrição de push inválida."), { status: 400 });
  }
  return { endpoint, keys: { p256dh, auth } };
}

// `enviar(inscricao, corpo, opcoes)` é o web-push; os testes passam um falso.
export function criarPush({ raiz, abrirBanco, env = process.env, enviar = (i, corpo, o) => webpush().sendNotification(i, corpo, o) }) {
  const q = async (sql, valores) => (await abrirBanco()).consultar(sql, valores);
  let chaves = null;
  const vapid = () => (chaves ??= chavesVapid(raiz));
  return {
    chavePublica: () => vapid().publicKey,
    async inscrever(pessoa, inscricao) {
      const i = validarInscricao(inscricao);
      await q("insert into push_inscricoes (endpoint, pessoa, chaves) values ($1, $2, $3) on conflict (endpoint) do update set pessoa = excluded.pessoa, chaves = excluded.chaves", [i.endpoint, pessoa, JSON.stringify(i.keys)]);
      return { inscrito: true };
    },
    // A senha mudou: quem entrou com a antiga para de receber. O navegador da pessoa se inscreve de novo ao abrir o painel.
    async esquecer(pessoa) { await q("delete from push_inscricoes where pessoa = $1", [pessoa]); },
    // O ping vem do painel visível naquele aparelho, com o endpoint da inscrição dele. Sem endpoint
    // (aparelho sem push) não há o que segurar. `vendo`: a conversa na tela (id), ou null. `fora`: a página saiu da
    // tela; a presença acaba na hora, em vez de segurar o push pelos 90 s seguintes.
    async marcarPresenca(pessoa, endpoint, agora = Date.now(), { vendo = null, fora = false } = {}) {
      if (typeof endpoint !== "string" || !endpoint) return;
      const conversa = typeof vendo === "string" && CONVERSA.test(vendo) ? vendo.toLowerCase() : null;
      try {
        await q("update push_inscricoes set visto = $3, vendo = $4 where pessoa = $1 and endpoint = $2", [pessoa, endpoint, fora ? null : agora, fora ? null : conversa]);
      } catch {
        // Banco sem a migração 038: só a presença do aparelho, como antes.
        await q("update push_inscricoes set visto = $3 where pessoa = $1 and endpoint = $2", [pessoa, endpoint, fora ? null : agora]);
      }
    },
    // A pessoa está com a conversa aberta e visível em algum aparelho agora?
    async vendo(pessoa, conversa, { agora = Date.now() } = {}) {
      if (typeof conversa !== "string" || !conversa) return false;
      try {
        const { rows } = await q("select 1 from push_inscricoes where pessoa = $1 and vendo = $2 and visto is not null and visto > $3 limit 1", [pessoa, conversa.toLowerCase(), agora - PRESENCA_MS]);
        return rows.length > 0;
      } catch { return false; }
    },
    // { titulo, corpo, url, tag, icone? }. Não manda para o aparelho com o painel visível (a página já avisa);
    // os outros aparelhos da pessoa recebem. Devolve quantos saíram. `presenca: false` (aviso de agente) manda também ao
    // aparelho com o painel aberto em outra tela; `excetoVendo` (id da conversa, ou uma lista) deixa de fora só o aparelho que está com
    // aquela conversa na tela agora.
    async avisar(pessoa, aviso, { agora = Date.now(), presenca = true, excetoVendo = null } = {}) {
      // Guarda para o app de desktop, que busca em vez de receber push. Falha aqui não segura o push.
      try {
        await q("insert into push_avisos (pessoa, aviso, quando) values ($1, $2, $3)", [pessoa, JSON.stringify(aviso), agora]);
        await q("delete from push_avisos where pessoa = $1 and quando < $2", [pessoa, agora - GUARDA_AVISOS_MS]);
      } catch { /* banco sem a migração 036 */ }
      // Horário de silêncio (Ajustes): guardado para o sino, mas nada toca.
      if (emSilencio(raiz, pessoa, agora)) return 0;
      let todas;
      try { ({ rows: todas } = await q("select endpoint, chaves, visto, vendo from push_inscricoes where pessoa = $1", [pessoa])); }
      catch { ({ rows: todas } = await q("select endpoint, chaves, visto from push_inscricoes where pessoa = $1", [pessoa])); } // sem a migração 038
      const recente = (r) => r.visto != null && agora - Number(r.visto) < PRESENCA_MS;
      const conversas = [excetoVendo].flat().filter((c) => typeof c === "string" && c).map((c) => c.toLowerCase());
      const rows = todas.filter((r) => !(presenca && recente(r)) && !(conversas.includes(r.vendo) && recente(r)));
      if (!rows.length) return 0;
      const { publicKey, privateKey } = vapid();
      let enviados = 0;
      for (const r of rows) {
        try {
          await enviar({ endpoint: r.endpoint, keys: r.chaves }, JSON.stringify(aviso), { TTL: 3600, vapidDetails: { subject: contato(env), publicKey, privateKey } });
          enviados++;
        } catch (e) {
          if (e?.statusCode === 404 || e?.statusCode === 410) await q("delete from push_inscricoes where endpoint = $1", [r.endpoint]);
        }
      }
      return enviados;
    },
    // O app de desktop pergunta "o que saiu depois do aviso <desde>?". Sem desde (app que acabou de abrir),
    // só o ponto de partida: não despeja os avisos antigos. Avisos de mais de uma hora não voltam.
    async avisosDesde(pessoa, desde, { agora = Date.now() } = {}) {
      const { rows: [{ ultimo }] } = await q("select coalesce(max(id), 0)::bigint as ultimo from push_avisos where pessoa = $1", [pessoa]);
      const ponto = /^\d{1,18}$/.test(String(desde ?? "")) ? String(desde) : null;
      // Ponto à frente do banco (banco recriado): recomeça do último que existe.
      if (ponto === null || BigInt(ponto) > BigInt(ultimo) || emSilencio(raiz, pessoa, agora)) return { ultimo: String(ultimo), avisos: [] };
      const { rows } = await q("select id, aviso from push_avisos where pessoa = $1 and id > $2 and quando >= $3 order by id limit $4", [pessoa, ponto, agora - RECENTE_MS, MAX_AVISOS]);
      return {
        ultimo: String(ultimo),
        avisos: rows.map((r) => ({ id: String(r.id), titulo: r.aviso.titulo, corpo: r.aviso.corpo, url: r.aviso.url, tag: r.aviso.tag, ...(typeof r.aviso.icone === "string" && { icone: r.aviso.icone }) })),
      };
    },
  };
}

// Texto do push de proposta nova. Título curto (o iPhone corta e quebra o resto) e corpo que diz o que
// é, nunca o caminho cru. O toque abre o painel com a gaveta da fila (`?fila`); com a fila de várias pessoas, abre a própria proposta (`?fila=<id>`).
const curto = (texto, max) => { const t = String(texto ?? "").replace(/\s+/g, " ").trim(); return t.length > max ? t.slice(0, max - 1).trimEnd() + "…" : t; };
const nomeDoArquivo = (caminho) => String(caminho ?? "").split("/").pop() || "um arquivo";
// "na skill anotar", "na pasta de acme", "em relatorio.md": já com a preposição.
const emAlvo = (caminho, { fatos = false } = {}) => {
  const c = String(caminho ?? "");
  const skill = c.match(/^Skills\/([^/]+)\/SKILL\.md$/);
  if (skill) return `na skill ${skill[1]}`;
  const cliente = c.match(/^Spaces\/([^/]+)\//);
  if (cliente) return `na pasta de ${cliente[1]}`;
  if (c === "MEMORY.md") return "na memória da empresa";
  const projeto = fatos && c.match(/^Projects\/([^/]+)\//);
  if (projeto) return `no projeto ${projeto[1].replaceAll("-", " ")}`;
  return `em ${nomeDoArquivo(c)}`;
};
// Com a memória por projeto ligada, a linha vira "<Tipo> no projeto <nome>", com prazo e fonte (ou quem propôs) no corpo.
const dataBr = (dia) => dia.split("-").reverse().join("/");
function avisoDaLinha(p, quem) {
  const f = lerFato(String(p.linha ?? ""));
  const texto = f?.texto ?? String(p.linha ?? "").replace(/^- \d{4}-\d\d-\d\d: /, "").replace(/ \(via @[^)]+\)$/, "");
  const tipo = f && f.tipo !== "nota" ? f.tipo[0].toUpperCase() + f.tipo.slice(1) : "Anotar";
  const bullets = [f?.ate && `• Prazo: ${dataBr(f.ate)}`, f?.fonte ? `• Fonte: ${curto(f.fonte, 60)}` : `• De: ${quem}`].filter(Boolean);
  return [`${tipo} ${emAlvo(p.caminho, { fatos: true })}`, [curto(texto, 110), ...bullets].join("\n")];
}
// Primeira linha do risco, ou a contagem quando há mais de um.
const riscoCurto = (p) => {
  const r = Array.isArray(p.riscos) ? p.riscos.filter(Boolean) : [];
  if (!r.length) return "";
  return r.length === 1 ? ` Risco: ${curto(r[0], 70)}` : ` ${r.length} riscos: ${curto(r[0], 60)}`;
};
export function avisoDaProposta(p, { abrir = false, fatos = false } = {}) {
  const quem = `@${p.pessoa}`;
  const [titulo, corpo] = {
    skill: () => [`Skill nova: ${p.nome}`, `${quem} · ${curto(p.quando, 90) || "toque para revisar"}`],
    edicao: () => [`Edição ${emAlvo(p.caminho, { fatos })}`, `${quem} quer mudar o arquivo. Toque para ver o que muda.`],
    linha: () => fatos ? avisoDaLinha(p, quem) : [`Anotar ${emAlvo(p.caminho)}`, `${quem}: ${curto(String(p.linha ?? "").replace(/^- \d{4}-\d\d-\d\d: /, "").replace(/ \(via @[^)]+\)$/, ""), 90)}`],
    cron: () => [p.nome ? `Rotina nova: ${p.nome}` : "Rotina nova", `${quem} propôs uma rotina.${riscoCurto(p) || " Toque para revisar."}`],
    arquivo: () => ["Anexo para guardar", `${quem} · ${nomeDoArquivo(p.caminho)}`],
    script: () => ["Script novo", `${quem} · ${curto(p.resumo || p.caminho, 80)}${riscoCurto(p)}`],
    confirmacao: () => ["Isto ainda vale?", curto(String(p.linha ?? "").replace(/^- /, ""), 100)],
  }[p.tipo ?? "linha"]?.() ?? [`Proposta de ${quem}`, "Toque para revisar."];
  return {
    titulo: curto(titulo, 45),
    corpo,
    url: abrir ? `/mapa?fila=${encodeURIComponent(p.id)}` : "/mapa?fila",
    tag: `proposta-${p.id}`,
    ...(abrir ? { verMais: true } : {}),
  };
}

// A fila de várias pessoas abre a proposta direto; a de uma pessoa só abre o painel, como antes.
export const avisoDaPropostaPara = (raiz, p) => avisoDaProposta(p, { abrir: filaMultipessoa(raiz), fatos: memoriaProjetosLigada(raiz) });
