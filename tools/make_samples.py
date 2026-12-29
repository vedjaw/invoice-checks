# /// script
# requires-python = ">=3.11"
# dependencies = ["reportlab", "pypdfium2", "pillow", "numpy"]
# ///
"""Creates the sample invoices in public/samples. Run on a Mac: uv run tools/make_samples.py

Six fictional vendors, each with its own layout. Some files are digital PDFs, some are scans, some are phone-style photos.
"""

import io
from pathlib import Path

import numpy as np
import pypdfium2 as pdfium
from PIL import Image, ImageFilter
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.lib.utils import ImageReader
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas

OUT = Path(__file__).resolve().parent.parent / "public" / "samples"
TESTS = Path(__file__).resolve().parent.parent / "tests" / "files"  # only used by the tests, not shown on the page
FONTS = Path("/System/Library/Fonts/Supplemental")
for font in ("Arial", "Georgia", "Courier New", "Trebuchet MS", "Verdana"):
    pdfmetrics.registerFont(TTFont(font, FONTS / f"{font}.ttf"))
    pdfmetrics.registerFont(TTFont(f"{font} Bold", FONTS / f"{font} Bold.ttf"))

W, H = A4
L, R = 18 * mm, W - 18 * mm
BUYER = ["Indus Crest Retail Pvt Ltd", "7 Example Road, Bengaluru, Karnataka", "GSTIN: 29AABCI1234P1Z0"]


def money(value: float) -> str:
    sign, (whole, paise) = "-" if value < 0 else "", f"{abs(value):.2f}".split(".")
    head, tail = whole[:-3], whole[-3:]
    groups = []
    while head:
        groups.insert(0, head[-2:])
        head = head[:-2]
    return sign + ",".join([*groups, tail]) + "." + paise


def totals(lines, discount=0, freight=0, same_state=False, surcharge=0, discount_label="Less: Discount"):
    goods = sum(q * p for *_, q, _u, p in lines)
    taxable = goods - discount + freight + surcharge
    rows = [("Subtotal", goods)]
    if discount:
        rows.append((discount_label, -discount))
    if freight:
        rows.append(("Freight", freight))
    if surcharge:
        rows.append(("Fuel surcharge", surcharge))
    if discount or freight:
        rows.append(("Taxable value", taxable))
    if same_state:
        rows += [("CGST 9%", taxable * 0.09), ("SGST 9%", taxable * 0.09)]
    else:
        rows.append(("IGST 18%", taxable * 0.18))
    return rows, taxable * 1.18


class Page:
    def __init__(self, font: str, title: str):
        self.buffer, self.font = io.BytesIO(), font
        self.c = canvas.Canvas(self.buffer, pagesize=A4, invariant=1)
        self.c.setTitle(title)
        self.y = H - 24 * mm

    def text(self, x, y, value, size=9, bold=False, align="left", color=colors.black):
        self.c.setFillColor(color)
        self.c.setFont(self.font + (" Bold" if bold else ""), size)
        {"left": self.c.drawString, "right": self.c.drawRightString, "center": self.c.drawCentredString}[align](x, y, value)

    def block(self, x, y, rows, size=9, leading=12.5, align="left"):
        for i, row in enumerate(rows):
            bold = row.startswith("*")
            self.text(x, y - i * leading, row.lstrip("*"), size, bold, align)
        return y - len(rows) * leading

    def rule(self, y, x0=L, x1=R, width=0.5, color=colors.grey):
        self.c.setStrokeColor(color)
        self.c.setLineWidth(width)
        self.c.line(x0, y, x1, y)

    def footer(self):
        self.text(W / 2, 12 * mm, "Sample document for a software demo. All names and numbers are fictional.", 7.5, align="center", color=colors.grey)

    def done(self) -> bytes:
        self.footer()
        self.c.save()
        return self.buffer.getvalue()


# ---------------------------------------------------------------- one layout per vendor

