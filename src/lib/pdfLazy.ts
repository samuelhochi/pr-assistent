// PDF-Funktionen werden erst bei Bedarf geladen (pdf-lib ist gross).
import type { LetterInput, StatsPdfInput } from './pdf';

export const letterPdf = async (l: LetterInput) => (await import('./pdf')).letterPdf(l);
export const draftsPdf = async (items: { title: string; meta: string; text: string }[], heading: string) => (await import('./pdf')).draftsPdf(items, heading);
export const statsPdf = async (s: StatsPdfInput) => (await import('./pdf')).statsPdf(s);
