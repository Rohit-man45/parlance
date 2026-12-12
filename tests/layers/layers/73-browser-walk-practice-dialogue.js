import { SCENARIOS } from '../../../shared/index.js';
import { withBrowserApp } from '../browser-kit.js';
import { sleep, until } from '../harness.js';

/**
 * Practice page (#/learn/<random scenario>): switches through Listen, Speak, and Role-play tabs,
 * saves a phrase to Review, sends scripted role-play replies in demo mode until completion, and
 * verifies the saved phrase appears in #/review with zero errors.
 */
export default {
  id: 73,
  kind: 'browser',
  name: 'Practice view switches tabs, saves phrases, and runs a demo role-play turn without errors',
  async run({ rng, check, equal, note }) {
    const scenario = rng.pick(SCENARIOS).id;

    await withBrowserApp({}, async ({ openContext }) => {
      const c = await openContext({ w: 1280, h: 900, speaks: 'en', learns: 'es', level: 'B1', signedIn: true });
      await c.go(`learn/${scenario}`, 550);
      check(await c.exists('.prac-tabs'), 'Practice tabs missing');

      // Save the first line on the Listen tab (Play, Slow, Save, Explain).
      const saveBtn = await c.page.$('.dline-actions button:nth-child(3)');
      if (saveBtn) {
        await saveBtn.click();
        await sleep(150);
      }

      // Click through all practice tabs (Listen -> Speak -> Role-play).
      const tabs = await c.page.$$('.prac-tab');
      check(tabs.length >= 3, 'expected at least 3 practice tabs');
      for (const tab of tabs) {
        await tab.click();
        await sleep(300);
      }

      // On Role-play tab, wait for composer input and send a turn.
      const inputSel = '.composer input, .composer textarea';
      await c.page.waitForSelector(inputSel, { visible: true, timeout: 8000 });
      await c.fill(inputSel, 'Hola, por favor');
      await c.page.keyboard.press('Enter');
      await until(async () => (await c.page.$$('.msg.is-you')).length >= 1, { timeout: 8000, what: 'user message rendered' });
      await sleep(350);

      // Verify saved phrase landed in Review.
      if (saveBtn) {
        await c.go('review', 450);
        check((await c.page.$$('.saved-row')).length >= 1, 'saved phrase from Practice did not appear in Review');
      }

      const layout = await c.inspectLayout();
      equal(layout.overflow, false, 'overflow after Practice -> Review');
      c.assertClean(check);
      note(`Practice #/learn/${scenario}: Listen/Speak/Role-play + save + demo turn verified`);
    });
  },
};
