// "até 5/10" digitado no Novo fato vira AAAA-MM-DD: o ano é o corrente, ou o próximo se o dia já passou.
export function dataDoTexto(texto, hoje = new Date()) {
  const m = texto.match(/\baté\s+(\d{1,2})\/(\d{1,2})/i);
  if (!m) return '';
  const dia = Number(m[1]), mes = Number(m[2]);
  const hojeZero = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate());
  let ano = hoje.getFullYear();
  const em = a => new Date(a, mes - 1, dia);
  const valida = d => d.getMonth() === mes - 1 && d.getDate() === dia;
  if (!valida(em(ano))) return '';
  if (em(ano) < hojeZero) ano++;
  if (!valida(em(ano))) return '';
  return `${ano}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
}
