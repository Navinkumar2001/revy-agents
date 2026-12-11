-- O card nasce sem repo nem projeto (o Dev descobre no grill) e guarda o modelo escolhido.
alter table esteira_cards alter column repo drop not null, alter column projeto drop not null, add column modelo text;
