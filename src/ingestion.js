// src/ingestion.js
// Core logic: receives raw event, normalizes it, stores it safely
//
// THE CRITICAL SEQUENCE (order matters for failure safety):
//   1. Save raw event      ← always safe to retry, append-only
//   2. Normalize           ← pure function, no side effects
//   3. INSERT OR IGNORE    ← idempotent: duplicate key = silently ignored

const db         = require('./db');
const { normalize } = require('./normalizer');

function ingestEvent(source, payload, simulateFailure = false) {
  const rawPayloadStr = JSON.stringify(payload);

  // STEP 1: Always save raw event first (audit log)
  // Even if everything else fails, we have the original data
  const rawInsert = db.prepare(
    'INSERT INTO raw_events (source, raw_payload) VALUES (?, ?)'
  );
  const rawResult = rawInsert.run(source, rawPayloadStr);
  const rawId     = rawResult.lastInsertRowid;

  // SIMULATED FAILURE — happens AFTER raw save, BEFORE normalized save
  // This proves that retrying is safe: raw is saved, normalized will be
  // inserted on retry (or ignored if already done)
  if (simulateFailure) {
    throw new Error('Simulated database failure after raw write');
  }

  // STEP 2: Normalize
  let normalized;
  try {
    normalized = normalize(source, payload);
  } catch (err) {
    // Normalization failed — save to failed_events so we can inspect later
    db.prepare(
      'INSERT INTO failed_events (source, raw_payload, reason) VALUES (?, ?, ?)'
    ).run(source, rawPayloadStr, err.message);

    return { status: 'rejected', detail: err.message };
  }

  // STEP 3: Idempotent insert
  // INSERT OR IGNORE means: if idempotency_key already exists, do nothing
  // changes() returns 0 if it was ignored (duplicate), 1 if inserted
  const insertNorm = db.prepare(`
    INSERT OR IGNORE INTO normalized_events
      (idempotency_key, client_id, metric, amount, event_timestamp, raw_event_id)
    VALUES (?, ?, ?, ?, ?, ?)
  `);

  const result = insertNorm.run(
    normalized.idempotency_key,
    normalized.client_id,
    normalized.metric,
    normalized.amount,
    normalized.timestamp,
    rawId
  );

  if (result.changes === 0) {
    return {
      status: 'duplicate',
      detail: 'Event already processed — idempotency key matched',
      key:    normalized.idempotency_key,
    };
  }

  return {
    status:     'accepted',
    detail:     'Event normalized and stored',
    normalized: normalized,
  };
}

module.exports = { ingestEvent };