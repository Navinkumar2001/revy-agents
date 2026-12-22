// Nomes de tela das contas e dos apps. Só exibição: ids e dados guardados não mudam.
import { tx } from './idioma.mjs';
const APPS = {
  googledocs: tx('Google Docs'), googlecalendar: tx('Google Calendar'), googlesheets: tx('Google Sheets'), googledrive: tx('Google Drive'),
  googleslides: tx('Google Slides'), gmail: tx('Gmail'), linkedin: 'LinkedIn', github: 'GitHub', notion: tx('Notion'), slack: tx('Slack'), outlook: tx('Outlook'), metaads: tx('Meta Ads'),
};
// Contas que não vêm da Composio: o id é o nome interno e o rótulo precisa se distinguir do app de mesmo nome.
const ESPECIAIS = { navegador: tx('Navegador'), timesheet: tx('Timesheet'), whatsapp: 'WhatsApp' };

// O catálogo da tela Conexões ensina o nome de tela dos apps que não estão acima (ligados pelo catálogo).
export const ensinarNomes = (apps) => { for (const a of apps ?? []) if (a?.id && a.nome && !Object.hasOwn(APPS, a.id)) APPS[a.id] = a.nome; };
export const nomeDoApp = (toolkit) => {
  const t = String(toolkit ?? '');
  return APPS[t] ?? t.charAt(0).toUpperCase() + t.slice(1).replaceAll('_', ' ');
};
export const nomeDaConta = (c) => {
  const base = Object.hasOwn(ESPECIAIS, c.id) && c.toolkit === c.id ? ESPECIAIS[c.id] : nomeDoApp(c.toolkit);
  // O WhatsApp pessoal lê como frase: "WhatsApp, final 1234".
  return c.apelido ? `${base}${c.id === 'whatsapp' && c.toolkit === 'whatsapp' ? ',' : ' ·'} ${c.apelido}` : base;
};
