const TEST_DATABASE_PATTERN = /(^|[_-])test([_-]|$)/i;
const FORBIDDEN_DATABASES = new Set([
  'marketsense',
  'postgres',
  'template0',
  'template1',
]);

function assertSafeTestDatabaseName(databaseName) {
  const name = String(databaseName ?? '').trim();
  if (!name) {
    throw new Error('Le nom de la base de test est vide.');
  }
  if (FORBIDDEN_DATABASES.has(name.toLowerCase()) || !TEST_DATABASE_PATTERN.test(name)) {
    throw new Error(
      `La base "${name}" n'est pas une base de test isolée. Utilisez un nom contenant "test", par exemple marketsense_test.`,
    );
  }
  return name;
}

function requireTestDatabaseUrl(env = process.env) {
  const raw = String(env.TEST_DATABASE_URL ?? '').trim();
  if (!raw) {
    throw new Error(
      'TEST_DATABASE_URL est obligatoire pour les tests de base de données. Aucun repli vers DATABASE_URL n’est autorisé.',
    );
  }

  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new Error('TEST_DATABASE_URL doit être une URL PostgreSQL valide.');
  }
  if (url.protocol !== 'postgres:' && url.protocol !== 'postgresql:') {
    throw new Error('TEST_DATABASE_URL doit utiliser le protocole PostgreSQL.');
  }

  const databaseName = decodeURIComponent(url.pathname.replace(/^\/+/, ''));
  assertSafeTestDatabaseName(databaseName);
  return raw;
}

module.exports = {
  assertSafeTestDatabaseName,
  requireTestDatabaseUrl,
};
