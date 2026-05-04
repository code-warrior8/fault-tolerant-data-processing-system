// src/aggregation.js
// All aggregation/query logic lives here — completely separate from ingestion
// This separation means: changing how we aggregate never touches ingestion code

const db = require('./db');

function getAggregations({ clientId, dateFrom, dateTo } = {}) {
  // Build WHERE clause dynamically based on filters provided
  const conditions = [];
  const params     = [];

  if (clientId) {
    conditions.push('client_id = ?');
    params.push(clientId);
  }
  if (dateFrom) {
    conditions.push("event_timestamp >= ?");
    params.push(dateFrom);
  }
  if (dateTo) {
    conditions.push("event_timestamp <= ?");
    params.push(dateTo + 'T23:59:59Z');
  }

  const where = conditions.length ? 'WHERE ' + conditions.join(' AND ') : '';

  const summary = db.prepare(`
    SELECT
      COUNT(*)              AS total_events,
      COALESCE(SUM(amount), 0) AS total_amount,
      COUNT(DISTINCT client_id) AS unique_clients
    FROM normalized_events ${where}
  `).get(...params);

  const perClient = db.prepare(`
    SELECT client_id, COUNT(*) as event_count, SUM(amount) as total_amount
    FROM normalized_events ${where}
    GROUP BY client_id
    ORDER BY total_amount DESC
  `).all(...params);

  const perMetric = db.prepare(`
    SELECT metric, COUNT(*) as event_count, SUM(amount) as total_amount
    FROM normalized_events ${where}
    GROUP BY metric
    ORDER BY total_amount DESC
  `).all(...params);

  return { summary, per_client: perClient, per_metric: perMetric };
}

function getEvents(status = 'processed', limit = 50) {
  if (status === 'processed') {
    return db.prepare(`
      SELECT id, client_id, metric, amount, event_timestamp, processed_at, idempotency_key
      FROM normalized_events
      ORDER BY processed_at DESC LIMIT ?
    `).all(limit);
  }

  if (status === 'failed') {
    return db.prepare(`
      SELECT id, source, raw_payload, reason, received_at
      FROM failed_events
      ORDER BY received_at DESC LIMIT ?
    `).all(limit);
  }

  return [];
}

module.exports = { getAggregations, getEvents };