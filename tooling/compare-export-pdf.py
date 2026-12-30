"""V72-A03 (docs/plans/viz-v72-export-formats-contract.md): draws each `<name>.pdf` of a
directory with PDFium at 2 px per unit on white and compares it with `<name>.png`, the 2x PNG
export of the same scene, and each further page n with `<name>-page<n>.png`. The files come from
tests/v30-export/v72-formats.spec.ts with V72_OUTPUT_DIR set.

    pip install pypdfium2==5.16.0 pillow numpy
    python tooling/compare-export-pdf.py <directory>

PDFium moves edges and pictures by up to a pixel, so a pixel fails when a channel lies more than
8/255 outside the range of its 3 x 3 neighbourhood in the PNG. Something missing would pass that
at its edges, so the mean of a 16 x 16 block may differ by 16/255 at most, which is what moving
one full-contrast edge by a pixel does; a missing 1-unit black line makes 32.

The scenes of text and images may lie 16/255 outside, as PDFium resamples their pictures. The
range of `glass-turned` reaches 5 pixels, a pixel across an edge of that slope: the PNG gives a
half-covered pixel at the edge of turned glass the whole blur, and at 4 pixels per unit that rim is
thinner.

`flipped-content` and `cropped-images` are drawn 8 times larger and reduced: PDFium places a turned,
mirrored image up to half a pixel of its drawing off, which is not in the file and shrinks with a
larger drawing.

`inside-stroke-over-fill` may lie 64/255 outside: PDFium antialiases the clip of the stroke and the
fill below it one after the other, so up to a quarter of the fill shows along the edge (V-71
contract, section 11).

Every scene of SCENES must be there, and no other, so start with an empty directory.
"""

import sys
from pathlib import Path

import numpy as np
import pypdfium2 as pdfium
from PIL import Image

SCENES = {
    "adjusted-images",
    "adjusted-pages",
    "aligned-strokes",
    "arrowheads",
    "clips-and-mask",
    "cropped-images",
    "dashed-corners",
    "dashed-ends",
    "dashed-short-start",
    "flipped-content",
    "glass-edge-opacity",
    "glass-middle",
    "glass-over-glass",
    "glass-turned",
    "gradient-hard-stop",
    "gradients-angular",
    "gradients-diamond",
    "gradients-linear",
    "gradients-radial-stroke",
    "images",
    "inside-stroke-over-fill",
    "layer-blur",
    "multiple-strokes",
    "opacity-and-blend",
    "shadow-over-blend",
    "shadows",
    "sided-strokes",
    "strokes",
    "text",
    "text-list",
}
PAGES = {"adjusted-pages": 2}
PIXEL_LIMIT = 8
PIXEL_LIMITS = {
    "adjusted-images": 16,
    "adjusted-pages": 16,
    "text": 16,
    "text-list": 16,
    "images": 16,
    "cropped-images": 16,
    "flipped-content": 16,
    "gradients-angular": 16,
    "gradients-diamond": 16,
    "inside-stroke-over-fill": 64,
}
REACH = {"glass-turned": 5}
FINER = {"cropped-images": 8, "flipped-content": 8}
BLOCK_LIMIT = 16
BLOCK = 16


def neighbourhood(image, pick, reach):
    padded = np.pad(image, ((reach, reach), (reach, reach), (0, 0)), mode="edge")
    height, width = image.shape[:2]
    moves = range(2 * reach + 1)
    return pick([padded[y : y + height, x : x + width] for y in moves for x in moves], axis=0)


def compare(pdf, page, png, directory):
    finer = FINER.get(pdf.stem, 1)
    drawn = page.render(scale=2 * finer).to_pil().convert("RGB").reduce(finer)
    actual = np.asarray(drawn).astype(float)
    image = np.asarray(Image.open(png).convert("RGBA")).astype(float)
    alpha = image[..., 3:] / 255
    expected = image[..., :3] * alpha + 255 * (1 - alpha)
    if actual.shape != expected.shape:
        return f"size {actual.shape}, not {expected.shape}", False
    Image.fromarray(actual.astype(np.uint8)).save(directory / f"{png.stem}.pdf.png")
    reach = REACH.get(pdf.stem, 1)
    low, high = (neighbourhood(expected, pick, reach) for pick in (np.min, np.max))
    error = np.maximum(low - actual, actual - high).max(axis=2)
    y, x = np.unravel_index(error.argmax(), error.shape)
    height, width = (size // BLOCK * BLOCK for size in error.shape)
    blocks = (actual - expected)[:height, :width]
    blocks = blocks.reshape(height // BLOCK, BLOCK, width // BLOCK, BLOCK, 3)
    means = np.abs(blocks.mean(axis=(1, 3))).max(axis=2)
    v, u = np.unravel_index(means.argmax(), means.shape)
    text = (
        f"pixel {error.max():.1f} at ({x}, {y}), "
        f"block {means.max():.1f} at ({u * BLOCK}, {v * BLOCK})"
    )
    limit = PIXEL_LIMITS.get(pdf.stem, PIXEL_LIMIT)
    return text, bool(error.max() <= limit and means.max() <= BLOCK_LIMIT)


def main():
    directory = Path(sys.argv[1])
    failed = 0
    pdfs = [pdf for pdf in sorted(directory.glob("*.pdf")) if pdf.with_suffix(".png").exists()]
    for pdf in pdfs:
        pages = pdfium.PdfDocument(pdf)
        if len(pages) != PAGES.get(pdf.stem, 1):
            failed += 1
            print(f"FAIL {pdf.stem}: {len(pages)} pages")
            continue
        for number, page in enumerate(pages, 1):
            name = pdf.stem if number == 1 else f"{pdf.stem}-page{number}"
            text, good = compare(pdf, page, directory / f"{name}.png", directory)
            failed += not good
            print(f"{'PASS' if good else 'FAIL'} {name}: {text}")
    found = {pdf.stem for pdf in pdfs}
    if found != SCENES:
        sys.exit(f"missing: {sorted(SCENES - found)}, unknown: {sorted(found - SCENES)}")
    sys.exit(1 if failed else 0)


main()
