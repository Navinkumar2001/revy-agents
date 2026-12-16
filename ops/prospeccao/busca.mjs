// A Busca: roda o gosom (Docker) por cidade, lê os out.csv e enche a Fila. Trabalho do processo do painel na entrega 1.
// O comando é o de lib/maps.mjs do antigo, com argumentos fixos e validados, sem shell: `docker run` livre aceita
// `-v /:/host`, `--privileged` e qualquer imagem. O fluxo da Fila é o de fila.mjs:44-83 do antigo, com os mesmos
// textos de motivo; o `alvo` do nicho corta depois da classificação do site ("fora do alvo").
// Nenhum log aqui imprime nome de loja nem telefone.
import { spawn } from "node:child_process";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, relative, resolve } from "node:path";
import { idValido, lerAgentes } from "../agente/agentes.mjs";
import { lerCliente } from "../comum/cliente.mjs";
import { erro } from "../comum/util.mjs";
import { PROSPECCAO_PADRAO, pastaDaProspeccao } from "./config.mjs";
import { auditarHtml, avaliarLoja, buscarHtml as buscarHtmlPadrao, classificarSite, completarFila, lerCsvGosom, ordenarFila } from "./fila.mjs";
import { inserirLead, jaVistos, listarLeads, mudarLead } from "./leads.mjs";
import { lerListas, lerNicho } from "./nichos.mjs";
import { normalizar } from "./regras.mjs";

const GEO = /^(-?\d{1,2}(?:\.\d{1,8})?),(-?\d{1,3}(?:\.\d{1,8})?)$/;
// `<projetoBanco>-busca-<id>`: o projeto separa as instalações que dividem um Docker (ids de cada banco se repetem).
const NOME = /^[a-z0-9][a-z0-9_-]*-busca-\d+$/;
const TETO_POR_CIDADE = 20 * 60_000;
const TETO_RM = 60_000;
const SEM_DOCKER = "A Busca precisa do Docker no servidor.";
const AVISO_REGIAO = "as lojas de lá serão cortadas: mude a região no Configurar";

/**
 * O docker fixo do gosom, em argumentos separados. `pasta` é absoluta e sem ":" (fora a letra do disco), `geo` é
 * `<lat>,<lon>` em decimal, `profundidade` inteiro de 1 a 20 e `nome` é `<projeto>-busca-<id>`. Fora disso, lança.
 */
export function comandoGosom({ pasta, geo, profundidade, nome }) {
  const semDisco = typeof pasta === "string" ? pasta.replace(/^[A-Za-z]:(?=[\\/])/, "") : "";
  if (typeof pasta !== "string" || !isAbsolute(pasta) || semDisco.includes(":") || /[\0\r\n]/.test(pasta)) {
    throw new Error(`pasta da busca inválida: ${pasta}`);
  }
  const g = typeof geo === "string" ? geo.match(GEO) : null;
  if (!g || Math.abs(Number(g[1])) > 90 || Math.abs(Number(g[2])) > 180) throw new Error(`geo da busca inválido: ${geo}`);
  if (!Number.isInteger(profundidade) || profundidade < 1 || profundidade > 20) throw new Error(`profundidade da busca inválida: ${profundidade}`);
  if (typeof nome !== "string" || !NOME.test(nome)) throw new Error(`nome do container inválido: ${nome}`);
  return {
    cmd: "docker",
    args: [
      "run", "--rm", "--name", nome, "-v", "gmaps-pw-cache:/opt", "-v", `${pasta}:/work`,
      "gosom/google-maps-scraper", "-input", "/work/queries.txt", "-results", "/work/out.csv", "-lang", "pt",
      "-geo", geo, "-depth", String(profundidade),
    ],
  };
}

/** Uma linha do queries.txt por busca do nicho: `"<busca> <cidade>"`. */
export function consultasDaCidade(nicho, cidade) {
  return nicho.buscas.map((b) => `${b} ${cidade.nome}`);
}

// Até 8 casas, sem zero à direita e nunca em notação científica (o GEO do gosom não a aceita).
const decimal = (n) => n.toFixed(8).replace(/\.?0+$/, "");

