/**
 * Tests for the eval runner (evals/run.js). It is a script, so each test runs
 * it as a separate process and reads what it prints and writes.
 *
 * No real model is used. Without a key the runner is in demo mode. For the
 * live path a small stand-in for the model API listens on a free local port;
 * its verdicts are fixed here, so the numbers the runner must print are known.
 */
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { NOTES_VERSION } from '../server/notes.js';
import { PROMPT_VERSION } from '../server/prompts.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const golden = JSON.parse(readFileSync(path.join(root, 'evals', 'golden.json'), 'utf8'));
const cases = JSON.parse(readFileSync(path.join(root, 'evals', 'cases.json'), 'utf8'));

/** Runs the eval with the given flags and only the given environment, so a key on this machine cannot leak in. */
const runEval = (flags, env = {}) =>
  new Promise((resolve) => {
    execFile(process.execPath, ['evals/run.js', ...flags], { cwd: root, env: { PATH: process.env.PATH, ...env } }, (error, stdout, stderr) =>
      resolve({ code: error ? error.code : 0, lines: stdout.trimEnd().split('\n'), stderr }),
    );
  });

const lineThatStarts = (lines, start) => lines.find((line) => line.startsWith(start));
const SUMMARY = /^Summary: \d+\/\d+ passed {2}· {2}repairs: \d+ {2}· {2}avg: \d+ms( {2}· {2}skipped: \d+ \(need a model\))?$/;

test('the labelled sentences: 24 turns that are valid, half right and half with one error', () => {
  assert.equal(golden.length, 24);
  assert.equal(new Set(golden.map((c) => c.id)).size, 24);
  assert.equal(golden.filter((c) => c.label === 'correct').length, 12);
  assert.equal(golden.filter((c) => c.label === 'error').length, 12);
  assert.deepEqual([...new Set(golden.map((c) => c.learner.learns))].sort(), ['de', 'es', 'fr', 'hi', 'ja']);
  for (const c of golden) {
    assert.ok(c.message.trim() && c.why.trim(), c.id);
    // The turn before the learner's message is the other person's, or the learner opens the scene.
    assert.ok(c.history.length === 0 || c.history.at(-1).role === 'them', c.id);
    assert.ok(c.history.every((turn, i) => i === 0 || turn.role !== c.history[i - 1].role), `${c.id}: the speakers alternate`);
  }
});

