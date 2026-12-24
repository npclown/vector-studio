# V-84 record

Headed run of 2026-12-24 on the main PC (Windows, Chrome and Edge, `DESKTOP-DKVUSAV`) at d5b401ea, a fresh clone after install and build. There was some real key input during the run.

| Suite | Chrome | Edge |
| --- | --- | --- |
| `test:v84-clip-content` | 5/5 | 5/5 |
| `test:v30-export` | 53/53 | 53/53 |
| `test:v37-next-host` | 1/1 | 1/1 |
| `test:v53-flip` | 5/5 | 5/5 |
| `test:v62-panel-names` | 5/5 | 5/5 |
| `test:v78-auto-layout` | 3/3 | 3/3 |
| `test:m1-next-host` | 1/1 | 1/1 |
| `test:m2-next-host` | 6/6 | 6/6 |
| `test:m8-next-host` | 18/18 | 18/18 |

Printed comparisons of `test:v84-clip-content`, the same in both browsers. `A05` is the SVG against the PNG, and `A08` the open frame against a group of the same content:

```text
A05 cut: 0.00/255 at , 1.0 % excluded, draws 0.00
A05 open: 0.00/255 at , 3.6 % excluded, draws 0.00
A05 shadow at half opacity: 2.00/255 at (226, 100) channel 2: 228.0 for 226.0, 9.9 % excluded, draws 2.00
A08 shadow at half opacity: 0.00/255 at
A05 background blur: 1.00/255 at (159, 101) channel 0: 171.0 for 172.0, 9.0 % excluded, draws 1.00
A08 background blur: 0.00/255 at
```

In `test:v30-export` the SVG of the scene `crossing` was drawn twice in one browser (7.47, then 2.00, limit 6), which that suite allows (V-72).