def kaveri(number, date, po, lines, discount=0, freight=0, percents=None, surcharge=0, discount_label="Less: Discount"):
    """Modern: coloured header band, one PO in the header. `percents` adds a column with a discount for each item."""
    teal = colors.HexColor("#0f5c5c")
    p = Page("Arial", f"Invoice {number}")
    y = H - 24 * mm
    p.text(L, y, "Kaveri Tek Supplies Pvt Ltd", 16, True, color=teal)
    p.text(R, y, "TAX INVOICE", 15, True, "right")
    p.block(L, y - 18, ["41 Sample Street, Bengaluru, Karnataka", "GSTIN: 29AAKCK4821M1Z5", "billing@kaveritek.example"])
    p.block(R, y - 18, [f"*Invoice No: {number}", f"Invoice Date: {date}", f"*Your PO Ref: {po}"], align="right")
    y = p.block(L, y - 74, ["*Bill to", *BUYER]) - 14
    p.c.setFillColor(teal)
    p.c.rect(L, y - 6, R - L, 20, fill=1, stroke=0)
    cols = [(L + 5, "#", "left"), (L + 24, "Description", "left"), (L + 300, "Qty", "right"), (L + 336, "Unit", "right"), (L + 410, "Rate (INR)", "right"), (R - 5, "Amount (INR)", "right")]
    if percents:
        cols = [*cols[:2], (L + 250, "Qty", "right"), (L + 286, "Unit", "right"), (L + 354, "Rate (INR)", "right"), (L + 402, "Disc %", "right"), cols[-1]]
    for x, label, align in cols:
        p.text(x, y, label, 9, True, align, colors.white)
    for i, (_po, _code, item, q, unit, price) in enumerate(lines, 1):
        y -= 22
        values = [str(i), item, str(q), unit, money(price), money(q * price)]
        if percents:
            values[5:] = [f"{percents[i - 1]}%", money(q * price * (100 - percents[i - 1]) / 100)]
        for (x, _l, align), value in zip(cols, values):
            p.text(x, y, value, 9.5, align=align)
        p.rule(y - 7, color=colors.lightgrey)
    after = [(*line[:-1], line[-1] * (100 - pct) / 100) for line, pct in zip(lines, percents or [0] * len(lines))]
    rows, total = totals(after, discount, freight, same_state=True, surcharge=surcharge, discount_label=discount_label)
    y -= 26
    for label, amount in rows:
        p.text(L + 330, y, label, 9.5)
        p.text(R - 5, y, money(amount), 9.5, align="right")
        y -= 16
    p.rule(y + 10, L + 325, width=1, color=teal)
    p.text(L + 330, y - 4, "Total (INR)", 11, True)
    p.text(R - 5, y - 4, money(total), 11, True, "right")
    p.block(L, y - 44, ["*Pay to", "Account name: Kaveri Tek Supplies Pvt Ltd", "Account no: 000111222333", "IFSC: TEST0000001"])
    return p.done()


def nilgiri(number, date, lines, freight=0):
    """Traditional: serif type, item codes, lines grouped under a heading for each PO."""
    p = Page("Georgia", f"Invoice {number}")
    y = H - 26 * mm
    p.text(W / 2, y, "Nilgiri Office Works LLP", 18, True, "center")
    p.text(W / 2, y - 15, "12 Specimen Road, Coimbatore, Tamil Nadu  |  GSTIN 33AAPFN7364Q1Z1", 9, align="center")
    p.rule(y - 24, width=1.2, color=colors.black)
    p.text(L, y - 44, f"Bill No: {number}", 10.5, True)
    p.text(R, y - 44, f"Dated: {date}", 10.5, align="right")
    y = p.block(L, y - 70, ["*Billed to", *BUYER]) - 14
    p.rule(y + 14, width=0.8, color=colors.black)
    cols = [(L, "Item Code", "left"), (L + 78, "Particulars", "left"), (L + 320, "Quantity", "right"), (L + 408, "Unit Price", "right"), (R, "Amount", "right")]
    for x, label, align in cols:
        p.text(x, y, label, 9.5, True, align)
    p.rule(y - 7, width=0.8, color=colors.black)
    current = None
    for po, code, item, q, unit, price in lines:
        if po != current:
            y -= 24
            p.text(L, y, f"Against Purchase Order {po}", 9.5, True, color=colors.HexColor("#444444"))
            current = po
        y -= 18
        for (x, _l, align), value in zip(cols, [code, item, f"{q} {unit}", money(price), money(q * price)]):
            p.text(x, y, value, 9.5, align=align)
    y -= 14
    p.rule(y, width=0.8, color=colors.black)
    rows, total = totals(lines, 0, freight)
    for label, amount in [(a.replace("Freight", "Delivery charges"), b) for a, b in rows]:
        y -= 17
        p.text(L + 320, y, label, 9.5)
        p.text(R, y, money(amount), 9.5, align="right")
    y -= 22
    p.text(L + 320, y, "Grand Total Rs.", 11, True)
    p.text(R, y, money(total), 11, True, "right")
    p.block(L, y - 30, ["*Bank details", "A/c No. 000444555666", "IFSC Code TEST0000002"])
    return p.done()


