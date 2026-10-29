// Regras de seleção usadas pela interface e verificadas sem navegador.
export function atividadePara(estado, selecao, pessoa = null) {
  const atividade = pessoa ? estado.atividade.filter(evento => evento.pessoa === pessoa) : estado.atividade;
  if (!selecao || selecao.tipo === 'pessoa') return atividade;
  if (selecao.tipo === 'cron') return atividade.filter(evento => evento.cronId === selecao.id);
  if (selecao.tipo === 'fonte') return atividade.filter(evento => evento.fonte === selecao.id);
  // Não existe vínculo entre uma execução e uma skill no registro local.
  return [];
}

// Com um perfil escolhido, o grupo mostra só as ocorrências dessa pessoa.
export function errosPara(estado, pessoa = null) {
  const grupos = estado.errosRepetidos ?? [];
  if (!pessoa) return grupos;
  return grupos.filter(grupo => Object.hasOwn(grupo.porPessoa, pessoa)).map(grupo => ({
    ...grupo, total: grupo.porPessoa[pessoa], pessoas: [pessoa],
  }));
}
