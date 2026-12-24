// Service worker do painel: recebe o push (ops/operacao/push.mjs), abre a página certa no clique e guarda o painel para
// abrir rápido de longe (sw-cache.js: o HTML abre do guardado e se atualiza por trás, o que tem `?v=` sai do guardado,
// e o /entrar e o /sair apagam tudo o que é da pessoa). O servidor põe o `?v=` do sw-cache.js aqui: mudar ele muda
// este arquivo, e o navegador instala o worker novo.
importScripts('/sw-cache.js');

// /api nunca passa por aqui (sw-cache.js deixa passar): vai direto à rede, sem acordar o worker. Passando por ele, o POST
// com keepalive de uma página que está saindo (apagar e sair antes do Desfazer) às vezes nem saía: com a máquina ocupada,
// o Chrome o descartava junto com a página. addRoutes é do Chrome 123+; nos outros, o fetch abaixo segue deixando passar.
self.addEventListener('install', evento => {
  if (evento.addRoutes && typeof URLPattern === 'function') evento.waitUntil(evento.addRoutes({ condition: { urlPattern: new URLPattern({ pathname: '/api/*' }) }, source: 'network' }).catch(() => {}));
  self.skipWaiting();
});
self.addEventListener('activate', evento => evento.waitUntil(self.painelCache.ativar(caches).then(() => self.clients.claim())));
// Quem sai não segue recebendo avisos neste navegador. Ao entrar de novo, a página se inscreve outra vez (push.js).
const semAvisos = async () => { try { await (await self.registration.pushManager.getSubscription())?.unsubscribe(); } catch { /* sem push aqui */ } };
self.addEventListener('fetch', evento => {
  if (evento.request.mode === 'navigate' && evento.request.method === 'POST' && new URL(evento.request.url).pathname === '/sair') evento.waitUntil(semAvisos());
  const resposta = self.painelCache.responder(evento.request, { caches, fetch, origem: self.location.origin, depois: p => evento.waitUntil(p) });
  if (resposta) evento.respondWith(resposta);
});

// A página avisa a versão do painel que o servidor disse agora (e as telas da barra, para buscar por trás).
self.addEventListener('message', evento => evento.waitUntil(self.painelCache.receber(evento.data, { caches, fetch, origem: self.location.origin })));

// O toque no aviso só abre tela do próprio painel: `//outro.site` também começa com barra.
function telaDoPainel(url) {
  try {
    const u = new URL(url, self.location.origin);
    if (typeof url === 'string' && url.startsWith('/') && u.origin === self.location.origin) return u.pathname + u.search + u.hash;
  } catch { /* endereço torto */ }
  return '/conversa';
}

self.addEventListener('push', evento => {
  let aviso = {};
  try { aviso = evento.data?.json() ?? {}; } catch { /* push sem corpo legível: aviso genérico */ }
  const titulo = typeof aviso.titulo === 'string' && aviso.titulo ? aviso.titulo : 'Revy Agents';
  const opcoes = {
    body: typeof aviso.corpo === 'string' ? aviso.corpo : '',
    tag: typeof aviso.tag === 'string' ? aviso.tag : undefined,
    // Aviso de agente (ops/operacao/aviso-de-agente.mjs): o rosto do agente; o resto, o ícone do painel.
    icon: typeof aviso.icone === 'string' && /^\/personagens\/[a-z]+-rosto\.png$/.test(aviso.icone) ? aviso.icone : '/icone-192.png',
    badge: '/icone-192.png',
    data: { url: telaDoPainel(aviso.url) },
  };
  // O botão só aparece onde o sistema aceita (Android e desktop); no iPhone o toque na notificação faz o mesmo.
  if (aviso.verMais === true) opcoes.actions = [{ action: 'ver', title: 'Ver mais' }];
  evento.waitUntil(self.registration.showNotification(titulo, opcoes));
});

self.addEventListener('notificationclick', evento => {
  evento.notification.close();
  const url = telaDoPainel(evento.notification.data?.url);
  evento.waitUntil((async () => {
    const abertas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const mesma = abertas.find(c => new URL(c.url).pathname === new URL(url, self.location.origin).pathname);
    if (mesma) { await mesma.focus(); return mesma.navigate(url); }
    return self.clients.openWindow(url);
  })());
});