def deccan(number, date, lines, freight=0):
    """Boxed grid with the PO number printed on every line."""
    p = Page("Verdana", f"Invoice {number}")
    y = H - 24 * mm
    p.text(L, y, "Deccan Network Systems LLP", 15, True)
    p.block(L, y - 16, ["88 Placeholder Tech Park, Hyderabad, Telangana", "GSTIN: 36AATFD1178J1Z9"], 8.5)
    p.text(R, y, "INVOICE", 15, True, "right")
    p.block(R, y - 18, [f"*Invoice # {number}", f"Date: {date}"], 9.5, 14, "right")
    y = p.block(L, y - 58, ["*Customer", *BUYER], 8.5) - 16
    edges = [L, L + 92, L + 268, L + 306, L + 346, L + 420, R]
    heads = ["PO Number", "Item", "Qty", "UOM", "Price", "Total"]
    grid = [heads] + [[po, item, str(q), unit, money(price), money(q * price)] for po, _c, item, q, unit, price in lines]
    top = y + 14
    for r, row in enumerate(grid):
        for i, value in enumerate(row):
            right = i in (2, 4, 5)
            p.text(edges[i + 1] - 5 if right else edges[i] + 5, y, value, 8.5, r == 0, "right" if right else "left")
        y -= 24
        p.rule(y + 14, color=colors.black)
    p.rule(top, color=colors.black)
    p.c.setLineWidth(0.5)
    for x in edges:
        p.c.line(x, top, x, y + 14)
    rows, total = totals(lines, 0, freight)
    y -= 6
    for label, amount in [(a.replace("Freight", "Shipping"), b) for a, b in rows]:
        p.text(L + 300, y, label, 9)
        p.text(R - 5, y, money(amount), 9, align="right")
        y -= 17
    p.text(L + 268, y - 4, "Amount Payable", 10.5, True)
    p.text(R - 5, y - 4, "INR " + money(total), 10.5, True, "right")
    p.block(L, y - 46, ["*Remit to", "Account Number: 000123123123", "IFSC: TEST0000006"], 9)
    return p.done()


def satluj(number, date, po, lines, bank):
    """Typewriter style, as printed by an old accounting package."""
    p = Page("Courier New", f"Invoice {number}")
    y = H - 26 * mm
    p.text(L, y, "SATLUJ PAPER HOUSE LLP", 15, True)
    p.block(L, y - 16, ["5 Mock Bazaar, Ludhiana, Punjab", "GSTIN: 03AAQFS5512K1Z4"], 10)
    y -= 56
    p.block(L, y, [f"*Invoice No : {number}", f"Invoice Date : {date}", f"PO No : {po}"], 11, 16)
    y = p.block(L, y - 62, ["*Bill To:", *BUYER], 10, 13) - 14
    cols = [(L, "Sr", "left"), (L + 28, "Description of Goods", "left"), (L + 290, "Qty", "right"), (L + 328, "Unit", "right"), (L + 402, "Rate", "right"), (R, "Amount", "right")]
    p.rule(y + 14, color=colors.black)
    for x, label, align in cols:
        p.text(x, y, label, 10.5, True, align)
    p.rule(y - 7, color=colors.black)
    for i, (_po, _c, item, q, unit, price) in enumerate(lines, 1):
        y -= 22
        for (x, _l, align), value in zip(cols, [str(i), item, str(q), unit, money(price), money(q * price)]):
            p.text(x, y, value, 10.5, align=align)
    p.rule(y - 9, color=colors.black)
    rows, total = totals(lines)
    y -= 10
    for label, amount in [*rows, ("TOTAL", total)]:
        y -= 18
        p.text(L + 300, y, label, 10.5, label == "TOTAL")
        p.text(R, y, money(amount), 10.5, label == "TOTAL", "right")
    p.block(L, y - 40, ["*NOTE: OUR BANK DETAILS HAVE CHANGED", f"Account No: {bank[0]}", f"IFSC: {bank[1]}"], 10.5, 15)
    return p.done()


