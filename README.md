# README

# Copirate

Minimal Chrome extension for Gradescope submission pages.

## What it does

- Detects when you are on a Gradescope submission page
- Scans submitted `.arr` and `.rkt` files
- Flags style issues directly on the Gradescope page and highlights the offending lines

Rule ids match the CS19 style-rubric deduction names. Rules marked *(heuristic)* are more
likely to misfire, so treat them as "take a look". They show a `?` in the popup and say
"(possible)" in line tooltips.

### Checks (`.rkt`)

- `lines-over-100`: line is over 100 characters
- `lonely-parens`: closing bracket(s) on a line by themselves

### Checks (`.arr` / Pyret)

String contents and comments are blanked out before the code rules run, so text inside
`doc:` strings or `#` comments doesn't trigger them.

| Rule | What it flags |
| --- | --- |
| `need-ask-block` | if-chain with 4+ conditions (`if` + `else if`s; `CONFIG.askBlockMinConditions`) |
| `cases-with-deref` | `x.first` / `x.rest` inside a `cases (...) x:` block |
| `else-for-cases` | `\| else =>` branch inside `cases` |
| `if-for-bool` | `if c: true else: false end` (single- or multi-line), `== true`, `<> false`, etc. |
| `inappropriate-indexing` *(heuristic)* | `.get(...)` / `.set(...)`, except string-literal keys like `.get("k")` |
| `poor-tuple` | tuple accessed by index (`t.{0}`) |
| `lonely-parens` | line containing only bracket(s), e.g. `)` or `])` |
| `bad-function-nesting` *(heuristic)* | `fun` defined inside another block |
| `check-strings-missing` | `check:` with no description string |
| `no-cases` *(heuristic)* | `.first` / `.rest` outside tests (that aren't already `cases-with-deref`) |
| `types-missing` | missing parameter/return annotation, or unannotated `data` variant field |
| `type-any` | `Any` in a signature or `data` field |
| `incorrect-casing` | function/param/field/variant/binding not kebab-case (or UPPER-KEBAB for constants); `data` name not UpperCamelCase. `_` is allowed |
| `missing-tests` *(heuristic)* | top-level function whose name never appears in any `check` / `where` / `examples` block in the submission (tests in other `.arr` files count) |
| `poor-names` *(heuristic)* | single-letter function names, params, local variables, and data fields outside tests. `cases` patterns like `link(f, r)` and `lam` / `for` variables are not checked |
| `poor-documentation` *(heuristic)* | function (outside tests) with no `doc:` string, or an empty one |
| `poor-indent` *(heuristic)* | tab indentation, odd indentation, or a block body not indented exactly 2 past its opener |
| `extraneous-code` *(heuristic)* | runs of commented-out code; leftover `print(...)` / `spy` |
| `avoid-var` | `var` bindings (the Pyret style guide says to avoid mutation) |
| `needs-spacing` | top-level `fun` / `data` with no blank line before it; missing spaces after `,` or around `::`, `->`, `=>`, binding `=`; `fun name (` |
| `extra-spacing` | 4+ blank lines in a row (`CONFIG.maxBlankLines`); blank line right after a `fun` header |
| `magic-numbers` *(heuristic)* | numeric literals other than 0, 1, 2, -1 inside function bodies, skipping tests and any statement that binds a name (e.g. `limit = 37`, multi-line list constants) |
| `excessive-documentation` | `doc:` string spanning more than 3 lines |
| `lines-over-100` | line is over 100 characters |

These are pattern-matching heuristics, not a real Pyret/Racket parser. Expect some false
positives and negatives, especially with unusual formatting.

## Files

- `manifest.json` - extension entrypoint
- `src/content/pyret-rules.js` - all style rules (pure JS, no DOM; shared by the content script and popup)
- `src/content/content-script.js` - submission-page detection, file scanning, and highlighting
- `src/popup/` - compact popup UI

## Load it

1. Open Chrome and go to `chrome://extensions`
2. Turn on Developer mode
3. Click `Load unpacked`
4. Select this repository folder

## Tests

```sh
node --test test/rules.test.js
```

To add a rule, add an entry to `RULES` in `pyret-rules.js` (id, color, description) and emit
it from `analyzePyret`. Highlight colors and popup tags come from that entry automatically.

