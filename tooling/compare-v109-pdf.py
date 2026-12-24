"""V109-A08 (docs/plans/viz-v109-shadow-spread-contract.md): draws `drop.pdf` and `inner.pdf` of a
directory with PDFium at 1 px per unit on white and compares each with `<name>.pdf.png`, the PNG
export of the same scene. The files come from tests/v109-shadow-spread with V109_OUTPUT_DIR set.

    pip install pypdfium2==5.16.0 pillow numpy
    python tooling/compare-v109-pdf.py <directory>

V72-A03's pixel rule: a pixel fails when a channel lies more than 8/255 outside the range of its
3 x 3 neighbourhood in the PNG, since PDFium moves edges and pictures by up to a pixel.
"""

import sys
from pathlib import Path

import numpy as np
import pypdfium2 as pdfium
from PIL import Image

LIMIT = 8


def main() -> int:
    directory = Path(sys.argv[1])
    failed = False
    for name in ("drop", "inner"):
        png = np.asarray(Image.open(directory / f"{name}.pdf.png").convert("RGBA")).astype(float)
        height, width = png.shape[:2]
        alpha = png[..., 3:] / 255
        expected = png[..., :3] * alpha + 255 * (1 - alpha)
        page = pdfium.PdfDocument(directory / f"{name}.pdf")[0]
        drawn = page.render(scale=width / page.get_width()).to_pil().convert("RGB")
        actual = np.asarray(drawn).astype(float)[:height, :width]
        padded = np.pad(expected, ((1, 1), (1, 1), (0, 0)), mode="edge")
        windows = [padded[y : y + height, x : x + width] for y in range(3) for x in range(3)]
        outside = np.maximum(np.min(windows, axis=0) - actual, actual - np.max(windows, axis=0))
        worst = float(np.maximum(outside, 0).max())
        print(f"{name}: {worst:.0f}/255 outside the neighbourhood, limit {LIMIT}")
        failed = failed or worst > LIMIT
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
