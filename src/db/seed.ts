/**
 * Sample vendors, POs, receipts and earlier invoices. All fictional.
 * The GSTINs have a realistic shape but a deliberately wrong check digit, and the IFSC codes start with TEST,
 * so none can belong to a real business.
 */
import type { Queryable } from './db'

export const VENDORS = [
  ['VEN-001', 'Kaveri Tek Supplies Pvt Ltd', '29AAKCK4821M1Z5', 'billing@kaveritek.example', '+91 00000 00101', '000111222333', 'TEST0000001'],
  ['VEN-002', 'Nilgiri Office Works LLP', '33AAPFN7364Q1Z1', 'accounts@nilgirioffice.example', '+91 00000 00202', '000444555666', 'TEST0000002'],
  ['VEN-003', 'Satluj Paper House LLP', '03AAQFS5512K1Z4', 'bills@satlujpaper.example', '+91 00000 00303', '000777888999', 'TEST0000003'],
  ['VEN-004', 'Aravalli Safety Products Pvt Ltd', '08AARCA2093L1Z7', 'finance@aravallisafety.example', '+91 00000 00404', '000222444666', 'TEST0000004'],
  ['VEN-005', 'Malabar Facility Works LLP', '32AASFM6637H1Z2', 'billing@malabarfacility.example', '+91 00000 00505', '000333555777', 'TEST0000005'],
  ['VEN-006', 'Deccan Network Systems LLP', '36AATFD1178J1Z9', 'invoices@deccannetwork.example', '+91 00000 00606', '000123123123', 'TEST0000006'],
]

type Line = { code?: string; item: string; qty: number; price: number; unit?: string; received?: number }
type Order = { po: string; vendor: string; date: string; status?: string; lines: Line[] }

export const ORDERS: Order[] = [
  { po: 'PO-2026-001', vendor: 'VEN-001', date: '2026-12-01', lines: [
    { item: 'Arvo Laptop A5420 14-inch', qty: 2, price: 50000 }, { item: 'Arvo Monitor P2422H 24-inch', qty: 3, price: 10000 }] },
  { po: 'PO-2026-002', vendor: 'VEN-001', date: '2026-10-05', lines: [{ item: 'Arvo Laptop A5420 14-inch', qty: 10, price: 50000 }] },
  { po: 'PO-2026-003', vendor: 'VEN-001', date: '2026-11-02', lines: [{ item: 'Arvo Monitor P2422H 24-inch', qty: 5, price: 10000 }] },
  { po: 'PO-2026-004', vendor: 'VEN-001', date: '2026-12-04', lines: [{ item: 'Arvo Docking Station D310', qty: 6, price: 7500, received: 4 }] },
  { po: 'PO-2026-005', vendor: 'VEN-002', date: '2026-12-02', lines: [{ code: 'NOW-CH210', item: 'Nilgiri Mesh Office Chair OC-210', qty: 10, price: 8000 }] },
  { po: 'PO-2026-006', vendor: 'VEN-002', date: '2026-12-03', lines: [{ code: 'NOW-DK140', item: 'Height Adjustable Desk 140 cm', qty: 4, price: 14500 }] },
  { po: 'PO-2026-007', vendor: 'VEN-002', date: '2026-12-05', lines: [
    { code: 'NOW-PD300', item: 'Mobile Pedestal 3 Drawer', qty: 6, price: 4200 }, { code: 'NOW-LP020', item: 'LED Desk Lamp', qty: 10, price: 950 }] },
  { po: 'PO-2026-008', vendor: 'VEN-002', date: '2026-10-14', lines: [{ code: 'NOW-MT800', item: 'Meeting Table 8 Seater', qty: 2, price: 32000 }] },
  { po: 'PO-2026-009', vendor: 'VEN-003', date: '2026-12-07', lines: [
    { item: 'A4 Ruled Notebook 200 pages', qty: 300, price: 60 }, { item: 'Gel Pen Blue Pack of 10', qty: 50, price: 120, unit: 'pack' }] },
  { po: 'PO-2026-010', vendor: 'VEN-003', date: '2026-10-20', lines: [{ item: 'Box File Foolscap', qty: 100, price: 140 }] },
  { po: 'PO-2026-011', vendor: 'VEN-004', date: '2026-12-08', lines: [
    { item: 'Safety Helmet White', qty: 40, price: 350 }, { item: 'Nitrile Gloves Large', qty: 100, price: 85, unit: 'pair' }] },
  { po: 'PO-2026-012', vendor: 'VEN-004', date: '2026-11-25', lines: [{ item: 'First Aid Kit Wall Mounted', qty: 8, price: 1850 }] },
  { po: 'PO-2026-013', vendor: 'VEN-005', date: '2026-12-09', lines: [
    { item: 'Floor Cleaner Concentrate Citrus 5 L', qty: 24, price: 620, unit: 'can' }, { item: 'Liquid Hand Wash Neem 5 L', qty: 20, price: 540, unit: 'can' }] },
  { po: 'PO-2026-014', vendor: 'VEN-005', date: '2026-09-18', status: 'CANCELLED', lines: [{ item: 'Industrial Wet Mop Set', qty: 15, price: 780 }] },
  { po: 'PO-2026-015', vendor: 'VEN-006', date: '2026-12-10', lines: [{ item: 'Network Switch SW-2400 24 Port', qty: 3, price: 18500 }] },
  { po: 'PO-2026-016', vendor: 'VEN-006', date: '2026-12-11', lines: [{ item: 'Wi-Fi Access Point AP-6100', qty: 8, price: 9200 }] },
  { po: 'PO-2026-017', vendor: 'VEN-006', date: '2026-12-12', lines: [{ item: 'Cat6 Cable Box CB-6305', qty: 10, price: 6800, unit: 'box' }] },
  { po: 'PO-2026-018', vendor: 'VEN-006', date: '2026-09-30', status: 'CLOSED', lines: [{ item: 'Patch Panel PP-4800 48 Port', qty: 2, price: 5400 }] },
  // Always add new POs at the end, because line numbers are given out in this order.
  { po: 'PO-2026-019', vendor: 'VEN-001', date: '2026-12-14', lines: [
    { item: 'Arvo Keyboard KB-1200', qty: 10, price: 1500 }, { item: 'Arvo Mouse MS-3100', qty: 10, price: 700 }, { item: 'Arvo Headset HS-5200', qty: 10, price: 2800 }] },
  { po: 'PO-2026-020', vendor: 'VEN-001', date: '2026-12-15', lines: [
    { item: 'Arvo Webcam WC-1080', qty: 10, price: 3000 }, { item: 'Arvo USB Hub UH-7000', qty: 20, price: 1200 }] },
]

