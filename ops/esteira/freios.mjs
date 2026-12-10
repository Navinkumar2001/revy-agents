// Decide, depois de cada volta do Dev, se o card segue, vai para PR ou trava. Ordem dos freios: mesma falha, sem progresso, voltas.
export function avaliarVolta(card, { ok, mudou, assinatura }, freios) {
  const volta = card.volta ?? 0;
  const semProgresso = card.semProgresso ?? 0;
  const falhas = { ...(card.falhas ?? {}) };
  if (ok) return { estado: "pr", campos: { volta, semProgresso, falhas } };
  const campos = {
    volta: volta + 1,
    semProgresso: mudou ? 0 : semProgresso + 1,
    falhas: { ...falhas, [assinatura]: (falhas[assinatura] ?? 0) + 1 },
  };
  let motivo = null;
  if (campos.falhas[assinatura] >= freios.mesmaFalha) motivo = `a mesma falha ${freios.mesmaFalha} vezes`;
  else if (campos.semProgresso >= freios.semProgresso) motivo = `${freios.semProgresso} voltas sem mudar nada`;
  else if (campos.volta >= freios.voltas) motivo = `${freios.voltas} voltas sem passar na checagem`;
  return motivo ? { estado: "travou", motivo, campos } : { estado: "dev", campos };
}