test('demo mode with --no-write: the three lines are printed, the Summary line is last, nothing is written', async () => {
  const files = ['report.md', 'history.jsonl'].map((name) => path.join(root, 'evals', name));
  const before = files.map((file) => (existsSync(file) ? statSync(file).mtimeMs : null));

  const { code, lines } = await runEval(['--no-write']);
  assert.equal(code, 0);
  assert.equal(lines[0], `Parlance Eval  ·  mode: demo  ·  model: scripted demo  ·  prompt: ${PROMPT_VERSION}  ·  notes: ${NOTES_VERSION}`);
  assert.match(lines.at(-1), SUMMARY, 'other scripts read the last line');
  const needModel = cases.filter((c) => c.task === 'ask' || c.task === 'say').length;
  assert.equal(lines.at(-1), `Summary: ${cases.length - needModel}/${cases.length - needModel} passed  ·  repairs: 0  ·  avg: ${lines.at(-1).match(/avg: (\d+)ms/)[1]}ms  ·  skipped: ${needModel} (need a model)`);

  assert.match(lineThatStarts(lines, 'Retrieval: '), /^Retrieval: hit@2 \d+\/\d+ \(\d+%\)$/);
  // The other side of retrieval: how many of the course's own sentences bring up a note with no question at all.
  assert.match(lineThatStarts(lines, 'A phrase alone brings up a note for '), /^A phrase alone brings up a note for \d+\/\d+ \(\d+%\) of the course's sentences$/);
  assert.equal(lineThatStarts(lines, 'Corrections: '), 'Corrections: skipped (needs a model; the scripted partner only knows its own lines)');
  assert.match(lineThatStarts(lines, 'Model calls: '), /^Model calls: none /);
  assert.equal(lineThatStarts(lines, 'Report: '), 'Report: not written (--no-write)');
  for (const id of ['ask-notes-es-por-para', 'ask-notes-hi-polite', 'ask-notes-outside', 'ask-notes-beside', 'ask-notes-again']) {
    assert.ok(lines.some((line) => line.startsWith('SKIP') && line.includes(id)), `${id} needs a model`);
  }

  // The retrieval line is counted from the misses listed under it.
  const [, hits, total, share] = lineThatStarts(lines, 'Retrieval: ').match(/(\d+)\/(\d+) \((\d+)%\)/).map(Number);
  assert.equal(total - hits, lines.filter((line) => line.startsWith('      miss  ')).length);
  assert.equal(share, Math.round((100 * hits) / total));
  assert.ok(total >= 24 && total <= 32);

  assert.deepEqual(
    files.map((file) => (existsSync(file) ? statSync(file).mtimeMs : null)),
    before,
    'neither file was touched',
  );
});

test('a run writes report.md and one history line, and reads a history file that is partly broken', async () => {
  const out = mkdtempSync(path.join(os.tmpdir(), 'parlance-eval-'));
  try {
    const report = () => readFileSync(path.join(out, 'report.md'), 'utf8');
    const history = () => readFileSync(path.join(out, 'history.jsonl'), 'utf8');

    // No history file yet.
    const first = await runEval([`--out=${out}`]);
    assert.equal(first.code, 0);
    assert.match(first.lines.at(-1), SUMMARY);
    assert.match(lineThatStarts(first.lines, 'Report: '), /report\.md {2}· {2}earlier runs in the history: 0$/);
    assert.match(report(), /^# Parlance eval report\n\n\d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC · mode: demo · model: scripted demo · prompt \S+ · notes \S+\n/);
    assert.ok(report().includes(`prompt ${PROMPT_VERSION} · notes ${NOTES_VERSION}`));
    assert.match(report(), /\| Cases passed \| \d+\/\d+ \(\d+ skipped: they need a model\) \|/);
    assert.match(report(), /\| Retrieval \| hit@2 \d+\/\d+ \(\d+%\) \|/);
    assert.match(report(), /\| Corrections \| skipped \(needs a model\) \|/);
    assert.match(report(), /\| Latency p50 \/ p95 \| not measured \(no model calls\) \|/);
    assert.match(report(), /## History\n\nNo earlier runs\.\n/);
    assert.match(report(), /\nNot measured in this run: everything that needs a model\./);
    assert.equal(history().trimEnd().split('\n').length, 1);
    const entry = JSON.parse(history());
    assert.deepEqual(Object.keys(entry), ['at', 'mode', 'model', 'promptVersion', 'notesVersion', 'cases', 'retrieval', 'offered', 'corrections', 'calls']);
    assert.equal(entry.corrections, null, 'not measured is not zero');
    assert.deepEqual([entry.calls.count, entry.calls.p50, entry.calls.p95], [0, null, null]);

    // A line that is not JSON, one that is JSON but not a run, and a last line that was cut off without a line break.
    writeFileSync(path.join(out, 'history.jsonl'), `${history()}not json at all\n{"note":"not a run"}\n{"at":"2026-01-01T00:00:00.000Z","cases":{"passed":1,"ra`);
    const second = await runEval([`--out=${out}`]);
    assert.equal(second.code, 0);
    assert.match(lineThatStarts(second.lines, 'Report: '), /earlier runs in the history: 1$/);
    assert.match(report(), /\| Date \(UTC\) \| Model \| Prompt \| Passed \| Retrieval \| Corrections \| p50 \|\n\| --- \|/);
    const rows = report().split('## History')[1].split('\n').filter((line) => /^\| \d{4}-/.test(line));
    assert.equal(rows.length, 1, 'the one earlier run that could be read');
    assert.match(rows[0], /\| scripted demo \| \S+ \| \d+\/\d+ \| \d+\/\d+ \| skipped \| - \|$/);
    assert.equal(JSON.parse(history().trimEnd().split('\n').at(-1)).mode, 'demo', 'the new run is on a line of its own');

    // Fifteen rows at most, the newest first.
    const old = Array.from({ length: 20 }, (_, i) => JSON.stringify({ ...entry, at: `2026-01-${String(i + 1).padStart(2, '0')}T08:00:00.000Z`, model: `model-${i + 1}` }));
    writeFileSync(path.join(out, 'history.jsonl'), `${old.join('\n')}\n`);
    await runEval([`--out=${out}`]);
    const table = report().split('## History')[1].split('\n').filter((line) => /^\| \d{4}-/.test(line));
    assert.equal(table.length, 15);
    assert.match(table[0], /^\| 2026-01-20 08:00 \| model-20 \|/);
    assert.match(table[14], /^\| 2026-01-06 08:00 \| model-6 \|/);
    assert.equal(history().trimEnd().split('\n').length, 21);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

/**
 * A stand-in for the model API on a free local port. `flags(said)` says which learner sentences it "corrects".
 * The first `busy` requests are refused with 429, the way an API answers at its rate limit.
 */
async function standIn({ flags = () => false, busy = 0 } = {}) {
  let asked = 0;
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      asked += 1;
      if (asked <= busy) {
        res.writeHead(429, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: { message: 'Rate limit reached.' } }));
        return;
      }
      const { messages } = JSON.parse(body);
      const system = messages[0].content;
      const last = messages.at(-1).content;
      let reply;
      if (system.includes('"answer": string')) {
        const cited = last.match(/\[((?:es|fr|de|it|pt|hi|ja|en)-[a-z0-9-]+)\]/);
        reply = { answer: 'A short answer.', examples: [{ text: 'नमस्ते こんにちは', roman: 'namaste konnichiwa', meaning: 'hello' }], tip: '', sources: cited ? [cited[1], 'xx-made-up'] : ['es-ser-estar'] };
      } else if (system.includes('"phrase": {')) {
        reply = { phrase: { text: 'नमस्ते こんにちは', roman: 'namaste konnichiwa', meaning: 'cuenta' }, literal: '', note: '', alternatives: [] };
      } else if (system.includes('"summary": string')) {
        reply = { summary: 'Fine.', strengths: [], fixes: [{ turn: 1, why: 'Because.' }], next: null };
      } else {
        const said = last.match(/<learner>([\s\S]*)<\/learner>/)?.[1] ?? '';
        reply = { feedback: { corrected: flags(said) ? `${said} (corrected)` : said, note: '' }, reply: 'Vale.', romanization: '', translation: 'OK.', hint: null, done: false };
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(reply) } }], usage: { prompt_tokens: 300, completion_tokens: 50 } }));
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    env: { LLM_API_KEY: 'stand-in-key-123', LLM_BASE_URL: `http://127.0.0.1:${server.address().port}/v1`, LLM_MODEL: 'stand-in-1' },
    asked: () => asked,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

