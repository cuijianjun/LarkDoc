/** Increment a validated decimal revision without narrowing it to a JavaScript number. */
export function nextRevision(value) {
  const digits = value.split(''); let carry = 1
  for (let index = digits.length - 1; index >= 0 && carry; index--) {
    const next = Number(digits[index]) + carry; digits[index] = String(next % 10); carry = next > 9 ? 1 : 0
  }
  return `${carry ? '1' : ''}${digits.join('')}`
}
