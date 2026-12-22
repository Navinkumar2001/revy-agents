import { existsSync } from "node:fs";
import { dirname, isAbsolute, join, posix, resolve } from "node:path";

// ---- Prospecção da Lacerda ----
// NÃO é um processo do brain: roda o servidor do clone do lacerda-tech (prospeccao/servidor.mjs), por isso a unit
// não leva o prefixo dos serviços do brain e não passa por `servico.mjs rodar`. Fica fora de `rodar`, `reiniciar` e `estado`
// (só olham UNITS e o prefixo): quem liga e reinicia é o systemctl, ver docs/operacao.md.
export const UNIT_DE_FORA = "lacerda-prospeccao";
const lacerdaDir = (lacerda, casa) => {
  const dir = lacerda ?? process.env.LACERDA_DIR ?? join(casa, "servicos", "lacerda-tech");
  return isAbsolute(dir) ? dir : resolve(dir);
};

export const temUnitDeFora = ({ lacerda, casa }) => existsSync(join(lacerdaDir(lacerda, casa), "prospeccao", "servidor.mjs"));

export function unitDeFora({ motor, workspace, node, lacerda, casa }, { ambienteDasRaizes, argumentoUnit, barra, paraUnit }) {
  const dir = lacerdaDir(lacerda, casa);
  // Desde a virada do DeepSeek (02/12) o segredo não fica no clone, que o agente lê: o env (PROSPECCAO_TOKEN,
  // OPENCODE_API_KEY...) mora em ~/.config/lacerda-prospeccao/env e a sessão do WhatsApp em ~/.local/share. Sem
  // o "-" no EnvironmentFile: faltando o arquivo, a unit não sobe, em vez de subir sem token.
  const config = paraUnit(join(casa, ".config", "lacerda-prospeccao", "env"));
  const sessao = paraUnit(join(casa, ".local", "share", "lacerda-prospeccao", "wa-sessao"));
  // O aviso (PROSPECCAO_AVISO_CMD) é separado por espaço e rodado sem shell: caminho com espaço não funciona aqui.
  const path = paraUnit([dirname(node), join(casa, ".local", "bin"), "/usr/local/bin", "/usr/bin", "/bin"].filter((p, i, t) => t.indexOf(p) === i).join(":"));
  // O avisar.mjs é do motor e acha o .env e as pessoas pelo BRAIN_WORKSPACE, que o servidor passa ao filho.
  const aviso = paraUnit(`${node} ${posix.join(barra(motor), "ops", "canal", "avisar.mjs")}`);
  const quote = (v) => (/[\s"'\\]/.test(v) ? `"${v.replace(/(["\\])/g, "\\$1")}"` : v);
  const service = `[Unit]
Description=Servidor de prospecção da Lacerda (WhatsApp)

[Service]
Type=simple
Environment=TZ=America/Sao_Paulo
Environment=${quote(`PATH=${path}`)}
Environment=PROSPECCAO_PAINEL=nenhum
EnvironmentFile=${config}
Environment=PROSPECCAO_AGENTE=openclaw
Environment=PROSPECCAO_CONSTRUTOR=claude
Environment=${quote(`PROSPECCAO_SESSAO=${sessao}`)}
Environment=${quote(`PROSPECCAO_AVISO_CMD=${aviso}`)}
${ambienteDasRaizes(motor, workspace)}
WorkingDirectory=${paraUnit(dir)}
ExecStart=${[node, "prospeccao/servidor.mjs"].map(argumentoUnit).join(" ")}
Restart=always
RestartSec=10

[Install]
WantedBy=default.target
`;
  return { service, timer: null };
}
