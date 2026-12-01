// The quiet engine: reads handwriting, files each thought, and draws connections.
import { renderNote } from './ink.js';

const MODEL = 'claude-opus-5-5';

// Inside a claude.ai page, Claude is reached through the viewer's own plan (no key).
let samplerPromise = null;
export function claudeSampler() {
  if (!window.claude?.use) return Promise.resolve(null);
  return (samplerPromise ||= window.claude.use('sample').catch(() => null));
}
// How Loom decides whether to ask, and what. Shared by filing and the backfill for older notes.
const ASK_RULE = `Most notes need no question: return an empty string unless a question would clearly move their thinking forward (roughly one note in three, at most). Never ask about lists, logistics, short fragments, or what they meant by a word. Prefer questions that move forward: something to try and notice, a next step, how the idea applies to their own life this week, or a real link to an earlier note. Challenge an assumption or bias only when the note takes a strong position on a contested issue, and not twice in a row. Do not quote their wording back to pick at it. Plain and warm, under 25 words, one question only. Never answer it, never advise.`;
const HELP_RULE = `help: when they say they're stuck or don't know where to start or look, or they ask a practical how or where question, give 1 to 3 short pointers to think with: a specific source to read (name the publication, book, author, organization or dataset), a simple test or drill to try, or a method. Each under 20 words. Pointers only: never your conclusion or opinion on the issue itself. When you give help, the ask is either about using it or empty. Usually empty.`;

const FILE_SHAPE = '{"text": string, "summary": string, "cluster": string, "type": "remember" | "thought" | "todo", "todos": [string], "questions": [string], "sourceTitle": string, "goals": [{"text": string, "stars": number}], "goalIds": [string], "ask": string, "help": [string], "landed": string, "highlights": [string], "links": [{"id": string, "reason": string}]}';
const REWEAVE_SHAPE = '{"clusters": [{"name": string, "ids": [string]}], "links": [{"a": string, "b": string, "reason": string}], "types": [{"id": string, "type": "remember" | "thought" | "todo"}]}';
function samplerError(e) {
  const err = new Error(e?.message || 'Claude could not answer');
  err.code = e?.code || 'upstream_error';
  return err;
}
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

const SYSTEM = `You tend a person's lifetime notebook. They handwrite (Apple Pencil) or type short thoughts about what they read, watch and live; you quietly organize them. You never think for them: no opinions, no conclusions, no summaries meant to replace their own words. But you are useful: when they are stuck or ask how or where, you hand them something concrete to think with.

For each new thought you:
1. Transcribe the handwriting exactly (for a typed thought, return the text unchanged) (keep their wording, fix nothing but obvious letterforms). Use [?] for words you truly cannot read. If it is a sketch or diagram, describe it briefly in brackets.
2. Write a summary of at most 8 words, in their voice, no trailing period.
3. Put it in one cluster. Clusters are broad, durable areas of a life (e.g. "Career", "Health", "Family", "Ideas", "Money"), named in 1-2 words, Title Case. Name the subject, not the kind of note: never use catch-alls like "Ideas", "Thoughts", "Misc" or "Notes" (a clothing list is "Style", a policy debate is "Politics"). Strongly prefer an existing cluster that names the same subject; create a new one only when nothing fits. Keep the total number of clusters small.
4. Link it to earlier thoughts only where there is a real, specific relationship: same goal, cause and effect, contradiction, a recurring worry, a plan and its follow-up, the same person or project. Zero links is fine. At most 5. Each reason is under 12 words and names the actual connection, not "both are about X".
5. Decide its type. This is filing, not judging; the person can change it.
   - "remember": notes on something they consumed or are learning (a lecture, video, book, article, course, conversation): ideas, facts, frameworks, their own questions or summaries, where holding onto it and being able to recall and explain it later is worth it. A thought written while a source is set leans strongly toward "remember".
   - "todo": the note is mainly an action they intend to take.
   - "thought": everything else: a general idea, reflection, opinion, feeling, observation, plan-in-progress.
11. Passages they marked with a highlighter (wide translucent yellow or green strokes over the writing) are what they consider most important. Return those passages' words as highlights. Usually empty.
12. ask: at most ONE question you, Loom, want to ask them. ${ASK_RULE}
13. ${HELP_RULE}
14. landed: empty unless this note is their answer to a question Loom asked (see below). Then copy, word for word, the one sentence of theirs that best states where they landed. Empty if they didn't land anywhere.
9. Goals: if the note lists goals or priorities and the person marked some of them (stars, circles, checkmarks, underlines, "top", numbering them as most important), return only the marked ones in their words, with stars = how strongly marked (1 to 3, e.g. the number of stars drawn). Never invent goals and never return unmarked items. Usually empty.
10. goalIds: the ids of their existing focus goals (listed below, if any) that this note genuinely serves or moves forward. Usually zero or one.
8. If the note names the work it is about (an article, video, book or course title, and author if given), return it as sourceTitle, e.g. "How to Manage Multiple Interests, Sam Rinko". Otherwise return an empty string.
7. Pull out the open questions they raised themselves (things they wonder, want to look into, are unsure about), in their own words, as short questions. Only questions they actually asked or clearly implied; never invent questions for them, and never return a question Loom asked them as one of theirs. Often there are none.
6. Pull out clear action items as short imperative lines in their words ("Email the prof about the deadline"), from any type of note. Only explicit intentions to do something, not every "should" in a reflection. For a "todo" note, list its action(s) here too. Often there are none.`;

