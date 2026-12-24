-- Qual agente fez a ação (a Revy é 'revy'): a tela Pessoas mostra o rosto dele. Vazio nas linhas antigas e nos scripts.
alter table registro_uso add column agente text;
