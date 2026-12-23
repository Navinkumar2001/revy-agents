# Workflows

| File | What it does | When it runs |
| --- | --- | --- |
| `imagem.yml` | Builds the Docker image for amd64 and arm64, starts it from scratch with `ops/docker/conferir.sh` and, only if that passes, publishes it to `ghcr.io/<owner>/revy` | Off by default. With the repository variable `PUBLICAR_IMAGEM` set to `sim`, on every push to `main` of a public repository. Pull requests that change the file, and **Run workflow**, build and check without publishing on other branches |
| `testes.yml` | Runs the whole suite in six parallel parts, browser tests included, with a Postgres. `tests` is green only if every part is: require that one in the branch rules. No secrets, read-only | Every pull request, forks included, and every push to `main`. GitHub asks a maintainer to approve the run for first-time contributors |
| `suite-noturna.yml` | Runs the test suite with a Postgres. Monday to Saturday without the tests that open a browser; on Sunday, all of it | Every night at 06:00 UTC, skipped when `main` hasn't changed since the last green run. **Run workflow** lets you pick the mode |
| `desktop-release.yml` | Builds the Windows and Mac installers and publishes them | Tags `desktop-v*`. It needs a `RELEASES_TOKEN` secret, so it does nothing useful in a fork |

GitHub turns off scheduled workflows in forks: enable them in the **Actions** tab if you want the nightly suite.
The package `imagem.yml` creates starts out private; the owner makes it public once, in the package settings.
Read [THIRD_PARTY_NOTICES.md](../../THIRD_PARTY_NOTICES.md#docker-image) first: the image contains Google Chrome and Widevine,
which can't be redistributed without permission. Leave `PUBLICAR_IMAGEM` unset unless you have sorted that out.
