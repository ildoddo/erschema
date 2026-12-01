// File download helpers: .er/text blobs and PNG rendering of the diagram SVG.

export function download(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

/** Renders the diagram group (which must carry its own presentation attributes and <defs>) to a PNG. */
export async function exportPng(content: SVGGElement, filename: string, scale = 2): Promise<void> {
  const b = content.getBBox();
  const pad = 20;
  const w = b.width + pad * 2, h = b.height + pad * 2;
  const clone = content.cloneNode(true) as SVGGElement;
  clone.removeAttribute('transform');
  const xml =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w * scale}" height="${h * scale}" viewBox="${b.x - pad} ${b.y - pad} ${w} ${h}">` +
    `<rect x="${b.x - pad}" y="${b.y - pad}" width="${w}" height="${h}" fill="#ffffff"/>` +
    new XMLSerializer().serializeToString(clone) +
    '</svg>';
  const img = new Image();
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(xml);
  await img.decode();
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(w * scale);
  canvas.height = Math.ceil(h * scale);
  canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('Esportazione PNG non riuscita.');
  download(blob, filename);
}