/** `lat,lon` da cidade, até 8 casas. Lança se lat/lon não são números dentro da faixa. */
export function geoDe(cidade) {
  if (!cidade || typeof cidade !== "object") throw new Error("cidade sem latitude e longitude");
  const { lat, lon } = cidade;
  if (typeof lat !== "number" || !Number.isFinite(lat) || Math.abs(lat) > 90) throw new Error(`latitude inválida: ${lat}`);
  if (typeof lon !== "number" || !Number.isFinite(lon) || Math.abs(lon) > 180) throw new Error(`longitude inválida: ${lon}`);
  return `${decimal(lat)},${decimal(lon)}`;
}

/**
 * Roda `cmd` sem shell, com stdout e stderr no arquivo `log` (ou descartados). Volta `{ codigo }`. Passado o `tempo`,
 * ou com o `sinal` abortado, mata com SIGKILL e volta `{ codigo: null, esgotado: true }` na hora, sem esperar o
 * `close`: o `docker run` sem TTY repassa o SIGTERM ao container e fica esperando ele sair. Lança só se o processo não
 * sobe (ENOENT = sem o comando).
 */
export function executarPadrao(cmd, args, { tempo = TETO_POR_CIDADE, log, sinal } = {}) {
  return new Promise((ok, falha) => {
    let fd = null;
    const fechar = () => { if (fd !== null) { try { closeSync(fd); } catch { /* já fechado */ } fd = null; } };
    let filho;
    try {
      if (log) fd = openSync(log, "a");
      filho = spawn(cmd, args, { stdio: ["ignore", fd ?? "ignore", fd ?? "ignore"], windowsHide: true });
    } catch (e) { fechar(); return falha(e); }
    let pronto = false;
    const fim = (fazer) => {
      if (pronto) return;
      pronto = true;
      clearTimeout(relogio);
      sinal?.removeEventListener("abort", parar);
      fechar();
      fazer();
    };
    const parar = () => fim(() => { try { filho.kill("SIGKILL"); } catch { /* já saiu */ } ok({ codigo: null, esgotado: true }); });
    const relogio = setTimeout(parar, tempo);
    if (sinal?.aborted) parar();
    else sinal?.addEventListener("abort", parar, { once: true });
    filho.on("error", (e) => fim(() => falha(e)));
    filho.on("close", (codigo) => fim(() => ok({ codigo })));
  });
}

const iso = (d) => (d == null ? null : new Date(d).toISOString());
const paraBusca = (r) => ({
  id: Number(r.id), agente: r.agente, nicho: r.nicho, cidades: r.cidades, estado: r.estado, contagens: r.contagens ?? null,
  erro: r.erro ?? null, rodada: r.rodada == null ? null : Number(r.rodada), criada: iso(r.criada), inicio: iso(r.inicio), fim: iso(r.fim),
});

// O Maps às vezes manda a cidade sem acento: compara sem caixa e sem acento.
const chaveCidade = (t) => normalizar(t).normalize("NFD").replace(/\p{M}/gu, "");

function cidadeAvulsa(c) {
  const ok = c && typeof c === "object" && !Array.isArray(c) && typeof c.nome === "string" && c.nome.trim() !== ""
    && c.nome.length <= 60 && !/[\0\r\n]/.test(c.nome);
  if (!ok) throw erro(400, "A cidade da busca deve ter nome (até 60 caracteres), latitude e longitude.");
  try { geoDe(c); } catch { throw erro(400, "A cidade da busca deve ter latitude de -90 a 90 e longitude de -180 a 180."); }
  return { nome: c.nome, lat: c.lat, lon: c.lon };
}

/** As cidades de uma busca sem cidade escolhida: as do nicho ou, se ele não tem, as padrão do agente (as listas). */
export const cidadesDoNicho = (nicho, listas) => (nicho.cidades?.length ? nicho.cidades : listas.cidades ?? []);

