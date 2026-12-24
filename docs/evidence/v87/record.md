# V-87 record

## Cloud runs, 2026-12-24 (software GPU, Chromium)

These runs stand in for no headed run; the main PC's results follow when they exist.

- **V87-A03** (`test:v87-swiftshader`): 25 scenes at 1x and 4x against the CPU oracle, interior 0.00/255 (limit 2), edges 1.16/255 at 1x and 1.20/255 at 4x (limit 4).
- **V87-A04**: the SHA-256 of every P4 rect, mask, nesting and opacity scene at 1x and 4x is the same before and after the renderer change (a throwaway spec, not kept).
- **V87-A10 and A11** (`test:v87-frame-corners`): 7/7.

```text
A05 v87-plain: 0.00/255 at , 3.8 % excluded, draws 0.00
A10 plain, canvas against PNG: 1.00/255 at (52, 81) channel 1: 178.0 for 179.0
A05 v87-drop shadow: 3.00/255 at (201, 145) channel 2: 170.0 for 173.0, 4.5 % excluded, draws 3.00
A10 drop shadow, canvas against PNG: 5.00/255 at (194, 164) channel 0: 218.0 for 223.0
A05 v87-outside border: 0.00/255 at , 6.0 % excluded, draws 0.00
A10 outside border, canvas against PNG: 5.00/255 at (108, 159) channel 1: 5.0 for 0.0
A10 frame against rectangle: 0.00/255 at
A10 seam, white showing through of 255: {"png":{"corner":64,"elsewhere":0},"canvas":{"corner":83,"elsewhere":0}}
```

**The seam** (contract section 9). In a frame without a fill, whose image covers its whole box and whose border lies outside, the white board behind shows through the antialiased line between image and border along a round corner: at most 64 of 255 in the PNG and 83 of 255 on the canvas, within 1.5 units of the edge and nowhere else. A frame with a fill shows its own fill there.
