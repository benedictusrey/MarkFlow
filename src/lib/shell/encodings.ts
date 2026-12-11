// The encodings the status bar offers, and how an encoding is named on screen.
import { t } from '../i18n/t';

export interface EncodingChoice {
  /** encoding_rs label, as the backend names it. */
  encoding: string;
  bom: boolean;
  label: string;
}

const utf8 = (): EncodingChoice => ({ encoding: 'utf-8', bom: false, label: t('encoding.utf8') });
const utf8Bom = (): EncodingChoice => ({ encoding: 'utf-8', bom: true, label: t('encoding.utf8bom') });
const OTHERS: Array<[string, string]> = [
  ['utf-16le', t('encoding.utf16le')],
  ['utf-16be', t('encoding.utf16be')],
  ['windows-1252', 'Windows-1252'],
  ['windows-1250', 'Windows-1250'],
  ['windows-1251', 'Windows-1251'],
  ['ISO-8859-2', 'ISO-8859-2'],
  ['ISO-8859-15', 'ISO-8859-15'],
  ['KOI8-R', 'KOI8-R'],
  ['Shift_JIS', 'Shift_JIS'],
  ['GBK', 'GBK'],
  ['Big5', 'Big5'],
  ['EUC-KR', 'EUC-KR'],
];

/** Encodings a file can be read as. The byte order mark is found from the bytes, so UTF-8 appears once. */
export function reopenChoices(): EncodingChoice[] {
  return [utf8(), ...OTHERS.map(([encoding, label]) => ({ encoding, bom: encoding.startsWith('utf-16'), label }))];
}

/** Encodings the next save can write. UTF-16 always carries its byte order mark, so readers know the byte order. */
export function saveChoices(): EncodingChoice[] {
  return [utf8(), utf8Bom(), ...OTHERS.map(([encoding, label]) => ({ encoding, bom: encoding.startsWith('utf-16'), label }))];
}

/** "UTF-8", "UTF-8 with BOM", "UTF-16 LE", "Windows-1252", or the label as it is for the rest. */
export function encodingLabel(encoding: string, bom: boolean): string {
  const key = encoding.toLowerCase();
  if (key === 'utf-8') return bom ? t('encoding.utf8bom') : t('encoding.utf8');
  if (key === 'utf-16le') return t('encoding.utf16le');
  if (key === 'utf-16be') return t('encoding.utf16be');
  if (key.startsWith('windows-')) return 'Windows-' + encoding.slice('windows-'.length);
  return encoding;
}

export const sameChoice = (c: EncodingChoice, encoding: string, bom: boolean): boolean =>
  c.encoding.toLowerCase() === encoding.toLowerCase() && (c.encoding.toLowerCase() !== 'utf-8' || c.bom === bom);
