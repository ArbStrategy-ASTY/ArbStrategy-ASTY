PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS jobs (
 id TEXT PRIMARY KEY, mint TEXT NOT NULL, target INTEGER NOT NULL,
 status TEXT NOT NULL DEFAULT 'discovering', page INTEGER NOT NULL DEFAULT 1,
 selected INTEGER NOT NULL DEFAULT 0, scanned INTEGER NOT NULL DEFAULT 0,
 skipped INTEGER NOT NULL DEFAULT 0, failed INTEGER NOT NULL DEFAULT 0,
 positive INTEGER NOT NULL DEFAULT 0, accounts INTEGER NOT NULL DEFAULT 0,
 lamports INTEGER NOT NULL DEFAULT 0, cap_hit INTEGER NOT NULL DEFAULT 0,
 created INTEGER NOT NULL, finished INTEGER, oldest_scan INTEGER, published INTEGER NOT NULL DEFAULT 0,
 market TEXT, message TEXT, lease_until INTEGER NOT NULL DEFAULT 0, retry_count INTEGER NOT NULL DEFAULT 0, resume_phase TEXT
);
CREATE INDEX IF NOT EXISTS jobs_status ON jobs(status,created);
CREATE TABLE IF NOT EXISTS holders (
 job_id TEXT NOT NULL, owner TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending',
 PRIMARY KEY(job_id,owner), FOREIGN KEY(job_id) REFERENCES jobs(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS holders_pending ON holders(job_id,status);
CREATE TABLE IF NOT EXISTS wallet_cache (
 owner TEXT PRIMARY KEY, lamports INTEGER NOT NULL, accounts INTEGER NOT NULL, scanned_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS credit_meter (month TEXT PRIMARY KEY, used INTEGER NOT NULL DEFAULT 0);

-- V2.3 additive migration; created automatically for the first new filtered job.
CREATE TABLE IF NOT EXISTS discovery_accounts (
 job_id TEXT NOT NULL, address TEXT NOT NULL, owner TEXT NOT NULL, amount REAL NOT NULL,
 PRIMARY KEY(job_id,address), FOREIGN KEY(job_id) REFERENCES jobs(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS discovery_accounts_owner ON discovery_accounts(job_id,owner);
CREATE TABLE IF NOT EXISTS wallet_cache_v23 (
 owner TEXT PRIMARY KEY, lamports INTEGER NOT NULL, accounts INTEGER NOT NULL, scanned_at INTEGER NOT NULL
);
