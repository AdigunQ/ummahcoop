// Preserve leading zeros. Only workbook imports repair numeric IDs from Excel.
export function normalizeStaffId(value: unknown): string {
  return String(value ?? '').replace(/\s+/g, '').toUpperCase()
}
