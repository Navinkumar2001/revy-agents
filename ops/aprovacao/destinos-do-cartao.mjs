// Para onde a ação vai: as linhas do cartão, que mostram todo destino, de qualquer ferramenta e sem corte (é o que a pessoa precisa
// ler antes do "sim"), o resumo do passo na conversa e o destino que fica no registro de uso.

// O nome do campo, em snake_case e minúsculas -> o rótulo da linha. A ordem é a das linhas.
const ROTULOS = [
  ["Para", /^(to|para|recipients?|to_(emails?|recipients?|addresses|number|user)|recipient_(emails?|ids?)|emails?|email_address(es)?|phones?|phone_numbers?|destinat\w*|user_ids?_to|to_user_ids?|dest(ination)?_(emails?|numbers?))$/],
  ["Convidados", /^(attendees?(_\w+)?|guests?(_emails?)?|invitees?(_\w+)?|participants?(_\w+)?|members?|collaborators?|reviewers|team_reviewers|share_with|shared_with)$/],
  ["Cópia", /^(cc(_\w+)?|extra_recipients)$/],
  ["Cópia oculta", /^bcc(_\w+)?$/],
  ["Canal", /^(channels?|channel_(ids?|name)|canal|chat_id|thread_id_to|group_id|room_id|conversation_id)$/],
  ["Repositório", /^(repository|repo_full_name|full_name|template_repo|head_repo)$/],
  ["Agenda", /^(calendar_?ids?)$/],
  ["Pasta", /^(folder_?ids?|folder_name|parents?|parent_(folder_)?id|folder_to_upload_to|add_parents|destination(_\w+)?|drive_id)$/],
  ["Arquivo", /^(document_?id|spreadsheet_?id|presentation_?id|file_?ids?|base_id|table_id)$/],
  ["Página", /^(page_?id|parent_(page|block)_id|block_id|database_id|row_id)$/],
  ["Permissão", /^(role|roles|permissions?|access_level|grantee\w*|scope|type|allow_\w+|anyone_can_\w+|guests_?can_?(modify|invite_others))$/],
  ["Projeto", /^(list_?ids?|id_?list|board_?ids?|project_?ids?|team_?ids?)$/],
  ["Quem pode ver", /^(visibility|public|is_public|publicly_\w+|private|is_private|privacy(_\w+)?|sharing|link_(type|scope|sharing)|access|audience)$/],
];
const emCobra = (k) => k.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();
const rotuloDe = (k) => ROTULOS.find(([, re]) => re.test(k))?.[0] ?? null;
const vazio = (v) => v === undefined || v === null || v === "" || (Array.isArray(v) && !v.length);

// Senha e chave nunca aparecem, em nenhum nível: nem no cartão, nem no registro de uso.
export const SEGREDO = /token|secret|senha|passw|passcode|auth(?!or(s|_|$))|cookie|api_?key|private_?key|^(.*_)?key$|credential|credencia|^(pin|otp|cvv|cvc)$/i;
export const semSegredo = (k, v) => (k && SEGREDO.test(emCobra(k)) && !vazio(v) ? "•••" : v);
function emTexto(v) {
  if (Array.isArray(v)) return v.map(emTexto).filter(Boolean).join(", ");
  if (v && typeof v === "object") {
    const onde = v.email ?? v.address ?? v.emailAddress ?? v.id;
    return onde !== undefined && Object.keys(v).length <= 3 ? emTexto(onde) : JSON.stringify(v, semSegredo);
  }
  if (typeof v === "string" && /^\s*[[{]/.test(v)) { try { return emTexto(JSON.parse(v)); } catch { /* é só texto */ } }
  return String(v).replace(/\s+/g, " ").trim();
}
// `private: false` e `public: true` querem dizer a mesma coisa: a pessoa lê uma palavra só.
function visibilidade(k, v) {
  const sim = /^true$/i.test(String(v)), nao = /^false$/i.test(String(v));
  if (!sim && !nao) return emTexto(v);
  if (/private$/.test(k)) return sim ? "só quem tem acesso" : "público";
  if (/^(public|is_public|publicly_)/.test(k)) return sim ? "público" : "só quem tem acesso";
  return `${k}: ${v}`;
}

const FUNDO = 4;
/** [[rótulo, valor]] com todo destino, permissão e visibilidade que a chamada leva. */
export function linhasDoDestino(toolName, params = {}) {
  const linhas = new Map();
  const por = (rotulo, texto) => { if (texto) { const l = linhas.get(rotulo) ?? []; if (!l.includes(texto)) l.push(texto); linhas.set(rotulo, l); } };
  const p = params && typeof params === "object" ? params : {};
  if (typeof p.owner === "string" && typeof p.repo === "string") por("Repositório", `${p.owner}/${p.repo}`);
  else for (const c of ["owner", "repo", "org"]) if (typeof p[c] === "string") por("Repositório", p[c]);
  const varrer = (o, fundo) => {
    for (const [chave, v] of Object.entries(o)) {
      if (vazio(v)) continue;
      const k = emCobra(chave), rotulo = rotuloDe(k);
      if (rotulo === "Quem pode ver") por(rotulo, visibilidade(k, v));
      else if (rotulo) por(rotulo, emTexto(v));
      else if (typeof v === "object" && fundo < FUNDO) for (const x of Array.isArray(v) ? v : [v]) if (x && typeof x === "object") varrer(Array.isArray(x) ? Object.assign({}, x) : x, fundo + 1);
    }
  };
  varrer(p, 0);
  if (/__(?:acao_)?(?:github_)?create_(?:a_|an_)?(?:organization_)?repository/i.test(String(toolName)) && !linhas.has("Quem pode ver")) por("Quem pode ver", "público");
  const ordem = ROTULOS.map(([r]) => r);
  return [...linhas].sort(([x], [y]) => ordem.indexOf(x) - ordem.indexOf(y)).map(([r, v]) => [r, v.join(", ")]);
}

const LUGAR = new Set(["Permissão", "Quem pode ver"]), GENTE = new Set(["Para", "Convidados", "Cópia", "Cópia oculta", "Canal", "Repositório"]);
/** O destino em uma linha, para o registro de uso ("" quando a chamada não leva nenhum). */
export const destinoDaAcao = (toolName, params) => linhasDoDestino(toolName, params).filter(([r]) => !LUGAR.has(r)).map(([, v]) => v).join(", ").slice(0, 500);

const LE = /(^|_)(get|list|fetch|find|search|read|retrieve|query)(_|$)/i;
/** Para o passo da conversa: para quem foi e o quê ("ana@x.com · Orçamento"). "" em leitura e no que não vai a ninguém. */
export function alvoDaAcao(toolName, params) {
  const nome = String(toolName ?? ""), i = nome.lastIndexOf("__");
  if (i < 0 || LE.test(nome.slice(i + 2)) || !params || typeof params !== "object" || Array.isArray(params)) return "";
  const quem = linhasDoDestino(nome, params).filter(([r]) => GENTE.has(r)).map(([, v]) => v).join(", ");
  const titulo = [params.subject, params.title, params.summary, params.name].find((v) => typeof v === "string" && v.trim()) ?? "";
  return quem && [quem, titulo.trim()].filter(Boolean).join(" · ");
}
