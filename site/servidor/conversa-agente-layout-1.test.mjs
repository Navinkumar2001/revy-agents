import { rodarParte } from '../../ops/testes/partes.mjs';

await rodarParte(1, 4, new URL('./conversa-agente-casos.mjs', import.meta.url));
