// Claude-powered writing: outreach drafts and content briefs.
// Credentials: ANTHROPIC_API_KEY (or an `ant auth login` profile locally).
import Anthropic from "@anthropic-ai/sdk";

const client = new Anthropic();

const PITCH_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["pitches"],
  properties: {
    pitches: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["domain", "subject", "body", "asset_url"],
        properties: {
          domain: { type: "string" },
          subject: { type: "string" },
          body: { type: "string" },
          asset_url: { type: "string" },
        },
      },
    },
  },
};

async function ask({ model, system, prompt, schema, effort = "medium" }) {
  const response = await client.beta.messages.create({
    model,
    max_tokens: 16000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default", // if a request is declined, the API retries on a suitable model
    output_config: { effort, ...(schema ? { format: { type: "json_schema", schema } } : {}) },
    system,
    messages: [{ role: "user", content: prompt }],
  });
  if (response.stop_reason === "refusal") throw new Error("Claude declined this request");
  if (response.stop_reason === "max_tokens") throw new Error("Claude output was truncated (max_tokens)");
  const text = response.content.filter((b) => b.type === "text").map((b) => b.text).join("");
  return schema ? JSON.parse(text) : text;
}

export async function draftPitches({ model, profile, templates, playbook, prospects }) {
  const system = [
    "You write short, genuine link-outreach emails for a small UK sports-coaching business.",
    "Follow the rules in the templates file exactly: under 120 words, one specific personal detail from the prospect notes,",
    "one clear ask, no mention of SEO/DR/link juice, never offer payment, never invent statistics, names or facts.",
    "If a prospect looks spammy, irrelevant or like a paid-link site, omit it from the output.",
    "Use UK English. Leave {{sender_name}} as a literal placeholder at the end.",
    "\n# Site profile\n" + profile,
    "\n# Templates\n" + templates,
    "\n# Playbook\n" + playbook,
  ].join("\n");
  const prompt = "Draft one email per prospect, choosing the best template for its tactic and the most relevant asset URL on the site.\n\n" +
    JSON.stringify(prospects, null, 2);
  const { pitches } = await ask({ model, system, prompt, schema: PITCH_SCHEMA });
  return pitches;
}

export async function contentBrief({ model, profile, keyword }) {
  const system = "You are a senior SEO content strategist for a UK grassroots sports-coaching site. " +
    "Write practical, people-first briefs a coach would actually find useful. Never invent statistics.\n\n# Site profile\n" + profile;
  const prompt = `Write a content brief in Markdown for the target query below. Include:
- target query, search intent, suggested URL slug
- SEO title (≤60 chars) and meta description (≤155 chars)
- H1 and full H2/H3 outline, with what each section must cover
- one interactive or linkable element that would make other sites cite this page (e.g. printable PDF, diagram, generator)
- 5 FAQs with short answers
- internal links to add, and 3 types of sites to pitch this page to once it is live
- the schema.org types to use

Target query data (from Ahrefs):
${JSON.stringify(keyword, null, 2)}`;
  return ask({ model, system, prompt, effort: "high" });
}
