

| Style Deduction | Detected? | Notes: |
| :---- | :---- | :---- |
| types-any | y | flags Any in a signature or data field |
| types-missing | y | flags missing return/parameter annotations and unannotated data variant fields |
| check-strings-missing | y | flags a check: header with no descriptive string, code & test file |
| poor-documentation | partial | flags functions with no doc: string or an empty one (quality not judged). Also missing-tests: top-level function never called in any check/where block in the submission |
| no-cases | y | flags .first/.rest outside tests (heuristic) |
| cases-with-deref | y | flags x.first/x.rest inside a cases block on x |
| using else for cases | y | flags an else =\> branch inside cases. |
| poor-indent | y | flags tabs, odd indentation, and block bodies not indented 2 past the opener (heuristic) |
| lines-over-100 | y | flags lines over 100 characters |
| lonely-parens | y | flags lines containing only bracket(s), e.g. ) or \]) |
| incorrect-casing | y | flags function names, params, fields, variants, bindings not kebab-case/UPPER-KEBAB; data names not UpperCamelCase |
| bad-function-nesting | y | flags any fun header that is indented |
| need-ask-block | y | flags if-chains with 4+ conditions (if + else ifs) |
| inappropriate-indexing | y | flags .get/.set use, except string-literal keys like .get("k") |
| poor-names | partial | flags single-letter params, variables, fields outside tests (\_, cases patterns like link(f, r), lam/for vars allowed) |
| excessive-documentation | y | flags a docstring spanning more than 3 lines |
| bad-commenting |  |  |
| extraneous-code | y | flags commented-out code runs and leftover print/spy |
| needs-spacing | y | flags missing blank line before top-level fun/data, and missing spaces after , or around :: -\> =\> = |
| incorrect-signature/types-incorrect |  |  |
| uninformative-error-messages |  |  |
| poor-tuple | y | flags tuple index access .{n} |
| tall-code |  |  |
| excessive/extra spacing | partial | flags 4+ consecutive blank lines and a blank line right after a fun header |
| if-for-bool | y | flags if returning true/false and == true / <> false |
| magic-numbers | y | flags literals other than 0, 1, 2, -1 in function bodies, skipping tests and named bindings (heuristic) |
| dangerous-defaults |  |  |
| bad-organization |  |  |
| weird-code |  |  |

# **Copirate Coverage Style Deductions** 

**Does** \= Copirate already checks this.    
**Partial** \= Copirate checks the detectable part; the rest still needs human judgment.    
**Could** \= not implemented, but detectable with pattern-matching on the displayed code text.  
**Cannot** \= requires semantic/quality judgment beyond what a line-based scanner can do.

| Style Deduction | Copirate Status | Notes |
| :---- | :---- | :---- |
| type-any | **Does** | Flags any signature containing “Any.” |
| types-missing | **Does** | Flags missing return/parameter annotations and unannotated data variant fields. |
| check-strings-missing | **Does** | Flags a check: header with no descriptive string, code & test file. |
| poor-documentation | **Partial** | Flags functions with no doc: string or an empty one (quality not judged). Add-on missing-tests flags top-level functions never called in a check/where block. |
| no-cases | **Does** | Flags .first/.rest outside tests (heuristic). |
| cases-with-deref | **Does** | Flags x.first/x.rest inside a cases block on x. |
| using else for cases | **Does** | Flags an else =\> branch inside cases. |
| poor-indent | **Does** | Flags tabs, odd indentation, and block bodies not indented 2 past the opener (heuristic). |
| lines-over-100 | **Does** | Flags lines over 100 characters. |
| lonely-parens | **Does** | Flags lines containing only bracket(s), e.g. ) or \]). |
| incorrect-casing | **Does** | Flags function names, params, fields, variants, bindings not kebab-case/UPPER-KEBAB; data names not UpperCamelCase. |
| bad-function-nesting | **Does** | Flags any fun header that is indented. |
| need-ask-block | **Does** | Flags if-chains with 4+ conditions (if + else ifs). |
| inappropriate-indexing | **Does** | Flags .get/.set use, except string-literal keys like .get("k"). |
| poor-names | **Partial** | Flags single-letter params, variables, fields outside tests (\_, cases patterns, lam/for vars allowed); descriptiveness beyond that is a judgment call. |
| excessive-documentation | **Does** | Flags a docstring spanning more than 3 lines. |
| bad-commenting | **Cannot** | Requires judging whether comments are correct, clear, or excessive in context. |
| extraneous-code | **Does** | Flags commented-out code runs and leftover print/spy. |
| needs-spacing | **Does** | Flags missing blank line before top-level fun/data, and missing spaces after , or around :: -\> =\> =. |
| incorrect-signature/types-incorrect | **Cannot** | Requires actual type-checking, not just presence of annotations. |
| uninformative-error-messages | **Cannot** | Judging whether an error message explains the condition is semantic. |
| poor-tuple | **Does** | Flags tuple index access .{n}. |
| tall-code | **Cannot** | “Excessively unreadable” line-splitting is a subjective call. |
| excessive/extra spacing | **Partial** | Flags 4+ consecutive blank lines and a blank line right after a fun header; other placement is a judgment call. |
| if-for-bool | **Does** | Flags if returning true/false and == true / <> false. |
| magic-numbers | **Does** | Flags literals other than 0, 1, 2, -1 in function bodies, skipping tests and named bindings (heuristic). |
| dangerous-defaults | **Cannot** | Requires understanding function semantics and intended behavior. |
| bad-organization | **Cannot** | Judging overall file structure and consistency is holistic, not line-level. |
| weird-code | **Cannot** | By definition a subjective, collectively-judged call. |

