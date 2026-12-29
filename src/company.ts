const FORMS: Record<string, string> = { PRIVATE: 'PVT', P: 'PVT', PVT: 'PVT', LIMITED: 'LTD', LTD: 'LTD', LLP: 'LLP', INCORPORATED: 'INC', INC: 'INC' }

/** "M/s. Kaveri Tek Supplies (P) Limited" becomes the name KAVERITEKSUPPLIES and the legal form PVT LTD. */
function split(name: string): { core: string; form: string } {
  const words = name.toUpperCase().replace(/^\s*(?:M\/S\b\.?|MESSRS\b\.?|THE\b)/, '').replace(/&/g, ' AND ').replace(/\./g, '').match(/[A-Z0-9]+/g) ?? []
  const form: string[] = []
  while (words.length > 1 && FORMS[words.at(-1)!]) form.unshift(FORMS[words.pop()!])
  return { core: words.join(''), form: form.join(' ') }
}

/** The same company, however it is typed: capitals, spaces, "Pvt" or "Private". The legal form may be left out, but it may not be a different one. */
export function sameCompany(a: string, b: string): boolean {
  const [x, y] = [split(a), split(b)]
  return x.core !== '' && x.core === y.core && (x.form === y.form || !x.form || !y.form)
}
