import React, { useEffect, useState } from 'react';

function WidgetCard({ title, count, children }) {
  return (
    <div className="card">
      <div className="card-header">
        <h2>{title}</h2>
        {count != null && <span className="count">{count}</span>}
      </div>
      <div className="card-body">{children}</div>
    </div>
  );
}

function Skeleton({ rows = 4 }) {
  return (
    <div className="skeleton">
      {Array.from({ length: rows }).map((_, i) => (
        <React.Fragment key={i}>
          <div className="skeleton-row medium" />
          <div className="skeleton-row short" />
        </React.Fragment>
      ))}
    </div>
  );
}

function fmtMoney(n, currency = 'USD') {
  if (typeof n !== 'number' || Number.isNaN(n)) return '—';
  try {
    return n.toLocaleString(undefined, {
      style: 'currency',
      currency,
      maximumFractionDigits: 0,
    });
  } catch {
    return `$${n.toLocaleString()}`;
  }
}

export default function Financials() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/financials')
      .then((r) => r.json())
      .then((body) => {
        if (cancelled) return;
        if (body.error) setError(body.error);
        else setData(body.data || { revenue: [], payments: [] });
      })
      .catch((e) => !cancelled && setError(e.message))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, []);

  const revenueRecent = (data?.revenue || []).slice(-3);
  const paymentsSoon = (data?.payments || []).slice(0, 5);

  return (
    <WidgetCard title="Financials">
      {loading && <Skeleton rows={5} />}
      {!loading && error && <div className="error-state">{error}</div>}
      {!loading && !error && (
        <div className="fin-grid">
          <div className="fin-section">
            <h3>Revenue</h3>
            {revenueRecent.length === 0 && (
              <div className="empty-state">No revenue rows.</div>
            )}
            {revenueRecent.map((r, i) => (
              <div key={i} className="fin-row">
                <span>{r.month}</span>
                <span className="amount incoming">{fmtMoney(r.total)}</span>
              </div>
            ))}
          </div>
          <div className="fin-section">
            <h3>Upcoming Payments</h3>
            {paymentsSoon.length === 0 && (
              <div className="empty-state">No upcoming payments.</div>
            )}
            {paymentsSoon.map((p, i) => (
              <div key={i} className="fin-row">
                <span>
                  {p.dueDate}
                  {' · '}
                  <span style={{ color: 'var(--text-muted)' }}>{p.counterparty}</span>
                </span>
                <span className={`amount ${p.direction}`}>
                  {p.direction === 'outgoing' ? '−' : '+'}
                  {fmtMoney(p.amount, p.currency)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </WidgetCard>
  );
}
