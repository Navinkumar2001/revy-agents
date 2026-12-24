import { rodarParte } from '../../ops/testes/partes.mjs';

await rodarParte(2, 4, new URL('./conversa-agente-casos.mjs', import.meta.url));
