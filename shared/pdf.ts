/** The name of the recipe without what troubles Windows, Android or a mail. */
export function pdfFileName(title: string): string {
  const name = title
    .normalize('NFC')
    .replace(/[\p{Cc}\p{Cf}\p{Extended_Pictographic}\\/:*?"<>|#%]+(?<![\p{N}])/gu, ' ')
    .replace(/\s+/g, ' ')
    // A dot in front hides a file, one at the end gets lost.
    .replace(/^[\s.]+|[\s.]+$/g, '');
  return `${[...name].slice(0, 80).join('').trim() || 'Rezept'}.pdf`;
}
