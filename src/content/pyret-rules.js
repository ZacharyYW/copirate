// Copirate style rules.
//
// Pure analysis code with no DOM access, so it can be unit-tested with Node
// (see test/rules.test.js). The content script and the popup both load this
// file and read `globalThis.CopirateRules`.
//
// These are pattern-matching heuristics over the displayed source text, not a
// real Pyret parser. Rules marked `heuristic: true` are more likely to produce
// false positives and should be read as "take a look", not "deduct".

(function (root) {
  "use strict";

  const CONFIG = {
    maxLineLength: 100,
    // Number of conditions (the `if` plus each `else if`) at which an if-chain
    // should probably be an `ask` block.
    askBlockMinConditions: 4,
    maxDocLines: 3,
    // Consecutive blank lines allowed before extra-spacing fires.
    maxBlankLines: 3,
    indentWidth: 2,
    // Numeric literals that are never treated as magic numbers.
    allowedNumbers: new Set(["0", "1", "2", "-1"]),
  };

  // Rule ids match the deduction names in the CS19 style rubric where one
  // exists. Order = highlight priority when a line has several issues.
  const RULES = [
    { id: "need-ask-block", color: "#f4a261", description: "Long if / else if chain; use an ask block." },
    { id: "cases-with-deref", color: "#e63946", description: ".first/.rest on a value that is already being taken apart by cases." },
    { id: "else-for-cases", color: "#3a86ff", description: "else branch inside cases instead of explicit variant patterns." },
    { id: "if-for-bool", color: "#ef476f", description: "if that returns true/false, or comparison against true/false." },
    { id: "inappropriate-indexing", color: "#f77f00", description: ".get/.set indexing into a list.", heuristic: true },
    { id: "poor-tuple", color: "#9d4edd", description: "Tuple accessed by index (.{n}); unpack it or use a data definition." },
    { id: "lonely-parens", color: "#118ab2", description: "Bracket on a line by itself." },
    { id: "bad-function-nesting", color: "#6a4c93", description: "Function defined inside another block.", heuristic: true },
    { id: "check-strings-missing", color: "#d4a017", description: "check block without a descriptive string." },
    { id: "no-cases", color: "#06d6a0", description: ".first/.rest dereference; prefer cases.", heuristic: true },
    { id: "types-missing", color: "#ff6b6b", description: "Missing parameter, return, or data field annotation." },
    { id: "type-any", color: "#ff9f1c", description: "Annotation uses Any." },
    { id: "incorrect-casing", color: "#ff595e", description: "Name is not kebab-case / UPPER-KEBAB, or type is not UpperCamelCase." },
    { id: "missing-tests", color: "#c1121f", description: "Function name never appears in a check/where/examples block.", heuristic: true },
    { id: "poor-names", color: "#7b2cbf", description: "Single-letter name; use a descriptive name.", heuristic: true },
    { id: "poor-documentation", color: "#577590", description: "Function has no doc string, or an empty one.", heuristic: true },
    { id: "poor-indent", color: "#8338ec", description: "Tabs, odd indentation, or block body not indented by 2.", heuristic: true },
    { id: "extraneous-code", color: "#b5838d", description: "Commented-out code or leftover print/spy debugging.", heuristic: true },
    { id: "avoid-var", color: "#bc4749", description: "Uses var (mutation); the style guide says avoid it unless needed." },
    { id: "needs-spacing", color: "#90be6d", description: "Missing blank line between definitions, or missing spaces around , :: -> => =." },
    { id: "extra-spacing", color: "#a7c957", description: "Several blank lines in a row, or a blank line right after a function header." },
    { id: "magic-numbers", color: "#43aa8b", description: "Unnamed numeric literal in code; consider a named constant.", heuristic: true },
    { id: "excessive-documentation", color: "#1982c4", description: "Doc string longer than 3 lines." },
    { id: "lines-over-100", color: "#2ec4b6", description: "Line longer than 100 characters." },
  ];

  const RULE_BY_ID = Object.fromEntries(RULES.map((rule, index) => [rule.id, { ...rule, priority: index }]));

  // Keywords that can start a line followed by "=" / ":" but are not bindings.
  const TEST_OPENER = /^(?:check|examples)\b.*:$|^where\s*:$/;

  const KEYWORDS = new Set([
    "fun", "data", "check", "where", "doc", "cases", "if", "else", "when",
    "ask", "for", "import", "include", "provide", "provide-types", "type",
    "newtype", "var", "block", "method", "shadow", "rec", "let", "letrec",
    "otherwise", "lam", "examples", "spy", "table", "end", "then", "ref",
  ]);

  // ---------------------------------------------------------------------------
  // Name helpers

  const LOWER_KEBAB = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
  const UPPER_KEBAB = /^[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)*$/;

  function isKebabCase(name) {
    return LOWER_KEBAB.test(name);
  }

  // Lower kebab-case for ordinary names, UPPER-KEBAB-CASE for constants.
  function isValueName(name) {
    return name === "_" || LOWER_KEBAB.test(name) || UPPER_KEBAB.test(name);
  }

  function isUpperCamelCase(name) {
    return /^[A-Z][A-Za-z0-9]*$/.test(name);
  }

  function isSingleLetter(name) {
    return /^[A-Za-z]$/.test(String(name ?? ""));
  }

  function flagShortName(add, index, name, kind) {
    if (isSingleLetter(name)) {
      add(index, "poor-names", `${kind} "${name}" is a single letter; use a descriptive name.`);
    }
  }

  function escapeRegExp(text) {
    return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  // Split on `separator` at bracket depth 0. Angle brackets count as brackets
  // so `Pair<A, B>` stays together; the `>` of `->` does not.
  function splitTopLevel(text, separator = ",") {
    const parts = [];
    let current = "";
    let depth = 0;
    let previous = "";

    for (const char of String(text ?? "")) {
      if ("([{<".includes(char)) {
        depth += 1;
      } else if (")]}".includes(char) || (char === ">" && previous !== "-")) {
        depth = Math.max(0, depth - 1);
      }

      if (char === separator && depth === 0) {
        parts.push(current);
        current = "";
      } else {
        current += char;
      }
      previous = char;
    }

    parts.push(current);
    return parts.map((part) => part.trim()).filter(Boolean);
  }

  // `shadow x :: Number` / `ref x :: Number` / `x::Number` -> "x"
  function bindingName(text) {
    return String(text ?? "")
      .trim()
      .replace(/^(?:shadow|ref)\s+/, "")
      .split(/\s*::\s*|\s+/)[0];
  }

  // ---------------------------------------------------------------------------
  // Lexing: blank out string contents and comments so that rules only look at
  // real code. Column positions are preserved (the code string has the same
  // length as the raw line).

  function lexLines(rawLines) {
    let blockCommentDepth = 0;
    let inTripleString = false;

    return rawLines.map((rawInput) => {
      const raw = String(rawInput ?? "");
      const startsInTriple = inTripleString;
      const startsInBlockComment = blockCommentDepth > 0;
      let code = "";
      let comment = null;
      let i = 0;

      while (i < raw.length) {
        const char = raw[i];
        const pair = raw.slice(i, i + 2);

        if (inTripleString) {
          if (raw.startsWith("```", i)) {
            inTripleString = false;
            code += "```";
            i += 3;
          } else {
            code += " ";
            i += 1;
          }
          continue;
        }

        if (blockCommentDepth > 0) {
          if (pair === "|#") {
            blockCommentDepth -= 1;
            code += "  ";
            i += 2;
          } else if (pair === "#|") {
            blockCommentDepth += 1;
            code += "  ";
            i += 2;
          } else {
            comment = (comment ?? "") + char;
            code += " ";
            i += 1;
          }
          continue;
        }

        if (pair === "#|") {
          blockCommentDepth = 1;
          comment = comment ?? "";
          code += "  ";
          i += 2;
          continue;
        }

        if (char === "#") {
          comment = (comment ?? "") + raw.slice(i + 1);
          code += " ".repeat(raw.length - i);
          break;
        }

        if (raw.startsWith("```", i)) {
          inTripleString = true;
          code += "```";
          i += 3;
          continue;
        }

        if (char === '"' || char === "'") {
          let close = i + 1;
          while (close < raw.length && raw[close] !== char) {
            close += raw[close] === "\\" ? 2 : 1;
          }
          close = Math.min(close, raw.length);
          code += char + " ".repeat(close - i - 1);
          if (close < raw.length) {
            code += char;
          }
          i = close + 1;
          continue;
        }

        code += char;
        i += 1;
      }

      const trimmed = code.trim();
      const leading = raw.match(/^[ \t]*/)[0];
      return {
        raw,
        code,
        trimmed,
        comment,
        indent: leading.length,
        hasTabIndent: leading.includes("\t"),
        blank: raw.trim() === "",
        commentOnly: trimmed === "" && (comment !== null || startsInBlockComment),
        startsInTriple,
        endsInTriple: inTripleString,
      };
    });
  }

  // Annotate each line with bracket depth at line start and the indent of the
  // line where the current (possibly multi-line) statement began.
  function annotateStructure(lines) {
    let depth = 0;
    let statementIndent = 0;
    let statementStart = 0;

    lines.forEach((line, index) => {
      line.depthAtStart = depth;
      if (depth === 0 && isCodeLine(line)) {
        statementIndent = line.indent;
        statementStart = index;
      }
      line.statementIndent = statementIndent;
      line.statementStart = statementStart;

      for (const char of line.code) {
        if ("([{".includes(char)) {
          depth += 1;
        } else if (")]}".includes(char)) {
          depth = Math.max(0, depth - 1);
        }
      }
    });
  }

  function isCodeLine(line) {
    return !line.blank && !line.commentOnly && !line.startsInTriple && line.trimmed !== "";
  }

  // Index of the line that closes the block opened at `start`: the first later
  // code line at the same or lower indentation that isn't a `|` branch.
  function findBlockEnd(lines, start) {
    const indent = lines[start].indent;
    for (let i = start + 1; i < lines.length; i += 1) {
      const line = lines[i];
      if (!isCodeLine(line)) {
        continue;
      }
      if (line.indent <= indent && !line.trimmed.startsWith("|")) {
        return i;
      }
    }
    return lines.length;
  }

  function nextCodeLineIndex(lines, start) {
    for (let i = start + 1; i < lines.length; i += 1) {
      if (isCodeLine(lines[i])) {
        return i;
      }
    }
    return -1;
  }

  function markRegions(lines, openerPattern) {
    const inside = new Array(lines.length).fill(false);
    for (let i = 0; i < lines.length; i += 1) {
      if (!isCodeLine(lines[i]) || !openerPattern.test(lines[i].trimmed)) {
        continue;
      }
      const end = findBlockEnd(lines, i);
      for (let k = i; k <= Math.min(end, lines.length - 1); k += 1) {
        inside[k] = true;
      }
    }
    return inside;
  }

  // ---------------------------------------------------------------------------
  // Function signatures

  // Collect `fun` headers, which may span several lines, up to the `:` that
  // ends the header.
  function collectSignatures(lines) {
    const signatures = [];

    for (let i = 0; i < lines.length; i += 1) {
      if (!isCodeLine(lines[i]) || !/^fun\b/.test(lines[i].trimmed)) {
        continue;
      }

      let text = "";
      let depth = 0;
      let seenParen = false;
      let endIndex = -1;

      outer: for (let j = i; j < lines.length; j += 1) {
        const code = lines[j].code;
        for (let c = 0; c < code.length; c += 1) {
          const char = code[c];
          if (char === "(") {
            seenParen = true;
            depth += 1;
          } else if (char === ")") {
            depth = Math.max(0, depth - 1);
          } else if (char === ":" && seenParen && depth === 0 && code[c + 1] !== ":" && code[c - 1] !== ":") {
            text += ` ${code.slice(0, c)}`;
            endIndex = j;
            break outer;
          }
        }
        text += ` ${code}`;
      }

      if (endIndex >= 0) {
        signatures.push({ startIndex: i, endIndex, text: text.replace(/\s+/g, " ").trim() });
        i = endIndex;
      }
    }

    return signatures;
  }

  function parseSignature(text) {
    const head = text.match(/^fun\s+([^\s(<]+)\s*(?:<[^>]*>)?\s*\(/);
    if (!head) {
      return null;
    }

    let depth = 1;
    let i = head[0].length;
    const paramsStart = i;
    while (i < text.length && depth > 0) {
      if (text[i] === "(") {
        depth += 1;
      } else if (text[i] === ")") {
        depth -= 1;
      }
      i += 1;
    }

    const paramsText = text.slice(paramsStart, i - 1);
    const rest = text.slice(i).trim();
    const returnMatch = rest.match(/^->\s*(.+)$/);

    return {
      name: head[1],
      params: splitTopLevel(paramsText),
      returnType: returnMatch ? returnMatch[1].trim() : null,
    };
  }

  // ---------------------------------------------------------------------------
  // Pyret analysis

  // Code of every check / where / examples block in a file, joined into one
  // string. The content script collects this from every .arr file in a
  // submission so tests in a separate file still count for missing-tests.
  function extractTestCode(rawLines) {
    const lines = lexLines(rawLines);
    const inTest = markRegions(lines, TEST_OPENER);
    return lines.filter((_, i) => inTest[i]).map((line) => line.code).join("\n");
  }

  // options.externalTestCode: test code from the other files in the submission.
  function analyzePyret(rawLines, options = {}) {
    const lines = lexLines(rawLines);
    annotateStructure(lines);

    const issues = lines.map(() => []);
    const add = (index, id, detail) => {
      if (index >= 0 && index < issues.length && !issues[index].some((issue) => issue.id === id && issue.detail === detail)) {
        issues[index].push({ id, detail });
      }
    };

    const inTest = markRegions(lines, TEST_OPENER);
    const inData = markRegions(lines, /^data\b.*:$/);
    const inFunction = markRegions(lines, /^fun\b/);
    const casesDerefLines = new Set();

    checkLineLength(lines, add);
    checkSignatures(lines, add, inTest);
    checkDataDefinitions(lines, add, inData, inTest);
    checkCases(lines, add, casesDerefLines);
    checkIfChains(lines, add);
    checkIndentation(lines, add, collectSignatures(lines));
    checkCommentedOutCode(lines, add);
    checkDocStrings(lines, add);
    checkBlankLines(lines, add);
    checkMissingTests(lines, add, inTest, options.externalTestCode ?? "");

    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      if (!isCodeLine(line)) {
        continue;
      }
      const t = line.trimmed;
      const code = line.code;

      if (!casesDerefLines.has(i) && !inTest[i] && /\.\s*(first|rest)(?![\w-])/.test(code)) {
        add(i, "no-cases", "List dereferenced with .first/.rest; prefer cases.");
      }

      if (/^\|\s*else\s*=>/.test(t)) {
        add(i, "else-for-cases", "else branch inside cases; list the remaining variants explicitly.");
      }

      // `.get("key")` is almost always a string-dict lookup, not list indexing.
      if (/\.(get|set)\s*\((?!\s*["'])/.test(code)) {
        add(i, "inappropriate-indexing", "Indexing with .get/.set; prefer cases or a higher-order function.");
      }

      if (/\.\{\s*\d+\s*\}/.test(code)) {
        add(i, "poor-tuple", "Tuple accessed by index; unpack it ({a; b} = ...) or use a data definition.");
      }

      if (/(?:==|<>)\s*(?:true|false)(?![\w-])|(?<![\w-])(?:true|false)\s*(?:==|<>)/.test(code)) {
        add(i, "if-for-bool", "Comparing against true/false; use the boolean (or not(...)) directly.");
      }
      if (/\bif\b.+:\s*(true|false)\s+else\s*:\s*(true|false)\s+end\b/.test(t)) {
        add(i, "if-for-bool", "if expression returns true/false; return the condition directly.");
      }

      if (/^[)\]}]+\s*[,;]?$/.test(t) || /^[([{]$/.test(t)) {
        add(i, "lonely-parens", "Bracket on a line by itself; attach it to the previous/next line.");
      }

      if (/^check\s*:$/.test(t)) {
        add(i, "check-strings-missing", 'check block has no description, e.g. check "sum of empty list":');
      }

      if (/^fun\b/.test(t) && line.indent > 0) {
        add(i, "bad-function-nesting", "Function defined inside another block; consider moving it to top level.");
      }

      if (/^var\s/.test(t)) {
        add(i, "avoid-var", "var introduces mutation; the style guide says avoid it unless truly necessary.");
      }

      if (/(?<![\w-])print\s*\(/.test(code) || /^spy\b/.test(t)) {
        add(i, "extraneous-code", "Leftover print/spy debugging output.");
      }

      if (line.indent === 0 && /^(?:fun|data)\b/.test(t) && i > 0) {
        const previous = lines[i - 1];
        if (!previous.blank && !previous.commentOnly) {
          add(i, "needs-spacing", "Add a blank line before this top-level definition.");
        }
      }

      checkBindingCasing(line, i, add, inTest[i]);
      checkTokenSpacing(line, i, add);

      if (!inTest[i]) {
        if (inFunction[i]) {
          checkMagicNumbers(lines, line, i, add);
        }
      }
    }

    return issues;
  }

  function checkLineLength(lines, add) {
    lines.forEach((line, i) => {
      if (line.raw.length > CONFIG.maxLineLength) {
        add(i, "lines-over-100", `Line is ${line.raw.length} characters long.`);
      }
    });
  }

  function checkSignatures(lines, add, inTest) {
    for (const signature of collectSignatures(lines)) {
      const parsed = parseSignature(signature.text);
      const i = signature.startIndex;
      if (!parsed) {
        continue;
      }

      if (!isKebabCase(parsed.name)) {
        add(i, "incorrect-casing", `Function name "${parsed.name}" is not kebab-case.`);
      }
      if (!inTest[i]) {
        flagShortName(add, i, parsed.name, "Function");
      }

      if (/\bAny\b/.test(signature.text)) {
        add(i, "type-any", 'Signature uses "Any"; use a specific or parametric type.');
      }

      if (!parsed.returnType) {
        add(i, "types-missing", `Missing return type annotation on "${parsed.name}".`);
      }

      for (const param of parsed.params) {
        const name = bindingName(param);
        if (!param.includes("::")) {
          add(i, "types-missing", `Missing type annotation for parameter "${name}".`);
        }
        if (name && !isValueName(name)) {
          add(i, "incorrect-casing", `Parameter "${name}" is not kebab-case.`);
        }
        if (!inTest[i]) {
          flagShortName(add, i, name, "Parameter");
        }
      }

      if (!inTest[i]) {
        const next = nextCodeLineIndex(lines, signature.endIndex);
        const docIndex = next >= 0 && /^doc\s*:/.test(lines[next].trimmed) ? next : -1;
        const hasInlineDoc = /\bdoc\s*:/.test(lines[signature.endIndex].code);
        if (docIndex < 0 && !hasInlineDoc) {
          add(i, "poor-documentation", `"${parsed.name}" has no doc string.`);
        } else if (docIndex >= 0 && /^doc\s*:\s*(?:""|''|``````)$/.test(lines[docIndex].raw.trim())) {
          add(docIndex, "poor-documentation", "Doc string is empty.");
        }
      }
    }
  }

  function checkDataDefinitions(lines, add, inData, inTest) {
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      if (!isCodeLine(line)) {
        continue;
      }
      const t = line.trimmed;

      const dataMatch = t.match(/^data\s+([A-Za-z_][\w-]*)/);
      if (dataMatch && !isUpperCamelCase(dataMatch[1])) {
        add(i, "incorrect-casing", `Data type name "${dataMatch[1]}" is not UpperCamelCase.`);
      }

      // Variant lines (`| name(fields)`) and cases patterns (`| name(a, b) =>`).
      const variantMatch = t.match(/^\|\s*([A-Za-z_][\w-]*)\s*(?:\((.*?)\))?/);
      if (!variantMatch || variantMatch[1] === "else" || /\bthen\s*:/.test(t)) {
        continue;
      }
      const [, variantName, fieldsText] = variantMatch;
      const isPattern = t.includes("=>");

      if (!isValueName(variantName)) {
        add(i, "incorrect-casing", `Variant name "${variantName}" is not kebab-case.`);
      }

      for (const field of splitTopLevel(fieldsText ?? "")) {
        const name = bindingName(field);
        if (name && !isValueName(name)) {
          add(i, "incorrect-casing", `${isPattern ? "Pattern variable" : "Field"} "${name}" is not kebab-case.`);
        }
        // Pattern variables like link(f, r) are conventional, so only data
        // fields are checked.
        if (!inTest[i] && !isPattern) {
          flagShortName(add, i, name, "Field");
        }
        if (!isPattern && inData[i]) {
          if (!field.includes("::")) {
            add(i, "types-missing", `Field "${name}" of "${variantName}" has no type annotation.`);
          } else if (/\bAny\b/.test(field)) {
            add(i, "type-any", `Field "${name}" of "${variantName}" is annotated Any.`);
          }
        }
      }
    }
  }

  function checkCases(lines, add, casesDerefLines) {
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      if (!isCodeLine(line)) {
        continue;
      }
      const match = line.trimmed.match(/\bcases\s*\([^)]*\)\s*(.+?)\s*:$/);
      if (!match) {
        continue;
      }

      const subject = match[1].trim();
      const deref = new RegExp(`(?<![\\w-])${escapeRegExp(subject)}\\s*\\.\\s*(first|rest)(?![\\w-])`);
      const end = findBlockEnd(lines, i);
      for (let k = i + 1; k < end; k += 1) {
        if (deref.test(lines[k].code)) {
          add(k, "cases-with-deref", `"${subject}" is already split by cases; use the pattern variables instead of .first/.rest.`);
          casesDerefLines.add(k);
        }
      }
    }
  }

  function checkIfChains(lines, add) {
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      if (!isCodeLine(line)) {
        continue;
      }
      const t = line.trimmed;
      if (/^else\b/.test(t) || !/(?:^|[=(,]\s*)if\s.*:$/.test(t)) {
        continue;
      }

      const anchor = line.indent;
      const branches = [{ index: i, kind: "if", body: [] }];

      for (let j = i + 1; j < lines.length; j += 1) {
        const next = lines[j];
        if (!isCodeLine(next)) {
          continue;
        }
        if (next.indent > anchor) {
          branches[branches.length - 1].body.push(next.trimmed);
          continue;
        }
        if (next.indent === anchor && /^else\s+if\b/.test(next.trimmed)) {
          branches.push({ index: j, kind: "else-if", body: [] });
          continue;
        }
        const elseMatch = next.indent === anchor && next.trimmed.match(/^else\s*:\s*(.*)$/);
        if (elseMatch) {
          branches.push({ index: j, kind: "else", body: elseMatch[1] ? [elseMatch[1]] : [] });
          continue;
        }
        break;
      }

      const conditions = branches.filter((branch) => branch.kind !== "else").length;
      if (conditions >= CONFIG.askBlockMinConditions) {
        for (const branch of branches) {
          add(branch.index, "need-ask-block", `if-chain has ${conditions} conditions; use an ask block.`);
        }
      }

      const isBoolLiteral = (body) => body.length === 1 && /^(true|false)$/.test(body[0].replace(/\s*end$/, ""));
      if (
        branches.length === 2 &&
        branches[1].kind === "else" &&
        branches.every((branch) => isBoolLiteral(branch.body)) &&
        branches[0].body[0] !== branches[1].body[0].replace(/\s*end$/, "")
      ) {
        add(i, "if-for-bool", "if expression returns true/false; return the condition (or its negation) directly.");
      }
    }
  }

  function checkIndentation(lines, add, signatures) {
    // A fun header can wrap without open brackets (e.g. `-> Graph:` on its own
    // line), so its body is measured from the `fun` line, not the last line.
    const signatureStartByEnd = new Map(signatures.map((sig) => [sig.endIndex, sig.startIndex]));

    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      if (!isCodeLine(line)) {
        continue;
      }

      if (line.hasTabIndent) {
        add(i, "poor-indent", "Indented with tabs; use spaces.");
        continue;
      }

      if (line.depthAtStart === 0 && line.indent % CONFIG.indentWidth !== 0) {
        add(i, "poor-indent", `Indentation of ${line.indent} is not a multiple of ${CONFIG.indentWidth}.`);
        continue;
      }

      // A block opener (ends in ":" or "=>") should have its body indented by
      // exactly one level relative to the start of the statement.
      const t = line.trimmed;
      const opensBlock = (/:$/.test(t) && !/\[[\w-]*:$/.test(t) && !/::$/.test(t)) || /=>$/.test(t);
      if (!opensBlock || line.endsInTriple) {
        continue;
      }

      const next = nextCodeLineIndex(lines, i);
      if (next < 0) {
        continue;
      }
      const body = lines[next];
      if (/^end\b/.test(body.trimmed) || body.hasTabIndent) {
        continue;
      }

      const base = signatureStartByEnd.has(i)
        ? lines[signatureStartByEnd.get(i)].indent
        : line.depthAtStart > 0 ? line.statementIndent : line.indent;
      const expected = base + CONFIG.indentWidth;
      if (body.trimmed.startsWith("|")) {
        if (body.indent !== base && body.indent !== expected) {
          add(next, "poor-indent", `Branch should be indented ${base} or ${expected} spaces, found ${body.indent}.`);
        }
      } else if (body.indent !== expected) {
        add(next, "poor-indent", `Block body should be indented ${expected} spaces, found ${body.indent}.`);
      }
    }
  }

  const COMMENTED_CODE_PATTERNS = [
    /^fun\s+[\w-]+\s*(?:<[^>]*>)?\s*\(/,
    /^data\s+[A-Z][\w-]*\s*:/,
    /^cases\s*\(/,
    /^(?:if|else\s+if)\s.+:$/,
    /^else\s*:/,
    /^end\s*$/,
    /^(?:check|where|examples)\b.*:$/,
    /^\|\s*[\w-]+.*=>/,
    /^(?:import|include|provide)\s/,
    /^[\w-]+\(.*\)\s+is(?:-not)?\s+\S/,
    /^[a-z][\w-]*\s*(?:::\s*[\w<>, ]+)?\s*=\s*[\w([{"'-]/,
  ];

  function checkCommentedOutCode(lines, add) {
    let runStart = -1;
    let runLength = 0;

    const flush = () => {
      if (runStart >= 0) {
        const detail = runLength === 1
          ? "Looks like commented-out code; remove it before submitting."
          : `${runLength} lines of commented-out code; remove before submitting.`;
        add(runStart, "extraneous-code", detail);
      }
      runStart = -1;
      runLength = 0;
    };

    lines.forEach((line, i) => {
      const comment = (line.comment ?? "").trim().replace(/^[#|]+\s*/, "");
      const looksLikeCode = line.commentOnly && COMMENTED_CODE_PATTERNS.some((pattern) => pattern.test(comment));
      if (looksLikeCode) {
        if (runStart < 0) {
          runStart = i;
        }
        runLength += 1;
      } else if (!(line.commentOnly && runStart >= 0)) {
        flush();
      }
    });
    flush();
  }

  function checkDocStrings(lines, add) {
    lines.forEach((line, i) => {
      if (!isCodeLine(line) || !/^doc\s*:/.test(line.trimmed)) {
        return;
      }
      let end = i;
      while (lines[end].endsInTriple && end + 1 < lines.length) {
        end += 1;
      }
      const count = end - i + 1;
      if (count > CONFIG.maxDocLines) {
        add(i, "excessive-documentation", `Doc string spans ${count} lines (aim for ${CONFIG.maxDocLines} or fewer).`);
      }
    });
  }

  function checkBindingCasing(line, i, add, inTest) {
    const match = line.trimmed.match(/^(?:(?:var|rec|shadow)\s+)?([A-Za-z_][\w-]*)\s*(?:::\s*[^=]+?)?\s*(?::=|=)(?![=>])/);
    if (!match || KEYWORDS.has(match[1])) {
      return;
    }
    if (!isValueName(match[1])) {
      add(i, "incorrect-casing", `Name "${match[1]}" is not kebab-case (or UPPER-KEBAB for constants).`);
    }
    if (!inTest && !line.trimmed.includes(":=")) {
      flagShortName(add, i, match[1], "Variable");
    }
    if (/^(?:(?:var|rec|shadow)\s+)?[\w-]+(?:\s*::[^=]*?)?(?:\S(?::=|=)|(?::=|=)(?![=>])\S)/.test(line.trimmed)) {
      add(i, "needs-spacing", "Put spaces around = in a binding.");
    }
  }

  function checkTokenSpacing(line, i, add) {
    const code = line.code;
    const problems = [];
    if (/,(?=[^\s])/.test(code)) {
      problems.push("after ,");
    }
    if (/[^\s(]::|::[^\s]/.test(code)) {
      problems.push("around ::");
    }
    if (/[^\s(]->|->[^\s]/.test(code)) {
      problems.push("around ->");
    }
    if (/[^\s]=>|=>(?=[^\s])/.test(code)) {
      problems.push("around =>");
    }
    if (/^fun\s+[\w-]+(?:<[^>]*>)?\s+\(/.test(line.trimmed)) {
      problems.push("(remove the space before the parameter list)");
    }
    if (problems.length > 0) {
      add(i, "needs-spacing", `Missing spaces ${problems.join(", ")}.`.replace("Missing spaces (", "Spacing: ("));
    }
  }

  function checkBlankLines(lines, add) {
    let blankRun = 0;
    lines.forEach((line, i) => {
      if (line.blank && !line.startsInTriple) {
        blankRun += 1;
        return;
      }
      if (blankRun > CONFIG.maxBlankLines && i - blankRun > 0) {
        add(i - blankRun, "extra-spacing", `${blankRun} blank lines in a row.`);
      }
      blankRun = 0;
    });

    for (const signature of collectSignatures(lines)) {
      const after = signature.endIndex + 1;
      if (after < lines.length && lines[after].blank) {
        add(after, "extra-spacing", "Blank line right after a function header.");
      }
    }
  }

  function checkMissingTests(lines, add, inTest, externalTestCode) {
    const testCode = lines.filter((_, i) => inTest[i]).map((line) => line.code).join("\n") + "\n" + externalTestCode;
    for (const signature of collectSignatures(lines)) {
      const i = signature.startIndex;
      const parsed = parseSignature(signature.text);
      // Nested helpers can't be called from a test block, so only top-level
      // functions are expected to be tested.
      if (!parsed || inTest[i] || lines[i].indent > 0) {
        continue;
      }
      const used = new RegExp(`(?<![\\w-])${escapeRegExp(parsed.name)}(?![\\w-])`);
      if (!used.test(testCode)) {
        add(i, "missing-tests", `"${parsed.name}" is never called in a check/where/examples block.`);
      }
    }
  }

  // Only called for lines inside function bodies. A statement that binds a
  // name (`LIMIT = 37`, `graph = [list: edge(..., 10), ...]`) is already
  // naming its numbers, so every line of it is skipped.
  function checkMagicNumbers(lines, line, i, add) {
    const statementHead = lines[line.statementStart]?.trimmed ?? line.trimmed;
    if (/^fun\b/.test(line.trimmed) || /^(?:(?:var|rec|shadow)\s+)?[\w-]+\s*(?:::[^=]*?)?\s*(?::=|=)(?![=>])/.test(statementHead)) {
      return;
    }
    const numbers = [];
    const pattern = /(?<![\w.~{-])~?-?\d+(?:\.\d+)?(?:\/\d+)?(?![\w-])/g;
    for (const match of line.code.matchAll(pattern)) {
      const value = match[0].replace(/^~/, "");
      if (!CONFIG.allowedNumbers.has(value) && !numbers.includes(match[0])) {
        numbers.push(match[0]);
      }
    }
    if (numbers.length > 0) {
      add(i, "magic-numbers", `Unnamed number(s) ${numbers.join(", ")}; consider a named UPPER-KEBAB constant.`);
    }
  }

  // ---------------------------------------------------------------------------
  // Racket analysis (much smaller rule set)

  function analyzeRacket(rawLines) {
    return rawLines.map((rawInput) => {
      const raw = String(rawInput ?? "");
      const issues = [];
      if (raw.length > CONFIG.maxLineLength) {
        issues.push({ id: "lines-over-100", detail: `Line is ${raw.length} characters long.` });
      }
      const code = raw.replace(/;.*$/, "").trim();
      if (/^[)\]}]+$/.test(code)) {
        issues.push({ id: "lonely-parens", detail: "Closing bracket on its own line; Racket style keeps it on the last line." });
      }
      return issues;
    });
  }

  function sortIssues(issues) {
    return [...issues].sort(
      (left, right) => (RULE_BY_ID[left.id]?.priority ?? 99) - (RULE_BY_ID[right.id]?.priority ?? 99),
    );
  }

  const api = { CONFIG, RULES, RULE_BY_ID, analyzePyret, analyzeRacket, extractTestCode, sortIssues, lexLines };
  root.CopirateRules = api;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
