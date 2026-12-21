// Receives a completed live Risk Scorecard (contact details + 15 answers), saves one record to Airtable.
// The Airtable token lives only in Netlify's environment variables (AIRTABLE_TOKEN).
// Optional Airtable columns on the Enterprise Leads table: "Scorecard total" (number or text) and
// "Scorecard detail" (long text). If they do not exist yet, the lead is still saved without them.

const BASE_ID = process.env.AIRTABLE_BASE_ID || 'appkwsucg7QjS96nG';
const TABLE = process.env.AIRTABLE_TABLE || 'tblUB0d6IFvTSlrPF'; // Enterprise Leads
const SOURCE = 'Risk Scorecard live';
const AREAS = ['Strategy vs. capacity', 'Key-person dependency', 'Decision velocity', 'Ownership clarity', 'Trapped knowledge'];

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

  // New form sends firstName and lastName. An older cached page may still send a single name.
  const first = text(d.firstName, 80);
  const last = text(d.lastName, 80);
  const name = first || last ? `${first} ${last}`.trim() : text(d.name);
  const email = text(d.email).toLowerCase();
  const company = text(d.company);

  if (!name || !company || ((first || last) && !(first && last))) return json(400, { error: 'Please add your first name, last name and company.' });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return json(400, { error: 'Please enter a valid email.' });
  // The updates box is optional. Results show either way; we only record consent when they tick it.
  const consent = d.consent === 'yes' || d.consent === true;

  // Scores: five integers 0 to 3. Recompute the total here rather than trusting the page.
  const scores = Array.isArray(d.scores) ? d.scores.map((n) => Math.max(0, Math.min(3, parseInt(n, 10) || 0))) : [];
  if (scores.length !== 5) return json(400, { error: 'Invalid request' });
  const total = scores.reduce((a, b) => a + b, 0);
  const answers = Array.isArray(d.answers) && d.answers.length === 15 ? d.answers.map((v) => (v ? 'Y' : 'N')).join('') : '';
  const band = total <= 4 ? 'Mostly steady' : total <= 9 ? 'Pressure building' : 'Fragile';
  const high = Math.max(...scores);
  const highest = AREAS.filter((_, i) => scores[i] === high).join(' / ');
  const detail =
    `Total ${total}/15 (${band}). Highest: ${highest} (${high}/3).\n` +
    AREAS.map((a, i) => `${a}: ${scores[i]}/3`).join('\n') +
    (answers ? `\nAnswers (15, in order): ${answers}` : '');

  const fields = {
    'Full name': name,
    Email: email,
    Company: company,
    'Consent to email': consent,
    'Consent date': consent ? new Date().toISOString() : undefined,
    Source: SOURCE,
    Status: 'New',
  };

  try {
    // Try with the score columns first. If they do not exist yet (422), save the lead without them.
    let res = await save({ ...fields, 'Scorecard total': total, 'Scorecard detail': detail });
    if (res.status === 422) res = await save(fields);
    if (!res.ok) {
      console.error('Airtable error', res.status, await res.text());
      return json(502, { error: 'We could not save that. Please try again in a moment.' });
    }
    return json(200, { ok: true });
  } catch (e) {
    console.error('Live scorecard save failed', e);
    return json(502, { error: 'We could not save that. Please try again in a moment.' });
  }
};
