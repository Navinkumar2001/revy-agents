// O que a Revy no Docker escreve no terminal, no idioma da instalação: REVY_IDIOMA na primeira subida e, depois,
// config/cliente.json > idioma. A frase em português do código é a chave, como no painel (site/servidor/idioma.mjs).
const EN = {
  "REVY_DOMINIO é só o nome, sem porta nem caminho, como painel.exemplo.com.br. Mude no .env e suba de novo.": "REVY_DOMINIO is just the name, with no port or path, like panel.example.com. Change it in .env and start again.",
  "falta o REVY_DOMINIO, o endereço do painel na internet, como painel.exemplo.com.br. Ponha no .env e suba de novo.": "REVY_DOMINIO is missing: the dashboard's address on the internet, like panel.example.com. Add it to .env and start again.",
  "TUNNEL_TOKEN e compose.dominio.yml ao mesmo tempo: escolha um dos dois. Com os dois, daria para entrar por fora da proteção do túnel.": "TUNNEL_TOKEN and compose.dominio.yml at the same time: choose one. With both, people could get in around the tunnel's protection.",
  "REVY_SENHA precisa de pelo menos {0} caracteres. Mude no .env e suba de novo.": "REVY_SENHA needs at least {0} characters. Change it in .env and start again.",
  "não gravei o .gitconfig: {0}": "couldn't write .gitconfig: {0}",
  "o banco não respondeu em 90 s: veja docker compose logs banco": "the database didn't answer in 90 s: see docker compose logs banco",
  "demo: a Duarte Contabilidade está pronta": "demo: Duarte Accounting is ready",
  "Claude: baixando (só na primeira vez); o resto já funciona": "Claude: downloading (first time only); everything else already works",
  "Claude: o download não terminou; tento de novo sozinho em {0}. Se continuar, confira a internet e se há 1 GB livre no disco ({1})": "Claude: the download didn't finish; I'll try again by myself in {0}. If it keeps happening, check your internet and that the disk has 1 GB free ({1})",
  "Claude: pronto; entre na sua conta em Configuração": "Claude: ready; sign in to your account in Setup",
  "parando": "stopping",
  "o painel não respondeu; veja: {0}": "the dashboard didn't answer; see: {0}",
  "painel: {0}": "dashboard: {0}",
  "na internet: {0}   (se não abrir em 2 minutos: {1})": "on the internet: {0}   (if it doesn't open in 2 minutes: {1})",
  "na internet: {0}   (sem TUNNEL_TOKEN nem compose.dominio.yml, quem o atende é um proxy seu)": "on the internet: {0}   (without TUNNEL_TOKEN or compose.dominio.yml, a proxy of yours must serve it)",
  "usuário: {0}": "username: {0}",
  "para entrar, abra: {0}   (vale uma vez, por 15 minutos; depois: {1})": "to sign in, open: {0}   (works once, for 15 minutes; after that: {1})",
  "para entrar: {0}": "to sign in: {0}",
  "para entrar, use o Continuar com Google em {0}   (sem ele: {1})": "to sign in, use Continue with Google at {0}   (without it: {1})",
  "crie a sua conta: {0}   (vale 24 horas; para outro: {1})": "create your account: {0}   (good for 24 hours; for another one: {1})",
  "senha: a que você já tem (para trocar: docker compose exec revy revy senha)": "password: the one you already have (to change it: docker compose exec revy revy senha)",
  "agentes: prontos": "agents: ready",
  "os agentes não ficaram prontos; veja: {0}": "the agents didn't get ready; see: {0}",
  "o backup falhou: {0}": "the backup failed: {0}",
  "o Revy Agents está no ar: rode antes docker compose stop revy": "Revy Agents is running: run docker compose stop revy first",
  "não achei {0}": "couldn't find {0}",
  "já existe um Revy Agents nestes volumes. Para pôr o backup no lugar dele, rode de novo com --substituir (antes eu guardo um backup do que está aqui)": "there is already a Revy Agents in these volumes. To put the backup in its place, run again with --substituir (I'll back up what is here first)",
  "guardei o que estava aqui em {0}": "saved what was here to {0}",
  "este arquivo não é um backup do Revy Agents no Docker; nada mudou": "this file isn't a backup of Revy Agents on Docker; nothing changed",
  "backup no lugar. Agora: docker compose up -d": "backup in place. Now: docker compose up -d",
  "o Revy Agents ainda não foi instalado aqui: docker compose up -d": "Revy Agents isn't installed here yet: docker compose up -d",
  "senha trocada; vale no próximo login": "password changed; it applies from the next sign-in",
  "backup feito: {0}": "backup done: {0}",
  "Chave do backup: ": "Backup key: ",
  "uso: revy registro <serviço>. Com registro aqui: {0}": "usage: revy registro <service>. With a log here: {0}",
  "nenhum": "none",
  "uso: revy terminal <ligar | desligar>": "usage: revy terminal <ligar (on) | desligar (off)>",
  "terminal ligado; vale depois de: docker compose restart revy": "shell on; it applies after: docker compose restart revy",
  "terminal desligado; vale depois de: docker compose restart revy": "shell off; it applies after: docker compose restart revy",
  "rode no seu terminal: o valor é pedido sem eco": "run this in your own terminal: what you type isn't shown",
  "cancelado": "canceled",
  "BACKUP_CHAVE inválida: precisa ser 32 bytes em base64": "invalid backup key: it must be the 32 bytes in base64 that `revy chave` showed",
  "arquivo cifrado incompleto": "the backup file is incomplete",
  "não é um backup cifrado do brain (cabeçalho inválido)": "this isn't an encrypted Revy backup (invalid header)",
  "não foi possível decifrar: chave errada ou arquivo corrompido": "couldn't open the backup: wrong key or damaged file",
  "uso: revy [subir | entrar [--codigo] | senha | backup | chave | registro <serviço> | terminal <ligar | desligar> | restaurar <arquivo.gbb> [--substituir]]": "usage: revy [subir (start) | entrar (sign in without a password) [--codigo (another code to create the account)] | senha (change password) | backup | chave (show the backup key) | registro <service> (show its log) | terminal <ligar | desligar> (turn the agents' shell on or off) | restaurar <file.gbb> [--substituir] (restore, replacing)]",
};

