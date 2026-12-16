# WORKSPACE.md

**Minha área privada** (leio e escrevo direto): `MEMORY.md` (`- AAAA-MM-DD: fato`) e `memory/` (diário, um arquivo por dia).

**Pasta do brain** (por `brain__listar`, `brain__ler`, `brain__propor`):

```
MEMORY.md    fatos que duram
Spaces/      o que continua: áreas e clientes
Projects/    um por projeto: <slug>/ com INSTRUCOES.md e MEMORY.md
Resources/   referência que muda devagar
Skills/      Skills/<nome>/SKILL.md
Archives/    o que acabou
```

- Toda pasta tem `_indice.md`, uma linha por item; o de `Skills/` é o `SKILLS.md`.
- Fato é uma linha com data, no fim. Cada gravação é um commit pequeno.
- O motor lê daqui `config/`, `estado/` e o `.env`.
