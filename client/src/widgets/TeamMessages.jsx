import React, { useEffect, useState } from 'react';

// Tiny shared card chrome — every widget uses it for consistency.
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

function relativeTime(ts) {
  const diff = Date.now() - ts;
  const m = Math.round(diff / 60_000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.round(h / 24);
  return `${d}d ago`;
}

export default function TeamMessages() {
  const [data, setData] = useState(null);
  const [totalConsidered, setTotalConsidered] = useState(0);
  const [error, setError] = useState(null);
  const [errors, setErrors] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/messages?sinceHours=24&limit=5')
      .then((r) => r.json())
      .then((body) => {
        if (cancelled) return;
        if (body.error) setError(body.error);
        else setData(body.data || []);
        if (typeof body.totalConsidered === 'number') {
          setTotalConsidered(body.totalConsidered);
        }
        if (body.errors) setErrors(body.errors);
      })
      .catch((e) => !cancelled && setError(e.message))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, []);

  // Show "5 of 23" when we filtered down — makes it clear this is curated.
  const countLabel = data
    ? totalConsidered > data.length
      ? `${data.length} of ${totalConsidered}`
      : String(data.length)
    : null;

  return (
    <WidgetCard title="Team Messages" count={countLabel}>
      {loading && <Skeleton rows={4} />}
      {!loading && error && <div className="error-state">{error}</div>}
      {!loading && !error && data?.length === 0 && (
        <div className="empty-state">No new messages in the last 24h.</div>
      )}
      {!loading && !error && data?.length > 0 && (
        <>
          {errors && (
            <div className="error-state" style={{ marginBottom: 8 }}>
              Some sources failed: {errors.join('; ')}
            </div>
          )}
          {data.map((m) => (
            <a
              key={`${m.source}-${m.id}`}
              href={m.url}
              target="_blank"
              rel="noreferrer"
              style={{ color: 'inherit' }}
            >
              <div className="list-item">
                <div className="row1">
                  <span className="title">{m.subject}</span>
                  <span className="meta">{relativeTime(m.timestamp)}</span>
                </div>
                <div className="row1">
                  <span className="meta">
                    <span className={`tag ${m.source}`}>{m.source}</span>
                    {' '}
                    {m.from}
                  </span>
                  {m.urgency >= 70 && <span className="tag urgent">urgent</span>}
                </div>
                {m.snippet && <div className="snippet">{m.snippet}</div>}
              </div>
            </a>
          ))}
        </>
      )}
    </WidgetCard>
  );
}
