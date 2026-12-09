const { test } = require('node:test');
const assert = require('node:assert/strict');

const {
  assertSafeTestDatabaseName,
  requireTestDatabaseUrl,
} = require('./db-test-config.cjs');

test('refuse les tests DB sans TEST_DATABASE_URL', () => {
  assert.throws(
    () => requireTestDatabaseUrl({}),
    /TEST_DATABASE_URL est obligatoire/,
  );
});

test('refuse la base de développement comme base de test', () => {
  assert.throws(
    () =>
      requireTestDatabaseUrl({
        TEST_DATABASE_URL:
          'postgres://marketsense:marketsense_dev@localhost:5433/marketsense',
      }),
    /n'est pas une base de test isolée/,
  );
  assert.throws(
    () => assertSafeTestDatabaseName('postgres'),
    /n'est pas une base de test isolée/,
  );
});

test('refuse les protocoles non PostgreSQL', () => {
  assert.throws(
    () =>
      requireTestDatabaseUrl({
        TEST_DATABASE_URL: 'mysql://localhost/marketsense_test',
      }),
    /protocole PostgreSQL/,
  );
});

test('accepte uniquement une base de test isolée', () => {
  const url =
    'postgres://marketsense:marketsense_dev@localhost:5433/marketsense_test_phase424';
  assert.equal(requireTestDatabaseUrl({ TEST_DATABASE_URL: url }), url);
  assert.equal(assertSafeTestDatabaseName('phase424_test'), 'phase424_test');
  assert.equal(assertSafeTestDatabaseName('marketsense_test'), 'marketsense_test');
});