/** Invoices approved before today, so some POs already have part of their balance used. */
const HISTORY = [
  { number: 'KTS-0987', vendor: 'VEN-001', date: '2026-11-18', po: 'PO-2026-003', line: 'POL-004', item: 'Arvo Monitor P2422H 24-inch', qty: 5, price: 10000, unit: 'pcs' },
  { number: 'NOW-2150', vendor: 'VEN-002', date: '2026-11-04', po: 'PO-2026-008', line: 'POL-010', item: 'Meeting Table 8 Seater', qty: 1, price: 32000, unit: 'pcs' },
  { number: 'SPH-0412', vendor: 'VEN-003', date: '2026-11-12', po: 'PO-2026-010', line: 'POL-013', item: 'Box File Foolscap', qty: 60, price: 140, unit: 'pcs' },
]

/** Vendors, POs and receipts. Safe to run again: rows that are already there stay as they are. */
export async function seedOrders(db: Queryable): Promise<void> {
  for (const v of VENDORS) {
    await db.query(`INSERT INTO vendors (vendor_id, legal_name, gstin, billing_email, contact_phone, bank_account, bank_ifsc) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING`, v)
  }
  let n = 0
  for (const o of ORDERS) {
    await db.query(`INSERT INTO purchase_orders (po_id, vendor_id, po_date, status) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING`, [o.po, o.vendor, o.date, o.status ?? 'OPEN'])
    for (const l of o.lines) {
      const id = `POL-${String(++n).padStart(3, '0')}`
      await db.query(
        `INSERT INTO po_line_items (po_line_id, po_id, item_code, description, quantity_ordered, unit_of_measure, unit_price) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING`,
        [id, o.po, l.code ?? null, l.item, l.qty, l.unit ?? 'pcs', l.price],
      )
      const received = o.status === 'CANCELLED' ? 0 : (l.received ?? l.qty)
      await db.query(`INSERT INTO goods_receipts (po_line_id, quantity_accepted) VALUES ($1,$2) ON CONFLICT DO NOTHING`, [id, received])
    }
  }
}

export async function seed(db: Queryable): Promise<void> {
  await seedOrders(db)
  for (const h of HISTORY) {
    const goods = h.qty * h.price
    const tax = Math.round(goods * 18) / 100
    const invoice = await db.query<{ invoice_id: number }>(
      `INSERT INTO invoices (vendor_id, vendor_invoice_number, clean_invoice_number, invoice_date, currency, po_references, discount_total,
         other_charges, tax_total, invoice_total, calculated_total, approved_amount, status, is_sample_history, decision, received_at)
       VALUES ($1,$2,$3,$4,'INR',$5,0,0,$6,$7,$7,$7,'APPROVED',true,$8,$9) RETURNING invoice_id`,
      [h.vendor, h.number, h.number.replace(/\W/g, ''), h.date, [h.po], tax, goods + tax,
        { decision: 'APPROVED', headline: `Matched ${h.po} (loaded with the sample data)` }, `${h.date}T10:00:00Z`],
    )
    const line = await db.query<{ invoice_line_id: number }>(
      `INSERT INTO invoice_line_items (invoice_id, line_no, po_reference, description, quantity, unit_of_measure, unit_price, net_unit_price, line_total)
       VALUES ($1,1,$2,$3,$4,$5,$6,$6,$7) RETURNING invoice_line_id`,
      [invoice.rows[0].invoice_id, h.po, h.item, h.qty, h.unit, h.price, goods],
    )
    await db.query(
      `INSERT INTO invoice_line_po_matches (invoice_line_id, po_line_id, matched_quantity, match_method, evidence, status)
       VALUES ($1,$2,$3,'SAME_WORDS','Loaded with the sample data','APPROVED')`,
      [line.rows[0].invoice_line_id, h.line, h.qty],
    )
  }
}