/** noIdioma(idioma, linha) com esta lista: o que não está nela sai como veio. O valor de um {0} também pode ser uma frase da lista;
 * `valor` ajeita o que sobra dele (a ordem do dia, nos alertas). */
export function criarNoIdioma(textos, valor = (v) => v) {
  const escapar = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const padroes = Object.keys(textos).filter((c) => c.includes("{0}")).sort((a, b) => b.length - a.length)
    .map((c) => [c, new RegExp(`^${c.split(/\{\d\}/).map(escapar).join("([\\s\\S]*?)")}$`)]);
  return function noIdioma(idioma, linha) {
    if (idioma !== "en" || typeof linha !== "string") return linha;
    if (Object.hasOwn(textos, linha)) return textos[linha];
    // Lista separada por "; ": cada item por si, se todos estão na lista.
    const itens = linha.split("; "), traduzidos = itens.length > 1 ? itens.map((x) => noIdioma(idioma, x)) : [];
    if (traduzidos.length && traduzidos.every((x, i) => x !== itens[i])) return traduzidos.join("; ");
    for (const [chave, regex] of padroes) {
      const m = regex.exec(linha);
      if (m) return textos[chave].replace(/\{(\d)\}/g, (_, i) => valor(noIdioma(idioma, m[Number(i) + 1])));
    }
    return linha;
  };
}

/** A linha no idioma pedido; o que não está na lista sai como veio. */
export const noIdioma = criarNoIdioma(EN);
