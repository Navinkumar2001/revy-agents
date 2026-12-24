// Dentro do app de desktop o Google abre no navegador do computador: ele recusa login na janela de um aplicativo (desktop/google.mjs).
// `pedir({ app_porta, app_prova })` devolve o { ir } que o painel deu. A volta é um bilhete que só abre junto do segredo que o app
// guardou. false: a pessoa desistiu, ou começou outra vez.
export async function googleNoApp(pedir) {
  const { preparar, abrir } = window.revyApp.google, espera = await preparar();
  if (!espera) return false;
  const { ir } = await pedir({ app_porta: espera.porta, app_prova: espera.prova });
  const bilhete = await abrir(ir);
  if (!bilhete) return false;
  const form = document.createElement('form'), campo = document.createElement('input');
  Object.assign(form, { method: 'post', action: '/entrar/bilhete', hidden: true }); Object.assign(campo, { type: 'hidden', name: 'bilhete', value: bilhete });
  form.append(campo); document.body.append(form); form.submit();
  return true;
}
