// V-72 contract (docs/plans/viz-v72-export-formats-contract.md), V72-P2: the objects of a PDF 1.4
// file, without knowledge of what they draw.

/** A number as PDF writes it: no exponent, at most `digits` decimals. */
export function pdfNumber(value: number, digits = 5): string {
  const text = value.toFixed(digits);
  const trimmed = text.includes('.') ? text.replace(/\.?0+$/, '') : text;
  return trimmed === '-0' || trimmed === '' ? '0' : trimmed;
}

/** A matrix's six numbers. The linear part keeps more digits, as it multiplies coordinates. */
export function pdfMatrix(m: readonly number[]): string {
  return m.map((value, index) => pdfNumber(value, index < 4 ? 9 : 5)).join(' ');
}

async function deflate(data: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  // `deflate` is the zlib format, which is what `/FlateDecode` reads.
  const stream = new Blob([data]).stream().pipeThrough(new CompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Collects numbered objects and writes the file. Object 1 is the catalog and 2 the page tree. */
export class PdfFile {
  private readonly bodies: (readonly Uint8Array<ArrayBuffer>[] | undefined)[] = [
    undefined,
    undefined,
  ];
  private readonly pages: number[] = [];

  /** Reserves an object number, to be given a body later. */
  reserve(): number {
    this.bodies.push(undefined);
    return this.bodies.length;
  }

  set(id: number, ...parts: readonly (string | Uint8Array<ArrayBuffer>)[]): void {
    const encoder = new TextEncoder();
    this.bodies[id - 1] = parts.map((part) =>
      typeof part === 'string' ? encoder.encode(part) : part,
    );
  }

  add(body: string): number {
    const id = this.reserve();
    this.set(id, body);
    return id;
  }

  /** Writes stream object `id` with the entries `dictionary`, already encoded by `filter`. */
  setEncoded(id: number, dictionary: string, filter: string, data: Uint8Array<ArrayBuffer>): void {
    this.set(
      id,
      `<< ${dictionary} /Filter /${filter} /Length ${data.length} >>\nstream\n`,
      data,
      '\nendstream',
    );
  }

  /** Writes stream object `id`, compressed. */
  async setStream(
    id: number,
    dictionary: string,
    data: string | Uint8Array<ArrayBuffer>,
  ): Promise<void> {
    const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
    this.setEncoded(id, dictionary, 'FlateDecode', await deflate(bytes));
  }

  /** Adds a page with the entries `dictionary`; its parent is added here. */
  addPage(dictionary: string): void {
    this.pages.push(this.add(`<< /Type /Page /Parent 2 0 R ${dictionary} >>`));
  }

  /** The file, or null without a page. */
  write(): Blob | null {
    if (this.pages.length === 0) return null;
    this.set(1, '<< /Type /Catalog /Pages 2 0 R >>');
    const kids = this.pages.map((id) => `${id} 0 R`).join(' ');
    this.set(2, `<< /Type /Pages /Count ${this.pages.length} /Kids [${kids}] >>`);
    const encoder = new TextEncoder();
    const out: Uint8Array<ArrayBuffer>[] = [];
    let at = 0;
    const push = (part: Uint8Array<ArrayBuffer>) => {
      out.push(part);
      at += part.length;
    };
    // The comment of four bytes over 127 marks the file as binary.
    push(encoder.encode('%PDF-1.4\n%'));
    push(new Uint8Array([0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));
    const offsets = this.bodies.map((parts, index) => {
      if (parts === undefined) throw new Error(`exportPdf: object ${index + 1} was not written`);
      const offset = at;
      push(encoder.encode(`${index + 1} 0 obj\n`));
      parts.forEach(push);
      push(encoder.encode('\nendobj\n'));
      return offset;
    });
    const xref = at;
    const count = offsets.length + 1;
    const rows = offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('');
    push(
      encoder.encode(
        `xref\n0 ${count}\n0000000000 65535 f \n${rows}trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`,
      ),
    );
    return new Blob(out, { type: 'application/pdf' });
  }
}
