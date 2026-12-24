# Onde instalar o Revy Agents

*[In English](en/instalar.md)*

| Onde | Preço | O que você faz | Precisa de |
| --- | --- | --- | --- |
| [No seu computador](#no-seu-computador) | US$ 0 | baixa o app, ou um comando do Docker | 4 GB de memória livres; ele só trabalha com o computador ligado |
| [Num servidor, com uma linha](#num-servidor-com-uma-linha) | Hostinger KVM 2, 8 GB: US$ 8,99 por mês pagando 24 meses adiantados; renova a US$ 14,99 | cola uma linha no terminal do servidor | Ubuntu 24.04, 4 GB de memória, 15 GB de disco livres |
| [Num servidor, colando um texto](#num-servidor-colando-um-texto) | DigitalOcean, 4 GB: US$ 24 por mês | cola um texto ao criar o servidor | o mesmo |

Preços vistos em 24 de dezembro de 2026, nas páginas da [Hostinger](https://www.hostinger.com/pricing/vps-hosting) e da
[DigitalOcean](https://www.digitalocean.com/pricing/droplets). Os dois são exemplos: serve qualquer servidor novo com Ubuntu
24.04. Com o Desenvolvedor rodando testes, prefira 8 GB. O modelo que os agentes usam é pago à parte, nos três caminhos.

## No seu computador

Quem usa o computador já está dentro. Na primeira vez o painel oferece criar uma conta, com o Google ou com email e senha; **Agora não**
segue sem conta.

- **Pelo app**, no Windows e no Mac: baixe em https://github.com/gacherubini/revy-releases/releases/latest. No Mac o app só abre um
  Revy Agents que está num servidor; para rodar no próprio Mac, use o Docker.
- **Pelo Docker**: `docker compose up -d` e o endereço que aparece no registro. O guia é o [docker.md](docker.md).

## Num servidor, com uma linha

Use um servidor novo, só para isto. Na criação, escolha **Ubuntu 24.04**. Depois abra o terminal dele (o provedor tem um no
navegador) e cole:

```sh
curl -fsSL https://raw.githubusercontent.com/gacherubini/revy-agents/main/ops/instalar-vps.sh | sudo bash -s -- --idioma pt
```

Uns 10 minutos depois, ele mostra o endereço para criar a sua conta.

## Num servidor, colando um texto

Sem abrir terminal para instalar. Na DigitalOcean, em **Create Droplet**, escolha Ubuntu 24.04 e 4 GB. Em **Additional Options**, ligue
**Startup scripts** e cole:

```sh
#!/bin/bash
curl -fsSL https://raw.githubusercontent.com/gacherubini/revy-agents/main/ops/instalar-vps.sh | bash -s -- --idioma pt
```

Uns 10 minutos depois de o servidor ligar, clique em **Console** na página dele: o endereço para criar a conta aparece na
primeira tela. Em outro provedor, o campo costuma se chamar *user data* ou *cloud-init*.

## A sua conta

O endereço já leva o código de instalação. Clique em **Continuar com Google**, ou escolha usuário e senha, e pronto: o código morre, e ninguém mais cria conta por ali. Ele
vale 24 horas. Se passou, rode a mesma linha de novo no terminal do servidor: ela não troca nada do que já existe e mostra outro
código.

Quem criou a conta com senha pode ligar o Google depois, em **Meu perfil** ([como](docker.md#entrar-com-google-opcional)).

## Um endereço seu

Sem domínio, o endereço é o IP do servidor com `.sslip.io` no fim, um serviço gratuito de outra pessoa. Para uso de todo dia,
prefira um seu: crie um registro `A` para o IP do servidor, sem `AAAA`, e acrescente `--dominio painel.exemplo.com` no fim da linha. Pode ser
depois; rodar de novo só troca o endereço. Para o botão **Abrir o app** do Desenvolvedor funcionar nele, crie também o registro `A` de
`app.painel.exemplo.com` ([docker.md](docker.md#abrir-os-apps-que-o-desenvolvedor-faz)); com `.sslip.io` não precisa.

## O que o instalador faz

O arquivo é o [`ops/instalar-vps.sh`](../ops/instalar-vps.sh). Ele instala o Docker do repositório oficial, abre no firewall só as portas
80, 443 e a do SSH (22), liga as atualizações de segurança do Ubuntu e sobe o Revy Agents em `/opt/revy`, com HTTPS. Não pede
senha nem chave.

Num servidor, quem entra na sua conta tem um terminal e as contas que você conectou: use uma senha longa que só exista ali.

## Depois

```sh
cd /opt/revy
sudo ops/docker/atualizar.sh                             # atualiza, com backup antes
sudo docker compose exec revy revy chave                 # a chave que abre os backups: guarde fora do servidor
sudo docker compose exec revy revy senha                 # esqueceu a senha
```

O backup de todo dia fica no próprio servidor. Copie-o para outro lugar: [docker.md](docker.md#backup).
