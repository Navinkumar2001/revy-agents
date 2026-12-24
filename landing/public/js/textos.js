// Os textos soltos que o site.js escreve na tela, por idioma. O idioma é o do <html lang>.
export const EN = document.documentElement.lang === "en";
const pt = {
  telas: { conversa: "Conversa", equipe: "Equipe", rotinas: "Rotinas" },
  novaConversa: "Nova conversa", modelo: (m) => `Modelo: ${m}`, mensagemPara: (n) => `Mensagem para ${n}`, hoje: "Hoje",
  dias: ["Seg", "Ter", "Qua", "Qui", "Sex"],
  precisa: "Precisa da sua aprovação", aceitar: "Aceitar", recusar: "Recusar", aprovado: "Aprovado por você", recusado: "Recusado por você", nadaFeito: "Nada foi feito",
  passos: (n) => (n === 1 ? "1 passo" : `${n} passos`), trabalhando: "Trabalhando",
  semRoteiro: "Nesta demo eu só sei as conversas prontas aí embaixo. No Revy Agents de verdade eu respondo ao que você escrever.",
  somDoVideo: "Ligar som", semSomDoVideo: "Desligar som", verVideo: "Tocar o vídeo",
  desligarSom: "Desligar os sons", ligarSom: "Ligar os sons", usa: (n, m) => `${n} agora usa ${m}. A conversa continua.`,
  feitos: [["08:00", "revy", "Resumiu 14 emails"], ["09:10", "prospeccao", "Escreveu para 3 cafeterias"], ["10:25", "trabalho", "Abriu a PR 43"], ["12:00", "atendimento", "Respondeu 6 clientes"]],
  encomenda: "Quero que o cliente entre na loja com a conta do Google", voce: "Você",
  semana: [["S", "Segunda"], ["T", "Terça"], ["Q", "Quarta"], ["Q", "Quinta"], ["S", "Sexta"], ["S", "Sábado"], ["D", "Domingo"]],
  naoAparece: "Não aparece", escolha: (n) => `Escolha o ${n} se`, escolhaO: (n) => `Escolha o ${n} se`, conferido: "Conferido em 23 de dezembro de 2026:",
  baixarWindows: "Baixar para Windows", baixarMac: "Baixar para Mac", copiado: "Copiado", selecionado: "Selecionado, copie com Ctrl C", copiar: "Copiar o comando",
};
const en = {
  telas: { conversa: "Chat", equipe: "Team", rotinas: "Routines" },
  novaConversa: "New chat", modelo: (m) => `Model: ${m}`, mensagemPara: (n) => `Message ${n}`, hoje: "Today",
  dias: ["Mon", "Tue", "Wed", "Thu", "Fri"],
  precisa: "Needs your approval", aceitar: "Accept", recusar: "Decline", aprovado: "Approved by you", recusado: "Declined by you", nadaFeito: "Nothing was done",
  passos: (n) => (n === 1 ? "1 step" : `${n} steps`), trabalhando: "Working",
  semRoteiro: "In this demo I only know the ready-made chats below. In the real Revy Agents I answer whatever you write.",
  somDoVideo: "Turn sound on", semSomDoVideo: "Turn sound off", verVideo: "Play the video",
  desligarSom: "Turn sounds off", ligarSom: "Turn sounds on", usa: (n, m) => `${n} now uses ${m}. The chat carries on.`,
  feitos: [["8:00", "revy", "Summed up 14 emails"], ["9:10", "prospeccao", "Wrote to 3 coffee shops"], ["10:25", "trabalho", "Opened PR 43"], ["12:00", "atendimento", "Replied to 6 customers"]],
  encomenda: "I want customers to sign in to the store with their Google account", voce: "You",
  semana: [["M", "Monday"], ["T", "Tuesday"], ["W", "Wednesday"], ["T", "Thursday"], ["F", "Friday"], ["S", "Saturday"], ["S", "Sunday"]],
  naoAparece: "Hidden", escolha: (n) => `Choose ${n} if`, escolhaO: (n) => `Choose ${n} if`, conferido: "Checked on December 23, 2026:",
  baixarWindows: "Download for Windows", baixarMac: "Download for Mac", copiado: "Copied", selecionado: "Selected, press Ctrl C to copy", copiar: "Copy the command",
};
export const T = EN ? en : pt;