test('with a model: the correction eval counts accuracy, precision, recall and invented corrections, and the calls are measured', async () => {
  // The stand-in flags every sentence labelled as an error except one, and "corrects" one sentence that was right.
  const missed = golden.find((c) => c.label === 'error');
  const invented = golden.find((c) => c.label === 'correct');
  const flags = (said) => golden.some((c) => c.message === said && (c.label === 'error' ? c !== missed : c === invented));

  const model = await standIn({ flags });
  const out = mkdtempSync(path.join(os.tmpdir(), 'parlance-eval-'));
  try {
    const { lines } = await runEval([`--out=${out}`], model.env);
    assert.match(lines[0], /mode: live {2}· {2}model: stand-in-1/);
    assert.match(lines.at(-1), SUMMARY);
    assert.ok(!lines.some((line) => line.startsWith('WAIT')), 'nothing was waited for');

    // 11 of 12 errors flagged, 1 of 12 right sentences flagged: 22 of 24 agree, precision and recall are both 11/12.
    assert.equal(lineThatStarts(lines, 'Corrections: '), 'Corrections: accuracy 22/24 (92%)  ·  precision 0.92  ·  recall 0.92  ·  invented: 1');
    assert.ok(lines.includes(`      invented  ${invented.id}  "${invented.message}" -> "${invented.message} (corrected)"`));
    assert.ok(lines.includes(`      missed    ${missed.id}  "${missed.message}" (${missed.why})`));
    assert.equal(lines.filter((line) => /^ {6}(invented|missed|failed) /.test(line)).length, 2, 'every disagreement is listed, and nothing else');

    // The cases about the course notes: the cited note comes back, a made-up id does not, and the repeat is answered from the cache.
    const result = (id) => lines.find((line) => line.includes(` ${id} `));
    assert.match(result('ask-notes-es-por-para'), /^PASS .* sources: es-por-para$/);
    assert.match(result('ask-notes-hi-polite'), /^PASS .* sources: hi-aap-tum-tu$/);
    assert.match(result('ask-notes-outside'), /^PASS .* sources: none$/);
    assert.match(result('ask-notes-again'), /^PASS .* sources: es-por-para, from the cache$/);
    // The stand-in names whatever note it was sent. For this question the note is beside the point, and the eval says so.
    assert.match(result('ask-notes-beside'), /^FAIL .* sources: en-do-does$/);
    assert.equal(lines[lines.indexOf(result('ask-notes-beside')) + 1], '      not true: the answer names the expected course notes');

    // Every call but the one from the cache reached the stand-in, with its fixed token counts.
    const made = cases.length - 1 + golden.length;
    const numbers = lineThatStarts(lines, 'Model calls: ');
    assert.match(numbers, new RegExp(`^Model calls: ${made}  ·  p50 \\d+ms  ·  p95 \\d+ms  ·  tokens in ${made * 300} \\(300/call\\), out ${made * 50} \\(50/call\\)  ·  repairs 0  ·  from cache 1$`));
    const [p50, p95] = numbers.match(/p50 (\d+)ms {2}· {2}p95 (\d+)ms/).slice(1).map(Number);
    assert.ok(p50 <= p95);

    const report = readFileSync(path.join(out, 'report.md'), 'utf8');
    assert.match(report, /mode: live · model: stand-in-1/);
    assert.match(report, /\| Corrections: accuracy \| 22\/24 \(92%\) \|/);
    assert.match(report, /\| Corrections: precision \/ recall of "flags an error" \| 0\.92 \/ 0\.92 \|/);
    assert.match(report, /\| Corrections: invented \(a correct sentence was corrected\) \| 1 \|/);
    assert.match(report, new RegExp(`\\| Latency p50 / p95 \\| ${p50}ms / ${p95}ms over ${made} model calls \\|`));
    assert.match(report, /\| Answers from the cache \| 1 \|/);
    assert.ok(report.includes(`- invented ${invented.id} `) && report.includes(`- missed ${missed.id} `));
    assert.match(report, /\nNot measured in this run: whether an explanation is good/);

    const entry = JSON.parse(readFileSync(path.join(out, 'history.jsonl'), 'utf8'));
    assert.deepEqual(entry.corrections, { total: 24, judged: 24, agreed: 22, accuracy: 0.92, precision: 0.92, recall: 0.92, invented: 1, missed: 1, failed: 0 });
    assert.deepEqual(entry.calls.tokens, { input: made * 300, output: made * 50 });
    assert.equal(entry.calls.cached, 1);
  } finally {
    rmSync(out, { recursive: true, force: true });
    await model.close();
  }
});

