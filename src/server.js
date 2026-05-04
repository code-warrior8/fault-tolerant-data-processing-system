// src/server.js
// Express server — thin layer, just routes + request parsing
// All real logic is in ingestion.js and aggregation.js

const express    = require('express');
const path       = require('path');
const { ingestEvent }    = require('./ingestion');
const { getAggregations, getEvents } = require('./aggregation');

const app  = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(express.static(path.join(__dirname, '../public')));

// ── POST /api/events ─────────────────────────────────────────
// Ingest a new event
app.post('/api/events', (req, res) => {
  const { source, payload, simulate_failure } = req.body;

  if (!source) {
    return res.status(400).json({ error: 'Missing field: source' });
  }
  if (!payload || typeof payload !== 'object') {
    return res.status(400).json({ error: 'Missing or invalid field: payload' });
  }

  try {
    const result = ingestEvent(source, payload, simulate_failure === true);
    const statusCode = result.status === 'rejected' ? 422 : 200;
    return res.status(statusCode).json(result);
  } catch (err) {
    // Simulated failure or unexpected error
    return res.status(500).json({
      status: 'error',
      detail: err.message,
      note:   'Raw event was persisted before failure. Safe to retry.',
    });
  }
});

// ── GET /api/events ──────────────────────────────────────────
// Fetch processed or failed events
app.get('/api/events', (req, res) => {
  const { status = 'processed', limit = 50 } = req.query;
  const events = getEvents(status, parseInt(limit));
  res.json({ events });
});

// ── GET /api/aggregations ────────────────────────────────────
// Get aggregated totals with optional filters
app.get('/api/aggregations', (req, res) => {
  const { client_id, date_from, date_to } = req.query;
  const data = getAggregations({
    clientId:  client_id,
    dateFrom:  date_from,
    dateTo:    date_to,
  });
  res.json(data);
});

app.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}`);
});