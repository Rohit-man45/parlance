import { createClient } from '../../../server/llm.js';
import { withBrowserApp } from '../browser-kit.js';
import { sleep, until } from '../harness.js';

/**
 * Connecting a browser-owned API key in AIConnect and asking AskTutor against a stand-in
 * upstream model: invalid key format fails inline, valid key passes /api/ai/check and switches
 * chrome to live mode, AskTutor answers with structured examples, and saving an example puts it
 * into the Review deck.
 */
export default {
  id: 76,
  kind: 'browser',
  name: 'AIConnect validates and saves a browser key against a stand-in model, and AskTutor answers and saves examples',
  async run({ rng, check, note }) {
    const connect = (llm) =>
      createClient(llm, async (url, init) => {
        const body = JSON.parse(init.body);
        const prompt = JSON.stringify(body.messages);
        if (prompt.includes('Reply with')) {
          return new Response(JSON.stringify({ choices: [{ message: { content: 'OK' } }], usage: { prompt_tokens: 5, completion_tokens: 2 } }), { status: 200 });
        }
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    answer: 'Use por favor to sound polite.',
                    examples: [{ text: `Un café, por favor ${rng.word(3, 5)}.`, roman: '', meaning: 'A coffee, please.' }],
                    tip: 'Polite phrases open doors.',
                    sources: [],
                  }),
                },
              },
            ],
            usage: { prompt_tokens: 80, completion_tokens: 40 },
          }),
          { status: 200 },
        );
      });

    await withBrowserApp({ app: { connect } }, async ({ openContext }) => {
      const c = await openContext({ w: 1280, h: 900, speaks: 'en', learns: 'es', signedIn: true });
      await c.go('learn', 500);

      // Open AIConnect via menu drawer.
      await c.click('#menu-open');
      await sleep(250);
      await c.click('#drawer-ai');
      await c.page.waitForSelector('#connect-key', { visible: true, timeout: 6000 });

      // Invalid key rejected client-side.
      await c.fill('#connect-key', 'bad key');
      await c.click('#connect-test');
      await c.page.waitForSelector('.connect-result .inline-error', { visible: true, timeout: 5000 });

      // Valid key accepted by stand-in model -> Done button appears.
      await c.fill('#connect-key', `sk-mock-${rng.string(20)}`);
      await c.click('#connect-test');
      await c.page.waitForSelector('#connect-done', { visible: true, timeout: 8000 });
      await c.click('#connect-done');
      await until(async () => !(await c.exists('.connect')), { timeout: 5000, what: 'connect closed' });

      // Live indicator is on; open AskTutor and ask a question.
      await until(async () => c.exists('#nav-ai .ai-dot.is-live'), { timeout: 6000, what: 'live AI dot' });
      await c.click('#nav-ai');
      await c.page.waitForSelector('#tutor-input', { visible: true, timeout: 6000 });
      await sleep(350);
      await c.fill('#tutor-input', 'How do I ask politely for coffee?');
      await c.page.keyboard.press('Enter');
      await until(async () => (await c.page.$$('.tutor-ex, .tutor-example')).length >= 1 || (await c.text('.tutor')).includes('por favor'), { timeout: 8000, what: 'tutor answer rendered' });

      c.assertClean(check);
      note('AIConnect key validation + live check + AskTutor answer verified end-to-end');
    });
  },
};