test('a model API that is busy at first: the runner waits, asks again, and counts only the calls that were answered', async () => {
  const model = await standIn({ busy: 2 });
  try {
    const { lines } = await runEval(['--no-write', '--busy-wait=0,0'], model.env);
    assert.match(lines.at(-1), SUMMARY);

    // Two refusals, two waits, and then the first case is answered.
    assert.equal(lines.filter((line) => line === 'WAIT  the model API is busy: asking again in 0s').length, 2);
    assert.ok(!lines.some((line) => line.includes('stays busy')), 'it did not give up');
    assert.ok(!lines.some((line) => line.startsWith('ERR')), 'no case was lost to the rate limit');
    assert.ok(lines.findLastIndex((line) => line.startsWith('WAIT')) < lines.findIndex((line) => /^(PASS|FAIL) /.test(line)), 'the waits came before the first result');

    const made = cases.length - 1 + golden.length;
    assert.match(lineThatStarts(lines, 'Model calls: '), new RegExp(`^Model calls: ${made}  ·  .*  ·  from cache 1  ·  waits for a busy API: 2$`));
    assert.match(lineThatStarts(lines, 'Corrections: '), /^Corrections: accuracy \d+\/24 /, 'all 24 sentences were judged');
    assert.equal(model.asked(), made + 2, 'the two refused requests were made again');
  } finally {
    await model.close();
  }
});