def aravalli(number, date, lines, po=None, tax_inside=False):
    """Labels sit above their values. The PO number can be left out, and prices can already include tax."""
    p = Page("Trebuchet MS", f"Invoice {number}")
    y = H - 26 * mm
    p.text(L, y, "Aravalli Safety Products Pvt Ltd", 17, True, color=colors.HexColor("#7a2f12"))
    p.block(L, y - 17, ["21 Dummy Estate, Jaipur, Rajasthan", "GSTIN: 08AARCA2093L1Z7"], 10)
    y -= 66
    for x, label, value in [(L, "Invoice Number", number), (L + 170, "Invoice Date", date), (L + 330, "PO Number" if po else "Place of Supply", po or "Karnataka")]:
        p.text(x, y, label, 9, color=colors.HexColor("#555555"))
        p.text(x, y - 15, value, 11.5, True)
    p.rule(y - 26)
    y = p.block(L, y - 46, ["*Ship and bill to", *BUYER], 10, 13.5) - 18
    cols = [(L, "Product", "left"), (L + 290, "Qty", "right"), (L + 328, "Unit", "right"), (L + 402, "Rate", "right"), (R, "Amount", "right")]
    for x, label, align in cols:
        p.text(x, y, label, 10.5, True, align)
    p.rule(y - 7, width=1, color=colors.black)
    for _po, _c, item, q, unit, price in lines:
        y -= 23
        for (x, _l, align), value in zip(cols, [item, str(q), unit, money(price), money(q * price)]):
            p.text(x, y, value, 10.5, align=align)
    p.rule(y - 9)
    rows, total = totals(lines)
    if tax_inside:
        rows, total = [], sum(q * price for *_, q, _u, price in lines)
    y -= 12
    for label, amount in rows:
        y -= 18
        p.text(L + 290, y, label, 10.5)
        p.text(R, y, money(amount), 10.5, align="right")
    p.text(L + 290, y - 24, "Total Amount", 12, True)
    p.text(R, y - 24, money(total), 12, True, "right")
    if tax_inside:
        p.text(L + 290, y - 42, "Includes GST 18%", 10.5)
        p.text(R, y - 42, money(total - total / 1.18), 10.5, align="right")
        p.text(L, y - 24, "All prices include GST.", 10.5)
        y -= 24
    p.block(L, y - 62, ["*Bank", "Account No: 000222444666", "IFSC: TEST0000004"], 10.5, 14)
    return p.done()


def malabar(number, date, po, lines):
    """Rate printed before quantity, and the vendor uses its own product names."""
    p = Page("Arial", f"Invoice {number}")
    y = H - 24 * mm
    p.c.setFillColor(colors.HexColor("#e8eef7"))
    p.c.rect(0, H - 40 * mm, W, 40 * mm, fill=1, stroke=0)
    p.text(L, y, "Malabar Facility Works LLP", 17, True, color=colors.HexColor("#1d3f72"))
    p.text(L, y - 16, "9 Fictional Harbour Road, Kochi, Kerala", 9)
    p.text(L, y - 29, "GSTIN: 32AASFM6637H1Z2", 9)
    p.block(R, y, [f"*Invoice No. {number}", f"Date {date}", f"P.O. No. {po}"], 10, 14.5, "right")
    y = p.block(L, y - 78, ["*Invoice to", *BUYER]) - 16
    cols = [(L, "Particulars", "left"), (L + 300, "Rate", "right"), (L + 345, "Qty", "right"), (L + 385, "Per", "right"), (R, "Value (Rs.)", "right")]
    for x, label, align in cols:
        p.text(x, y, label, 9.5, True, align)
    p.rule(y - 7, width=1, color=colors.HexColor("#1d3f72"))
    for _po, _c, item, q, unit, price in lines:
        y -= 21
        for (x, _l, align), value in zip(cols, [item, money(price), str(q), unit, money(q * price)]):
            p.text(x, y, value, 9.5, align=align)
    p.rule(y - 9)
    rows, total = totals(lines)
    y -= 10
    for label, amount in rows:
        y -= 17
        p.text(L + 300, y, label, 9.5)
        p.text(R, y, money(amount), 9.5, align="right")
    p.text(L + 300, y - 22, "Net Payable", 11, True)
    p.text(R, y - 22, money(total), 11, True, "right")
    p.block(L, y - 58, ["*Payment details", "Account No: 000333555777", "IFSC: TEST0000005"])
    return p.done()