// Sem `cidade`: as de cidadesDoNicho. Nome: do nicho, depois das listas. Objeto: `{ nome, lat, lon }` validado.
function cidadesDaBusca(nicho, listas, cidade) {
  if (cidade === undefined || cidade === null) {
    const cidades = cidadesDoNicho(nicho, listas);
    if (!cidades.length) throw erro(400, "Nenhuma cidade cadastrada para buscar, nem no nicho nem no agente: cadastre no Configurar.");
    return cidades.map(cidadeAvulsa);
  }
  if (typeof cidade === "string") {
    const k = chaveCidade(cidade);
    const achada = [...(nicho.cidades ?? []), ...(listas.cidades ?? [])].find((c) => chaveCidade(c.nome) === k);
    if (!achada) throw erro(400, `Cidade sem latitude e longitude cadastradas: ${cidade.slice(0, 60)}. Mande lat e lon, ou cadastre a cidade.`);
    return [cidadeAvulsa(achada)];
  }
  return [cidadeAvulsa(cidade)];
}

/**
 * @param {{ banco: { consultar: Function, transacao?: Function }, raiz: string, home?: string,
 *   executar?: Function, buscarHtml?: Function, agora?: () => number, cronometro?: () => number }} deps `cronometro`: ms, só para medir intervalos
 */
