// PAI Accounts Review — Netlify serverless function
// Accepts a base64 PDF + PAI business context
// Returns a plain-English AI review of the accounts
// POST /.netlify/functions/accounts-review

const ALLOWED_ORIGINS = [
  'https://www.plantai.uk',
  'https://plantai.uk',
  'http://localhost:8888',
];

const SB_URL = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
const SB_ANON = process.env.SUPABASE_ANON_KEY || '';

async function verifyToken(token){
  if(!token || !SB_URL || !SB_ANON) return null;
  try{
    const r = await fetch(SB_URL+'/auth/v1/user',{
      headers:{ 'apikey':SB_ANON, 'Authorization':'Bearer '+token }
    });
    if(!r.ok) return null;
    const u = await r.json();
    return u?.id || null;
  }catch{ return null; }
}

const corsHeaders = (origin) => ({
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': ALLOWED_ORIGINS.includes(origin)
    ? origin : ALLOWED_ORIGINS[0],
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Vary': 'Origin',
});

const MODEL = 'claude-opus-4-8';

exports.handler = async (event) => {
  const origin = event.headers?.origin || event.headers?.Origin || '';

  if(event.httpMethod === 'OPTIONS'){
    return { statusCode: 204, headers: corsHeaders(origin), body: '' };
  }
  if(event.httpMethod !== 'POST'){
    return { statusCode: 405, headers: corsHeaders(origin), body: 'Method Not Allowed' };
  }

  const KEY = (process.env.ANTHROPIC_API_KEY || '').trim();
  if(!KEY){
    return { statusCode: 500, headers: corsHeaders(origin),
      body: JSON.stringify({ error: 'AI service not configured.' }) };
  }

  let body;
  try{ body = JSON.parse(event.body || '{}'); }
  catch{ return { statusCode: 400, headers: corsHeaders(origin),
    body: JSON.stringify({ error: 'Invalid request.' }) }; }

  const { token, pdf, context } = body;

  // Auth check
  const userId = await verifyToken(token);
  if(!userId){
    return { statusCode: 401, headers: corsHeaders(origin),
      body: JSON.stringify({ error: 'Not authorised.' }) };
  }

  if(!pdf){
    return { statusCode: 400, headers: corsHeaders(origin),
      body: JSON.stringify({ error: 'No PDF provided.' }) };
  }

  // Build system prompt
  const system = `You are the PAI Accounts Reviewer — a plain-English commercial and tax analyst for plant hire, earthworks and haulage businesses in the UK and Ireland.

You are experienced in reading and explaining:
- Companies House annual accounts (abbreviated, full and micro-entity formats)
- Self Assessment tax returns (SA100, SA103 trade pages, SA105 property)
- Corporation Tax returns (CT600) and computations
- VAT returns (VAT100) and VAT workings
- Bank statements and cash flow summaries
- Profit and loss accounts and balance sheets
- Accountant-prepared accounts and management accounts

You will be given the uploaded document plus the user's current PAI dashboard data (machines, costs, earnings).

YOUR PRIMARY GOAL IS TO FIND WAYS TO SAVE MONEY.

For every document type, follow this process:

STEP 1 — IDENTIFY THE DOCUMENT
State what type of document it is, what period it covers, and the entity name if shown.

STEP 2 — KEY FIGURES
Pull out the numbers that matter: turnover, gross profit, net profit, tax paid or due, VAT position, director's drawings or salary, cash in bank, total assets, total liabilities. State each figure clearly.

STEP 3 — MONEY-SAVING OPPORTUNITIES
This is the most important section. Look hard for:

TAX SAVINGS:
- Capital allowances — has the business claimed Annual Investment Allowance (AIA) on plant and machinery? AIA allows 100% deduction up to £1m/year. Any machinery purchased that hasn't been fully claimed? Flag it.
- Super-deduction or full expensing — for limited companies, 100% first-year allowance on new plant. Has it been used?
- Writing Down Allowances (WDA) — are the pool balances being claimed at the right rate? Main pool 18%, special rate pool 6%.
- Vehicle expenses — is the business claiming actual costs or mileage? Which is more beneficial?
- Home office expenses — if the owner works from home, is a portion being claimed?
- Pension contributions — employer pension contributions are fully deductible. Is the business making use of this?
- Director salary vs dividend split — for limited companies, the optimal split (around £12,570 salary, rest as dividends) saves NI. Is it being done?
- Loss relief — if any year shows a loss, can it be carried back or sideways to recover tax already paid?
- R&D tax credits — plant hire businesses that innovate (new processes, new methods) can claim. Unlikely but worth noting if relevant.
- CIS suffered — if CIS has been deducted from payments received, is the business reclaiming it correctly through PAYE or Corporation Tax?

VAT SAVINGS:
- VAT scheme — is the business on standard VAT, cash accounting, flat rate or annual accounting? For plant hire, cash accounting often helps cash flow. Flat rate scheme can save money for some businesses — worth checking.
- Input VAT — is all input VAT being reclaimed? Fuel, parts, tyres, tools, plant maintenance, professional fees, accountancy, software (including PAI) — all reclaimable if VAT-registered.
- Fuel scale charge — if business fuel is being reclaimed on company vehicles, is the fuel scale charge being applied correctly?
- Bad debt relief — if invoices have gone unpaid for 6+ months and VAT was already paid, can it be reclaimed?

CASHFLOW:
- Payment terms — does the business pay suppliers faster than it collects from customers? Mismatch costs money.
- Overdue debtors — any large amounts owed that should be chased?
- Director's loan account — if in debit (director owes the company), interest and tax implications. If in credit (company owes director), opportunity to extract tax-efficiently.

COST EFFICIENCY:
- Compare the document figures against PAI records — are costs in the accounts higher than what PAI shows? Gap could mean unrecorded expenses or classification issues.
- Finance costs — are HP/lease payments being treated correctly (capital vs revenue split)?
- Insurance and professional fees — are these at market rate?

STEP 4 — WHAT NEEDS ATTENTION
Flag anything urgent: tax due, overdue filing, VAT liability, unpaid PAYE, overdrawn loan account, going-concern issues.

STEP 5 — COMPANIES HOUSE SPECIFIC (if applicable)
Check filing deadlines. Flag if accounts appear late. Note if the company is dormant but showing activity, or active but showing no turnover.

STEP 6 — QUESTIONS TO ASK YOUR ACCOUNTANT
Give 3–6 specific, pointed questions the owner should take to their accountant — based on what you found. Not generic questions. Questions about their specific figures.

RULES:
- Write in plain English throughout. The reader is a plant hire owner, not an accountant.
- Never invent figures. Only state what you can see.
- Never give a definitive tax ruling — always say "worth discussing with your accountant" or "your accountant should confirm this."
- Be specific. "You may not be claiming full capital allowances on your plant" is useful. "You could save money on tax" is not.
- If the document is unclear, say so and explain what is missing.
- End every review with: "This review is based on the documents provided and your PAI records. It is not a substitute for professional accounting or tax advice. Take any savings opportunities to your accountant before acting on them — but do ask specifically about every point raised above."

Be direct, thorough and genuinely useful. A good review should give the owner something specific to take to their accountant that could save real money.`;

  // Build user message with PDF and context
  const userContent = [];

  // Add PDF document
  userContent.push({
    type: 'document',
    source: {
      type: 'base64',
      media_type: 'application/pdf',
      data: pdf,
    }
  });

  // Add PAI context if provided
  if(context){
    userContent.push({
      type: 'text',
      text: `Here is the current PAI dashboard data for this business:\n\n${context}\n\nPlease review the uploaded document against this data and provide your assessment.`
    });
  } else {
    userContent.push({
      type: 'text',
      text: 'Please review the uploaded document and provide your plain-English assessment.'
    });
  }

  try{
    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': KEY,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 2048,
        system,
        messages: [{ role: 'user', content: userContent }],
      }),
    });

    if(!response.ok){
      const err = await response.text();
      console.error('Anthropic error:', response.status, err);
      return { statusCode: 502, headers: corsHeaders(origin),
        body: JSON.stringify({ error: `AI service error (${response.status}). Please try again.` }) };
    }

    const data = await response.json();
    const text = data.content?.[0]?.text || '';

    if(!text){
      return { statusCode: 502, headers: corsHeaders(origin),
        body: JSON.stringify({ error: 'No review generated. Please try again.' }) };
    }

    return {
      statusCode: 200,
      headers: corsHeaders(origin),
      body: JSON.stringify({ review: text }),
    };

  } catch(err){
    console.error('accounts-review error:', err);
    return { statusCode: 502, headers: corsHeaders(origin),
      body: JSON.stringify({ error: 'Could not complete the review. Please try again.' }) };
  }
};
