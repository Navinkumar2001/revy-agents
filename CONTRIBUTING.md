# Contributing

Issues and pull requests are welcome, in English or Portuguese.

## Before you write code

For anything bigger than a fix, open an issue first and say what you want to change. [AGENTS.md](AGENTS.md) has the folder
map and the rules the tests enforce. The [glossary](docs/en/glossario.md) translates the Portuguese names in the code.

## Run it

```sh
npm ci
npm run teste                              # only the tests your change can break (needs Docker)
node --test ops/comum/cliente.test.mjs     # one file at a time while you work
npm run skills:teste                       # the skills in modelos/ are well formed
```

You need Node 24. Tests that need Postgres, like most of `ops/esteira/`, skip themselves unless `BRAIN_DB_URL_TESTE` points to
a test database, and screen tests skip themselves without Chrome. Look at the `skipped` count: all skipped means nothing was
checked. To see your change in the dashboard, use `docker compose up -d --build`.

## Pull requests

- One subject per pull request. Say what changes for the person using it and how you checked it.
- Write or adjust the `*.test.mjs` next to the file you changed.
- Commit subjects are short, in English, in the imperative.
- Never put a real name, phone number, email address or key in code, tests or screenshots. Use invented people and
  `@exemplo.invalid`.

## Text on screen

Write the sentence in Portuguese in the code, inside `tx('...')`, and add its English version to
`site/publico/idiomas/en.mjs`. Messages from the server go in `site/servidor/idioma-en.mjs`. If you don't write Portuguese,
send the English text in the pull request and a maintainer will add the rest.

By contributing, you agree that your contribution is licensed under the [MIT license](LICENSE).
