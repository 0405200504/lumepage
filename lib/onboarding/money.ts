/**
 * Preço digitado do jeito que ela escreve no caderno: "45", "45,50", "1.200",
 * "R$ 80". Arquivo PURO.
 */

/** Texto → centavos. Vazio ou inválido → 0. */
export function parsePrice(raw: string): number {
  const clean = raw.replace(/[^\d.,]/g, '');
  if (!clean) return 0;
  // "1.200,50" e "1200,50": vírgula é o decimal. "45.5" sem vírgula: ponto decimal
  // só se tiver 1 ou 2 casas depois dele; "1.200" é milhar.
  let normalized: string;
  if (clean.includes(',')) {
    normalized = clean.replace(/\./g, '').replace(',', '.');
  } else {
    const m = clean.match(/^(\d+)\.(\d{1,2})$/);
    normalized = m ? `${m[1]}.${m[2]}` : clean.replace(/\./g, '');
  }
  const value = Number(normalized);
  return Number.isFinite(value) && value > 0 ? Math.round(value * 100) : 0;
}

/** Centavos → "45,00" (sem o R$, que fica fora do campo). */
export function priceInput(cents: number): string {
  if (!cents) return '';
  return (cents / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** Centavos → "R$ 45,00". */
export function brl(cents: number): string {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(cents / 100);
}
