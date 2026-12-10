// Links antigos do mapa (/#skills, /#conexoes, /?fila): o hash não chega ao servidor, então redireciona aqui.
// Script de arquivo porque a CSP não deixa script na página. Primeiro do <head>, antes de qualquer CSS.
if (location.hash === '#conexoes') location.replace('/conexoes');
else if (/^#(skills|rotinas|consumo|saude|erros|atividade|pessoas)$/.test(location.hash) || location.search.startsWith('?fila')) location.replace('/mapa' + location.search + location.hash);
