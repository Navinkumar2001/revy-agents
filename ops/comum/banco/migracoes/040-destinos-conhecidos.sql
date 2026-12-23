-- Para onde o agente que "Age sozinho" pode mandar sem perguntar (ops/aprovacao/autonomia.mjs). Um escopo por linha:
--   entrada:<pessoa>[--agente]      destinos que já receberam algo com o "sim", ou que a pessoa citou
--   conversa:<pessoa>:<conversa>    destinos que a pessoa escreveu naquela conversa
create table destinos_conhecidos (
  escopo text not null,
  destino text not null,
  quando timestamptz not null default now(),
  primary key (escopo, destino)
);
create index destinos_conhecidos_quando on destinos_conhecidos (quando) where escopo like 'conversa:%';
