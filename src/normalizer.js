// src/normalizer.js
// Converts messy raw input into clean canonical format
// KEY DESIGN: all field variations handled here in one place — nowhere else

const crypto = require('crypto');

// Field alias map — if a client sends "value" instead of "amount", we handle it here
// To support a new client format, just add their field name to the right array
const FIELD_ALIASES = {
  metric:    ['metric', 'event_type', 'type', 'name', 'key'],
  amount:    ['amount', 'value', 'quantity', 'count', 'total', 'val'],
  timestamp: ['timestamp', 'time', 'event_time', 'created_at', 'date', 'ts'],
};

// Try all known timestamp formats
const TIMESTAMP_FORMATS = [
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})Z?$/,  // 2024-01-01T00:00:00
  /^(\d{4})-(\d{2})-(\d{2})$/,                               // 2024-01-01
  /^(\d{4})\/(\d{2})\/(\d{2})$/,                             // 2024/01/01
  /^(\d{2})-(\d{2})-(\d{4})$/,                               // 01-01-2024
];

function resolveField(payload, canonical) {
  for (const alias of FIELD_ALIASES[canonical]) {
    if (payload[alias] !== undefined) return payload[alias];
  }
  return null;
}

function parseAmount(raw) {
  if (raw === null || raw === undefined) {
    throw new Error('Missing required field: amount');
  }
  const num = parseFloat(String(raw).replace(/,/g, '').trim());
  if (isNaN(num)) throw new Error(`Cannot parse amount: ${raw}`);
  return num;
}

function parseTimestamp(raw) {
  // Missing timestamp — use current time rather than rejecting the event
  if (raw === null || raw === undefined) {
    return new Date().toISOString().replace('.000Z', 'Z');
  }

  const str = String(raw).trim();

  // Try native Date parse first
  const d = new Date(str);
  if (!isNaN(d.getTime())) {
    return d.toISOString().replace('.000Z', 'Z');
  }

  // Try yyyy/mm/dd format manually
  const slashMatch = str.match(/^(\d{4})\/(\d{2})\/(\d{2})$/);
  if (slashMatch) {
    const d2 = new Date(`${slashMatch[1]}-${slashMatch[2]}-${slashMatch[3]}T00:00:00Z`);
    return d2.toISOString().replace('.000Z', 'Z');
  }

  throw new Error(`Cannot parse timestamp: ${raw}`);
}

function computeIdempotencyKey(clientId, metric, amount, timestamp) {
  // Key is based on: client + metric + amount + DATE (not full timestamp)
  // Using just the date tolerates minor clock differences on retries
  const datePart = timestamp.slice(0, 10); // "YYYY-MM-DD"
  const raw = `${clientId}|${metric}|${amount.toFixed(4)}|${datePart}`;
  return crypto.createHash('sha256').update(raw).digest('hex');
}

function normalize(source, payload) {
  if (!payload || typeof payload !== 'object') {
    throw new Error('Payload must be a JSON object');
  }

  const metricRaw = resolveField(payload, 'metric');
  if (!metricRaw) throw new Error('Missing required field: metric');

  const metric    = String(metricRaw).trim();
  const amount    = parseAmount(resolveField(payload, 'amount'));
  const timestamp = parseTimestamp(resolveField(payload, 'timestamp'));
  const clientId  = String(source || 'unknown').trim();

  return {
    client_id:        clientId,
    metric:           metric,
    amount:           amount,
    timestamp:        timestamp,
    idempotency_key:  computeIdempotencyKey(clientId, metric, amount, timestamp),
  };
}

module.exports = { normalize };