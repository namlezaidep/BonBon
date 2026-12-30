const dayMs = 86_400_000;
const maximumStoredVnd = 10n ** 20n - 1n;

export function rentalSubtotal(dailyPrice: string, {start, end}: {start: Date; end: Date}) {
  const numberOfDays = (end.getTime() - start.getTime()) / dayMs;
  if (!Number.isInteger(numberOfDays) || numberOfDays < 1 || numberOfDays > 30) {
    throw new RangeError('Rental must span 1 to 30 calendar days');
  }
  if (!/^[1-9]\d{0,19}$/.test(dailyPrice)) throw new RangeError('Daily price is outside VND storage limits');
  const subtotal = BigInt(dailyPrice) * BigInt(numberOfDays);
  if (subtotal > maximumStoredVnd) throw new RangeError('Subtotal exceeds VND storage limits');
  return {numberOfDays, subtotal: subtotal.toString(), currency: 'VND' as const};
}
