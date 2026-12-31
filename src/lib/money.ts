import { Prisma } from '@prisma/client'

export function money(value: Prisma.Decimal.Value) {
  const amount = new Prisma.Decimal(value)
  if (!amount.isFinite() || amount.decimalPlaces() > 2 || amount.abs().gte('1000000000000')) {
    throw new Error('Expected a valid amount in naira and kobo.')
  }
  return amount
}

export function loanTerms(amount: Prisma.Decimal.Value, rate: number, duration: number) {
  const principal = money(amount)
  if (principal.lte(0) || !Number.isInteger(duration) || duration < 1 || !Number.isFinite(rate) || rate < 0) {
    throw new Error('Invalid loan terms.')
  }
  const charge = principal.mul(rate).div(100).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP)
  const totalRepayable = money(principal.plus(charge))
  // Round the instalment up to a kobo and cap the final payment at the remaining balance.
  return { totalRepayable, monthlyPayment: totalRepayable.div(duration).toDecimalPlaces(2, Prisma.Decimal.ROUND_UP) }
}

type View<T> = T extends Prisma.Decimal ? number : T extends Date ? Date :
  T extends object ? { [K in keyof T]: View<T[K]> } : T

// React cannot serialize Prisma Decimal objects. Keep dates and nulls intact,
// and only convert at the boundary to the existing numeric UI / report models.
export function moneyView<T>(value: T): View<T> {
  if (Prisma.Decimal.isDecimal(value)) return value.toNumber() as View<T>
  if (value == null || typeof value !== 'object' || value instanceof Date) return value as View<T>
  if (Array.isArray(value)) return value.map(moneyView) as View<T>
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, moneyView(v)])) as View<T>
}
