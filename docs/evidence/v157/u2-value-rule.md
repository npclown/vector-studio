# V-157 U2: R4 to R6 for variables as a table of cases

Written before the code, as section 7 of the [contract](../../plans/viz-v157-paste-styles-across-files-contract.md) asks. The tests of V157-A06 use these cases and these results.

`F` is the fragment and `B` the target document. A set is written as its modes with the active one starred, then each variable with its **stored** value per mode; `→X` is an alias of X. All variables are colours unless a type is named. "Bound" is the variable a pasted layer names. Every "added" entry has a fresh ID.

## Modes and tables

| # | F (bound) | B before | Partner of each mode of F | Resolves to | B after |
| --- | --- | --- | --- | --- | --- |
| 1 | `Light*`, `Dark`; V red, blue (V) | no variables | both appended | V added | `Light*`, `Dark`; V red, blue. The active mode is the partner of F's active one |
| 2 | `Light`, `Dark*`; V red, blue (V) | no variables | both appended | V added | `Light`, `Dark*`; V red, blue |
| 3 | `Light*`, `Dark`; V red, blue (V) | `Dark*`, `Light`; V blue, red | `Light`, `Dark` by name | B's V | unchanged |
| 4 | as 3 | `Light*`, `Dark`; V red, green | by name | V added: `Dark` differs | B's V untouched; a second V red, blue |
| 5 | `Light*`; V →W, W red (V) | `Light*`; V red, plain | by name | B's V: values are compared after aliases | unchanged, W does not come |
| 6 | `Light*`, `Dark`; V red, red; W →V, →V (W) | `Light*`; V red | `Light` by name, `Dark` appended | W added; its alias makes V count, and V is B's V, since B's V in `Dark` is its value in B's active mode | `Light*`, `Dark`; V red, red; W →V, →V with B's V |
| 7 | as 6, without W (V) | `Light*`; V red | as 6 | B's V | unchanged, `Dark` is not added; a pasted frame in `Dark` loses its `variableMode` |
| 8 | `Light*`, `Dark`; V red, blue (V) | `Light*`, `Dark`, `Print`; no V | by name | V added | V red, blue, and red in `Print`: F's active value |
| 9 | as 8 | `Light`, `Print*`, `Dark`; V red, green, blue | by name | B's V: `Print` is not compared | unchanged |
| 10 | modes `A*`, `A`; V red, blue (V) | `A*`; V red | first `A` by name, second `A` appended | V added: B's V is red in the appended mode, F's is blue there | `A*`, `A`; B's V red, red; the new V red, blue |
| 11 | as 10 | `A*`, `A`; V red, blue | first to first, second to second | B's V | unchanged |
| 12 | `Light*`, `Dark`; P →Q, red; Q red, →P (P) | no variables | both appended | P added; Q counts and is added | `Light*`, `Dark`; P →Q, red; Q red, →P, with the new IDs |
| 13 | as 12 | `Light*`, `Dark`; Q red, red | by name | P added, Q is B's Q (red in both after aliases) | P →B's Q, red is added |
| 14 | `Light*`; V number 1 (V) | `Light*`; V string "1", and V number 1 | by name | B's second V: the type counts | unchanged |
| 15 | `Light*`; V1 and V2 both named V, red (both) | no variables | appended | two added: added variables are never made one | V red, V red |
| 16 | as 15 | `Light*`; V red | by name | both B's V | unchanged |
| 17 | `Light*`, `Dark`; V red, blue (nothing written names V: a linked component does) | no variables | none is stored | nothing counts | unchanged, no variables |
| 18 | 15 modes, none in B; V (V) | 2 modes | 15 appended | V added | fails, `editor.table-limit` at `/tables/variables/modes` |

In 6, 12 and 13 a second paste of the same fragment finds everything: each added variable equals the carried one in every partner, by R5's writing rule and because an alias goes to a variable of equal values.

Why no written alias closes a loop: B's own variables never name an added one. A chain of added variables is, in the partner of a mode of F, the chain of F in that mode, and in every other mode the chain of F in F's active mode, cut short where one resolves to B's; F has no loop in any of its modes.

## Written nodes

| # | Case | Expected |
| --- | --- | --- |
| a | F as 1, a layer showing red; B's active mode is `Dark` and has V red, blue | bound to B's V, shows blue |
| b | F as 1, pasted into a frame of B in `Dark` | bound, shows blue |
| c | F as 1, a copied frame in `Dark` holding a bound layer; B without variables | the frame names the new `Dark`, the layer is blue |
| d | Component stored in `Light` (fill V red, opacity N 0.5), not in B, B's place shows `Light` | detached, both bindings held |
| e | The same instance inside a copied frame in `Dark` (V blue, N 0.25) | detached with red and 0.5, both bindings removed; V and N are in B |
| f | As d, with an override of the fill by blue and an instance opacity 0.5, so the product is 0.25 | blue and 0.25 kept, both bindings removed |
| g | As f, inside the `Dark` frame | blue and 0.25 kept, both bindings held |
| h | N 0.5 bound to `opacity`; B's N is 0.5 in `Light` and 3 in `Print`, which F lacks | resolves to B's N; the binding goes, 0.5 stays |
| i | In-place paste after a mode was renamed | IDs are trusted, no table changes |
