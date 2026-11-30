# README

# Copirate

Minimal Chrome extension for Gradescope submission pages.

## What it does

- Detects when you are on a Gradescope submission page
- Scans submitted `.arr` and `.rkt` files
- Flags style issues directly on the Gradescope page and highlights the offending lines

### Checks (all file types)

- `line-over-100` - line is over 100 characters

### Checks (`.arr` / Pyret only)

- `type-any` - signature uses `Any` instead of a parameterized type
- `types-missing` - missing return type or parameter type annotation
- `no-kebab-case` - function name is not kebab-case
- `incorrect-casing` - parameters, `data` type names, variant constructors/fields, and variable bindings that don't follow kebab-case (or UpperCamelCase for `data` names)
- `list-deref` - possible list dereference via `.first`/`.rest`
- `excessive-indexing` - possible excessive indexing via `.get`/`.set`
- `else-for-cases` - uses an `else` branch inside `cases` instead of explicit patterns
- `need-ask-block` - `if` statement with 2+ `else if` branches
- `lonely-parens` - a line containing only a bracket
- `check-strings-missing` - a `check:` block with no descriptive string (can't distinguish code files from test files, so it will also fire in dedicated test files)
- `bad-function-nesting` - a `fun` definition that is itself indented (nested inside another block)
- `excessive-documentation` - a `doc:` string spanning more than 3 lines

These checks are pattern-matching heuristics, not a real Pyret/Racket parser - expect occasional false positives/negatives, especially around unusual formatting or multi-line expressions.

## Files

- `manifest.json` - extension entrypoint
- `src/content/content-script.js` - submission-page detection, file scanning, and highlighting
- `src/popup/` - compact popup UI

## Load it

1. Open Chrome and go to `chrome://extensions`
2. Turn on Developer mode
3. Click `Load unpacked`
4. Select this repository folder

## Next step

- Add more check rules if you want Copirate to enforce additional submission constraints# copirate
