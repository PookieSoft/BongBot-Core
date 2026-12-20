---
name: condense-doc
description: Condense and simplify an existing document (README, guide, design doc, any Markdown) so a reader with ADHD can scan it and act on it, without losing facts, commands, paths, links or config values. Use when asked to condense, simplify, shorten, tighten, declutter or "ADHD-ify" a document or file, or to make a README easier to read.
---

# Condense a Document

Rewrite a document so the reader finds what to do fast and can act on it. Shorter is a result, not the goal: never cut a fact the reader needs.

Adapted in part from the reply rules of [i-have-adhd](https://github.com/ayghri/i-have-adhd) (MIT), reworked for documents instead of chat replies.

## Process

1. **Read the whole file first.** Note its audience (users, operators, contributors) and every command, path, link, value and table.
2. **Keep the original recoverable.** If the file is tracked by git with no uncommitted changes, git already holds it. Otherwise copy it to the scratchpad first, so the diff and an undo are possible.
3. **Write the rewrite over the original**, so the user reviews it where the file lives. Do not wait for approval.
4. **Check it against the Preserve list below.** Every item from step 1 must still be there, unchanged.
5. **Show a diff** (`git diff <file>`, or `git diff --no-index <copy> <file>` for an untracked or already-changed file) and a short summary of what changed and what was cut.
6. **List anything that looks wrong** in the original (broken commands, stale facts, mismatches with the code) as separate questions. Do not silently fix them, and say how to restore the original (`git restore <file>` or the copy's full path).

## Preserve Exactly

Never change, drop or paraphrase:

- Code blocks and inline code: commands, flags, paths, env var names, config keys, versions, image names
- Links, link targets and anchors (update an anchor only if its heading was renamed, and say so)
- Tables of facts (env vars, options, limits); tidy wording in cells, keep every row and value
- Badges, licence notices and legal text
- Warnings about data loss, security or destructive steps; these may be shortened, never removed
- The order of steps that must run in order

## Rewrite Rules

1. **Lead with the answer.** The first lines say what this is and what the reader does first (install, run, use). Move background below the actions.
2. **One idea per sentence.** Aim for under 20 words. Active voice. Split sentences joined by "and", "which" or a semicolon.
3. **Number steps that must happen in order.** Use bullets only when order does not matter.
4. **Cap lists at about 5 items.** Group longer lists under sub-headings.
5. **Cut filler.** Remove greetings ("Welcome to..."), hype ("comprehensive", "powerful", "simply"), restated headings, and sentences that repeat another section.
6. **Merge duplicates.** If two sections say the same thing (e.g. two "run with Docker" blocks), keep one and link to it from the other.
7. **Headings say what the section does**, e.g. "Run with Docker", not "Running the Bot". Keep them short and keep the heading levels logical.
8. **Bold sparingly.** Bold only warnings and the single most important term in a section.
9. **Plain words.** Prefer "use" to "utilise", "needs" to "requires" where meaning holds. Explain jargon once, in the same sentence.
10. **Use British English** in prose (organise, authorise, colour, behaviour, licence as a noun), converting American spellings. Never change spelling inside code, commands, identifiers, file names (`LICENSE`), quoted UI labels or proper names (the "MIT License").
11. **Keep the document's format**: same Markdown flavour, same indentation, same emoji policy (do not add any).

## Do Not

- Add new facts, features or instructions that the original does not state
- Delete whole sections without listing them in the summary
- Turn prose into bullet fragments that lose the meaning
- Reformat code blocks or tables beyond what the project's formatter (e.g. Prettier) would do

## Summary Format

After the diff, report:

- Length before and after (lines and words)
- Sections merged, moved or cut
- Possible errors found in the original, as questions