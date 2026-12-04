// Tela do dono para conectar o WhatsApp do agente. O servidor manda o estado e o texto prontos;
// aqui só se escolhe o que mostrar. O QR chega como imagem do próprio painel, nunca como texto.
const $ = id => document.getElementById(id);
let csrf, ocupado = false, confirmando, versaoNaTela = 0, rodada = 0;

// Quais botões cada estado oferece. O rótulo do botão principal muda com o estado.
const ACOES = {
  conectado: ['verificar', 'desconectar'],
  reconectando: ['verificar', 'desconectar'],
  desconectado: ['conectar'],
  expirou: ['conectar'],
  conectou: ['verificar'],
  'fora-do-ar': ['verificar'],
  indisponivel: ['verificar'],
  erro: ['verificar'],
  qr: [],
};

function mostrar({ estado, titulo, texto }) {
  $('zap-estado').dataset.estado = estado;
  $('zap-titulo').textContent = titulo;
  $('zap-texto').textContent = texto;
  $('zap-qr').hidden = estado !== 'qr';
  if (estado !== 'qr') { $('zap-moldura').replaceChildren(); versaoNaTela = 0; }
  const acoes = ACOES[estado] ?? [];
  for (const nome of ['conectar', 'verificar', 'desconectar']) $(`zap-${nome}`).hidden = !acoes.includes(nome);
  $('zap-conectar').textContent = estado === 'expirou' ? 'Gerar outro código' : 'Conectar';
  desarmar();
}
// A imagem só existe na página enquanto há código para ler; o endereço é do próprio painel.
function imagemDoQr(versao) {
  const img = document.createElement('img');
  img.alt = 'Código para ler com a câmera do WhatsApp no celular do agente';
  img.width = 264; img.height = 264;
  img.src = `/api/canal-whatsapp/qr?v=${encodeURIComponent(versao)}`;
  return img;
}
function andamento(titulo, texto) {
  mostrar({ estado: 'verificando', titulo, texto });
}
function avisar(texto) { $('zap-erro').textContent = texto ?? ''; $('zap-erro').hidden = !texto; }
function desarmar() {
  clearTimeout(confirmando); confirmando = null;
  $('zap-desconectar').textContent = 'Desconectar';
  $('zap-confirma').hidden = true; $('zap-manter').hidden = true;
}

async function pedir(caminho, escrever) {
  let resposta, dados;
  try {
    resposta = await fetch(caminho, escrever
      ? { method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json', 'X-Painel-CSRF': csrf }, body: '{}' }
      : { cache: 'no-store' });
    dados = await resposta.json();
  } catch { throw new Error('O painel não respondeu. Atualize a página e tente de novo.'); }
  if (resposta.status === 401) { location.href = '/entrar'; throw new Error('Entre de novo no painel.'); }
  if (!resposta.ok || typeof dados?.estado !== 'string') throw new Error(typeof dados?.erro === 'string' ? dados.erro : 'Não foi possível concluir. Tente de novo em um minuto.');
  return dados;
}

// Uma ação por vez; `rodada` descarta resposta de ação antiga (por exemplo, a espera de um QR já trocado).
async function agir(titulo, texto, acao) {
  if (ocupado) return;
  ocupado = true; const minha = ++rodada; avisar(); andamento(titulo, texto);
  try {
    let dados = await acao();
    while (dados.estado === 'qr' && minha === rodada) {
      mostrar(dados);
      if (dados.versao !== versaoNaTela) { versaoNaTela = dados.versao; $('zap-moldura').replaceChildren(imagemDoQr(dados.versao)); }
      dados = await pedir('/api/canal-whatsapp/esperar', true);
    }
    if (minha === rodada) mostrar(dados);
  } catch (e) {
    if (minha === rodada) { mostrar({ estado: 'erro', titulo: 'Não deu certo', texto: 'Verifique de novo em um minuto.' }); avisar(e.message); }
  } finally { if (minha === rodada) ocupado = false; }
}

const verificar = () => agir('Verificando o WhatsApp…', 'Um instante.', async () => {
  const dados = await pedir('/api/canal-whatsapp');
  csrf = dados.csrf;
  return dados;
});
const conectar = () => agir('Gerando o código…', 'Leva alguns segundos. Deixe o celular do agente por perto.', () => pedir('/api/canal-whatsapp/conectar', true));

function desconectar() {
  if (ocupado) return;
  if (!confirmando) {
    // Primeiro clique arma; o segundo, dentro de 10 segundos, desconecta.
    $('zap-desconectar').textContent = 'Sim, desconectar';
    $('zap-confirma').hidden = false; $('zap-manter').hidden = false;
    confirmando = setTimeout(desarmar, 10000);
    return;
  }
  agir('Desconectando…', 'Um instante.', () => pedir('/api/canal-whatsapp/desconectar', true));
}

$('zap-conectar').addEventListener('click', conectar);
$('zap-verificar').addEventListener('click', verificar);
$('zap-desconectar').addEventListener('click', desconectar);
$('zap-manter').addEventListener('click', desarmar);
verificar();
