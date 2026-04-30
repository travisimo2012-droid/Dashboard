// Google Sheets — projects-at-risk + financials.
//
// Auth: service account JSON pasted into GOOGLE_SERVICE_ACCOUNT_JSON.
// The service account email needs read access to each sheet (share the sheet
// with the email from the JSON's `client_email` field).
//
// Three separate sheet IDs for simplicity — one sheet per data source:
//   PROJECTS_SHEET_ID            — columns: name, owner, status, budgetStatus,
//                                  qualityStatus, timelineStatus, dueDate, notes
//   FINANCIALS_REVENUE_SHEET_ID  — columns: month, recurring, one_time, total, notes
//   FINANCIALS_PAYMENTS_SHEET_ID — columns: dueDate, counterparty, amount,
//                                  currency, direction, notes
//
// Status columns accept: ok / at_risk / off_track (anything else = on track).

import { Router } from 'express';
import { google } from 'googleapis';

const router = Router();

let _sheets;
async function getSheets() {
  if (_sheets) return _sheets;
  const email = process.env.GOOGLE_CLIENT_EMAIL;
  let key = process.env.GOOGLE_PRIVATE_KEY;
  if (!email || !key) {
    throw new Error(
      'Google Sheets not configured — set GOOGLE_CLIENT_EMAIL and GOOGLE_PRIVATE_KEY in .env (from the service account JSON key file)'
    );
  }
  // Some hosting platforms (Render, Vercel) store newlines as the literal
  // two-character sequence \n. Convert back to real newlines so the JWT lib
  // can parse the PEM.
  key = key.replace(/\\n/g, '\n');

  const auth = new google.auth.JWT({
    email,
    key,
    scopes: ['https://www.googleapis.com/auth/spreadsheets.readonly'],
  });
  await auth.authorize();
  _sheets = google.sheets({ version: 'v4', auth });
  return _sheets;
}

// Convert rows-with-header to objects keyed by column name.
function rowsToObjects(values) {
  if (!values || values.length === 0) return [];
  const [header, ...rows] = values;
  return rows.map((row) =>
    header.reduce((obj, key, i) => {
      obj[key.trim()] = row[i] ?? '';
      return obj;
    }, {})
  );
}

export async function fetchProjects() {
  const sheetId = process.env.PROJECTS_SHEET_ID;
  // No tab-name prefix — defaults to the first/only tab in the sheet.
  const range = process.env.PROJECTS_SHEET_RANGE || 'A1:H';
  if (!sheetId) {
    throw new Error('Set PROJECTS_SHEET_ID in .env');
  }
  const sheets = await getSheets();
  const r = await sheets.spreadsheets.values.get({ spreadsheetId: sheetId, range });
  const rows = rowsToObjects(r.data.values);

  // Only return projects flagged on at least one axis.
  const risky = (s) => {
    const v = (s || '').toString().toLowerCase().trim();
    return v === 'at_risk' || v === 'at risk' || v === 'off_track' || v === 'off track' || v === 'red' || v === 'yellow';
  };

  return rows
    .filter(
      (p) =>
        risky(p.budgetStatus) ||
        risky(p.qualityStatus) ||
        risky(p.timelineStatus) ||
        risky(p.status)
    )
    .map((p) => ({
      name: p.name || '(unnamed)',
      owner: p.owner || null,
      status: p.status || null,
      flags: {
        budget: risky(p.budgetStatus),
        quality: risky(p.qualityStatus),
        timeline: risky(p.timelineStatus),
      },
      dueDate: p.dueDate || null,
      notes: p.notes || '',
    }));
}

export async function fetchFinancials() {
  const revenueId = process.env.FINANCIALS_REVENUE_SHEET_ID;
  const paymentsId = process.env.FINANCIALS_PAYMENTS_SHEET_ID;
  if (!revenueId || !paymentsId) {
    throw new Error(
      'Set FINANCIALS_REVENUE_SHEET_ID and FINANCIALS_PAYMENTS_SHEET_ID in .env'
    );
  }
  const revenueRange = process.env.FINANCIALS_REVENUE_RANGE || 'A1:E';
  const paymentsRange = process.env.FINANCIALS_PAYMENTS_RANGE || 'A1:F';
  const sheets = await getSheets();

  const [rev, pay] = await Promise.all([
    sheets.spreadsheets.values.get({ spreadsheetId: revenueId, range: revenueRange }),
    sheets.spreadsheets.values.get({ spreadsheetId: paymentsId, range: paymentsRange }),
  ]);

  const revenue = rowsToObjects(rev.data.values).map((r) => ({
    month: r.month || '',
    recurring: Number(r.recurring || 0),
    oneTime: Number(r.one_time || 0),
    total: Number(r.total || 0) || (Number(r.recurring || 0) + Number(r.one_time || 0)),
    notes: r.notes || '',
  }));

  const payments = rowsToObjects(pay.data.values)
    .map((r) => ({
      dueDate: r.dueDate || '',
      counterparty: r.counterparty || '',
      amount: Number(r.amount || 0),
      currency: r.currency || 'USD',
      direction: (r.direction || 'outgoing').toLowerCase(),
      notes: r.notes || '',
    }))
    // Soonest first; skip stuff with no due date.
    .filter((p) => p.dueDate)
    .sort((a, b) => new Date(a.dueDate) - new Date(b.dueDate));

  return { revenue, payments };
}

router.get('/projects', async (_req, res) => {
  try {
    const data = await fetchProjects();
    res.json({ data });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/financials', async (_req, res) => {
  try {
    const data = await fetchFinancials();
    res.json({ data });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
