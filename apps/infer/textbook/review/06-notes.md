# Review notes for Chapters 14 to 20: what the revision changes, and what it keeps

From `05-chapters-14-to-20.md` (4 high, 25 medium, 10 low findings, one reader, the first drafts). The findings use the section
numbers of the drafts. The table uses the new ones.

## The four high ones

| finding | change |
|---|---|
| 17-1 | Attention has a section of its own (§17.2). It computes one new row for three places by hand, in six frames, and then says in three points how the real network differs. Question, key, value, softmax, mask and the division by √16 are explained there. New sketch *Three places*. |
| 19-1 | The kernel of attention is shown as 13 lines of plain JavaScript for one place and one head (`newRow`). A check compares it with the operation. The vector version and the pattern stay in `lib/attend.js`. |
| 16-1 | The table of §16.5 has the rates with recorded orders beside those without, and the text says that recording alone brings a factor of thirteen, and that a batch of 64 then brings nine instead of over forty. |
| W-1 | §20.9 builds a server: one engine file, a context for each thread, one queue, requests at random times, and one number. On paper 4,400 and 11,000 requests per second within 1 ms, measured 1,500 and 4,000. The text says why. §20.11 has the table of which program builds an engine for which network, and *one compiler* is the first project in §20.12. |

## Order

| finding | change |
|---|---|
| 14-2 | The check of a plan (§14.7) follows overwriting. Another order (§14.8) is shorter and has no listing. |
| 15-3 | New weights (§15.4) follow the prepared weights. The opening names the three questions of the chapter. |
| 16-2, 16-3 | Requests and batches first (§16.1 to §16.3). Recorded orders and streams answer how the fixed cost becomes smaller. |
| 17-3 | §17.7 opens the first dimension of the picture network: `lib/openpictures.js`, two rules, one table. The text network stays first, and the opening says why. The reader wanted the pictures first. That would have meant to write §17.3 to §17.6 for another example. |
| 18-3 | The story of `mine.onnx` ends in §18.8. Graph capture (§18.9) has its own opening. It did not become a chapter of its own, since the plan has 20. |
| 19-2 | What stays valid (§19.2), then attention in one kernel (§19.3). |
| 19-7 | §19.6 says that from here on the book calculates and does not build. Guessing with a small network moved there. §19.9 is its table and one paragraph. |
| 20-3 | The return to Chapter 1 is the last section (§20.14). |

## Words and numbers

| finding | change |
|---|---|
| 14-1, 14-3, 14-4 | The sentence on `when`, the same colours in Figures 14.1 and 14.2, no listing for the search. |
| 15-1, 15-2 | The count of calls says which ones are for weights. `place` and `bind` are listings of their own. |
| 15-4, 15-5 | The rates per second say how they were measured. The refit says how many answers change. |
| 16-4 | The parameter is called `newRandom`, with a comment. |
| 17-2 | The mask comes before the sum. The plus signs of Figure 17.1 are explained. |
| 17-4 | The difference of 0.3 µs disappears in a request of 13 µs. The second table has a row for T = 8. |
| 17-5, 17-6 | A comment for `jj`. Three networks, not two. |
| 18-1 | The divided network is built without the common layouts of Chapter 11, and the text says so. |
| 18-2 | No listing of `poolRows`. |
| 18-4, 18-5 | Softmax is defined in §17.2. Five ways instead of four. |
| 19-3, 19-4 | Mask from §17.2. *Persistent memory* instead of *state*. |
| 19-5 | A paragraph on what belongs to a step and what to a text. Only `place` is listed, the rest is said to be as in §15.5. |
| 19-6, 19-8 | *Scale* instead of *step*. The table has occupied seats, and how many of them write. |
| 20-1 | Why the small graph has no `add` and no `reshape`, and what the mistake in the rule is. |
| 20-2 | The two suspects are the kernel and the kernel in this place. |
| 20-4 | Four times in a warm program, eight times right after its start. |
| W-2 | From Chapter 16 on the map shows clients, queue and contexts, from 18 the library, from 19 the persistent memory. More boxes are red in Figure 17.0. |
| W-3 | All exercises of these chapters give the result, and `*Why?*` folds the reason away. Two new ones in Chapter 19. |

## Not changed

- Chapters 1 to 13 have their exercises as before. They already gave the result without the reason.
- The numbers of the server are not exact. The machine is shared, and other runs gave values that were 1,000 higher or lower. The
  text says so.
