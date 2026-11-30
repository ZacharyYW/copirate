// Run with: node --test test/
const test = require("node:test");
const assert = require("node:assert/strict");
const { analyzePyret, analyzeRacket } = require("../src/content/pyret-rules.js");

// Returns [{ line (1-based), id }] for compact assertions.
function run(source) {
  const lines = source.replace(/^\n/, "").split("\n");
  return analyzePyret(lines).flatMap((issues, index) => issues.map((issue) => ({ line: index + 1, id: issue.id })));
}

function ids(source) {
  return [...new Set(run(source).map((issue) => issue.id))].sort();
}

function has(source, id, line) {
  return run(source).some((issue) => issue.id === id && (line === undefined || issue.line === line));
}

const CLEAN = `
data Shape:
  | circle(radius :: Number)
  | square(side :: Number)
end

TAU = 6.28

fun sum-list(lst :: List<Number>) -> Number:
  doc: "Adds up every number in lst."
  cases (List) lst:
    | empty => 0
    | link(first, rest) => first + sum-list(rest)
  end
where:
  sum-list(empty) is 0
  sum-list([list: 3, 4]) is 7
end

fun area(shape :: Shape) -> Number:
  doc: "Area of a shape."
  cases (Shape) shape:
    | circle(radius) => (TAU / 2) * radius * radius
    | square(side) => side * side
  end
end

check "area of shapes":
  area(square(3)) is 9
end
`;

test("clean, well-styled code produces no issues", () => {
  assert.deepEqual(run(CLEAN), []);
});

test("comments and strings are ignored by code rules", () => {
  const src = `
fun ident(num :: Number) -> Number:
  doc: "uses l.first and .get(3) and x == true and camelCase = 5"
  # we could call lst.first here
  num
where:
  ident(0) is 0
end
`;
  assert.deepEqual(run(src), []);
});

test("types-missing, type-any, casing in signatures", () => {
  const src = `
fun myFunc(x, Y-val :: Any):
  doc: "d"
  x
end
`;
  const found = run(src);
  assert.ok(found.some((i) => i.id === "types-missing"));
  assert.ok(found.some((i) => i.id === "type-any"));
  assert.equal(found.filter((i) => i.id === "incorrect-casing").length, 2);
});

test("function-typed return annotation is parsed correctly", () => {
  const src = `
fun make-adder(n :: Number) -> (Number -> Number):
  doc: "d"
  lam(x): x + n end
end
`;
  assert.ok(!has(src, "types-missing"));
});

test("multi-line signatures and generic params", () => {
  const src = `
fun pair-up<A, B>(
    left :: List<A>,
    right :: List<B>) -> List<{A; B}>:
  doc: "d"
  map2({(a, b): {a; b}}, left, right)
end
`;
  assert.ok(!has(src, "types-missing"));
  assert.ok(!has(src, "poor-indent"));
});

test("data fields must be annotated and cased", () => {
  const src = `
data tree:
  | leaf
  | node(value, left_side :: Tree)
end
`;
  assert.ok(has(src, "incorrect-casing", 1));
  assert.ok(has(src, "types-missing", 3));
  assert.ok(has(src, "incorrect-casing", 3));
});

test("underscore pattern variables are allowed", () => {
  const src = `
fun non-empty(lst :: List<Number>) -> Number:
  doc: "d"
  cases (List) lst:
    | empty => 0
    | link(_, _) => 1
  end
where:
  non-empty(empty) is 0
end
`;
  assert.deepEqual(run(src), []);
  assert.ok(!has("fun g(_ :: Number) -> Number:", "incorrect-casing"));
  assert.ok(!has("  _ = run-it(3)", "incorrect-casing"));
  assert.ok(!has("  _ = run-it(3)", "poor-names"));
});

test("cases-with-deref vs no-cases", () => {
  const src = `
fun f(l :: List<Number>) -> Number:
  doc: "d"
  cases (List) l:
    | empty => 0
    | link(fst, rst) => l.first + f(rst)
  end
end

fun g(l :: List<Number>) -> Number:
  doc: "d"
  if is-empty(l): 0 else: l.first end
end
`;
  assert.ok(has(src, "cases-with-deref", 5));
  assert.ok(!has(src, "no-cases", 5));
  assert.ok(has(src, "no-cases", 11));
});

