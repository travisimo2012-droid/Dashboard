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

function daysSince(ts) {
  if (!ts) return null;
  return Math.round((Date.now() - ts) / (24 * 3600 * 1000));
}

export default function SalesLeads() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/leads')
      .then((r) => r.json())
      .then((body) => {
        if (cancelled) return;
        if (body.error) setError(body.error);
        else setData(body.data || []);
      })
      .catch((e) => !cancelled && setError(e.message))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <WidgetCard title="New Sales Leads" count={data?.length}>
      {loading && <Skeleton rows={4} />}
      {!loading && error && <div className="error-state">{error}</div>}
      {!loading && !error && data?.length === 0 && (
        <div className="empty-state">All caught up. No un-responded leads.</div>
      )}
      {!loading && !error && data?.length > 0 && data.map((lead) => {
        const ageDays = daysSince(lead.createdAt);
        const stale = ageDays != null && ageDays >= 3;
        return (
          <a
            key={lead.id}
            href={lead.url}
            target="_blank"
            rel="noreferrer"
            style={{ color: 'inherit' }}
          >
            <div className="list-item">
              <div className="row1">
                <span className="title">{lead.name}</span>
                {stale && <span className="tag urgent">{ageDays}d</span>}
                {!stale && ageDays != null && (
                  <span className="meta">{ageDays}d ago</span>
                )}
              </div>
              <div className="row1">
                <span className="meta">
                  {lead.company || lead.email || '—'}
                  {lead.source && ` · ${lead.source}`}
                </span>
                {lead.status && <span className="tag warn">{lead.status}</span>}
              </div>
            </div>
          </a>
        );
      })}
    </WidgetCard>
  );
}
