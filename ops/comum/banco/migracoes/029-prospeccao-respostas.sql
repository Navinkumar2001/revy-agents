-- Uma rodada de respostas aberta por agente, garantida pelo banco (duas gravações juntas: a segunda dá 23505).
create unique index prospeccao_rodadas_uma_de_respostas on prospeccao_rodadas (agente) where tipo = 'respostas' and estado in ('na-fila', 'rodando');
