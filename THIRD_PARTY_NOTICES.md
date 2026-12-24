# Third-party notices

Revy Agents' own code is under the [MIT license](LICENSE). It is distributed with, or builds on, the software below, and each piece
keeps its own license. Checked on December 22, 2026, against the license files of each project and of the built image.

- [In this repository](#in-this-repository)
- [Docker image](#docker-image)
- [Desktop installer](#desktop-installer)
- [Downloaded on your computer, not shipped](#downloaded-on-your-computer-not-shipped)
- [License texts](#license-texts)

## In this repository

| What | Where | License |
| --- | --- | --- |
| [Manrope](https://github.com/googlefonts/manrope) | `site/publico/fonts/manrope.ttf` | SIL OFL 1.1, `OFL.txt` beside it |
| [Sora](https://github.com/sora-xor/sora-font) | `site/publico/fonts/sora.ttf` | SIL OFL 1.1, `OFL-sora.txt` |
| [JetBrains Mono](https://github.com/JetBrains/JetBrainsMono) | `site/publico/fonts/jetbrains-mono.ttf` | SIL OFL 1.1, `OFL-jetbrains-mono.txt` |
| [Inter](https://github.com/rsms/inter), [Geist](https://github.com/vercel/geist-font), [Figtree](https://github.com/erikdkennedy/figtree), [Instrument Sans](https://github.com/Instrument/instrument-sans), [Source Serif 4](https://github.com/adobe-fonts/source-serif) | `vendor/esteira/fontes` | SIL OFL 1.1, `<name>.LICENSE` beside each |
| [Superpowers](https://github.com/obra/superpowers) | `vendor/superpowers` | MIT, `LICENSE` in the folder |
| [Matt Pocock's skills](https://github.com/mattpocock/skills) | `vendor/esteira/skills` | MIT, `LICENSE` in each folder |
| [Ponytail](https://github.com/DietrichGebert/ponytail) | `vendor/esteira/skills/ponytail`, `ponytail-review` | MIT, `LICENSE` in each folder |
| [frontend-design](https://github.com/anthropics/claude-plugins-official) | `vendor/esteira/skills/frontend-design` | Apache 2.0, `LICENSE.txt` in the folder |

The versions and commits copied are in `vendor/superpowers/ORIGEM.md` and `vendor/esteira/ORIGEM.md`.

Product names and logos (Telegram, WhatsApp, Google and others) belong to their owners. They only identify the services Revy
connects to, and Revy isn't affiliated with any of them.

## Docker image

`docker compose` builds the image on your computer from the [Dockerfile](Dockerfile), and each piece comes straight from its
source. Whoever **publishes** a built image is the one redistributing everything in this table.

| What | License | Source |
| --- | --- | --- |
| Debian 12 and its packages | one license per package, in `/usr/share/doc/<package>/copyright` | [sources.debian.org](https://sources.debian.org) |
| Node.js 24 | MIT, plus the licenses in its `LICENSE` file | [nodejs/node](https://github.com/nodejs/node) |
| npm | Artistic License 2.0 | [npm/cli](https://github.com/npm/cli) |
| Caddy | Apache 2.0 | [caddyserver/caddy](https://github.com/caddyserver/caddy) |
| cloudflared | Apache 2.0 | [cloudflare/cloudflared](https://github.com/cloudflare/cloudflared) |
| GitHub CLI | MIT | [cli/cli](https://github.com/cli/cli) |
| PostgreSQL client 16 | PostgreSQL License | [postgresql.org](https://www.postgresql.org/ftp/source/) |
| Git | GPL 2.0 | Debian package `git` |
| x11vnc | GPL 2.0 | Debian package `x11vnc` |
| noVNC | MPL 2.0; pages and styles BSD 2-Clause; icons CC BY-SA 3.0; Orbitron font OFL 1.1 | Debian package `novnc` |
| websockify | LGPL 3.0 | Debian package `websockify` |
| Xvfb | MIT and similar (X.Org) | Debian package `xvfb` |
| jq | MIT | Debian package `jq` |
| ripgrep | Unlicense or MIT | Debian package `ripgrep` |
| Python 3.11 | PSF License | Debian package `python3.11` |
| Fonts pulled in by the browser | DejaVu: its own permissive license; Liberation, WenQuanYi Zen Hei and Loma: GPL 2 with font exceptions; Unifont: GPL 2 or later; FreeFont: GPL 3 with font exception; IPA Gothic: IPA Font License; Noto Color Emoji: OFL 1.1 and Apache 2.0 | Debian packages `fonts-*` |
| **Chrome for Testing**, downloaded by Playwright | **Google Chrome's terms; not open source.** Includes **Widevine**, whose license forbids distribution without an agreement with Google | [Chrome for Testing](https://developer.chrome.com/blog/chrome-for-testing) |
| Chromium headless shell | BSD 3-Clause and others, in `LICENSE.headless_shell` | [chromium.org](https://www.chromium.org) |
| FFmpeg, from Playwright | LGPL 2.1, `COPYING.LGPLv2.1` beside it | [ffmpeg.org](https://ffmpeg.org) |
| [OpenClaw](https://github.com/openclaw/openclaw) and its dependencies | MIT; dependencies as in [npm packages](#npm-packages). Revy patches a few of its files at start (`ops/operacao/instalar-runtime.mjs`) | npm |

Because of Chrome for Testing and Widevine, **don't publish a built image** without removing them or getting Google's
permission. Building it for yourself is what `docker compose` does.

The database runs in a separate image, `pgvector/pgvector:pg16`, which Docker downloads from its publisher. PostgreSQL and
[pgvector](https://github.com/pgvector/pgvector) are under the PostgreSQL License.

## Desktop installer

The Windows installer and the Mac app ship what is below; a row that belongs to only one of them says so.

| What | License | Source |
| --- | --- | --- |
| Electron, with Chromium and Node.js | MIT; Chromium's in `LICENSES.chromium.html`, beside the program | [electron/electron](https://github.com/electron/electron) |
| electron-updater, js-yaml | MIT | [electron-builder](https://github.com/electron-userland/electron-builder), [js-yaml](https://github.com/nodeca/js-yaml) |
| Windows: MinGit 2.56.1.windows.2 (Git for Windows) | GPL 2.0, `LICENSE.txt` in `resources/mingit`; bash GPL 3.0 or later; the other pieces in `usr/share/licenses` and `ucrt64/share/licenses` there | [Git for Windows v2.56.1.windows.2](https://github.com/git-for-windows/git/tree/v2.56.1.windows.2), [MSYS2 packages](https://github.com/git-for-windows/MSYS2-packages) |
| Mac: Git 2.56.1, from [dugite-native](https://github.com/desktop/dugite-native) | GPL 2.0 | [git v2.56.1](https://github.com/git/git/tree/v2.56.1), [dugite-native v2.56.1-1](https://github.com/desktop/dugite-native/tree/v2.56.1-1) |
| PostgreSQL 16.16; on Windows from [embedded-postgres](https://github.com/leinelissen/embedded-postgres) (MIT), on the Mac from the [EDB binaries](https://www.enterprisedb.com/download-postgresql-binaries) | PostgreSQL License, [below](#postgresql-license) | [postgresql.org](https://www.postgresql.org/ftp/source/v16.16/) |
| Libraries that come with PostgreSQL | ICU: Unicode License; OpenSSL 3: Apache 2.0; curl: curl license; libxml2 and libxslt: MIT; zlib: zlib; LZ4 and Zstandard: BSD; libiconv and libintl: LGPL 2.1 or later | the site of each project |
| npm | Artistic License 2.0, `LICENSE` in `resources/npm` | [npm/cli](https://github.com/npm/cli) |
| OpenClaw and Revy's dependencies | MIT; dependencies as in [npm packages](#npm-packages) | npm |

`bash.exe` in `resources/mingit/usr/bin` is an unchanged copy of MinGit's `sh.exe`. The source code of Git, bash and the other GPL,
LGPL and MPL programs in the installer, in the versions shipped, is in `Revy-<version>-codigo-fonte-de-terceiros.tar` (Windows) and
`Revy-<version>-codigo-fonte-de-terceiros-mac.tar` (Mac), next to the installers on the [releases page](https://github.com/gacherubini/revy-releases/releases). `pg_dump.exe` and `pg_restore.exe` come from
the official PostgreSQL 16.16 build.

## Names, logos and drawings

Company names and logos on the screens belong to their owners. They only show which service a connection or a model belongs to;
Revy is not affiliated with or endorsed by any of them, and the MIT license doesn't cover them. The character drawings in
`site/publico/personagens` were generated with ChatGPT for this project.

## npm packages

Each package carries its license in its own folder in `node_modules`. Nearly all are MIT, ISC, BSD or Apache 2.0. The others:

| Package | License |
| --- | --- |
| web-push, @ubjs/* | MPL 2.0 |
| jszip | MIT or GPL 3.0 or later; used here under MIT |
| pako | MIT and zlib |
| lru-cache, sax, chownr, minimatch, minipass, tar, yallist | Blue Oak 1.0.0 |

## Downloaded on your computer, not shipped

- **Claude Code** (Anthropic): downloaded from npm on first start, under [Anthropic's terms](https://code.claude.com/docs/en/legal-and-compliance).
- **The browser** of the desktop app: downloaded by Playwright, under the terms in the Docker table.

## License texts

The full GPL, LGPL, MPL and Apache 2.0 texts are at [gnu.org](https://www.gnu.org/licenses/),
[mozilla.org](https://www.mozilla.org/MPL/2.0/) and [apache.org](https://www.apache.org/licenses/LICENSE-2.0). In the Docker
image they are also in `/usr/share/common-licenses`.

### PostgreSQL License

```text
PostgreSQL Database Management System
(also known as Postgres, formerly known as Postgres95)

Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group

Portions Copyright (c) 1994, The Regents of the University of California

Permission to use, copy, modify, and distribute this software and its
documentation for any purpose, without fee, and without a written agreement
is hereby granted, provided that the above copyright notice and this
paragraph and the following two paragraphs appear in all copies.

IN NO EVENT SHALL THE UNIVERSITY OF CALIFORNIA BE LIABLE TO ANY PARTY FOR
DIRECT, INDIRECT, SPECIAL, INCIDENTAL, OR CONSEQUENTIAL DAMAGES, INCLUDING
LOST PROFITS, ARISING OUT OF THE USE OF THIS SOFTWARE AND ITS
DOCUMENTATION, EVEN IF THE UNIVERSITY OF CALIFORNIA HAS BEEN ADVISED OF THE
POSSIBILITY OF SUCH DAMAGE.

THE UNIVERSITY OF CALIFORNIA SPECIFICALLY DISCLAIMS ANY WARRANTIES,
INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY
AND FITNESS FOR A PARTICULAR PURPOSE.  THE SOFTWARE PROVIDED HEREUNDER IS
ON AN "AS IS" BASIS, AND THE UNIVERSITY OF CALIFORNIA HAS NO OBLIGATIONS TO
PROVIDE MAINTENANCE, SUPPORT, UPDATES, ENHANCEMENTS, OR MODIFICATIONS.
```