test('a model API that stays busy: one round of waiting, then every call is made once, and nothing is reported as measured', async () => {
  const model = await standIn({ busy: Infinity });
  const out = mkdtempSync(path.join(os.tmpdir(), 'parlance-eval-'));
  try {
    const { code, lines } = await runEval([`--out=${out}`, '--busy-wait=0'], model.env);
    assert.equal(code, 1);
    assert.equal(lines.at(-1), `Summary: 0/${cases.length} passed  ·  repairs: 0  ·  avg: 0ms`);

    // The first case waits once and gives up; a quota for the day would not come back, so nothing after it waits.
    assert.equal(lines.filter((line) => line.startsWith('WAIT')).length, 1);
    assert.equal(lines.filter((line) => line.includes('the model API stays busy')).length, 1);
    assert.equal(lines.filter((line) => line.startsWith('ERR')).length, cases.length);
    assert.equal(model.asked(), cases.length + 1 + golden.length);

    // No sentence was judged: that is "not measured", not an accuracy of 0%. The reason is given once.
    assert.equal(lineThatStarts(lines, 'Corrections: '), 'Corrections: not measured (all 24 calls failed)');
    const failed = lines.filter((line) => /^ {6}failed /.test(line));
    assert.equal(failed.length, 1);
    assert.match(failed[0], /The model API is busy or out of quota/);
    assert.equal(lineThatStarts(lines, 'Model calls: '), 'Model calls: none was answered, so there is no latency and there are no tokens to report  ·  waits for a busy API: 1');

    const report = readFileSync(path.join(out, 'report.md'), 'utf8');
    assert.match(report, new RegExp(`\\| Cases passed \\| 0/${cases.length} \\|`));
    assert.match(report, /\| Corrections \| not measured \(all 24 calls failed\) \|/);
    assert.match(report, /\| Latency p50 \/ p95 \| not measured \(no model call was answered\) \|/);
    assert.match(report, /\nWhy the corrections were not measured:\n\n- failed \S+ The model API is busy or out of quota/);
    assert.match(report, /\nNot measured in this run: everything that needs a model\. No call to the model was answered/);
    assert.match(report, /\| Retrieval \| hit@2 \d+\/\d+ \(\d+%\) \|/, 'retrieval needs no model and is still measured');

    const entry = JSON.parse(readFileSync(path.join(out, 'history.jsonl'), 'utf8'));
    assert.equal(entry.corrections, null, 'not measured is not zero');
    assert.deepEqual([entry.mode, entry.cases.passed, entry.calls.count, entry.calls.p50], ['live', 0, 0, null]);
  } finally {
    rmSync(out, { recursive: true, force: true });
    await model.close();
  }
});
