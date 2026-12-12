# Parlance eval report

2026-12-02 14:46 UTC · mode: demo · model: scripted demo · prompt 2026-12-02.2 · notes 2026-12-02.1

## This run

| Measure | Result |
| --- | --- |
| Cases passed | 7/7 (16 skipped: they need a model) |
| Retrieval | hit@2 27/32 (84%) |
| A phrase alone brings up a note for | 147/696 (21%) of the course's sentences |
| Corrections | skipped (needs a model) |
| Latency p50 / p95 | not measured (no model calls) |
| Tokens | not measured (no model calls) |
| Repairs | not measured (no model calls) |
| Answers from the cache | 0 |

Retrieval misses:

- es-politely (wanted es-tu-usted, got nothing)
- fr-hinglish-questions (wanted fr-est-ce-que, got nothing)
- de-verb-second (wanted de-verb-second, got nothing)
- en-hindi-polite (wanted en-could-would, got nothing)
- en-nothing (wanted nothing, got en-do-does)

## History

| Date (UTC) | Model | Prompt | Passed | Retrieval | Corrections | p50 |
| --- | --- | --- | --- | --- | --- | --- |
| 2026-12-02 11:21 | scripted demo | 2026-12-02.2 | 7/7 | 27/32 | skipped | - |
| 2026-12-02 10:46 | scripted demo | 2026-12-02.1 | 7/7 | 27/32 | skipped | - |
| 2026-12-02 10:33 | scripted demo | 2026-12-02.1 | 7/7 | 27/32 | skipped | - |

Not measured in this run: everything that needs a model. That is the 16 question and "how do I say this?" cases, the correction eval (24 labelled sentences), latency, tokens and repairs. The cases that ran were answered by the scripted partner, so they say nothing about a real model. Retrieval needs no model and was measured.
