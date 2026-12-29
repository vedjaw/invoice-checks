/** Getting a photo ready for OCR: find the sheet of paper, straighten it, and even out the lighting. Plain pixel maths. */

export interface Gray {
  data: Uint8ClampedArray
  width: number
  height: number
}
export type Point = [number, number]

export function toGray(rgba: { data: Uint8ClampedArray; width: number; height: number }): Gray {
  const out = new Uint8ClampedArray(rgba.width * rgba.height)
  for (let i = 0, p = 0; i < out.length; i++, p += 4) {
    out[i] = 0.299 * rgba.data[p] + 0.587 * rgba.data[p + 1] + 0.114 * rgba.data[p + 2]
  }
  return { data: out, width: rgba.width, height: rgba.height }
}

/** Averages each pixel with its neighbours, using running sums so the cost does not grow with the radius. */
function blur(img: Gray, radius: number): Float32Array {
  const { width: w, height: h } = img
  const rows = new Float32Array(w * h)
  const out = new Float32Array(w * h)
  for (let y = 0; y < h; y++) {
    let sum = 0
    for (let x = -radius; x < w; x++) {
      if (x + radius < w) sum += img.data[y * w + x + radius]
      if (x - radius - 1 >= 0) sum -= img.data[y * w + x - radius - 1]
      if (x >= 0) rows[y * w + x] = sum / (Math.min(w - 1, x + radius) - Math.max(0, x - radius) + 1)
    }
  }
  for (let x = 0; x < w; x++) {
    let sum = 0
    for (let y = -radius; y < h; y++) {
      if (y + radius < h) sum += rows[(y + radius) * w + x]
      if (y - radius - 1 >= 0) sum -= rows[(y - radius - 1) * w + x]
      if (y >= 0) out[y * w + x] = sum / (Math.min(h - 1, y + radius) - Math.max(0, y - radius) + 1)
    }
  }
  return out
}

function shrink(img: Gray, width: number): Gray {
  const scale = img.width / width
  const height = Math.round(img.height / scale)
  const data = new Uint8ClampedArray(width * height)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) data[y * width + x] = img.data[Math.floor(y * scale) * img.width + Math.floor(x * scale)]
  }
  return { data, width, height }
}

/** The brightness that best separates paper from background (Otsu's method). */
function threshold(img: Gray): number {
  const histogram = new Array(256).fill(0)
  for (const v of img.data) histogram[v]++
  const total = img.data.length
  const sum = histogram.reduce((s, n, v) => s + n * v, 0)
  let best = 0, bestAt = 128, count = 0, below = 0
  for (let v = 0; v < 256; v++) {
    count += histogram[v]
    below += histogram[v] * v
    if (!count || count === total) continue
    const gap = below / count - (sum - below) / (total - count)
    const score = count * (total - count) * gap * gap
    if (score > best) [best, bestAt] = [score, v]
  }
  return bestAt
}

/** Corners of the paper (top left, top right, bottom right, bottom left), or null if the page already fills the picture. */
export function findPaper(img: Gray): Point[] | null {
  const small = shrink(img, 400)
  const { width: w, height: h } = small
  const limit = threshold(small)
  const smooth = blur(small, 3)
  const seen = new Uint8Array(w * h)
  let paper: number[] = []
  for (let start = 0; start < w * h; start++) {
    if (seen[start] || smooth[start] <= limit) continue
    const area = [start]
    seen[start] = 1
    for (let i = 0; i < area.length; i++) {
      const p = area[i], x = p % w
      for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w]) {
        if (q >= 0 && q < w * h && !seen[q] && smooth[q] > limit) {
          seen[q] = 1
          area.push(q)
        }
      }
    }
    if (area.length > paper.length) paper = area
  }
  if (!paper.length) return null
  const pick = (score: (x: number, y: number) => number): Point => {
    let best = -Infinity, at = 0
    for (const p of paper) {
      const s = score(p % w, Math.floor(p / w))
      if (s > best) [best, at] = [s, p]
    }
    return [at % w, Math.floor(at / w)]
  }
  const corners = [pick((x, y) => -x - y), pick((x, y) => x - y), pick((x, y) => x + y), pick((x, y) => y - x)]
  const area = Math.abs(corners.reduce((s, [x, y], i) => {
    const [nx, ny] = corners[(i + 1) % 4]
    return s + x * ny - nx * y
  }, 0)) / 2
  // Too small to be the page, or already filling the picture, or not really four-sided: leave the photo alone.
  if (area < 0.3 * w * h || area > 0.96 * w * h || paper.length < 0.85 * area) return null
  const scale = img.width / w
  return corners.map(([x, y]) => [x * scale, y * scale])
}

