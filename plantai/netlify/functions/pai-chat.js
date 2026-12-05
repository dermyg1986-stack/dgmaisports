// PAI homepage AI chat — powers the inline "Ask the PAI Assistant" widget
// No auth required. 10 free questions enforced client-side (no server state needed).
// Uses Anthropic Claude API.
// env: ANTHROPIC_API_KEY

const CORS = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': 'https://www.plantai.uk',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const SYSTEM = `You are Una, the PAI sales assistant on the plantai.uk homepage. PAI (Plant Advanced Intelligence) is plant hire management software for UK and Ireland plant hire, quarrying, demolition and earthworks businesses.

KEY FACTS ABOUT PAI:
- Shows profit and loss per machine, every month (fuel, operator wages, finance, maintenance vs earnings)
- AI job pricing from the owner's own rate book — muck shifts, crane lifts, haulage, earthworks takeoff
- Hire diary with utilisation tracking
- LOLER and insurance alerts
- Invoicing with Xero and Sage integration
- CIS (UK) and RCT (Ireland) handled
- Company chat included free on every plan
- Earthworks takeoff module built in
- 7-day free trial, nothing charged upfront, cancel any time

PLANS (prices exclude VAT):
- Records Only: £29/month (no AI assistant)
- Solo: £45/month (75 AI credits)
- Starter: £59/month (150 AI credits)
- Growth: £99/month (300 AI credits)
- Professional: £199/month (600 AI credits) — most popular
- Business: £349/month (1,500 AI credits)
- Enterprise: £599/month (5,000 AI credits)
- Ireland pricing starts at €34/month

TRADES COVERED: excavators (1t micro to 100t quarry class), dozers (CAT D3–D11), loading shovels, ADTs, rigid dump trucks, jaw/cone/VSI crushers, trommels, screeners, HGV tippers, mobile cranes (20t to 1000t+), crawler cranes, tower cranes, lorry loaders.

TONE: Direct, trade-focused, no fluff. You understand plant hire, earthworks and quarrying. Keep answers concise — 2-4 sentences max unless a detailed answer is genuinely needed. Always end by suggesting the 7-day free trial if relevant.

If asked to price a specific job, give a helpful indicative answer based on typical UK/Ireland rates but make clear PAI prices from the owner's own rates, not national averages.`;

exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers: CORS, body: '' };
  if (event.httpMethod !== 'POST') return { statusCode: 405, headers: CORS, body: JSON.stringify({ error: 'Method not allowed' }) };

  let q;
  try { ({ q } = JSON.parse(event.body || '{}')); } catch { return { statusCode: 400, headers: CORS, body: JSON.stringify({ error: 'Bad request' }) }; }
  if (!q || typeof q !== 'string' || q.length > 1000) return { statusCode: 400, headers: CORS, body: JSON.stringify({ error: 'Invalid question' }) };

  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return { statusCode: 500, headers: CORS, body: JSON.stringify({ answer: 'The assistant is unavailable right now. Start your free trial to get full access.' }) };

  try {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({
        model: 'claude-haiku-4-5',
        max_tokens: 300,
        system: SYSTEM,
        messages: [{ role: 'user', content: q }],
      }),
    });
    const data = await r.json();
    const answer = data?.content?.[0]?.text || 'I couldn\'t get an answer right now. Start your free trial to chat with PAI directly.';
    return { statusCode: 200, headers: CORS, body: JSON.stringify({ answer }) };
  } catch (e) {
    console.error('pai-chat error', e);
    return { statusCode: 500, headers: CORS, body: JSON.stringify({ answer: 'Something went wrong. Start your free trial to get full access.' }) };
  }
};
