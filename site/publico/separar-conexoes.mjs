// Sem import de navegador: o teste de Node carrega este arquivo direto.
// De /api/estado (só o dono): as ligações com lista de contas, e os apps ligados sem contas (MCP do "Conectar nova").
export function separarConexoes(todas) {
  const itens = todas.filter((f) => f.toolkit && Array.isArray(f.contas) && f.contas.length);
  const ligada = (f) => (f.estado === 'configurado' || f.estado === 'conectado') && f.remocao && f.remocao.tipo !== 'integracao';
  const soApps = todas.filter((f) => !itens.includes(f) && !(Array.isArray(f.contas) && f.contas.length) && (f.conta === true || ligada(f)));
  return { itens, soApps };
}