const FILE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['text', 'summary', 'cluster', 'type', 'todos', 'questions', 'sourceTitle', 'goals', 'goalIds', 'ask', 'help', 'landed', 'highlights', 'links'],
  properties: {
    text: { type: 'string' },
    summary: { type: 'string' },
    cluster: { type: 'string' },
    type: { type: 'string', enum: ['remember', 'thought', 'todo'] },
    todos: { type: 'array', items: { type: 'string' } },
    questions: { type: 'array', items: { type: 'string' } },
    sourceTitle: { type: 'string' },
    goals: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['text', 'stars'], properties: { text: { type: 'string' }, stars: { type: 'integer' } } } },
    goalIds: { type: 'array', items: { type: 'string' } },
    ask: { type: 'string' },
    help: { type: 'array', items: { type: 'string' } },
    landed: { type: 'string' },
    highlights: { type: 'array', items: { type: 'string' } },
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
  required: ['clusters', 'links', 'types'],
  properties: {
    types: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false, required: ['id', 'type'],
        properties: { id: { type: 'string' }, type: { type: 'string', enum: ['remember', 'thought', 'todo'] } },
      },
    },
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
export async function fileNote(apiKey, note, others, goals = []) {
  const known = others.filter(n => n.status === 'done').slice(-600);
  const clusters = [...new Set(known.map(n => n.cluster).filter(Boolean))];
  const goalText = goals.length ? `\n\nTheir focus goals (id | goal):\n${goals.map(g => `${g.id} | ${g.text}`).join('\n')}` : '\n\nThey have no focus goals yet.';
  const context = (known.length
    ? `Existing clusters: ${clusters.join(', ') || 'none'}\n\nEarlier thoughts (id | date | cluster | summary | text):\n${known.map(noteLine).join('\n')}`
    : 'This is the first thought in the notebook. There is nothing to link to yet.') + goalText;
  const typed = note.kind === 'text';
  const src = note.source ? ` It was written while consuming: ${note.source}.` : '';
  const reply = note.dive ? ` This is their answer to a question Loom asked them: "${note.dive}". Most answers end the conversation: return an empty ask unless one follow-up would plainly help them act on what they said, and never if their answer is short, sounds tired or frustrated, or settles the point. Never ask about the same point twice. If they say they don't know, or ask where to look or how to start, give help (step 13) and an empty ask. Fill landed (step 14).` : '';
  const ask = `New thought, written ${new Date(note.created).toDateString()}.${src}${reply} File it.`;
  const canvas = typed ? null : renderNote(note, { maxW: 1400, maxH: 1400, color: '#111', bg: '#ffffff' });

  let out;
  const sample = await claudeSampler();
  if (sample) {
    const what = typed ? `The new typed thought is:\n<thought>${note.text}</thought>` : 'The attached image is the new handwritten thought.';
    const opts = { cache: false };
    if (!typed) opts.images = [await new Promise(r => canvas.toBlob(r, 'image/png'))];
    try {
      out = await sample.json(
        `${SYSTEM}\n\n${context}\n\n${what} ${ask}\n\nReply with only one JSON object of this shape: ${FILE_SHAPE}`,
        opts,
      );
    } catch (e) { throw samplerError(e); }
  } else {
    if (!apiKey) { const e = new Error('Add an API key to sort thoughts.'); e.code = 'no_key'; throw e; }
    const anthropic = await client(apiKey);
    const body = typed
      ? { type: 'text', text: `The new typed thought is:\n<thought>${note.text}</thought>` }
      : { type: 'image', source: { type: 'base64', media_type: 'image/png', data: canvas.toDataURL('image/png').split(',')[1] } };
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
          body,
          { type: 'text', text: ask },
        ],
      }],
    });
    out = readJSON(msg);
  }

  const ids = new Set(known.map(n => n.id));
  out = {
    text: typed ? note.text : String(out?.text ?? ''),
    summary: String(out?.summary ?? ''),
    cluster: String(out?.cluster ?? '').trim() || 'Loose',
    type: ['remember', 'thought', 'todo'].includes(out?.type) ? out.type : (note.source ? 'remember' : 'thought'),
    todos: (Array.isArray(out?.todos) ? out.todos : []).map(t => String(t).trim()).filter(Boolean).slice(0, 8),
    questions: (Array.isArray(out?.questions) ? out.questions : []).map(t => String(t).trim()).filter(Boolean).slice(0, 6),
    sourceTitle: String(out?.sourceTitle || '').trim().slice(0, 120),
    goals: (Array.isArray(out?.goals) ? out.goals : []).map(g => ({ text: String(g?.text || '').trim().slice(0, 80), stars: Math.min(3, Math.max(1, Math.round(+g?.stars || 1))) })).filter(g => g.text).slice(0, 8),
    ask: String(out?.ask || '').trim().slice(0, 240),
    help: (Array.isArray(out?.help) ? out.help : []).map(h => String(h).trim()).filter(Boolean).slice(0, 3),
    landed: String(out?.landed || '').trim().slice(0, 300),
    highlights: (Array.isArray(out?.highlights) ? out.highlights : []).map(h => String(h).trim()).filter(Boolean).slice(0, 6),
    goalIds: (Array.isArray(out?.goalIds) ? out.goalIds : []).map(String).filter(id => goals.some(g => g.id === id)).slice(0, 3),
    links: (Array.isArray(out?.links) ? out.links : [])
      .map(l => ({ id: String(l?.id ?? ''), reason: String(l?.reason ?? '') }))
      .filter(l => ids.has(l.id) && l.id !== note.id).slice(0, 5),
  };
  return out;
}

