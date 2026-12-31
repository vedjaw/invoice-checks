/** The vendor's name printed in other ways, and other companies using a vendor's tax number. */
import { linesOf, type Look } from './facts'
import { run, type Case } from './run'

const NAME = 'Aravalli Safety Products'
const good = (id: string, letterhead: string, look: Partial<Look> = {}): Case => ({ id, say: `The name at the top is "${letterhead}"`, look: { po: '012', letterhead, ...look }, expect: 'APPROVED' })
const other = (id: string, letterhead: string, look: Partial<Look> = {}): Case => ({ ...good(id, letterhead, look), say: `Our vendor's tax number under "${letterhead}"`, expect: 'ON_HOLD', because: ['V5', 'V6'] })
const under = (row: string): Partial<Look> => ({ vendorRows: (d) => [row, d.vendor.address, `GSTIN: ${d.vendor.gstin}`] })

run('names', [
  good('capitals', 'ARAVALLI SAFETY PRODUCTS PVT LTD'),
  good('spelled-out', `${NAME} Private Limited`),
  good('dots', `${NAME} Pvt. Ltd.`),
  good('m-s', `M/s ${NAME} Pvt Ltd`),
  good('no-legal-form', NAME),
  good('town-behind', `${NAME} Pvt Ltd, Jaipur`),
  good('iso-behind', `${NAME} Pvt Ltd (An ISO 9001 Company)`),
  good('regd', `${NAME} Pvt Ltd (Regd.)`),
  good('hyphen', `${NAME} Pvt Ltd - Jaipur Branch`),
  good('ampersand', 'Aravalli Safety Products Pvt Ltd', { before: () => ['Transport: Northline Freight Works Pvt Ltd'] }),
  good('brand-above', 'ARAVALLI', under(`A brand of ${NAME} Pvt Ltd`)),
  good('group-above', 'Rajputana Group of Companies', under(`${NAME} Pvt Ltd`)),
  good('dealer-below', `${NAME} Pvt Ltd`, under('Authorised dealer of Arvo India Pvt Ltd')),
  good('dealer-above', 'Authorised dealer: Arvo India Pvt Ltd', under(`${NAME} Pvt Ltd`)),
  good('logo-only', ' ', { bank: (d) => ['*Bank details', `Account Name: ${d.vendor.name}`, `Account No: ${d.vendor.account}`, `IFSC: ${d.vendor.ifsc}`] }),
  good('one-word-split', 'Aravalli  Safety  Products  Pvt  Ltd'),
  { id: 'no-form-llp', say: 'An LLP vendor printed without "LLP"', look: { po: '015', letterhead: 'Deccan Network Systems', lines: linesOf('015') }, expect: 'APPROVED' },
  other('other-company', 'Harbour Lane Stores Pvt Ltd'),
  other('one-letter', 'Aravali Safety Products Pvt Ltd'),
  other('extra-word', 'Aravalli Safety Products India Pvt Ltd'),
  other('other-form', 'Aravalli Safety Products LLP'),

  // Written after the reader was changed, to try names it had not seen
  good('state-in-brackets', 'ARAVALLI SAFETY PRODUCTS PVT. LTD., JAIPUR (RAJ.)'),
  good('slogan-behind', `${NAME} Pvt Ltd | Safety since 1994`),
  good('formerly', `${NAME} Pvt Ltd`, under('Formerly Rajputana Safety Works')),
  good('small-letters', 'aravalli safety products'),
  good('cin-behind', `${NAME} Pvt Ltd CIN: U00000RJ2001PTC000000`),
  good('initials-above', 'ASP', under(`${NAME} Private Limited`)),
  good('sold-by', `Sold by: ${NAME} Pvt Ltd`),
  good('supplier-name', `Supplier Name: ${NAME} Pvt Ltd`),
  good('division', 'Aravalli Gear', under(`A division of ${NAME} Pvt Ltd`)),
  good('channel-partner', `${NAME} Pvt Ltd`, under('Channel partner of Arvo India Pvt Ltd')),
  good('member-above', 'Member of Rajputana Holdings Pvt Ltd', under(`${NAME} Pvt Ltd`)),
  good('registered-company', 'A GST Registered Company', under(`${NAME} Pvt Ltd`)),
  good('slogan-supplies', 'Your partner for safety supplies', under(`${NAME} Pvt Ltd`)),
  good('the', `The ${NAME} Pvt Ltd`),
  good('town-no-comma', `${NAME} Pvt Ltd Jaipur`),
  good('copy-mark-above', 'Original for Recipient', under(`${NAME} Pvt Ltd`)),
  good('works-address', `${NAME} Pvt Ltd`, under('Works: 21 Dummy Estate')),
  other('trading', 'Aravalli Safety Products Trading Pvt Ltd'),
  other('stores', 'Harbour Lane Stores'),
  other('plain-other', 'HARBOUR LANE'),
  other('stockist', 'Harbour Lane Stores Pvt Ltd', under(`Stockist of ${NAME} Pvt Ltd`)),
  other('stockist-plain', 'HARBOUR LANE', under(`Stockists for ${NAME} Pvt Ltd`)),
  other('half-name', 'Aravalli Safety'),
  other('new-in-front', 'New Aravalli Safety Products Pvt Ltd'),
  other('and-co', 'Aravalli Safety Products & Co'),
  other('singular', 'Aravalli Safety Product Pvt Ltd'),
  other('on-behalf', 'HARBOUR LANE', under(`On behalf of ${NAME} Pvt Ltd`)),

  // One more round, after the misses of the one before were fixed
  good('gstin-behind', `${NAME} Pvt Ltd GSTIN 08AARCA2093L1Z7`),
  good('estd', `${NAME} Pvt Ltd Estd. 1994`),
  good('associate-above', 'An associate company of Rajputana Holdings Pvt Ltd', under(`${NAME} Pvt Ltd`)),
  good('subsidiary-below', `${NAME} Pvt Ltd`, under('A subsidiary of Rajputana Holdings Pvt Ltd')),
  good('iso-above', 'ISO 9001:2015 Certified Company', under(`${NAME} Pvt Ltd`)),
  good('trusted-above', 'Trusted by 500 stores', under(`${NAME} Pvt Ltd`)),
  good('unit-behind', `${NAME} Pvt Ltd, Unit II`),
  good('quotes', `"${NAME}" Pvt Ltd`),
  good('hsn-above', 'Safety shoes, helmets and supplies', under(`${NAME} Pvt Ltd`)),
  good('division-behind', `${NAME} Pvt Ltd (Helmet Division)`),
  other('longer-after-form', 'Aravalli Safety Products Exports Pvt Ltd Jaipur'),
  other('agent-behind', `Harbour Lane Stores Pvt Ltd, agents for ${NAME} Pvt Ltd`),
  other('care-of', `HARBOUR LANE c/o ${NAME} Pvt Ltd`),
  other('a-one', 'A One Safety Traders'),
])
