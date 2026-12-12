import { chmodSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createElectionStore } from './store.mjs';

export function openElectionStore({ databasePath, ...options }) {
  if (typeof databasePath !== 'string' || !databasePath) throw new TypeError('Set a database path.');
  if (databasePath !== ':memory:') mkdirSync(dirname(databasePath), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(databasePath);

  function transaction(operation) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = operation();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  try {
    if (databasePath !== ':memory:') chmodSync(databasePath, 0o600);
    db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL;');
    const store = createElectionStore({ ...options, db, transaction });
    return { ...store, close: () => db.close() };
  } catch (error) {
    db.close();
    throw error;
  }
}
