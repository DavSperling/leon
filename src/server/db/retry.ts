// Le code Postgres d'une erreur ; drizzle l'emballe (« Failed query… ») et le range dans `cause`.
export const pgCode = (error: unknown): unknown => {
  if (typeof error !== 'object' || error === null) return null;
  if ('code' in error) return error.code;
  return 'cause' in error ? pgCode(error.cause) : null;
};

// Rejoue `run`, une transaction entière et idempotente, tant que son erreur porte un de ces codes (40P01 interblocage,
// 40001 sérialisation, 55P03 verrou trop attendu) et qu'il reste un essai ; sinon relance l'erreur d'origine. Rien
// d'autre que la transaction ne doit être dans `run` : un appel au modèle ne se refait jamais. Chaque reprise se note
// (`label`, le code, l'essai), jamais le détail de l'erreur, qui peut citer la requête et ses valeurs.
export async function enReprise<T>(
  label: string,
  codes: readonly string[],
  run: () => Promise<T>,
  essais = 3,
): Promise<T> {
  for (let essai = 1; ; essai++) {
    try {
      return await run();
    } catch (error) {
      const code = pgCode(error);
      if (essai >= essais || typeof code !== 'string' || !codes.includes(code)) throw error;
      console.info('[leon]', 'reprise', { label, code, essai });
    }
  }
}