def boxed(seller, number, date, po, lines):
    """Everything in boxes: labels side by side above their values, an HSN column, no units, and two lines of text per item with the numbers centred beside them.
    This font has no rupee sign, which also happens on real invoices."""
    navy = colors.HexColor("#18324a")
    p = Page("Verdana", f"Invoice {number}")
    y = H - 30 * mm
    p.text(L, y, seller.upper(), 17, True, color=navy)
    p.text(R, y, "TAX INVOICE", 17, True, "right", navy)
    p.block(L, y - 16, ["2 Imaginary Lane, Bengaluru, Karnataka", "GSTIN: 29AAKCK4821M1Z5"], 8)
    y -= 62
    quarter = (R - L) / 4
    for i, (label, value) in enumerate([("INVOICE NUMBER", number), ("INVOICE DATE", date), ("DUE DATE", "29 Jan 2027"), ("PO NUMBER", po)]):
        p.text(L + 8 + i * quarter, y, label, 7, True, color=colors.grey)
        p.text(L + 8 + i * quarter, y - 19, value, 8.5, True)
    half = (L + R) / 2
    y -= 50
    p.text(L + 8, y, "BILL TO", 8.5, True, color=navy)
    p.text(half + 8, y, "SELLER", 8.5, True, color=navy)
    p.block(L + 8, y - 20, BUYER, 8, 11.5)
    p.block(half + 8, y - 20, [seller, "2 Imaginary Lane, Bengaluru, Karnataka", "GSTIN: 29AAKCK4821M1Z5"], 8, 11.5)
    y -= 84
    p.c.setFillColor(navy)
    p.c.rect(L, y - 10, R - L, 26, fill=1, stroke=0)
    cols = [(L + 6, "#", "left"), (L + 31, "ITEM DESCRIPTION", "left"), (L + 236, "HSN", "center"), (L + 288, "QTY", "center"), (R - 104, "UNIT PRICE", "right"), (R - 6, "TAXABLE VALUE", "right")]
    for x, label, align in cols:
        p.text(x, y, label, 7, True, align, colors.white)
    for i, (item, remark, hsn, q, price) in enumerate(lines, 1):
        y -= 36
        p.text(L + 31, y + 5.7, item, 8.5)
        p.text(L + 31, y - 5.8, remark, 7, color=colors.grey)
        for (x, _l, align), value in zip([cols[0], *cols[2:]], [str(i), hsn, str(q), "₹ " + money(price), "₹ " + money(q * price)]):
            p.text(x, y, value, 8, align=align)
        p.rule(y - 16, color=colors.lightgrey)
    taxable = sum(q * price for *_, q, price in lines)
    y -= 44
    p.block(L, y - 9, ["*TAX TREATMENT", "Both GST registrations are in Karnataka (state code 29). Intra-state", "supply; CGST and SGST apply."], 7, 10)
    for label, amount in [("Taxable value", taxable), ("CGST @ 9%", taxable * 0.09), ("SGST @ 9%", taxable * 0.09), ("Total GST @ 18%", taxable * 0.18), ("GRAND TOTAL", taxable * 1.18)]:
        p.text(half + 36, y, label, 8, "otal" in label or "TOTAL" in label)
        p.text(R - 6, y, "₹ " + money(amount), 8, align="right")
        y -= 21
    p.block(L + 8, y - 20, ["*BANK & REMITTANCE DETAILS", f"Beneficiary: {seller}", "Account: 000111222333", "IFSC: TEST0000001"], 8, 12)
    p.block(half + 8, y - 20, ["*PAYMENT TERMS", "Total due within 30 days of the invoice date."], 8, 12)
    p.text(L, y - 92, f"For {seller}", 8.5, True)
    return p.done()


# ---------------------------------------------------------------- turning a page into an image, a scan or a photo

def render(pdf: bytes, dpi: int) -> Image.Image:
    return pdfium.PdfDocument(pdf)[0].render(scale=dpi / 72).to_pil().convert("RGB")


