type Item = {
  itemCategory: string | null
  itemModel?: string | null
  notes?: string | null
}

export function commodityName(item: Item) {
  // Earlier requests put the description or a placeholder in the model field.
  const model = item.itemModel?.trim()
  return model && model !== 'Open Request' && model !== item.notes?.trim()
    ? model
    : item.itemCategory?.trim() || 'Commodity'
}

export function commodityAmounts(price: number | null, payments: { amount: number }[]) {
  const paid = payments.reduce((sum, row) => sum + Math.round(row.amount * 100), 0)
  return {
    paid: paid / 100,
    outstanding: price === null ? null : Math.max(0, Math.round(price * 100) - paid) / 100,
  }
}