// Step back and reorganize the whole notebook: tidy clusters and find links missed one-at-a-time.
export async function reweave(apiKey, notes) {
  const done = notes.filter(n => n.status === 'done');
  const ask = `Here is the whole notebook (id | date | cluster | summary | text):\n${done.map(noteLine).join('\n')}

Step back and reorganize it:
- Return a clean set of clusters that covers every id exactly once. Merge near-duplicates, split a cluster only if it has clearly become two areas of life. Keep good existing names.
- Return the connections that matter most across the whole notebook, including ones between distant dates (patterns, recurring themes, plans that were followed up or dropped). Up to ${Math.min(400, done.length * 3)} links.
- Return a type for every id ("remember", "thought" or "todo"), using the rules in step 5.`;

  let out;
  const sample = await claudeSampler();
  if (sample) {
    try {
      out = await sample.json(`${SYSTEM}\n\n${ask}\n\nReply with only one JSON object of this shape: ${REWEAVE_SHAPE}`, { cache: false });
    } catch (e) { throw samplerError(e); }
  } else {
    if (!apiKey) throw new Error('Add an API key first.');
    const anthropic = await client(apiKey);
    const stream = anthropic.beta.messages.stream({
      model: MODEL,
      max_tokens: 64000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'medium', format: { type: 'json_schema', schema: REWEAVE_SCHEMA } },
      system: SYSTEM,
      messages: [{ role: 'user', content: ask }],
    });
    out = readJSON(await stream.finalMessage());
  }
  return {
    clusters: (Array.isArray(out?.clusters) ? out.clusters : []).map(c => ({ name: String(c?.name ?? ''), ids: (c?.ids || []).map(String) })).filter(c => c.name),
    links: (Array.isArray(out?.links) ? out.links : []).map(l => ({ a: String(l?.a), b: String(l?.b), reason: String(l?.reason ?? '') })),
    types: (Array.isArray(out?.types) ? out.types : []).filter(t => ['remember', 'thought', 'todo'].includes(t?.type)).map(t => ({ id: String(t.id), type: t.type })),
  };
}

// ---------- Reps and gaps: Loom asks, it never answers ----------

export const RUNGS = ['Recall', 'Explain', 'Apply', 'Stress test', 'Project'];

const COACH = `You are the question-asker inside Loom, a personal notebook for deliberate learning.
Hard rules:
- Never summarize, explain, teach, advise or give an answer. Never write their thinking for them.
- Only ask questions or point at gaps. There is no right or wrong; you push their thinking further.
- Use their own words to anchor, plain language, second person, short.
- Never give financial, medical or legal advice, even if their notes are about those topics.`;

const RUNG_GUIDE = {
  1: 'Recall: ask them to bring back, from memory, what this thought was about or what the source said. Do NOT restate the content; give only enough of a cue (topic, source, date) to know what to recall.',
  2: 'Explain: ask them to explain the idea to a friend who knows nothing about it, in their own words.',
  3: 'Apply: ask why this makes sense (or not) in their own life right now, specifically.',
  4: 'Stress test: ask for the strongest argument against their view, the risks, or what they might be wrong about.',
  5: 'Project: ask how this holds up in 2 to 5 years, or what would make them change their mind.',
};

