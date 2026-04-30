// HubSpot — leads (contacts) that haven't been responded to.
//
// "Hasn't been responded to" = lifecyclestage is lead/subscriber AND
// hs_lastcontacted is older than hs_latest_source_timestamp (or empty).
// Refine here if the client's pipeline uses different signals.

import { Router } from 'express';
import { Client } from '@hubspot/api-client';

const router = Router();

let _hs;
function getHubSpot() {
  if (_hs) return _hs;
  const token = process.env.HUBSPOT_ACCESS_TOKEN;
  if (!token) {
    throw new Error('HubSpot not configured — set HUBSPOT_ACCESS_TOKEN in .env');
  }
  _hs = new Client({ accessToken: token });
  return _hs;
}

export async function fetchUnrespondedLeads({ limit = 25 } = {}) {
  const hs = getHubSpot();

  const props = [
    'firstname',
    'lastname',
    'email',
    'company',
    'lifecyclestage',
    'hs_lead_status',
    'createdate',
    'notes_last_contacted',
    'hs_latest_source_timestamp',
    'hubspot_owner_id',
    'hs_analytics_source',
  ];

  // Filter: lifecyclestage = lead OR subscriber, hs_lead_status not "in
  // progress" or "open deal", and never contacted (notes_last_contacted empty).
  // Tuned conservatively — false positives are better than missed leads.
  const search = await hs.crm.contacts.searchApi.doSearch({
    filterGroups: [
      {
        filters: [
          { propertyName: 'lifecyclestage', operator: 'IN', values: ['lead', 'subscriber', 'marketingqualifiedlead'] },
          { propertyName: 'notes_last_contacted', operator: 'NOT_HAS_PROPERTY' },
        ],
      },
      {
        filters: [
          { propertyName: 'lifecyclestage', operator: 'IN', values: ['lead', 'subscriber', 'marketingqualifiedlead'] },
          { propertyName: 'hs_lead_status', operator: 'IN', values: ['NEW', 'OPEN', 'NEW_LEAD'] },
        ],
      },
    ],
    sorts: ['-createdate'],
    properties: props,
    limit,
  });

  return (search.results || []).map((r) => {
    const p = r.properties || {};
    const name = [p.firstname, p.lastname].filter(Boolean).join(' ') || p.email || 'Unknown';
    return {
      id: r.id,
      name,
      email: p.email || null,
      company: p.company || null,
      stage: p.lifecyclestage || null,
      status: p.hs_lead_status || null,
      source: p.hs_analytics_source || null,
      ownerId: p.hubspot_owner_id || null,
      createdAt: p.createdate ? new Date(p.createdate).getTime() : null,
      lastContactedAt: p.notes_last_contacted
        ? new Date(p.notes_last_contacted).getTime()
        : null,
      url: `https://app.hubspot.com/contacts/_/contact/${r.id}`,
    };
  });
}

router.get('/', async (_req, res) => {
  try {
    const items = await fetchUnrespondedLeads({});
    res.json({ data: items });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
