// Receives a completed AI Value Realization Check (contact details + answers) and saves one record to Airtable.
// Uses the same Enterprise Leads table as the Risk Scorecard. The Airtable token stays in Netlify's
// environment variables (AIRTABLE_TOKEN), same as scorecard-live.js.
// Optional Airtable columns on the Enterprise Leads table: "Industry" (single line text) and
// "Check detail" (long text). If they do not exist yet, the lead is still saved without them.

const BASE_ID = process.env.AIRTABLE_BASE_ID || 'appkwsucg7QjS96nG';
const TABLE = process.env.AIRTABLE_TABLE || 'tblUB0d6IFvTSlrPF'; // Enterprise Leads
const SOURCE = 'AI Value Check live';
const AREAS = ['Priorities', 'Decisions', 'Capacity', 'Process', 'Skills', 'Dependency'];
const INDUSTRIES = {
  pe: 'PE-backed or portfolio company',
  legacy: 'Owner-led business',
  other: 'Something else',
};
const VERDICTS = { strategy: 'Strategy problem', execution: 'Execution problem', both: 'Both, partly', none: 'Neither stands out' };
const ESTIMATES = [
  ['put', 'Put into AI'],
  ['exp', 'Expected back'],
  ['seen', 'Seen so far'],
  ['start', 'Effort started'],
  ['payback', 'Payback expected'],
  ['ppl', 'People affected'],
  ['hrs', 'Hours lost a week each'],
];

const json = (statusCode, body) => ({
  statusCode,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});
const text = (v, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

async function save(fields) {
  return fetch(`https://api.airtable.com/v0/${BASE_ID}/${encodeURIComponent(TABLE)}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.AIRTABLE_TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ records: [{ fields }], typecast: true }),
  });
}

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return json(405, { error: 'Method not allowed' });
  if (!process.env.AIRTABLE_TOKEN) return json(500, { error: 'Server is not configured' });
  if ((event.body || '').length > 5000) return json(413, { error: 'Request too large' });

  let d;
  try {
    d = JSON.parse(event.body || '{}');
  } catch (e) {
    return json(400, { error: 'Invalid request' });
  }

  // Bots fill the hidden field. Pretend it worked, but give them nothing.
  if (text(d['bot-field'])) return json(200, { ok: true });

  const first = text(d.firstName, 80);
  const last = text(d.lastName, 80);
  const email = text(d.email).toLowerCase();
  const company = text(d.company);

  if (!first || !last) return json(400, { error: 'Please add your first and last name.' });
  if (!company) return json(400, { error: 'Please add your company.' });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return json(400, { error: 'Please enter a valid email.' });
  // The updates box is optional. Results show either way; we only record consent when they tick it.
  const consent = d.consent === 'yes' || d.consent === true;

  const industry = INDUSTRIES[d.industry];
  const verdict = VERDICTS[d.verdict];
  if (!industry || !verdict) return json(400, { error: 'Invalid request' });

  // Area scores: six integers 0 to 100, keyed by area name. Anything else is dropped.
  const scores = d.areaScores && typeof d.areaScores === 'object' ? d.areaScores : {};
  const lines = AREAS.map((a) => `${a}: ${Math.max(0, Math.min(100, parseInt(scores[a], 10) || 0))}/100`);
  const weakest = AREAS.includes(d.weakestCause) ? d.weakestCause : '';

  const est = ESTIMATES.map(([k, label]) => `${label}: ${text(d[k], 60) || '-'}`);
  const detail =
    `Verdict: ${verdict}. Weakest cause: ${weakest || '-'}.\n` +
    lines.join('\n') +
    '\n\nEstimates (ranges they picked)\n' +
    est.join('\n');

  const fields = {
    'Full name': `${first} ${last}`,
    Email: email,
    Company: company,
    'Consent to email': consent,
    'Consent date': consent ? new Date().toISOString() : undefined,
    Source: SOURCE,
    Status: 'New',
  };

  try {
    // Try with the extra columns first. If they do not exist yet (422), save the lead without them.
    let res = await save({ ...fields, Industry: industry, 'Check detail': detail });
    if (res.status === 422) res = await save(fields);
    if (!res.ok) {
      console.error('Airtable error', res.status, await res.text());
      return json(502, { error: 'We could not save that. Please try again in a moment.' });
    }
    return json(200, { ok: true });
  } catch (e) {
    console.error('Value check save failed', e);
    return json(502, { error: 'We could not save that. Please try again in a moment.' });
  }
};
