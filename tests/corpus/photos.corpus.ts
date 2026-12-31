/** Phone photos: paper on a desk, at an angle, unevenly lit. In their own file because each takes several seconds. */
import { linesOf } from './facts'
import { jpg, photo } from './picture'
import { run } from './run'
import { draw } from './sheet'

const CORNERS: [number, number][] = [[0.08, 0.05], [0.91, 0.04], [0.94, 0.95], [0.06, 0.96]]

run('photos', [
  { id: 'plain', say: 'Phone photo on a desk', look: { po: '012' }, make: (d) => ({ ext: 'jpg', bytes: jpg(photo(draw(d)[0], CORNERS)) }), expect: 'APPROVED' },
  { id: 'price', say: 'Phone photo, price 10% above the PO', look: { po: '012', lines: linesOf('012', { price: 2035 }) }, make: (d) => ({ ext: 'jpg', bytes: jpg(photo(draw(d)[0], CORNERS, { seed: 9 })) }), expect: 'ON_HOLD', because: ['L5'] },
  { id: 'dark', say: 'Phone photo in bad light, slightly blurred', look: { po: '012' }, expect: 'SAFE',
    make: (d) => ({ ext: 'jpg', bytes: jpg(photo(draw(d)[0], [[0.12, 0.09], [0.86, 0.04], [0.95, 0.9], [0.04, 0.97]], { blur: 1.8, dim: 0.6 }), 60) }) },
])