def scan(pdf: bytes, seed: int, angle: float = 0.7) -> Image.Image:
    """An office scanner: slightly crooked, slightly grey, a little noisy."""
    rng = np.random.default_rng(seed)
    page = render(pdf, 200).rotate(angle, resample=Image.BICUBIC, fillcolor=(250, 250, 248))
    a = np.asarray(page.convert("L").filter(ImageFilter.GaussianBlur(0.6)), dtype=float)
    a = 28 + a * (244 - 28) / 255 + rng.normal(0, 4, a.shape)
    return Image.fromarray(np.clip(a, 0, 255).astype("uint8")).convert("RGB")


def photo(pdf: bytes, seed: int, corners) -> Image.Image:
    """A phone photo: paper on a desk, seen at an angle, unevenly lit, slightly soft."""
    rng = np.random.default_rng(seed)
    page = render(pdf, 230)
    w, h, pw, ph = 2000, 2700, page.width, page.height
    target = [(x * w, y * h) for x, y in corners]  # top left, top right, bottom right, bottom left
    source = [(0, 0), (pw, 0), (pw, ph), (0, ph)]
    rows, rhs = [], []
    for (x, y), (u, v) in zip(target, source):
        rows += [[x, y, 1, 0, 0, 0, -u * x, -u * y], [0, 0, 0, x, y, 1, -v * x, -v * y]]
        rhs += [u, v]
    warp = np.linalg.solve(np.array(rows, float), np.array(rhs, float))
    paper = np.asarray(page.transform((w, h), Image.PERSPECTIVE, warp, Image.BICUBIC), dtype=float)
    mask = Image.new("L", page.size, 255).transform((w, h), Image.PERSPECTIVE, warp, Image.BICUBIC)
    shadow = np.asarray(mask.filter(ImageFilter.GaussianBlur(30)), dtype=float)[..., None] / 255
    yy, xx = np.mgrid[0:h, 0:w]
    grain = 6 * np.sin(yy / 23 + 3 * np.sin(xx / 410)) + 4 * np.sin(yy / 7.3 + xx / 900)
    desk = (np.array([92, 66, 46]) + grain[..., None]) * (1 - 0.45 * np.roll(shadow, (18, 14), (0, 1)))
    alpha = np.asarray(mask, dtype=float)[..., None] / 255
    image = paper * np.array([0.95, 0.93, 0.88]) * alpha + desk * (1 - alpha)
    light = 1.02 - 0.34 * (xx / w) * (0.4 + 0.6 * yy / h) - 0.10 * (yy / h)
    image = image * light[..., None]
    soft = Image.fromarray(np.clip(image, 0, 255).astype("uint8")).filter(ImageFilter.GaussianBlur(0.9))
    noisy = np.asarray(soft, dtype=float) + rng.normal(0, 4.5, (h, w, 1))
    return Image.fromarray(np.clip(noisy, 0, 255).astype("uint8"))


def image_pdf(image: Image.Image) -> bytes:
    """A PDF that only contains a picture, which is what most scanners produce."""
    picture = io.BytesIO()
    image.convert("L").save(picture, "JPEG", quality=70)
    buffer = io.BytesIO()
    c = canvas.Canvas(buffer, pagesize=A4, invariant=1)
    c.drawImage(ImageReader(picture), 0, 0, W, H)
    c.save()
    return buffer.getvalue()


# ---------------------------------------------------------------- the invoices

LAPTOP = "Arvo Laptop A5420 14-inch"


