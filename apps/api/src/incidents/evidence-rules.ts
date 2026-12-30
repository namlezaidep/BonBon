// Pure rules for evidence files. No framework imports: unit tests load this file directly.
// These are type and structure checks, not an antivirus scan.

export type EvidenceType = 'png' | 'jpeg' | 'webp' | 'pdf';
export const evidenceMimes: Record<EvidenceType, string> = {
  png: 'image/png', jpeg: 'image/jpeg', webp: 'image/webp', pdf: 'application/pdf',
};
const extensions: Record<EvidenceType, readonly string[]> = {png: ['png'], jpeg: ['jpg', 'jpeg'], webp: ['webp'], pdf: ['pdf']};
const executableNames = /\.(?:exe|dll|msi|scr|bat|cmd|ps1|vbs|jar|sh|php\d?|phtml|jsp|aspx?|html?|xhtml|svg|js|mjs|hta)\./i;

/** Reads the type from the leading bytes only. */
export function detectEvidenceType(b: Buffer): EvidenceType | null {
  if (b.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return 'png';
  if (b[0] === 255 && b[1] === 216 && b[2] === 255) return 'jpeg';
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  if (/^%PDF-[12]\.\d/.test(b.toString('latin1', 0, 8))) return 'pdf';
  return null;
}

/** The client's name is only compared with the detected type. It is never stored and never becomes a path. */
export function evidenceNameMatches(name: unknown, type: EvidenceType) {
  if (typeof name !== 'string' || name.length > 255 || /[\x00-\x1f\x7f/\\]/.test(name) || executableNames.test(name)) return false;
  const dot = name.lastIndexOf('.');
  return dot > 0 && extensions[type].includes(name.slice(dot + 1).toLowerCase());
}

/** Refuses files that are also valid as, or carry, a second format a browser or an archive tool would open. */
export function carriesSecondFormat(b: Buffer, type: EvidenceType) {
  if (type === 'png' && !endsWithPngTrailer(b)) return true;
  if (type === 'webp' && b.readUInt32LE(4) + 8 !== b.length) return true;
  // Every ZIP-based file (ZIP, JAR, DOCX, APK) needs this record within its last 64 kB.
  if (b.subarray(-65_557).includes(Buffer.from('504b0506', 'hex'))) return true;
  const text = b.toString('latin1');
  if (/<script|<\?php|<!doctype\s+html|<html/i.test(text)) return true;
  return type !== 'pdf' && /<svg|%PDF-\d/i.test(text);
}
function endsWithPngTrailer(b: Buffer) {
  return b.subarray(-12).equals(Buffer.from('0000000049454e44ae426082', 'hex'));
}

/**
 * Requires a complete PDF and refuses visible active content. Names may be written with #xx escapes, so those are decoded first.
 * Content inside compressed object streams or encrypted files is not visible here.
 */
export function pdfIsPlain(b: Buffer) {
  const text = b.toString('latin1');
  const end = [...text.slice(-1024).matchAll(/startxref\s+(\d+)\s+%%EOF/g)].at(-1);
  if (!end || Number(end[1]) >= b.length || !/\d+\s+\d+\s+obj\b/.test(text)) return false;
  const names = text.replace(/#([0-9a-f]{2})/gi, (_all, hex: string) => String.fromCharCode(parseInt(hex, 16)));
  if (/\/(?:JavaScript|Launch|EmbeddedFiles?|OpenAction|RichMedia|SubmitForm|ImportData)\b/.test(names)) return false;
  // /JS and /AA are short enough to appear by chance in compressed image data, so they are only searched outside streams.
  return !/\/(?:JS|AA)\b/.test(names.replace(/\bstream\r?\n[\s\S]*?\bendstream\b/g, ' '));
}
