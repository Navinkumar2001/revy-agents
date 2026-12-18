# Revy no computador (modo A)

App de desktop que abre o painel que roda no servidor. As telas vêm do servidor: deploy do painel não pede app novo.
O app só cuida da janela, do ícone perto do relógio, do atalho `Ctrl+Alt+R` e de abrir quando o computador liga.

## Montar

```sh
cd desktop
npm install
npm test            # regras de endereço e navegação
npm start           # roda sem instalar
npm run windows     # dist/Revy-<versão>-instalador.exe
npm run mac         # dist/*.dmg e *.zip (rodar num Mac)
```

## Assinatura

- Windows: sem assinatura. Na primeira vez o Windows mostra "O Windows protegeu o computador": "Mais informações", "Executar assim mesmo".
- Mac: assinatura ad-hoc (`identity: "-"`), só para teste. Montado no próprio Mac abre direto. Baixado, bloqueia na primeira vez:
  Ajustes do Sistema, Privacidade e Segurança, "Abrir Mesmo Assim", ou `xattr -dr com.apple.quarantine /Applications/Revy.app`.

## Como funciona

- Primeira abertura: pede o endereço do painel (`https://`, ou `http://` só para `localhost`). Fica em `config.json` na pasta de dados do app.
- Navegação: o painel e o login (Cloudflare Access, Google, Microsoft, GitHub) ficam na janela; link de fora abre no navegador.
- Fechar a janela esconde; sair é pelo menu do ícone perto do relógio. "Trocar o servidor…" volta à primeira tela.
- Avisos: o Electron não recebe Web Push. A cada 20 s o app pergunta ao painel (`/api/push/avisos`) o que saiu e mostra no Windows/Mac,
  menos quando a janela está na frente (a página já mostra). Clicar abre a tela do aviso.
- Testar sem mexer na Revy instalada: `REVY_DADOS=<pasta> npm start`.
- Sem atualização automática por enquanto: o repositório é privado. Versão nova do app = instalar o `.exe` novo por cima.
