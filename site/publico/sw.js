// Service worker do painel: só recebe o push (ops/operacao/push.mjs) e abre a página certa no clique.
// Não guarda nada em cache: o painel é sempre o do servidor.
self.addEventListener('push', evento => {
  let aviso = {};
  try { aviso = evento.data?.json() ?? {}; } catch { /* push sem corpo legível: aviso genérico */ }
  const titulo = typeof aviso.titulo === 'string' && aviso.titulo ? aviso.titulo : 'Brain';
  const opcoes = {
    body: typeof aviso.corpo === 'string' ? aviso.corpo : '',
    tag: typeof aviso.tag === 'string' ? aviso.tag : undefined,
    icon: '/icone-192.png',
    badge: '/icone-192.png',
    data: { url: typeof aviso.url === 'string' && aviso.url.startsWith('/') ? aviso.url : '/conversa' },
  };
  // O botão só aparece onde o sistema aceita (Android e desktop); no iPhone o toque na notificação faz o mesmo.
  if (aviso.verMais === true) opcoes.actions = [{ action: 'ver', title: 'Ver mais' }];
  evento.waitUntil(self.registration.showNotification(titulo, opcoes));
});

self.addEventListener('notificationclick', evento => {
  evento.notification.close();
  const url = evento.notification.data?.url ?? '/conversa';
  evento.waitUntil((async () => {
    const abertas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const mesma = abertas.find(c => new URL(c.url).pathname === new URL(url, self.location.origin).pathname);
    if (mesma) { await mesma.focus(); return mesma.navigate(url); }
    return self.clients.openWindow(url);
  })());
});
