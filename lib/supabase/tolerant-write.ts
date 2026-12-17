/**
 * Gravação que tolera coluna de migração ainda não rodada.
 *
 * Várias colunas do Lume chegam por migração manual. Entre o código subir e a
 * migração rodar, o banco ainda não as tem, e uma gravação que as mande volta
 * com "coluna não existe". Aqui a gravação se repete sem a coluna que faltou,
 * para o que já funcionava continuar funcionando.
 *
 * Só as colunas declaradas como opcionais são retiradas; qualquer outro erro
 * (inclusive coluna obrigatória que não existe) sobe como veio.
 *
 * Arquivo sem dependência do Supabase de propósito: scripts/test-precos-local.mts
 * roda esta função com um banco de mentira.
 */

export interface WriteError { code?: string; message?: string }

/** "Coluna não existe": 42703 do Postgres, PGRST204 do PostgREST, ou o texto de um dos dois. */
export function isMissingColumnError(error: WriteError | null | undefined): boolean {
  if (!error) return false;
  return error.code === '42703'
    || error.code === 'PGRST204'
    || /column .* does not exist|could not find the '.*' column/i.test(error.message || '');
}

export async function writeTolerant<T>(
  row: Record<string, unknown>,
  optionalColumns: readonly string[],
  run: (row: Record<string, unknown>) => PromiseLike<{ data: T | null; error: WriteError | null }>,
): Promise<T> {
  let current = row;
  for (let attempt = 0; ; attempt++) {
    const { data, error } = await run(current);
    if (!error) return data as T;
    const present = optionalColumns.filter(c => c in current);
    if (attempt >= optionalColumns.length || present.length === 0 || !isMissingColumnError(error)) throw error;
    // O banco costuma dizer qual coluna faltou; se não disser, saem todas as opcionais.
    const named = present.filter(c => (error.message || '').includes(c));
    const drop = new Set(named.length ? named : present);
    current = Object.fromEntries(Object.entries(current).filter(([key]) => !drop.has(key)));
  }
}
