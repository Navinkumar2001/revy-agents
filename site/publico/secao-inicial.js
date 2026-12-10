// Roda antes da primeira pintura da home (script clássico no <head>, sem defer). Vindo de outra página com
// /mapa#rotinas, /mapa#conexoes etc., marca a seção no <html> para o CSS já acender o item certo e mostrar o painel
// lateral. Sem isso o menu pintava Painel aceso e só trocava quando o app.js (módulo) terminava de carregar.
if (/^#(saude|consumo|pessoas|rotinas|skills|conexoes|erros|atividade)$/.test(location.hash))
  document.documentElement.dataset.secao = location.hash.slice(1);