export function criarBuscas({
  banco, raiz, home = homedir(), executar = executarPadrao, buscarHtml = buscarHtmlPadrao, agora = () => Date.now(),
  tetoPorCidade = TETO_POR_CIDADE, cronometro = () => performance.now(),
}) {
  // Um container por vez na instalação: as buscas entram numa fila em memória.
  let cadeia = Promise.resolve();
  const agoraData = () => new Date(agora());

  // O nome leva o projeto do banco: `recuperar` e o `rm -f` do teto só tocam containers desta instalação.
  const nomeDoContainer = (id) => `${lerCliente(raiz).projetoBanco}-busca-${id}`;
  // `docker rm -f` pelo executar injetado, com teto próprio: nem um rm travado segura a busca.
  const removerContainer = (nome) => new Promise((ok) => {
    const relogio = setTimeout(ok, TETO_RM);
    executar("docker", ["rm", "-f", nome], { tempo: TETO_RM }).catch(() => {}).finally(() => { clearTimeout(relogio); ok(); });
  });

  const marcar = (id, campos) => {
    const chaves = Object.keys(campos);
    const sets = chaves.map((k, i) => `${k} = $${i + 2}`).join(", ");
    return banco.consultar(`update prospeccao_buscas set ${sets} where id = $1`, [id, ...chaves.map((k) => campos[k])]);
  };

  function pastaDaCidade(agente, id, n) {
    const base = resolve(pastaDaProspeccao(lerCliente(raiz), home, agente), "buscas");
    const pasta = resolve(base, String(id), String(n));
    const rel = relative(base, pasta);
    if (!rel || rel.startsWith("..") || isAbsolute(rel)) throw new Error("pasta da busca fora da pasta da prospecção");
    return pasta;
  }

  // Roda o gosom em cada cidade, em sequência. Volta os out.csv lidos e as notas das cidades que deram errado.
  async function rodarGosom({ id, agente, nicho, cidades, profundidade }) {
    const nome = nomeDoContainer(id);
    const textos = [];
    const notas = [];
    for (const [n, cidade] of cidades.entries()) {
      const pasta = pastaDaCidade(agente, id, n);
      mkdirSync(pasta, { recursive: true });
      rmSync(join(pasta, "out.csv"), { force: true });
      writeFileSync(join(pasta, "queries.txt"), consultasDaCidade(nicho, cidade).join("\n") + "\n");
      const { cmd, args } = comandoGosom({ pasta, geo: geoDe(cidade), profundidade, nome });
      // O teto é da busca, não do executar: a cidade fecha como esgotada mesmo que o `close` do cliente nunca venha.
      const ctrl = new AbortController();
      let relogio;
      const estouro = new Promise((ok) => { relogio = setTimeout(() => ok({ codigo: null, esgotado: true }), tetoPorCidade); });
      const rodando = executar(cmd, args, { tempo: tetoPorCidade, log: join(pasta, "gosom.log"), sinal: ctrl.signal });
      rodando.catch(() => {});
      let r;
      try {
        r = await Promise.race([rodando, estouro]);
      } catch (e) {
        if (e?.code === "ENOENT") throw Object.assign(new Error(SEM_DOCKER), { paraODono: true });
        throw e;
      } finally {
        clearTimeout(relogio);
      }
      if (r?.esgotado) {
        // SIGKILL no cliente e, na hora, o container sai pelo nome: matar o `docker run` não para o container.
        ctrl.abort();
        await removerContainer(nome);
        notas.push(`${cidade.nome}: o gosom passou de 20 min e foi parado.`);
      } else if (r?.codigo !== 0) {
        notas.push(`${cidade.nome}: o gosom saiu com código ${r?.codigo}.`);
      }
      const csv = join(pasta, "out.csv");
      if (existsSync(csv)) textos.push(readFileSync(csv, "utf8"));
    }
    return { textos, notas };
  }

  // fila.mjs:44-83 do antigo, sobre o banco.
  async function encherFila({ agente, nicho, listas, limites, lojas }) {
    const opcoes = { nicho, limites };
    // Os leads em `fila` do nicho que voltaram na busca ganham nota, avaliações e foto novas (o `--completar` do antigo).
    const naFila = await listarLeads(banco, { agente, nicho: nicho.slug, etapas: ["fila"] });
    const { mudados } = completarFila(naFila, lojas, opcoes);
    for (const l of mudados) await mudarLead(banco, l.id, (lead) => { completarFila([lead], lojas, opcoes); });

    const { rows } = await banco.consultar("select place_id from prospeccao_leads where place_id is not null");
    const noEstado = new Set(rows.map((r) => r.place_id));
    const vistosNoBanco = await jaVistos(banco);
    const vistos = new Set();
    const sairam = {};
    const sai = (motivo) => { sairam[motivo] = (sairam[motivo] || 0) + 1; };
    const candidatos = [];
    let devolvido = cronometro();
    for (const loja of lojas) {
      // Conferir as lojas é trabalho direto no processo do painel: a cada 50 ms ele volta a atender.
      if (cronometro() - devolvido > 50) { await new Promise((ok) => setImmediate(ok)); devolvido = cronometro(); }
      if (vistos.has(loja.id)) { sai("duplicada no CSV"); continue; }
      vistos.add(loja.id);
      if (noEstado.has(loja.id)) { sai("já está no estado"); continue; }
      const r = avaliarLoja(loja, { nicho, listas, limites, jaVistos: vistosNoBanco });
      if (!r.entra) { sai(r.motivo); continue; }
      candidatos.push(loja);
    }

    const aceitas = [];
    const aceitar = (item) => {
      if (nicho.alvo && !nicho.alvo.includes(item.grupo)) sai("fora do alvo");
      else aceitas.push(item);
    };
    for (const loja of candidatos) {
      const tipo = classificarSite(loja.site);
      if (tipo === "sem-site") { aceitar({ loja, grupo: "sem-site", motivo: "sem site no Maps" }); continue; }
      if (tipo === "rede-social") { aceitar({ loja, grupo: "sem-site", motivo: "só rede social no Maps" }); continue; }
      const { status, html } = await buscarHtml(loja.site);
      const a = auditarHtml(status, html);
      if (a.fraco) aceitar({ loja, grupo: "site-fraco", motivo: motivoDoSite(a.sinais) });
      else sai("site bom");
    }

    let semSite = 0;
    let siteFraco = 0;
    for (const { loja, grupo, motivo } of ordenarFila(aceitas)) {
      const id = await inserirLead(banco, {
        agente, canal: nicho.canal, placeId: loja.id || null, telefone: loja.telefone, nicho: nicho.slug, nome: loja.nome,
        cidade: loja.cidade, categoria: loja.categoria, site: loja.site, endereco: loja.endereco, nota: loja.nota,
        avaliacoes: loja.avaliacoes, foto: loja.foto, grupo, motivo, etapa: "fila",
      });
      // O place_id já foi conferido acima: o que sobra de conflito é outra loja da mesma busca com o mesmo telefone.
      if (id === null) { sai("telefone repetido"); continue; }
      if (grupo === "sem-site") semSite++;
      else siteFraco++;
    }
    return { lidas: lojas.length, entraram: semSite + siteFraco, semSite, siteFraco, sairam };
  }

  async function rodar(trabalho) {
    const { id } = trabalho;
    try {
      await marcar(id, { estado: "rodando", inicio: agoraData() });
      const { textos, notas } = await rodarGosom(trabalho);
      if (!textos.length && notas.length) {
        await marcar(id, { estado: "falhou", erro: notas.join(" "), fim: agoraData() });
        return;
      }
      const lojas = textos.flatMap((t) => lerCsvGosom(t));
      const contagens = await encherFila({ ...trabalho, lojas });
      await marcar(id, { estado: "pronta", contagens: JSON.stringify(contagens), erro: notas.length ? notas.join(" ") : null, fim: agoraData() });
    } catch (e) {
      const texto = e?.paraODono ? e.message : `A Busca falhou: ${String(e?.message ?? e).slice(0, 300)}`;
      await marcar(id, { estado: "falhou", erro: texto, fim: agoraData() }).catch(() => {});
    }
  }

  return {
    /** Põe a busca na fila e volta logo: `{ id, avisos }`. Só nicho `ativo`. */
    async iniciar({ agente, nicho: slug, cidade, rodada = null }) {
      if (!idValido(agente)) throw erro(400, "Agente inválido.");
      const nicho = await lerNicho(banco, agente, slug);
      if (!nicho) throw erro(404, "Nicho não encontrado.");
      if (nicho.estado === "rascunho") throw erro(409, "Esse nicho ainda é um rascunho: o dono aprova no cartão do nicho, no chat do agente (botão Aprovar), antes de buscar.");
      if (nicho.estado !== "ativo") throw erro(409, "Esse nicho está pausado.");
      const listas = await lerListas(banco, agente);
      const cidades = cidadesDaBusca(nicho, listas, cidade);
      const regiao = listas.regiao ?? [];
      const avisos = regiao.length
        ? cidades.filter((c) => !regiao.some((r) => chaveCidade(r) === chaveCidade(c.nome))).map((c) => `${c.nome}: ${AVISO_REGIAO}`)
        : [];
      const bloco = lerAgentes(raiz)[agente]?.prospeccao ?? PROSPECCAO_PADRAO;
      const profundidade = nicho.profundidade ?? bloco.busca?.profundidade ?? PROSPECCAO_PADRAO.busca.profundidade;
      const { rows } = await banco.consultar(
        "insert into prospeccao_buscas (agente, nicho, cidades, rodada) values ($1, $2, $3, $4) returning id",
        [agente, nicho.slug, JSON.stringify(cidades), rodada]);
      const id = Number(rows[0].id);
      const trabalho = { id, agente, nicho, listas, limites: bloco.fila, cidades, profundidade };
      cadeia = cadeia.then(() => rodar(trabalho));
      return { id, avisos };
    },

    /** Na subida: o que estava na fila ou rodando vira `interrompida`, e o container sai. Volta quantas. */
    async recuperar() {
      const { rows } = await banco.consultar(
        "update prospeccao_buscas set estado = 'interrompida', fim = $1 where estado in ('na-fila', 'rodando') returning id",
        [agoraData()]);
      for (const { id } of rows) await removerContainer(nomeDoContainer(Number(id)));
      return rows.length;
    },

    /** As `n` buscas mais recentes do agente, da mais nova para a mais velha. */
    async ultimas(agente, n = 10) {
      const { rows } = await banco.consultar("select * from prospeccao_buscas where agente = $1 order by id desc limit $2", [agente, n]);
      return rows.map(paraBusca);
    },
  };
}

function motivoDoSite(sinais) {
  if (sinais.includes("inacessivel")) return "site inacessível daqui (não confirmado fora do ar)";
  return sinais.join(", ");
}
