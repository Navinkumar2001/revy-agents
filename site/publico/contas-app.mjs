// Contas de um app da Composio na ficha da fonte. Cada conta é uma linha: apelido, e-mail (se for diferente do
// apelido), uma etiqueta com a dona e dois ícones (renomear, remover). Conta sem dona pede a decisão ali mesmo.
// "Adicionar outra conta" abre o formulário: apelido, de quem é (da equipe ou só minha) e o login em outra aba.
// Só o dono chega aqui (o painel inteiro de conexões é dele). Criado uma vez por app: a leitura a cada 5 s redesenha a
// ficha, mas o que se digitou fica; a lista só é refeita quando nenhum formulário está aberto.
// O que deu certo vai no aviso (toast); a linha `msg` fica para erro e para o próximo passo (entrar na aba que abriu).
import { tx } from './idioma.mjs';
import { mostrarAviso } from '/toast.mjs';

const SVG = {
  lapis: '<path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4Z"/><path d="m13.5 6.5 4 4"/>',
  lixo: '<path d="M4 7h16"/><path d="M10 11v6M14 11v6"/><path d="M6 7l1 13h10l1-13"/><path d="M9 7V4h6v3"/>',
  mais: '<path d="M12 5v14M5 12h14"/>',
};
// Guardado como "empresa" ou o dono (ops/conexoes/composio-donas.mjs); na tela, "Da equipe" e "Só minha".
const DONAS = {
  empresa: { texto: tx('Da equipe'), classe: 'dona-empresa', dica: tx('Pode ser dada a pessoas da equipe, pelos agentes que você liberar a elas.') },
  minha: { texto: tx('Só minha'), classe: 'dona-minha', dica: tx('Nunca sai de você, nem por um agente.') },
  nenhuma: { texto: tx('Sem dona'), classe: 'dona-nenhuma', dica: tx('Ninguém usa até você decidir.') },
};
let serie = 0;
// Chave de quem é a conta: o e-mail, ou o id quando a Composio não devolve e-mail. A tela Conexões agrupa por ela.
export const chaveDaConta = c => String(c.conta ?? '').trim().toLowerCase() || `id:${c.id}`;

// Só para mostrar: a Composio guarda uma ligação por login, então o mesmo e-mail pode ter duas (uma com apelido, outra sem,
// de quando o login foi refeito). Mesmo app + mesmo e-mail + mesma dona vira uma linha, a que tem apelido de verdade.
// Nada é apagado nem regravado; as outras ligações só entram na contagem `repetidas`.
export function agruparContas(contas) {
  const grupos = new Map();
  for (const c of contas ?? []) {
    const email = String(c.conta ?? '').trim().toLowerCase();
    const chave = email ? `${email}|${c.dona ?? ''}|${c.meu ? 1 : 0}` : `id|${c.id}`;
    const g = grupos.get(chave);
    if (!g) { grupos.set(chave, { ...c, repetidas: 0 }); continue; }
    const semApelido = x => !x.apelido || String(x.apelido).toLowerCase() === email;
    if (semApelido(g) && !semApelido(c)) grupos.set(chave, { ...c, repetidas: g.repetidas + 1 });
    else g.repetidas++;
  }
  return [...grupos.values()];
}