def make_test_files():
    """The same invoice twice. The first uses the tax number and bank account of Kaveri Tek Supplies under another company's name."""
    TESTS.mkdir(parents=True, exist_ok=True)
    lines = [(LAPTOP, "Standard configuration, delivery included", "8471", 2, 50000)]
    for name, seller, number in [("boxed-other-company.pdf", "Kaveri Studio Pvt Ltd", "KS/26-27/0966"), ("boxed.pdf", "Kaveri Tek Supplies Pvt Ltd", "KTS/26-27/1070")]:
        (TESTS / name).write_bytes(boxed(seller, number, "30 Dec 2026", "PO-2026-002", lines))


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    save = lambda name, data: (OUT / name).write_bytes(data)
    jpg = lambda name, image, quality=80: image.save(OUT / name, quality=quality)

    save("01-one-po.pdf", kaveri("KTS-1042", "22 Dec 2026", "PO-2026-001", [
        (None, "", "Arvo A5420 Notebook 14-inch", 2, "pcs", 50000), (None, "", "Arvo P2422H 24-inch Monitor", 3, "pcs", 10000)], 5000, 1000))

    save("02-three-pos.pdf", nilgiri("NOW-2201", "23/12/2026", [
        ("PO-2026-005", "NOW-CH210", "Mesh office chair, black", 10, "nos", 8000),
        ("PO-2026-006", "NOW-DK140", "Height adjustable desk", 4, "nos", 14500),
        ("PO-2026-007", "NOW-PD300", "Mobile pedestal, 3 drawer", 6, "nos", 4200),
        ("PO-2026-007", "NOW-LP020", "LED desk lamp", 10, "nos", 950)], 2500))

    jpg("03-three-pos-one-wrong.jpg", scan(deccan("DNS-0778", "24-12-2026", [
        ("PO-2026-015", "", "Network Switch SW-2400", 3, "pcs", 18500),
        ("PO-2026-016", "", "Access Point AP-6100", 8, "pcs", 9200),
        ("PO-2026-071", "", "Cat6 Cable Box CB-6305", 10, "box", 6800)], 1500), 3))

    # Below about 200 dpi, the small print in this layout is sometimes misread.
    split = lambda number, date, quantity: kaveri(number, date, "PO-2026-002", [(None, "", LAPTOP, quantity, "pcs", 50000)])
    first = split("KTS-1051", "14 Dec 2026", 4)
    save("04a-split-first.pdf", first)
    jpg("04b-split-second.jpg", render(split("KTS-1052", "19 Dec 2026", 3), 210), 88)
    jpg("04c-split-third-photo.jpg", photo(split("KTS-1053", "24 Dec 2026", 3), 5, [(0.09, 0.05), (0.90, 0.035), (0.95, 0.95), (0.05, 0.965)]))
    save("05-over-billed.pdf", split("KTS-1054", "28 Dec 2026", 2))
    jpg("06-duplicate-photo.jpg", photo(first, 8, [(0.06, 0.035), (0.92, 0.06), (0.94, 0.965), (0.09, 0.95)]))

    save("07-bank-changed-scan.pdf", image_pdf(scan(satluj("SPH-0455", "21-Dec-2026", "PO-2026-009", [
        (None, "", "A4 Ruled Notebook 200 pages", 300, "pcs", 60), (None, "", "Gel Pen Blue Pack of 10", 50, "pack", 120)],
        ("000909090909", "TEST0000099")), 11, -0.6)))

    jpg("08-no-po-photo.jpg", photo(aravalli("ASP-3310", "26 Dec 2026", [
        (None, "", "Safety Helmet White", 40, "pcs", 350), (None, "", "Nitrile Gloves Large", 100, "pair", 85)]),
        14, [(0.07, 0.06), (0.93, 0.04), (0.91, 0.95), (0.08, 0.97)]))

    save("09-different-wording.pdf", malabar("MFW-0318", "27.12.2026", "PO-2026-013", [
        (None, "", "Lemon surface wash for tiles, 5 ltr", 24, "can", 620), (None, "", "Herbal soap refill for washrooms, 5 ltr", 20, "can", 540)]))
    jpg("10-tax-included.jpg", render(aravalli("ASP-3325", "27 Dec 2026", [(None, "", "First Aid Kit, Wall Mounted", 8, "pcs", 2183)], "PO-2026-012", True), 170), 88)

    save("11-bundled-line.pdf", kaveri("KTS-1060", "28 Dec 2026", "PO-2026-019", [(None, "", "IT equipment for new joiners", 1, "lot", 50000)]))
    save("12-discounts.pdf", kaveri("KTS-1061", "28 Dec 2026", "PO-2026-020", [
        (None, "", "Arvo Webcam WC-1080", 10, "pcs", 3000), (None, "", "Arvo USB Hub UH-7000", 20, "pcs", 1200)], 1800, 1000, [10, 5], 500))
    # The PO price is 7,500. The discount brings the total back to what 4 cost on the PO.
    jpg("13-discount-hides-price.jpg", render(kaveri("KTS-1062", "29 Dec 2026", "PO-2026-004", [
        (None, "", "Arvo Docking Station D310", 4, "pcs", 8250)], 3000, discount_label="Special discount"), 210), 88)

    make_test_files()
    for f in sorted(OUT.iterdir()):
        print(f"{f.stat().st_size / 1024:7.0f} KB  {f.name}")


if __name__ == "__main__":
    main()