test("need-ask-block counts conditions and survives nested blocks", () => {
  const src = `
fun f(n :: Number) -> String:
  doc: "d"
  if n == 0:
    "zero"
  else if n == 1:
    cases (Option) none:
      | none => "one"
      | some(_) => "one"
    end
  else if n == 2:
    "two"
  else if n == 3:
    "three"
  else:
    "many"
  end
end
`;
  const askLines = run(src).filter((i) => i.id === "need-ask-block").map((i) => i.line);
  assert.deepEqual(askLines, [3, 5, 10, 12, 14]);
});

test("short if-chains are not flagged as need-ask-block", () => {
  const src = `
fun f(n :: Number) -> String:
  doc: "d"
  if n == 0:
    "zero"
  else if n == 1:
    "one"
  else:
    "many"
  end
end
`;
  assert.ok(!has(src, "need-ask-block"));
});

test("if-for-bool: multi-line, single-line, and == true", () => {
  const multi = `
fun f(n :: Number) -> Boolean:
  doc: "d"
  if n > 3:
    true
  else:
    false
  end
end
`;
  assert.ok(has(multi, "if-for-bool", 3));
  assert.ok(has("x = if a: false else: true end", "if-for-bool"));
  assert.ok(has("  y = is-empty(l) == true", "if-for-bool"));
});

test("indexing: list .get flagged, string-dict .get(\"key\") not", () => {
  assert.ok(has("  x = lst.get(i)", "inappropriate-indexing"));
  assert.ok(!has('  x = sd.get("key")', "inappropriate-indexing"));
  assert.ok(!has("  x = sd.get-value(k)", "inappropriate-indexing"));
});

test("poor-tuple, lonely-parens, var, print", () => {
  assert.ok(has("  x = t.{0}", "poor-tuple"));
  assert.ok(!has("  {a; b} = t", "poor-tuple"));
  assert.ok(has("  ])", "lonely-parens"));
  assert.ok(has("var count = 0", "avoid-var"));
  assert.ok(has("  print(x)", "extraneous-code"));
});

test("commented-out code is grouped into one finding", () => {
  const src = `
# fun old(x):
#   x + 1
# end

# This helper computes the total.
`;
  const found = run(src).filter((i) => i.id === "extraneous-code");
  assert.equal(found.length, 1);
  assert.equal(found[0].line, 1);
});

test("missing check string, missing doc, needs-spacing", () => {
  const src = `
fun f(x :: Number) -> Number:
  x
end
fun g(x :: Number) -> Number:
  doc: ""
  x
end

check:
  f(1) is 1
end
`;
  assert.ok(has(src, "poor-documentation", 1));
  assert.ok(has(src, "poor-documentation", 5));
  assert.ok(has(src, "needs-spacing", 4));
  assert.ok(has(src, "check-strings-missing", 9));
});

test("poor-indent: wrong body depth and tabs", () => {
  const src = `
fun f(x :: Number) -> Number:
  doc: "d"
  if x > 0:
      x
  else:
    0
  end
end
`;
  assert.ok(has(src, "poor-indent", 4));
  assert.ok(has("fun f():\n\tx\nend", "poor-indent", 2));
});

test("magic numbers are flagged in code but not in tests or constants", () => {
  const src = `
SPEED-LIMIT = 65

fun f(x :: Number) -> Number:
  doc: "d"
  x * 37
where:
  f(2) is 74
end
`;
  const found = run(src).filter((i) => i.id === "magic-numbers").map((i) => i.line);
  assert.deepEqual(found, [5]);
});

test("excessive documentation counts triple-quoted lines", () => {
  const src = `
fun f(x :: Number) -> Number:
  doc: \`\`\`
       one
       two
       three\`\`\`
  x
end
`;
  assert.ok(has(src, "excessive-documentation", 2));
});

test("racket: line length and lonely closing parens", () => {
  const issues = analyzeRacket(["(define (f x)", "  (+ x 1)", "  )"]);
  assert.equal(issues[2][0].id, "lonely-parens");
});

test("return types are recognized in many forms", () => {
  for (const header of [
    "fun f(x :: Number)->Number:",
    "fun f(x :: Number) -> {Number; Number}:",
    "fun f(x :: Number) -> {a :: Number, b :: String}:",
    "fun f(x :: Number) -> Number%(is-positive):",
    "fun f(x :: Number) -> L.List<Number>:",
    "fun f(x :: Number) -> Option<Number>: # comment",
    "fun f(x :: Number)\n  -> Number:",
  ]) {
    const missing = run(header).filter((i) => i.id === "types-missing");
    assert.deepEqual(missing, [], header);
  }
});