function solve(a: number[][], b: number[]): number[] {
  const n = b.length
  const m = a.map((row, i) => [...row, b[i]])
  for (let c = 0; c < n; c++) {
    let pivot = c
    for (let r = c + 1; r < n; r++) if (Math.abs(m[r][c]) > Math.abs(m[pivot][c])) pivot = r
    ;[m[c], m[pivot]] = [m[pivot], m[c]]
    for (let r = 0; r < n; r++) {
      if (r === c) continue
      const f = m[r][c] / m[c][c]
      for (let k = c; k <= n; k++) m[r][k] -= f * m[c][k]
    }
  }
  return m.map((row, i) => row[n] / row[i])
}

/** The numbers that map a flat page (0 to 1 across, 0 to 1 down) onto its four corners in the photo. */
function perspective([tl, tr, br, bl]: Point[]): number[] {
  const flat: Point[] = [[0, 0], [1, 0], [1, 1], [0, 1]]
  const rows: number[][] = [], values: number[] = []
  ;[tl, tr, br, bl].forEach(([u, v], i) => {
    const [x, y] = flat[i]
    rows.push([x, y, 1, 0, 0, 0, -u * x, -u * y], [0, 0, 0, x, y, 1, -v * x, -v * y])
    values.push(u, v)
  })
  return solve(rows, values)
}

/** Where a point on the straightened page sits in the original photo. */
export function toPhoto(corners: Point[]): (x: number, y: number) => Point {
  const [a, b, c, d, e, f, g, i] = perspective(corners)
  return (x, y) => [(a * x + b * y + c) / (g * x + i * y + 1), (d * x + e * y + f) / (g * x + i * y + 1)]
}

/** Redraw the page as if it had been photographed straight on. */
export function straighten(img: Gray, corners: Point[]): Gray {
  const [tl, tr, br, bl] = corners
  const length = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1])
  const width = Math.round(Math.max(length(tl, tr), length(bl, br)))
  const height = Math.round(Math.max(length(tl, bl), length(tr, br)))
  const p = perspective(corners)
  const [a, b, c, d, e, f, g, i] = [p[0] / width, p[1] / height, p[2], p[3] / width, p[4] / height, p[5], p[6] / width, p[7] / height]
  const data = new Uint8ClampedArray(width * height)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const k = g * x + i * y + 1
      const sx = Math.min(img.width - 1.001, Math.max(0, (a * x + b * y + c) / k))
      const sy = Math.min(img.height - 1.001, Math.max(0, (d * x + e * y + f) / k))
      const x0 = sx | 0, y0 = sy | 0, fx = sx - x0, fy = sy - y0
      const at = y0 * img.width + x0
      data[y * width + x] =
        (img.data[at] * (1 - fx) + img.data[at + 1] * fx) * (1 - fy) + (img.data[at + img.width] * (1 - fx) + img.data[at + img.width + 1] * fx) * fy
    }
  }
  return { data, width, height }
}

/** Divide by the local background, so shadows and yellow light turn into an even white page. */
export function evenLight(img: Gray): Gray {
  const background = blur(img, Math.round(img.width / 40))
  const data = new Uint8ClampedArray(img.data.length)
  for (let i = 0; i < data.length; i++) data[i] = Math.min(255, (img.data[i] / Math.max(1, background[i])) * 235)
  return { data, width: img.width, height: img.height }
}

export function toRgba(img: Gray): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(img.data.length * 4)
  for (let i = 0, p = 0; i < img.data.length; i++, p += 4) {
    out[p] = out[p + 1] = out[p + 2] = img.data[i]
    out[p + 3] = 255
  }
  return out
}