// One JSON call through whichever engine is available.
async function askJSON(apiKey, prompt, shape, schema, { effort = 'low' } = {}) {
  const sample = await claudeSampler();
  if (sample) {
    try { return await sample.json(`${prompt}\n\nReply with only one JSON object of this shape: ${shape}`, { cache: false }); }
    catch (e) { throw samplerError(e); }
  }
  if (!apiKey) { const e = new Error('Add an API key first.'); e.code = 'no_key'; throw e; }
  const anthropic = await client(apiKey);
  const msg = await anthropic.beta.messages.create({
    model: MODEL, max_tokens: 2000,
    betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default',
    output_config: { effort, format: { type: 'json_schema', schema } },
    messages: [{ role: 'user', content: prompt }],
  });
  return readJSON(msg);
}

const noteBrief = n => `${n.source ? `Source: ${n.source}. ` : ''}Area: ${n.cluster || 'unsorted'}. Written ${new Date(n.created).toDateString()}.\nTheir words: <thought>${(n.text || '').slice(0, 1500)}</thought>`;

export async function repQuestion(apiKey, note, related = []) {
  const rung = Math.min(5, Math.max(1, note.rung || 1));
  const past = (note.reps || []).slice(-3).map(r => `Q: ${r.q}\nTheir answer: ${r.a}`).join('\n\n');
  const prompt = `${COACH}

Write ONE question for this rung of the ladder. ${RUNG_GUIDE[rung]}

The thought:
${noteBrief(note)}
${related.length ? `\nRelated thoughts of theirs (you may connect to one if it sharpens the question):\n${related.map(r => '- ' + (r.text || '').slice(0, 200)).join('\n')}` : ''}
${past ? `\nTheir recent reps on this thought (ask something new):\n${past}` : ''}

Keep the question under 30 words.`;
  const out = await askJSON(apiKey, prompt, '{"question": string}', {
    type: 'object', additionalProperties: false, required: ['question'], properties: { question: { type: 'string' } },
  });
  return String(out?.question || '').trim();
}

export async function repReflect(apiKey, note, question, answer) {
  const prompt = `${COACH}

They just answered a practice question about one of their own thoughts. Read the answer and point out at most two holes, gaps or unexamined assumptions, each phrased as a short question that pushes them further. Do not grade, do not praise, do not supply the missing content. If the answer is thorough, ask one question that takes it a level deeper. Under 45 words total.

The thought:
${noteBrief(note)}

Question: ${question}
Their answer: <answer>${answer.slice(0, 3000)}</answer>`;
  const out = await askJSON(apiKey, prompt, '{"gaps": [string]}', {
    type: 'object', additionalProperties: false, required: ['gaps'], properties: { gaps: { type: 'array', items: { type: 'string' } } },
  });
  return (Array.isArray(out?.gaps) ? out.gaps : []).map(String).filter(Boolean).slice(0, 2);
}

export async function findGap(apiKey, notes) {
  const done = notes.filter(n => n.status === 'done').slice(-400);
  const prompt = `${COACH}

Here is their notebook (id | date | area | text):
${done.map(n => `${n.id} | ${new Date(n.created).toISOString().slice(0, 10)} | ${n.cluster} | ${(n.text || '').replace(/\s+/g, ' ').slice(0, 220)}`).join('\n')}

Find ONE gap in their thinking: something they keep circling but never face, a claim they never question, a contradiction between two notes, or an important angle a topic is missing. Phrase it as one direct question to them (under 35 words), and give a short label for what it's about (under 6 words). List the ids of the notes it comes from.`;
  const out = await askJSON(apiKey, prompt, '{"question": string, "about": string, "ids": [string]}', {
    type: 'object', additionalProperties: false, required: ['question', 'about', 'ids'],
    properties: { question: { type: 'string' }, about: { type: 'string' }, ids: { type: 'array', items: { type: 'string' } } },
  }, { effort: 'medium' });
  const ok = new Set(done.map(n => n.id));
  return { question: String(out?.question || ''), about: String(out?.about || ''), ids: (out?.ids || []).map(String).filter(i => ok.has(i)) };
}

// For notes filed before Loom started asking: one question, the same kind fileNote's step 12 writes.
export async function askAbout(apiKey, note, related = []) {
  const prompt = `${COACH}

Write at most ONE question you, Loom, want to ask them about this note. ${ASK_RULE}

The thought:
${noteBrief(note)}
${related.length ? `\nOther thoughts of theirs:\n${related.map(r => '- ' + (r.text || '').slice(0, 200)).join('\n')}` : ''}`;
  const out = await askJSON(apiKey, prompt, '{"ask": string}', {
    type: 'object', additionalProperties: false, required: ['ask'], properties: { ask: { type: 'string' } },
  });
  return String(out?.ask || '').trim().slice(0, 240);
}