test("poor-names: single-letter names outside tests", () => {
  const src = `
fun total(l :: List<Number>) -> Number:
  doc: "d"
  n = 0
  for fold(a from n, item from l): a + item end
  map(lam(x): x end, l)
where:
  x = 3
  total([list: x]) is 3
end
`;
  const lines = run(src).filter((i) => i.id === "poor-names").map((i) => i.line);
  assert.deepEqual(lines, [1, 3]);
});

test("needs-spacing: tokens and bindings", () => {
  assert.ok(has("  y = f(a,b)", "needs-spacing"));
  assert.ok(has("fun go(a::Number) -> Number:", "needs-spacing"));
  assert.ok(has("fun go(a :: Number)->Number:", "needs-spacing"));
  assert.ok(has("  total=5", "needs-spacing"));
  assert.ok(has("fun go (a :: Number) -> Number:", "needs-spacing"));
  assert.ok(!has("  total = f(a, b)", "needs-spacing"));
  assert.ok(!has('  msg = "a,b::c"', "needs-spacing"));
});

test("extra-spacing: repeated blank lines and blank after header", () => {
  const src = "fun go(num :: Number) -> Number:\n\n  num\nend\n\n\n\n\nfun stop(num :: Number) -> Number:\n  num\nend";
  assert.ok(has(src, "extra-spacing", 2));
  assert.ok(has(src, "extra-spacing", 5));
  const three = "data Unit:\n  | unit\nend\n\n\n\ndata Other:\n  | other\nend";
  assert.ok(!has(three, "extra-spacing"));
});

test("missing-tests uses this file's tests plus tests from other files", () => {
  const { analyzePyret, extractTestCode } = require("../src/content/pyret-rules.js");
  const code = ["fun tested(num :: Number) -> Number:", '  doc: "d"', "  num", "end", "",
    "fun untested(num :: Number) -> Number:", '  doc: "d"', "  num", "end"];
  const flagged = (issues) => issues.flatMap((list, i) => list.filter((x) => x.id === "missing-tests").map(() => i + 1));
  assert.deepEqual(flagged(analyzePyret(code)), [1, 6]);
  const external = extractTestCode(['check "tests":', "  tested(1) is 1", "end"]);
  assert.deepEqual(flagged(analyzePyret(code, { externalTestCode: external })), [6]);
});

test("magic-numbers ignores multi-line constants and named local bindings", () => {
  const src = `
GRAPH-A =
  [list:
    edge("A", "C", 0),
    edge("D", "A", 0.5),
    edge("A", "B", 10),
    edge("F", "C", 9)]

fun scaled(num :: Number) -> Number:
  doc: "d"
  limit = 37
  weights = [list:
    num * 4,
    num * 5]
  num * limit * 12
end
`;
  const found = run(src).filter((i) => i.id === "magic-numbers").map((i) => i.line);
  assert.deepEqual(found, [14]);
});

test("poor-names ignores cases pattern variables like link(f, r)", () => {
  const src = `
fun len(lst :: List<Number>) -> Number:
  doc: "d"
  cases (List) lst:
    | empty => 0
    | link(f, r) => 1 + len(r)
  end
where:
  len(empty) is 0
end
`;
  assert.ok(!has(src, "poor-names"));
});

test("poor-indent measures a wrapped fun header from the fun line", () => {
  const src = `
fun randomize-directions(graph :: Graph) -> Graph:
  doc: \`\`\`makes the edges go in a random direction,
       while assuring that edges between the same vertices
       list those vertices in the same order\`\`\`
  sorted-graph = sort-edges-by-names(graph)
  fun track-progress(gph :: Graph, progress :: Graph)
    -> Graph:
    cases (List) gph:
      | empty => progress
      | link(f, r) => track-progress(r, link(f, progress))
    end
  end
  track-progress(sorted-graph, empty)
end

fun wrapped(
    first-arg :: Number)
  -> Number:
  doc: "d"
  first-arg
end
`;
  assert.deepEqual(run(src).filter((i) => i.id === "poor-indent"), []);
});
