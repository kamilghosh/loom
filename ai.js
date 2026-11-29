// The quiet engine: reads handwriting, files each thought, and draws connections.
import { renderNote } from './ink.js';

const MODEL = 'claude-opus-5-5';
let clientPromise = null;
let clientKey = null;

async function client(apiKey) {
  if (!clientPromise || clientKey !== apiKey) {
    clientKey = apiKey;
    clientPromise = import('https://esm.sh/@anthropic-ai/sdk').then(({ default: Anthropic }) =>
      new Anthropic({ apiKey, dangerouslyAllowBrowser: true }));
  }
  return clientPromise;
}

const SYSTEM = `You tend a person's lifetime notebook. They handwrite short thoughts with an Apple Pencil; you quietly organize them.

For each new thought you:
1. Transcribe the handwriting exactly (keep their wording, fix nothing but obvious letterforms). Use [?] for words you truly cannot read. If it is a sketch or diagram, describe it briefly in brackets.
2. Write a summary of at most 8 words, in their voice, no trailing period.
3. Put it in one cluster. Clusters are broad, durable areas of a life (e.g. "Career", "Health", "Family", "Ideas", "Money"), named in 1-2 words, Title Case. Strongly prefer an existing cluster; create a new one only when nothing fits. Keep the total number of clusters small.
4. Link it to earlier thoughts only where there is a real, specific relationship: same goal, cause and effect, contradiction, a recurring worry, a plan and its follow-up, the same person or project. Zero links is fine. At most 5. Each reason is under 12 words and names the actual connection, not "both are about X".`;

const FILE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['text', 'summary', 'cluster', 'links'],
  properties: {
    text: { type: 'string' },
    summary: { type: 'string' },
    cluster: { type: 'string' },
    links: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false, required: ['id', 'reason'],
        properties: { id: { type: 'string' }, reason: { type: 'string' } },
      },
    },
  },
};

const REWEAVE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['clusters', 'links'],
  properties: {
    clusters: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false, required: ['name', 'ids'],
        properties: { name: { type: 'string' }, ids: { type: 'array', items: { type: 'string' } } },
      },
    },
    links: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false, required: ['a', 'b', 'reason'],
        properties: { a: { type: 'string' }, b: { type: 'string' }, reason: { type: 'string' } },
      },
    },
  },
};

function noteLine(n) {
  const when = new Date(n.created).toISOString().slice(0, 10);
  return `${n.id} | ${when} | ${n.cluster || '-'} | ${n.summary || ''} | ${(n.text || '').replace(/\s+/g, ' ').slice(0, 160)}`;
}

function readJSON(msg) {
  if (msg.stop_reason === 'refusal') throw new Error('The model declined this one.');
  if (msg.stop_reason === 'max_tokens') throw new Error('Response was cut off.');
  const block = msg.content.find(b => b.type === 'text');
  if (!block) throw new Error('Empty response.');
  return JSON.parse(block.text);
}

// File one new handwritten note against everything already in the notebook.
export async function fileNote(apiKey, note, others) {
  const anthropic = await client(apiKey);
  const png = renderNote(note, { maxW: 1400, maxH: 1400, color: '#111', bg: '#ffffff' })
    .toDataURL('image/png').split(',')[1];

  const known = others.filter(n => n.status === 'done').slice(-600);
  const clusters = [...new Set(known.map(n => n.cluster).filter(Boolean))];
  const context = known.length
    ? `Existing clusters: ${clusters.join(', ') || 'none'}\n\nEarlier thoughts (id | date | cluster | summary | text):\n${known.map(noteLine).join('\n')}`
    : 'This is the first thought in the notebook. There is nothing to link to yet.';

  const msg = await anthropic.beta.messages.create({
    model: MODEL,
    max_tokens: 4000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'low', format: { type: 'json_schema', schema: FILE_SCHEMA } },
    system: SYSTEM,
    messages: [{
      role: 'user',
      content: [
        { type: 'text', text: context },
        { type: 'image', source: { type: 'base64', media_type: 'image/png', data: png } },
        { type: 'text', text: `New thought, written ${new Date(note.created).toDateString()}. File it.` },
      ],
    }],
  });

  const out = readJSON(msg);
  const ids = new Set(known.map(n => n.id));
  out.links = out.links.filter(l => ids.has(l.id) && l.id !== note.id).slice(0, 5);
  out.cluster = out.cluster.trim() || 'Loose';
  return out;
}

// Step back and reorganize the whole notebook: tidy clusters and find links missed one-at-a-time.
export async function reweave(apiKey, notes) {
  const anthropic = await client(apiKey);
  const done = notes.filter(n => n.status === 'done');
  const stream = anthropic.beta.messages.stream({
    model: MODEL,
    max_tokens: 64000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'medium', format: { type: 'json_schema', schema: REWEAVE_SCHEMA } },
    system: SYSTEM,
    messages: [{
      role: 'user',
      content: `Here is the whole notebook (id | date | cluster | summary | text):\n${done.map(noteLine).join('\n')}

Step back and reorganize it:
- Return a clean set of clusters that covers every id exactly once. Merge near-duplicates, split a cluster only if it has clearly become two areas of life. Keep good existing names.
- Return the connections that matter most across the whole notebook, including ones between distant dates (patterns, recurring themes, plans that were followed up or dropped). Up to ${Math.min(400, done.length * 3)} links.`,
    }],
  });
  const msg = await stream.finalMessage();
  return readJSON(msg);
}
