/**
 * A tiny PDF writer: one page per picture (JPEG), each page exactly the size of the picture on paper. No library:
 * a card is just two pictures (front, back) at the real card size.
 */
export function pdfFromJpegs(pages: { jpeg: Uint8Array; width: number; height: number }[], pageWidthMm: number, pageHeightMm: number): Blob {
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let offset = 0;
  const push = (u: Uint8Array) => {
    chunks.push(u);
    offset += u.length;
  };
  const str = (s: string) => push(enc.encode(s));
  const pw = +(pageWidthMm * 72 / 25.4).toFixed(2);
  const ph = +(pageHeightMm * 72 / 25.4).toFixed(2);

  str("%PDF-1.4\n");
  const n = pages.length;
  // 1 = catalog, 2 = pages, then three objects per page: page, content, image.
  offsets[1] = offset;
  str("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");
  offsets[2] = offset;
  str(`2 0 obj\n<< /Type /Pages /Count ${n} /Kids [${pages.map((_, i) => `${3 + i * 3} 0 R`).join(" ")}] >>\nendobj\n`);
  pages.forEach((p, i) => {
    const page = 3 + i * 3, content = page + 1, image = page + 2;
    offsets[page] = offset;
    str(`${page} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw} ${ph}] /Resources << /XObject << /Im0 ${image} 0 R >> >> /Contents ${content} 0 R >>\nendobj\n`);
    const draw = `q ${pw} 0 0 ${ph} 0 0 cm /Im0 Do Q`;
    offsets[content] = offset;
    str(`${content} 0 obj\n<< /Length ${draw.length} >>\nstream\n${draw}\nendstream\nendobj\n`);
    offsets[image] = offset;
    str(`${image} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${p.width} /Height ${p.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>\nstream\n`);
    push(p.jpeg);
    str("\nendstream\nendobj\n");
  });
  const size = 3 + n * 3;
  const xref = offset;
  str(`xref\n0 ${size}\n0000000000 65535 f \n`);
  for (let i = 1; i < size; i++) str(`${String(offsets[i]).padStart(10, "0")} 00000 n \n`);
  str(`trailer\n<< /Size ${size} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(chunks as BlobPart[], { type: "application/pdf" });
}
