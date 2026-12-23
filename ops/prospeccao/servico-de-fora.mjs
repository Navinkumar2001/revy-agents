// Um serviço de fora do motor que o servico.mjs também instala. Nesta versão, nenhum.
export const UNIT_DE_FORA = null;
export const temUnitDeFora = () => false;
export const unitDeFora = () => { throw new Error("nenhum serviço de fora nesta versão"); };