export function criarContasDoApp({ elemento, api, aoMudar }) {
  const guardados = new Map();
  const icone = (nome) => {
    const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); s.innerHTML = SVG[nome];
    return s;
  };

  // `opcoes.quem` (chaveDaConta) mostra só as ligações daquela conta, uma por app, sem título nem "adicionar outra":
  // é o painel que abre ao clicar numa conta em Conexões. `opcoes.chip(item)` desenha a marca do app na linha.
  return function contasDoApp(item, opcoes = {}) {
    const porConta = opcoes.quem !== undefined;
    const chave = porConta ? `${item.toolkit}|${opcoes.quem}` : item.toolkit;
    if (guardados.has(chave)) { guardados.get(chave).mostrar(item); return guardados.get(chave).caixa; }
    const caixa = elemento('section', undefined, porConta ? 'contas-app por-conta' : 'contas-app'), titulo = elemento('h4', tx('Contas')), contagem = elemento('span', undefined, 'contas-n');
    const lista = elemento('ul', undefined, 'contas-lista'), msg = elemento('small', undefined, 'ferr-msg contas-msg'), rodape = elemento('div', undefined, 'contas-rodape');
    titulo.append(contagem);
    msg.setAttribute('role', 'status');
    let aberto = 0, atual = item;
    const botao = (texto, classe, fn) => { const b = elemento('button', texto, classe || 'acao'); b.type = 'button'; b.addEventListener('click', fn); return b; };
    const botaoIcone = (nome, rotulo, classe, fn) => { const b = botao(undefined, `conta-icone ${classe}`, fn); b.setAttribute('aria-label', rotulo); b.title = rotulo; b.append(icone(nome)); return b; };
    const executar = async (rota, corpo, ok) => { msg.textContent = ''; try { const r = await api(rota, corpo); if (ok) mostrarAviso(ok); await aoMudar(); return r; } catch (e) { msg.textContent = e.message || tx('Não foi possível concluir.'); throw e; } };

    // Um formulário por vez dentro da linha (ou no rodapé); enquanto está aberto, a lista não é redesenhada.
    const formulario = (alvo, classe, conteudo) => {
      if (aberto) return null;
      aberto++; alvo.classList.add('editando');
      const f = elemento('div', undefined, `conta-form ${classe}`);
      const fechar = () => { aberto--; alvo.classList.remove('editando'); f.remove(); mostrar(atual); };
      f.append(...conteudo(fechar)); alvo.append(f);
      f.querySelector('input:not([type=radio]),button')?.focus();
      return f;
    };
    const linhaDeBotoes = (...bs) => { const d = elemento('div', undefined, 'conta-bts'); d.append(...bs); return d; };

    function linhaDe(c) {
      const dona = c.dona === null ? DONAS.nenhuma : c.meu ? DONAS.minha : DONAS.empresa;
      const li = elemento('li', undefined, `conta${c.dona === null ? ' sem-dona' : ''}`);
      const topo = elemento('div', undefined, 'conta-topo'), nomes = elemento('div', undefined, 'conta-nomes');
      const cabeca = elemento('div', undefined, 'conta-cabeca');
      const nome = elemento('strong', porConta ? (opcoes.nomeApp ?? atual.toolkit) : c.apelido);
      cabeca.append(nome, elemento('span', dona.texto, `conta-dona ${dona.classe}`));
      nomes.append(cabeca);
      const semApelido = !c.apelido || (c.conta && c.conta.toLowerCase() === String(c.apelido).toLowerCase());
      if (c.conta && !semApelido && !porConta) { const e = elemento('small', c.conta, 'conta-email'); nomes.append(e); }
      if (c.repetidas) nomes.append(elemento('small', tx`${c.repetidas + 1} ligações com este e-mail, mostradas juntas`, 'conta-repetida'));
      const icones = elemento('div', undefined, 'conta-icones');
      icones.append(
        botaoIcone('lapis', tx`Renomear ${c.apelido}`, '', () => formulario(li, 'renomear', fechar => {
          // o lápis fica na linha do app, mas o apelido é da conta inteira: o rótulo diz isso
          const id = `conta-${++serie}`, rotulo = elemento('label', tx('Apelido da conta')); rotulo.htmlFor = `${id}-apelido`;
          const entrada = elemento('input'); entrada.id = `${id}-apelido`; entrada.value = c.apelido; entrada.maxLength = 40;
          const salvar = async () => { try { await executar('/api/composio/renomear', { id: c.id, apelido: entrada.value }, tx('Apelido salvo.')); fechar(); } catch {} };
          entrada.addEventListener('keydown', e => { if (e.key === 'Enter') salvar(); if (e.key === 'Escape') fechar(); });
          return [rotulo, entrada, linhaDeBotoes(botao(tx('Salvar'), 'acao pri', salvar), botao(tx('Cancelar'), 'acao fantasma', fechar))];
        })),
        botaoIcone('lixo', tx`Remover ${c.apelido}`, 'perigo', () => formulario(li, 'remover', fechar => [
          elemento('p', tx`Desconectar ${c.apelido}? O agente para de usar esta conta e a Composio apaga a ligação.`, 'conta-aviso'),
          linhaDeBotoes(
            botao(tx('Desconectar'), 'acao perigo cheio', async () => { try { await executar('/api/fontes/remover', { id: atual.toolkit, tipo: 'composio', conta: c.id }, tx('Conta desconectada.')); fechar(); } catch {} }),
            botao(tx('Cancelar'), 'acao fantasma', fechar)),
        ])),
      );
      topo.append(...(porConta && opcoes.chip ? [opcoes.chip(atual)] : []), nomes, icones);
      li.append(topo);
      if (c.dona === null) {
        const decidir = elemento('div', undefined, 'conta-decidir');
        const equipe = botao(DONAS.empresa.texto, 'acao', () => executar('/api/composio/dona', { id: c.id, pessoal: false }, tx('Agora é da equipe.')).catch(() => {}));
        const minha = botao(DONAS.minha.texto, 'acao', () => executar('/api/composio/dona', { id: c.id, pessoal: true }, tx('Agora é só sua.')).catch(() => {}));
        equipe.title = DONAS.empresa.dica; minha.title = DONAS.minha.dica;
        decidir.append(elemento('p', tx('De quem é esta conta? Até você decidir, o agente não mexe nela.')), linhaDeBotoes(equipe, minha));
        li.append(decidir);
      } else if (c.meu) {
        const passar = botao(tx('Passar para a equipe'), 'acao conta-passar', () => executar('/api/composio/dona', { id: c.id, pessoal: false }, tx('Agora é da equipe.')).catch(() => {}));
        passar.title = DONAS.empresa.dica;
        li.append(passar);
      }
      return li;
    }

    function adicionarOutra() {
      formulario(rodape, 'nova', fechar => {
        const id = `conta-${++serie}`;
        const rotulo = elemento('label', tx('Apelido')); rotulo.htmlFor = `${id}-apelido`;
        const apelido = elemento('input'); apelido.id = `${id}-apelido`; apelido.maxLength = 40; apelido.placeholder = tx('Ex.: Agenda do financeiro');
        const rotuloQuem = elemento('span', tx('De quem é'), 'conta-rotulo'); rotuloQuem.id = `${id}-quem`;
        const quem = elemento('div', undefined, 'conta-quem'), dica = elemento('small', DONAS.empresa.dica, 'conta-dica');
        quem.setAttribute('role', 'radiogroup'); quem.setAttribute('aria-labelledby', rotuloQuem.id);
        for (const [valor, texto] of [['empresa', DONAS.empresa.texto], ['pessoal', DONAS.minha.texto]]) {
          const op = elemento('label', undefined, 'conta-opcao'), r = elemento('input');
          r.type = 'radio'; r.name = `${id}-quem`; r.value = valor; r.checked = valor === 'empresa';
          r.addEventListener('change', () => { dica.textContent = valor === 'empresa' ? DONAS.empresa.dica : DONAS.minha.dica; });
          op.append(r, elemento('span', texto)); quem.append(op);
        }
        const abrir = async () => {
          const pessoal = quem.querySelector('input:checked')?.value === 'pessoal';
          try {
            const r = await executar('/api/composio/adicionar', { toolkit: atual.toolkit, apelido: apelido.value, pessoal });
            msg.textContent = tx('Entre na conta na aba que abriu. Quando voltar, ela aparece aqui.');
            window.open(r.url, '_blank', 'noopener');
            window.addEventListener('focus', () => { api('/api/composio/atualizar', { toolkit: atual.toolkit }).then(aoMudar).catch(() => {}); }, { once: true });
            fechar();
          } catch {}
        };
        apelido.addEventListener('keydown', e => { if (e.key === 'Enter') abrir(); if (e.key === 'Escape') fechar(); });
        return [rotulo, apelido, rotuloQuem, quem, dica, linhaDeBotoes(botao(tx('Abrir o login'), 'acao pri', abrir), botao(tx('Cancelar'), 'acao fantasma', fechar))];
      });
    }

    const nova = botao(undefined, 'conta-nova', adicionarOutra);
    nova.append(icone('mais'), elemento('span', tx('Adicionar outra conta')));

    function mostrar(novo) {
      atual = novo;
      const cs = agruparContas(novo.contas).filter(c => !porConta || chaveDaConta(c) === opcoes.quem);
      contagem.textContent = cs.length > 1 ? String(cs.length) : '';
      if (aberto) return;
      lista.replaceChildren(...cs.map(linhaDe));
    }

    rodape.append(nova);
    if (porConta) caixa.append(lista, msg); else caixa.append(titulo, lista, rodape, msg);
    guardados.set(chave, { caixa, mostrar });
    mostrar(item);
    return caixa;
  };
}
