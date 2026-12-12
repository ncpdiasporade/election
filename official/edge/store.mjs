import { createElectionStore } from '../server/store.mjs';

export function openEdgeElectionStore(storage, options) {
  const { sql } = storage;
  const transaction = operation => storage.transactionSync(operation);
  const db = {
    exec: source => transaction(() => sql.exec(source).toArray()),
    prepare(source) {
      return {
        get: (...values) => sql.exec(source, ...values).toArray()[0],
        all: (...values) => sql.exec(source, ...values).toArray(),
        iterate: (...values) => sql.exec(source, ...values),
        run(...values) {
          sql.exec(source, ...values).toArray();
          // rowsWritten measures billing work, including secondary-index entries.
          return sql.exec('SELECT changes() AS changes').one();
        },
      };
    },
  };
  return createElectionStore({ ...options, db, transaction });
}
