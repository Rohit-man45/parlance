/**
 * Agentic Language Coach + Learner-Memory RAG.
 *
 * Gives the AI tutor three focused tools it can invoke autonomously:
 *   - search_course_notes   on-demand RAG lookup over Parlance's grammar/usage notes
 *   - save_phrase           queues a phrase to be saved into the learner's SRS deck
 *   - recommend_situation   picks the next practice situation for the learner's level
 *
 * Also performs lightweight token-overlap RAG over the learner's own saved/weak
 * phrases (`memory.cards`) so coaching stays grounded in what they actually know.
 */
import { SCENARIOS, languageByCode, normalise } from '../shared/index.js';
import { untag } from './prompts.js';
import { retrieveNotes } from './retrieve.js';

export const COACH_TOOLS = [
  {
    type: 'function',
    function: {
      name: 'search_course_notes',
      description: 'Search Parlance course grammar and usage notes for the language being learned.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Topic, word, or grammar question to look up' },
        },
        required: ['query'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'save_phrase',
      description: 'Save a useful target-language phrase into the learner flashcard deck for spaced repetition.',
      parameters: {
        type: 'object',
        properties: {
          text: { type: 'string', description: 'Phrase in the target language' },
          meaning: { type: 'string', description: 'Short meaning in the language the learner speaks' },
          roman: { type: 'string', description: 'Latin-script pronunciation if non-Latin script, otherwise empty string' },
        },
        required: ['text', 'meaning'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'recommend_situation',
      description: 'Pick the next uncompleted real-life practice situation suited to the learner level.',
      parameters: {
        type: 'object',
        properties: {
          level: { type: 'string', enum: ['A1', 'A2', 'B1'], description: 'Preferred CEFR level' },
        },
      },
    },
  },
];

/**
 * Lightweight RAG over the learner's saved phrases: ranks by token overlap with
 * the question and slightly prioritizes phrases the learner missed before.
 */
export function selectMemory({ cards = [], query = '', limit = 5 }) {
  if (!cards.length || limit <= 0) return [];
  const tokens = normalise(query).split(/\s+/).filter((t) => t.length >= 2);
  return cards
    .map((card) => {
      const hay = `${normalise(card.text)} ${normalise(card.meaning)} ${normalise(card.roman || '')}`;
      let score = card.lapses > 0 ? 0.5 : 0;
      for (const tok of tokens) {
        if (hay.includes(tok)) score += 1;
      }
      return { card, score };
    })
    .filter((entry) => entry.score > 0 || tokens.length === 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ card }) => ({ text: card.text, meaning: card.meaning, roman: card.roman || '' }));
}

export async function runCoach({ client, learner, message, history = [], memory = {}, retrieve = retrieveNotes }) {
  const speaks = languageByCode(learner.speaks);
  const learns = languageByCode(learner.learns);
  const relevantCards = selectMemory({ cards: memory.cards ?? [], query: message, limit: 5 });
  const doneSet = new Set(memory.done ?? []);

  const actions = [];
  const citedNotes = new Map();
  const toolCalls = [];

  const executeTool = async (name, args) => {
    if (name === 'search_course_notes') {
      const query = String(args?.query || message).slice(0, 200);
      const found = retrieve({ learns: learner.learns, question: query, limit: 3 });
      for (const note of found) citedNotes.set(note.id, { id: note.id, title: note.title });
      const result = { notes: found.map(({ id, title, text }) => ({ id, title, text })) };
      toolCalls.push({ name, args: { query }, count: found.length });
      return result;
    }

    if (name === 'save_phrase') {
      const phrase = {
        text: String(args?.text || '').trim().slice(0, 200),
        meaning: String(args?.meaning || '').trim().slice(0, 240),
        roman: String(args?.roman || '').trim().slice(0, 240),
      };
      if (!phrase.text || !phrase.meaning) return { saved: false, reason: 'missing text or meaning' };
      actions.push({ type: 'save_phrase', phrase });
      toolCalls.push({ name, args: phrase });
      return { saved: true, phrase };
    }

    if (name === 'recommend_situation') {
      const wantLevel = args?.level || learner.level;
      const candidate =
        SCENARIOS.find((s) => s.level === wantLevel && !doneSet.has(s.id)) ??
        SCENARIOS.find((s) => !doneSet.has(s.id)) ??
        SCENARIOS[0];
      const result = candidate
        ? { id: candidate.id, level: candidate.level, title: candidate.title?.en || candidate.id }
        : { id: null };
      if (result.id) actions.push({ type: 'recommend_situation', scenario: result });
      toolCalls.push({ name, args: { level: wantLevel }, result: result.id });
      return result;
    }

    return { error: `Unknown tool: ${name}` };
  };

  const memoryLines = relevantCards.length
    ? relevantCards.map((c) => `- ${c.text}${c.roman ? ` (${c.roman})` : ''}: ${c.meaning}`).join('\n')
    : '(none yet)';

  const system = [
    `You are Parlance's Agentic Language Coach.`,
    `The learner speaks ${speaks?.english || learner.speaks} and is learning ${learns?.english || learner.learns} at level ${learner.level}.`,
    `Answer in ${speaks?.english || learner.speaks}, clearly and concisely in plain text (no markdown bold/code formatting).`,
    `Use search_course_notes when a grammar or usage question could match course notes.`,
    `Use save_phrase when teaching a key phrase worth remembering.`,
    `Use recommend_situation when suggesting what to practice next.`,
    `Learner saved phrases (RAG memory):\n${memoryLines}`,
    `Completed situations: ${doneSet.size} of ${SCENARIOS.length}.`,
  ].join('\n\n');

  const messages = [
    ...history.slice(-4).flatMap((pair) => [
      { role: 'user', content: `<user>${untag(pair.q)}</user>` },
      { role: 'assistant', content: untag(pair.a) },
    ]),
    { role: 'user', content: `<user>${untag(message)}</user>` },
  ];

  const out = await client.runAgent({
    system,
    messages,
    tools: COACH_TOOLS,
    executeTool,
    temperature: 0.3,
    maxSteps: 3,
  });

  return {
    answer: untag(out.text || '').trim(),
    actions,
    toolCalls,
    sources: [...citedNotes.values()],
    ms: out.ms,
    tokens: out.tokens,
  };
}
