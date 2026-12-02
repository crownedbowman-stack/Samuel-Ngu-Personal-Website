// Receives a completed live Career Advantage Blueprint (name + email only) and saves one record to Airtable.
// What the person typed into the Blueprint never leaves their browser. Only contact details are saved.
// The Airtable token lives only in Netlify's environment variables (AIRTABLE_TOKEN).

const BASE_ID = process.env.AIRTABLE_BASE_ID || 'appkwsucg7QjS96nG';
const TABLE = process.env.AIRTABLE_INDIVIDUAL_TABLE || 'Individual Leads'; // same list as the masterclass page
const SOURCE = 'Career Blueprint live';

const json = (statusCode, body) => ({
  statusCode,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});
const text = (v, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return json(405, { error: 'Method not allowed' });
  if (!process.env.AIRTABLE_TOKEN) return json(500, { error: 'Server is not configured' });
  if ((event.body || '').length > 3000) return json(413, { error: 'Request too large' });

  let d;
  try {
    d = JSON.parse(event.body || '{}');
  } catch (e) {
    return json(400, { error: 'Invalid request' });
  }

  // Bots fill the hidden field. Pretend it worked, but give them nothing.
  if (text(d['bot-field'])) return json(200, { ok: true });

  const name = text(d.name);
  const email = text(d.email).toLowerCase();
  if (!name) return json(400, { error: 'Please add your name.' });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return json(400, { error: 'Please enter a valid email.' });
  if (d.consent !== 'yes' && d.consent !== true) return json(400, { error: 'Please tick the box so we can show and send your Blueprint.' });

  try {
    const res = await fetch(`https://api.airtable.com/v0/${BASE_ID}/${encodeURIComponent(TABLE)}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.AIRTABLE_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        records: [{
          fields: {
            'Full name': name,
            Email: email,
            'Consent to email': true,
            'Consent date': new Date().toISOString(),
            Source: SOURCE,
            Status: 'New',
          },
        }],
        typecast: true,
      }),
    });
    if (!res.ok) {
      console.error('Airtable error', res.status, await res.text());
      return json(502, { error: 'We could not save that. Please try again in a moment.' });
    }
    return json(200, { ok: true });
  } catch (e) {
    console.error('Live blueprint save failed', e);
    return json(502, { error: 'We could not save that. Please try again in a moment.' });
  }
};
