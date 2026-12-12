export const schema = `
  CREATE TABLE IF NOT EXISTS elections (
    id TEXT PRIMARY KEY NOT NULL,
    title TEXT NOT NULL,
    duration_minutes INTEGER NOT NULL CHECK(duration_minutes BETWEEN 10 AND 1440),
    status TEXT NOT NULL CHECK(status IN ('draft', 'open', 'closed', 'certified')),
    locked_at INTEGER,
    opened_at INTEGER,
    closes_at INTEGER,
    closed_at INTEGER,
    certified_at INTEGER,
    results_digest TEXT
  ) STRICT;

  CREATE UNIQUE INDEX IF NOT EXISTS one_current_election ON elections((1))
    WHERE status != 'certified';

  CREATE TABLE IF NOT EXISTS positions (
    id TEXT PRIMARY KEY NOT NULL,
    election_id TEXT NOT NULL REFERENCES elections(id),
    name TEXT NOT NULL,
    ordinal INTEGER NOT NULL,
    UNIQUE(election_id, ordinal)
  ) STRICT;

  CREATE TABLE IF NOT EXISTS candidates (
    id TEXT PRIMARY KEY NOT NULL,
    position_id TEXT NOT NULL REFERENCES positions(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    mobile TEXT NOT NULL,
    ordinal INTEGER NOT NULL,
    UNIQUE(position_id, ordinal)
  ) STRICT;

  CREATE TABLE IF NOT EXISTS voters (
    id TEXT PRIMARY KEY NOT NULL,
    election_id TEXT NOT NULL REFERENCES elections(id),
    first_name TEXT NOT NULL,
    last_name TEXT NOT NULL,
    mobile TEXT NOT NULL,
    email TEXT NOT NULL,
    sent INTEGER NOT NULL DEFAULT 0 CHECK(sent IN (0, 1)),
    redeemed INTEGER NOT NULL DEFAULT 0 CHECK(redeemed IN (0, 1)),
    voted INTEGER NOT NULL DEFAULT 0 CHECK(voted IN (0, 1) AND voted <= redeemed),
    version INTEGER NOT NULL DEFAULT 1,
    UNIQUE(election_id, email)
  ) STRICT;

  CREATE TABLE IF NOT EXISTS observers (
    id TEXT PRIMARY KEY NOT NULL,
    election_id TEXT NOT NULL REFERENCES elections(id),
    email TEXT NOT NULL,
    sent INTEGER NOT NULL DEFAULT 0 CHECK(sent IN (0, 1)),
    version INTEGER NOT NULL DEFAULT 1,
    UNIQUE(election_id, email)
  ) STRICT;

  CREATE TABLE IF NOT EXISTS sessions (
    digest TEXT PRIMARY KEY NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('admin', 'observer', 'voter', 'receipt')),
    election_id TEXT REFERENCES elections(id),
    subject_id TEXT,
    expires_at INTEGER NOT NULL,
    CHECK((role IN ('admin', 'receipt')) = (subject_id IS NULL))
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS sessions_by_expiry ON sessions(expires_at);

  CREATE TABLE IF NOT EXISTS ballots (
    id TEXT PRIMARY KEY NOT NULL,
    election_id TEXT NOT NULL REFERENCES elections(id),
    selections TEXT NOT NULL
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS ballots_by_election ON ballots(election_id);

  CREATE TABLE IF NOT EXISTS receipts (
    digest TEXT PRIMARY KEY NOT NULL,
    election_id TEXT NOT NULL REFERENCES elections(id)
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS receipts_by_election ON receipts(election_id);

  CREATE TABLE IF NOT EXISTS report_delivery (
    election_id TEXT NOT NULL REFERENCES elections(id),
    email TEXT NOT NULL,
    PRIMARY KEY (election_id, email)
  ) STRICT, WITHOUT ROWID;

  CREATE TABLE IF NOT EXISTS audit (
    sequence INTEGER PRIMARY KEY,
    election_id TEXT NOT NULL REFERENCES elections(id),
    at INTEGER NOT NULL,
    action TEXT NOT NULL,
    details TEXT NOT NULL,
    digest TEXT NOT NULL
  ) STRICT;
  CREATE INDEX IF NOT EXISTS audit_by_election ON audit(election_id, sequence);
`;
