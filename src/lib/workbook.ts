export function workbookStaffId(value: unknown): string {
  // Staff IDs in the spreadsheets are typically 6 digits with leading zeros.
  // Excel sometimes coerces them into numbers, which would drop the leading zeros.
  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(Math.trunc(value)).padStart(6, '0')
  }

  const cleaned = String(value ?? '').replace(/\s+/g, '')
  if (/^\d+$/.test(cleaned) && cleaned.length > 0 && cleaned.length < 6) {
    return cleaned.padStart(6, '0')
  }
  return cleaned
}

export function excelSerialToUtcDate(serial: number): Date {
  // Excel stores dates as days since 1900-01-00. The 25569 offset brings us to 1970-01-01.
  const utcDays = Math.floor(serial - 25569)
  return new Date(utcDays * 86400 * 1000)
}
