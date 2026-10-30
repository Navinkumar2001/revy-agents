// Carregado com --import antes dos scripts de nível 1 e 2 (ops/skills/scripts.mjs). O --permission não fecha a rede
// e a checagem estática é de texto, então aqui se tiram as portas que um nome montado em tempo de execução abriria:
// os globais de rede, o acesso a módulo interno por nome e a troca do endereço da ponte em process.argv.
for (const nome of ["fetch", "WebSocket", "EventSource", "XMLHttpRequest", "Request", "Response", "Headers"]) {
  delete globalThis[nome];
}
const recusar = () => { throw new Error("proibido em script de nível 1 e 2"); };
for (const nome of ["getBuiltinModule", "binding", "_linkedBinding", "dlopen"]) {
  Object.defineProperty(process, nome, { value: recusar, writable: false, configurable: false });
}
Object.freeze(process.argv);
// O Node no Windows repõe algumas variáveis mesmo com `env: {}` no spawn. O contrato é ambiente vazio:
// nenhuma variável do servidor (chave, token, .env) pode chegar ao script, nem por herança do sistema.
for (const nome of Object.keys(process.env)) delete process.env[nome];
