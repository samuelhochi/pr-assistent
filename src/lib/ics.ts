// Kalenderdatei (iCalendar) für die Schweizer Tournee.
import type { Partner, TourEvent } from './types';

/** Kalender-Datei (iCalendar) für Outlook, Google Kalender usw. */
export function toIcs(events: TourEvent[], partners: Partner[]): string {
  const esc = (s: string) => s.replace(/[\\;,]/g, (c) => `\\${c}`).replace(/\n/g, '\\n');
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Grundrechtsinitiative//Schweizer Tournee//DE', 'CALSCALE:GREGORIAN'];
  for (const e of events) {
    const date = e.date.replace(/-/g, '');
    const start = e.time ? `DTSTART;TZID=Europe/Zurich:${date}T${e.time.replace(':', '')}00` : `DTSTART;VALUE=DATE:${date}`;
    const names = e.partnerIds.map((id) => partners.find((p) => p.id === id)?.organisation).filter(Boolean).join(', ');
    lines.push('BEGIN:VEVENT', `UID:${e.id}@grundrechtsinitiative`, `DTSTAMP:${stamp}`, start, `SUMMARY:${esc(e.name)}`, `LOCATION:${esc(e.location)}`, `DESCRIPTION:${esc([names && `Partner: ${names}`, e.notes].filter(Boolean).join('\n'))}`, `STATUS:${e.status === 'abgesagt' ? 'CANCELLED' : e.status === 'geplant' ? 'TENTATIVE' : 'CONFIRMED'}`, 'END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}
