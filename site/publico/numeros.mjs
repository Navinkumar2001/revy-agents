// Número, dinheiro, tamanho e lista no idioma da tela: "12,4 mil" e "US$ 0,25" em português, "12.4k" e "US$ 0.25" em inglês.
// Toda tela formata por aqui; vírgula ou 'pt-BR' escritos à mão ficam errados para quem lê em inglês.
import { locale, tx } from './idioma.mjs';

// Até `casas` decimais, com pelo menos `minimo` delas: 8,9 e 8; decimal(2, 1, 1) dá 2,0.
export const decimal = (v, casas = 1, minimo = 0) => Number(v).toLocaleString(locale, { minimumFractionDigits: minimo, maximumFractionDigits: casas });

// 940, "12 mil", "1,2 mi". `casas`: as do "mil"; o "mi" tem sempre uma. 999.500 já é "1 mi", nunca "1.000 mil".
export function abreviado(n, casas = 0) {
  if (n < 1000) return decimal(n, 0);
  return n < 999_500 ? tx`${decimal(n / 1000, casas)} mil` : tx`${decimal(n / 1e6)} mi`;
}

// `centavosFinos`: quantas casas para um valor abaixo de um centavo (o custo de uma resposta barata não vira US$ 0,00).
export const dinheiro = (v, centavosFinos = 2) => { const casas = v > 0 && v < 0.01 ? centavosFinos : 2; return `US$ ${decimal(v, casas, casas)}`; };

// O número que abre num campo de digitar: com a vírgula ou o ponto da pessoa e sem separar o milhar.
export const paraEditar = (v) => Number(v).toLocaleString(locale, { maximumFractionDigits: 2, useGrouping: false });

export const tamanho = (bytes) => (bytes < 1024 ? `${bytes} B` : bytes < 1048576 ? `${decimal(bytes / 1024, 0)} KB` : `${decimal(bytes / 1048576)} MB`);

const emLista = new Intl.ListFormat(locale);
export const listaEmTexto = (nomes) => emLista.format(nomes);
