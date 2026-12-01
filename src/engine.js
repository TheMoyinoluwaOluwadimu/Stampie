// Stampie rendering engine: composes the original photo with optional print effects.
// Pure canvas code, no dependencies.

import { TEXT_DEFAULTS, textBands, layoutText, drawText, svgText } from './text.js'

// Canvas that works on the page and inside the render worker.
export const mk = (w, h) => {
  if (typeof document === 'undefined') return new OffscreenCanvas(w, h)
  const c = document.createElement('canvas'); c.width = w; c.height = h; return c
}
export const W = 1080
export const H = 1350
const NB = 32 // number of colour steps between shadow and highlight
const NOISE_SEED_DEFAULT = 372918475

export const STYLE_OPTIONS = [
  { value: 'none', label: 'None' },
  { value: 'engraved', label: 'Engraved' },
  { value: 'halftone', label: 'Halftone' },
  { value: 'noisy', label: 'Noisy' },
  { value: 'clean', label: 'Clean' },
]

export const PALETTES = {
  'Midnight blue': ['#0b3fd0', '#4d82ff', '#f4f1e8', '#0a1020'],
  Olive: ['#0f5a35', '#3f8a5e', '#e6dc9e', '#2e2a1e'],
  Cobalt: ['#0f3fa8', '#4a74d4', '#f7f4ee', '#1250c8'],
  Ink: ['#1a1a1a', '#8a8a8a', '#efe9dc', '#2b2b2b'],
  Rose: ['#8f1d3a', '#e0657f', '#f6ece4', '#2a1118'],
}

export const DEFAULTS = {
  style: 'none',
  c1: '#0f3fa8', c2: '#4a74d4', c3: '#f7f4ee', c4: '#1250c8', c5: '#f7f4ee',
  tint: 12, sp: 3.5, wt: 100, dt: 60, am: 5, fr: 70, tl: 30, wp: 70, an: 0,
  dotSize: 70, dotSpacing: 40, dotShape: 'round', halftoneContrast: 50,
  texture: false, grainAmount: 32, grainSize: 40, inkRoughness: 24, paperTexture: 28, noiseSeed: NOISE_SEED_DEFAULT,
  paletteEnabled: false, paletteApplies: 'paper', paletteName: 'Cobalt', paperOverride: false,
  effectStrength: 100, blendMode: 'multiply', noiseBlendMode: 'overlay', effectColor: 'auto', originalOpacity: 100,
  br: 0, co: 130, inv: false, frame: true, quality: 2, np: false, cs: 'wave',
  ...TEXT_DEFAULTS,
}

const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16))
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t)
const f = (n) => Math.round(n * 10) / 10
const hx = (c) => '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')
const textureEnabled = (p) => p.texture || p.style === 'noisy'
const noiseSeed = (p, salt = 0) => ((Number.isFinite(p.noiseSeed) ? p.noiseSeed : NOISE_SEED_DEFAULT) ^ salt) >>> 0
const effectInk = (p, dark, light, tone) => {
  if (p.effectColor === 'black') return '#000000'
  if (p.effectColor === 'white') return '#ffffff'
  if (p.effectColor === 'palette-shadow') return p.c1
  const color = mix(dark, light, tone)
  const neutral = color[0] * 0.299 + color[1] * 0.587 + color[2] * 0.114
  return hx([neutral, neutral, neutral])
}

function seededRandom(seed) {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6D2B79F5) | 0
    let value = state
    value = Math.imul(value ^ (value >>> 15), value | 1)
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61)
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296
  }
}

function drawPaperTexture(ctx, rect, color, amount, grainSize, seed) {
  const strength = amount / 100
  if (strength <= 0) return
  const [x, y, w, h] = rect
  const random = seededRandom(seed)
  const paper = hex(color)
  const lum = (paper[0] * 0.299 + paper[1] * 0.587 + paper[2] * 0.114) / 255
  const fleck = lum > 0.5 ? [18, 16, 14] : [255, 250, 235]
  const grain = grainSize / 100
  const count = Math.round(w * h * strength * 0.008)
  ctx.save()
  ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip()
  for (let i = 0; i < count; i++) {
    const px = x + random() * w, py = y + random() * h
    const colorMix = 0.08 + random() * 0.22
    ctx.fillStyle = hx(mix(paper, fleck, colorMix))
    ctx.globalAlpha = strength * (0.08 + random() * 0.18)
    if (random() < 0.24) {
      const length = 0.8 + grain * (2 + random() * 5)
      const thickness = 0.15 + grain * 0.45
      ctx.save()
      ctx.translate(px, py); ctx.rotate(random() * Math.PI)
      ctx.fillRect(-length / 2, -thickness / 2, length, thickness)
      ctx.restore()
    } else {
      const radius = 0.12 + grain * random() * 0.8
      ctx.beginPath(); ctx.arc(px, py, radius, 0, Math.PI * 2); ctx.fill()
    }
  }
  ctx.restore()
}

function drawPaperEdgeRoughness(ctx, bounds, meta, amount, grainSize, seed) {
  const strength = amount / 100
  if (strength <= 0 || (!meta.fm && meta.bt + meta.bb === 0)) return
  const [x, y, w, h] = bounds
  const random = seededRandom(seed)
  const count = Math.round((w + h) * strength * 0.12)
  const radius = 0.2 + (grainSize / 100) * 0.8
  ctx.save()
  ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip()
  for (let i = 0; i < count; i++) {
    let px, py
    const edge = Math.floor(random() * 4)
    if (edge < 2) {
      px = x + random() * w
      py = edge === 0 ? y + random() * 2 : y + h - random() * 2
    } else {
      px = edge === 2 ? x + random() * 2 : x + w - random() * 2
      py = y + random() * h
    }
    if (px >= meta.ox && px <= meta.ox + meta.w && py >= meta.oy && py <= meta.oy + meta.h2) continue
    ctx.fillStyle = random() < 0.5 ? '#171411' : '#fff'
    ctx.globalAlpha = strength * (0.04 + random() * 0.08)
    ctx.beginPath(); ctx.arc(px, py, radius * (0.5 + random()), 0, Math.PI * 2); ctx.fill()
  }
  ctx.restore()
}

function noiseBias(p, amount) {
  const strength = Math.max(0, Math.min(100, amount)) / 100
  if (p.effectColor === 'black') return -strength * 38
  if (p.effectColor === 'white') return strength * 38
  if (p.effectColor === 'palette-shadow') {
    const color = hex(p.c1)
    const luminance = (color[0] * 0.299 + color[1] * 0.587 + color[2] * 0.114) / 255
    return (luminance - 0.5) * strength * 76
  }
  return 0
}

function drawDust(ctx, rect, p, seed) {
  const strength = Math.max(0, Math.min(100, p.paperTexture)) / 100
  if (strength <= 0) return
  const [x, y, w, h] = rect
  const random = seededRandom(seed)
  const grain = Math.max(0, Math.min(100, p.grainSize)) / 100
  const bias = noiseBias(p, 100)
  const lightChance = Math.max(0.1, Math.min(0.9, 0.5 + bias / 128))
  const count = Math.round(w * h * strength * 0.003)
  for (let i = 0; i < count; i++) {
    const px = x + random() * w, py = y + random() * h
    ctx.fillStyle = random() < lightChance ? '#fff' : '#000'
    ctx.globalAlpha = strength * 0.65
    if (random() < 0.22) {
      const length = 0.6 + grain * (1 + random() * 3)
      const thickness = 0.12 + grain * 0.3
      ctx.save()
      ctx.translate(px, py); ctx.rotate(random() * Math.PI)
      ctx.fillRect(-length / 2, -thickness / 2, length, thickness)
      ctx.restore()
    } else {
      const radius = 0.12 + grain * random() * 0.55
      ctx.beginPath(); ctx.arc(px, py, radius, 0, Math.PI * 2); ctx.fill()
    }
  }
}

function createNoiseLayer(meta, p, includeDust = false) {
  const S = p.quality
  const canvas = mk(W * S, H * S)
  const ctx = canvas.getContext('2d')
  const grainAmount = Math.max(0, Math.min(100, p.grainAmount))
  const grainSize = Math.max(0, Math.min(100, p.grainSize))
  const blockSize = Math.max(1, Math.round(1 + grainSize * 0.19))
  const columns = Math.max(1, Math.ceil(meta.w / blockSize))
  const rows = Math.max(1, Math.ceil(meta.h2 / blockSize))
  const noise = mk(columns, rows)
  const noiseCtx = noise.getContext('2d')
  const image = noiseCtx.createImageData(columns, rows)
  const random = seededRandom(noiseSeed(p, 0x6A09E667))
  const contrast = grainAmount / 100
  const amplitude = contrast * 127.5
  const center = 128 + noiseBias(p, grainAmount)
  const alpha = grainAmount > 0 ? 255 : 0
  for (let i = 0; i < columns * rows; i++) {
    const value = Math.max(0, Math.min(255, Math.round(center + (random() * 2 - 1) * amplitude)))
    const offset = i * 4
    image.data[offset] = value
    image.data[offset + 1] = value
    image.data[offset + 2] = value
    image.data[offset + 3] = alpha
  }
  noiseCtx.putImageData(image, 0, 0)

  ctx.save()
  ctx.setTransform(S, 0, 0, S, 0, 0)
  ctx.beginPath(); ctx.rect(meta.ox, meta.oy, meta.w, meta.h2); ctx.clip()
  ctx.imageSmoothingEnabled = false
  ctx.drawImage(noise, 0, 0, columns, rows, meta.ox, meta.oy, meta.w, meta.h2)
  if (includeDust) drawDust(ctx, [meta.ox, meta.oy, meta.w, meta.h2], p, noiseSeed(p, 0xB5297A4D))
  ctx.restore()
  return canvas
}

function blur(a, w, h, r) {
  const o = new Float32Array(a.length), t = new Float32Array(a.length)
  for (let y = 0; y < h; y++) {
    let s = 0, n = 0; const row = y * w
    for (let x = -r; x <= r; x++) if (x >= 0 && x < w) { s += a[row + x]; n++ }
    for (let x = 0; x < w; x++) {
      t[row + x] = s / n
      const a1 = x + r + 1, a0 = x - r
      if (a1 < w) { s += a[row + a1]; n++ }
      if (a0 >= 0) { s -= a[row + a0]; n-- }
    }
  }
  for (let x = 0; x < w; x++) {
    let s = 0, n = 0
    for (let y = -r; y <= r; y++) if (y >= 0 && y < h) { s += t[y * w + x]; n++ }
    for (let y = 0; y < h; y++) {
      o[y * w + x] = s / n
      const a1 = y + r + 1, a0 = y - r
      if (a1 < h) { s += t[a1 * w + x]; n++ }
      if (a0 >= 0) { s -= t[a0 * w + x]; n-- }
    }
  }
  return o
}

function getGeometry(img, p) {
  const fm = p.frame, m = fm ? 46 : 0, mx = fm ? 600 : 920
  const { bt, bb } = textBands(p, m)
  const scale = Math.min(mx / img.width, (fm ? 780 : 1200) / img.height)
  const w = Math.round(img.width * scale), h0 = Math.round(img.height * scale)
  const h2 = Math.max(Math.round(h0 * 0.45), h0 - bt - bb)
  const ox = Math.round((W - w) / 2)
  const oy = Math.round((H - (h2 + 2 * m + bt + bb)) / 2) + m + bt
  const bounds = [ox - m, oy - m - bt, w + 2 * m, h2 + 2 * m + bt + bb]
  const meta = { ox, oy, w, h2, m, fm, bt, bb, tint: p.tint / 100, a: (p.an * Math.PI) / 180 }
  return { meta, bounds }
}

/**
 * Render the effect.
 * @param img HTMLImageElement
 * @param p params (see DEFAULTS)
 * @param transparent when true the background is transparent and perforations are punched out
 */
function renderEngraved(img, p, transparent) {
  const S = p.quality
  const cv = mk(W * S, H * S)
  const ctx = cv.getContext('2d', { willReadFrequently: true })
  ctx.setTransform(S, 0, 0, S, 0, 0)
  const s = hex(p.c1), h = hex(p.c2)
  if (!transparent) { ctx.fillStyle = p.c4; ctx.fillRect(0, 0, W, H) }

  const { meta, bounds } = getGeometry(img, p)
  const { ox, oy, w, h2, fm, bt, bb } = meta

  const noPaper = transparent && p.np
  if ((fm || bt + bb > 0) && !noPaper) {
    ctx.fillStyle = p.c5; ctx.fillRect(...bounds)
    if (textureEnabled(p)) drawPaperTexture(ctx, bounds, p.c5, p.paperTexture, p.grainSize, noiseSeed(p, 0xC5A11))
  }
  if (!noPaper) {
    ctx.fillStyle = p.c3; ctx.fillRect(ox, oy, w, h2)
    if (textureEnabled(p)) drawPaperTexture(ctx, [ox, oy, w, h2], p.c3, p.paperTexture, p.grainSize, noiseSeed(p, 0xC3A11))
  }

  // Luminance map at render resolution
  const nw = Math.max(1, Math.round(w * S)), nh = Math.max(1, Math.round(h2 * S))
  const t = mk(nw, nh)
  const tc = t.getContext('2d')
  const cover = Math.max(nw / img.width, nh / img.height)
  const sw = nw / cover, sh = nh / cover
  tc.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, 0, 0, nw, nh)
  const d = tc.getImageData(0, 0, nw, nh).data
  const L = new Float32Array(nw * nh)
  for (let i = 0; i < L.length; i++) L[i] = (0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2]) / 255
  const dt = p.dt / 100
  if (dt > 0) {
    const B = blur(L, nw, nh, Math.max(2, Math.round(2.5 * S)))
    for (let i = 0; i < L.length; i++) L[i] += dt * 2 * (L[i] - B[i])
  }
  const br = p.br / 100, co = p.co / 100
  for (let i = 0; i < L.length; i++) {
    let l = (L[i] - 0.5) * co + 0.5 + br
    l = l < 0 ? 0 : l > 1 ? 1 : l
    L[i] = p.inv ? 1 - l : l
  }

  // Lines
  const sp = p.sp, wt = p.wt / 100, am = p.am, fr = p.fr / 1000, tl = p.tl / 1000
  const wp = (p.wp / 100) * sp, a = meta.a, ca = Math.cos(a), sa = Math.sin(a)
  const dg = Math.hypot(w, h2) / 2 + 30
  const isEngraved = p.style === 'engraved'
  const paths = new Array(isEngraved ? 1 : NB).fill('')
  const step = isEngraved ? Math.min(1, 2 / S, Math.max(0.5, sp * 0.2)) : Math.min(1.5, Math.max(0.75, sp * 0.3))
  const mg = 2
  for (let v = -dg; v <= dg; v += sp) {
    let T = [], B = [], cb = -1, mxw = 0
    const close = () => {
      if (T.length > 1 && mxw > 0.25) {
        let q = 'M' + T[0]
        for (let i = 1; i < T.length; i++) q += 'L' + T[i]
        for (let i = B.length - 1; i >= 0; i--) q += 'L' + B[i]
        paths[cb] += q + 'Z'
      }
    }
    for (let u = -dg; u <= dg; u += step) {
      const sx = u * ca - v * sa + w / 2, sy = u * sa + v * ca + h2 / 2
      if (sx < -mg || sy < -mg || sx > w + mg || sy > h2 + mg) { close(); T = []; B = []; cb = -1; mxw = 0; continue }
      const ix = Math.min(nw - 1, Math.max(0, (sx * S) | 0)), iy = Math.min(nh - 1, Math.max(0, (sy * S) | 0))
      const l = L[iy * nw + ix]
      const ph = u * fr + v * tl
      let y = v
      if (p.cs === 'wave') y += am * Math.sin(ph)
      else if (p.cs === 'ripple') y += am * Math.sin(ph) + am * 0.5 * Math.sin(u * fr * 2.3 - v * tl * 1.7)
      else if (p.cs === 'flow') y += am * Math.sin(ph) + am * 2 * Math.sin(u * 0.006 + v * 0.011) + am * Math.cos(u * 0.011 - v * 0.007)
      y += wp * (l - 0.5) * 2 * Math.sin(u * 0.004 + 1)
      const wd = sp * wt * Math.pow(1 - l, 1.1)
      const b = isEngraved ? 0 : Math.round(l * (NB - 1))
      const tp = f(u) + ' ' + f(y - wd / 2), bt = f(u) + ' ' + f(y + wd / 2)
      if (cb < 0) { T = [tp]; B = [bt]; cb = b; mxw = wd }
      else if (b !== cb) { T.push(tp); B.push(bt); close(); T = [tp]; B = [bt]; cb = b; mxw = wd }
      else { T.push(tp); B.push(bt); if (wd > mxw) mxw = wd }
    }
    close()
  }
  const colored = []
  ctx.save()
  ctx.beginPath(); ctx.rect(ox, oy, w, h2); ctx.clip()
  ctx.translate(ox + w / 2, oy + h2 / 2); ctx.rotate(a)
  if (isEngraved) {
    ctx.fillStyle = '#fff'
    if (paths[0]) ctx.fill(new Path2D(paths[0]))
  } else {
    paths.forEach((d2, b) => {
      if (!d2) return
      const col = effectInk(p, s, h, b / (NB - 1))
      colored.push([col, d2])
      ctx.fillStyle = col
      ctx.fill(new Path2D(d2))
    })
  }
  ctx.restore()

  if (isEngraved && paths[0]) {
    const colorMap = mk(nw, nh)
    const colorCtx = colorMap.getContext('2d')
    const pixels = colorCtx.createImageData(nw, nh)
    const photoTint = Math.max(0, Math.min(100, p.tint)) / 100
    for (let i = 0; i < L.length; i++) {
      const offset = i * 4
      const tone = L[i]
      let inkR, inkG, inkB
      if (p.effectColor === 'black') inkR = inkG = inkB = 0
      else if (p.effectColor === 'white') inkR = inkG = inkB = 255
      else if (p.effectColor === 'palette-shadow') { inkR = s[0]; inkG = s[1]; inkB = s[2] }
      else {
        inkR = s[0] + (h[0] - s[0]) * tone
        inkG = s[1] + (h[1] - s[1]) * tone
        inkB = s[2] + (h[2] - s[2]) * tone
      }
      pixels.data[offset] = inkR + (d[offset] - inkR) * photoTint
      pixels.data[offset + 1] = inkG + (d[offset + 1] - inkG) * photoTint
      pixels.data[offset + 2] = inkB + (d[offset + 2] - inkB) * photoTint
      pixels.data[offset + 3] = 255
    }
    colorCtx.putImageData(pixels, 0, 0)
    ctx.save()
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.globalCompositeOperation = 'source-in'
    ctx.drawImage(colorMap, ox * S, oy * S, w * S, h2 * S)
    ctx.restore()
  }

  // Text
  const text = layoutText(ctx, p, meta, bounds)
  if (p.drawLabels !== false) drawText(ctx, text)

  return { canvas: cv, bounds, meta, paths: colored, tint: null, tintSrc: null, S, text }
}

function halftoneDotPath(shape, x, y, r) {
  const left = f(x - r), right = f(x + r), top = f(y - r), bottom = f(y + r)
  if (shape === 'square') return `M${left} ${top}L${right} ${top}L${right} ${bottom}L${left} ${bottom}Z`
  if (shape === 'diamond') return `M${f(x)} ${top}L${right} ${f(y)}L${f(x)} ${bottom}L${left} ${f(y)}Z`
  if (shape === 'line') {
    const halfHeight = f(Math.max(0.35, r * 0.3))
    return `M${left} ${f(y - halfHeight)}L${right} ${f(y - halfHeight)}L${right} ${f(y + halfHeight)}L${left} ${f(y + halfHeight)}Z`
  }
  return `M${left} ${f(y)}A${f(r)} ${f(r)} 0 1 0 ${right} ${f(y)}A${f(r)} ${f(r)} 0 1 0 ${left} ${f(y)}Z`
}

function renderHalftone(img, p, transparent) {
  const S = p.quality
  const cv = mk(W * S, H * S)
  const ctx = cv.getContext('2d')
  ctx.setTransform(S, 0, 0, S, 0, 0)
  const shadow = hex(p.c1), highlight = hex(p.c2)
  if (!transparent) { ctx.fillStyle = p.c4; ctx.fillRect(0, 0, W, H) }

  const { meta, bounds } = getGeometry(img, p)
  const { ox, oy, w, h2, fm, bt, bb } = meta
  const angle = meta.a

  const noPaper = transparent && p.np
  if ((fm || bt + bb > 0) && !noPaper) {
    ctx.fillStyle = p.c5; ctx.fillRect(...bounds)
    if (textureEnabled(p)) drawPaperTexture(ctx, bounds, p.c5, p.paperTexture, p.grainSize, noiseSeed(p, 0xC5A11))
  }
  if (!noPaper) {
    ctx.fillStyle = p.c3; ctx.fillRect(ox, oy, w, h2)
    if (textureEnabled(p)) drawPaperTexture(ctx, [ox, oy, w, h2], p.c3, p.paperTexture, p.grainSize, noiseSeed(p, 0xC3A11))
  }

  const nw = Math.max(1, Math.round(w * S)), nh = Math.max(1, Math.round(h2 * S))
  const t = mk(nw, nh)
  const tc = t.getContext('2d', { willReadFrequently: true })
  const cover = Math.max(nw / img.width, nh / img.height)
  const sw = nw / cover, sh = nh / cover
  tc.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, 0, 0, nw, nh)
  const pixels = tc.getImageData(0, 0, nw, nh).data
  const luminance = new Float32Array(nw * nh)
  for (let i = 0; i < luminance.length; i++) {
    luminance[i] = (0.299 * pixels[i * 4] + 0.587 * pixels[i * 4 + 1] + 0.114 * pixels[i * 4 + 2]) / 255
  }
  const contrast = p.halftoneContrast / 50
  const brightness = p.br / 100
  for (let i = 0; i < luminance.length; i++) {
    let value = (luminance[i] - 0.5) * contrast + 0.5 + brightness
    value = value < 0 ? 0 : value > 1 ? 1 : value
    luminance[i] = p.inv ? 1 - value : value
  }

  const dotSize = p.dotSize / 100
  const spacing = 4 + p.dotSpacing * 0.18
  const maxRadius = spacing * dotSize / 2
  const shape = ['round', 'square', 'diamond', 'line'].includes(p.dotShape) ? p.dotShape : 'round'
  const cos = Math.cos(angle), sin = Math.sin(angle)
  const extent = Math.hypot(w, h2) / 2 + spacing
  const dotPaths = Array.from({ length: NB }, () => [])
  for (let v = -extent; v <= extent; v += spacing) {
    for (let u = -extent; u <= extent; u += spacing) {
      const x = u * cos - v * sin + w / 2
      const y = u * sin + v * cos + h2 / 2
      if (x < 0 || y < 0 || x >= w || y >= h2 || dotSize <= 0) continue
      const ix = Math.min(nw - 1, Math.max(0, Math.floor(x * S)))
      const iy = Math.min(nh - 1, Math.max(0, Math.floor(y * S)))
      const value = luminance[iy * nw + ix]
      const radius = Math.max(0.4, maxRadius * Math.pow(1 - value, 0.9))
      const tone = Math.round(value * (NB - 1))
      dotPaths[tone].push(halftoneDotPath(shape, u, v, radius))
    }
  }

  const colored = []
  ctx.save()
  ctx.beginPath(); ctx.rect(ox, oy, w, h2); ctx.clip()
  ctx.translate(ox + w / 2, oy + h2 / 2); ctx.rotate(angle)
  dotPaths.forEach((parts, tone) => {
    if (!parts.length) return
    const path = parts.join('')
    const color = effectInk(p, shadow, highlight, tone / (NB - 1))
    colored.push([color, path])
    ctx.fillStyle = color
    ctx.fill(new Path2D(path))
  })
  ctx.restore()

  const text = layoutText(ctx, p, meta, bounds)
  if (p.drawLabels !== false) drawText(ctx, text)
  return { canvas: cv, bounds, meta, paths: colored, tint: null, tintSrc: null, S, text }
}

function renderNoisy(img, p) {
  const { meta, bounds } = getGeometry(img, p)
  const canvas = mk(W * p.quality, H * p.quality)
  const grainLayer = createNoiseLayer(meta, p, true)
  return {
    canvas,
    grainLayer,
    bounds,
    meta,
    paths: [],
    tint: null,
    tintSrc: null,
    S: p.quality,
    textured: p.grainAmount > 0 || p.paperTexture > 0 || p.inkRoughness > 0,
  }
}

function renderClean(img, p, transparent) {
  return renderEngraved(img, p, transparent)
}

function drawPerforations(res, p, transparent) {
  if (!res.meta.fm) return
  const ctx = res.canvas.getContext('2d')
  ctx.save()
  ctx.setTransform(res.S, 0, 0, res.S, 0, 0)
  ctx.fillStyle = p.c4
  if (transparent) ctx.globalCompositeOperation = 'destination-out'
  const st = 26, [x0, y0, ww, hh] = res.bounds
  const nx = Math.round(ww / st), ny = Math.round(hh / st)
  for (let i = 0; i <= nx; i++) { const x = x0 + (i * ww) / nx; for (const y of [y0, y0 + hh]) { ctx.beginPath(); ctx.arc(x, y, 9, 0, 7); ctx.fill() } }
  for (let i = 0; i <= ny; i++) { const y = y0 + (i * hh) / ny; for (const x of [x0, x0 + ww]) { ctx.beginPath(); ctx.arc(x, y, 9, 0, 7); ctx.fill() } }
  ctx.restore()
}

const RENDERERS = {
  engraved: renderEngraved,
  halftone: renderHalftone,
  noisy: renderNoisy,
  clean: renderClean,
}

const PAPER_CREAM = '#f7f4ee'

function paperColors(p) {
  if (p.paperOverride || (p.paletteEnabled && p.paletteApplies === 'paper')) return { paper: p.c3, border: p.c5 }
  return { paper: PAPER_CREAM, border: PAPER_CREAM }
}

function renderBase(img, p, transparent, meta, bounds, S) {
  const canvas = mk(W * S, H * S)
  const ctx = canvas.getContext('2d')
  ctx.setTransform(S, 0, 0, S, 0, 0)
  if (!transparent) { ctx.fillStyle = p.c4; ctx.fillRect(0, 0, W, H) }

  const { paper, border } = paperColors(p)
  const noPaper = transparent && p.np
  const paperTextureEnabled = p.style !== 'none' && p.effectStrength > 0 && textureEnabled(p)
  if ((meta.fm || meta.bt + meta.bb > 0) && !noPaper) {
    ctx.fillStyle = border
    ctx.fillRect(...bounds)
    if (paperTextureEnabled) drawPaperTexture(ctx, bounds, border, p.paperTexture, p.grainSize, noiseSeed(p, 0xC5A11))
  }
  if (!noPaper) {
    ctx.fillStyle = paper
    ctx.fillRect(meta.ox, meta.oy, meta.w, meta.h2)
    if (paperTextureEnabled) drawPaperTexture(ctx, [meta.ox, meta.oy, meta.w, meta.h2], paper, p.paperTexture, p.grainSize, noiseSeed(p, 0xC3A11))
  }
  if (!noPaper && paperTextureEnabled) drawPaperEdgeRoughness(ctx, bounds, meta, p.inkRoughness, p.grainSize, noiseSeed(p, 0xD57A))

  const opacity = p.style === 'none' ? 1 : Math.max(0, Math.min(100, p.originalOpacity)) / 100
  const nw = Math.max(1, Math.round(meta.w * S)), nh = Math.max(1, Math.round(meta.h2 * S))
  const cover = Math.max(nw / img.width, nh / img.height)
  const sw = nw / cover, sh = nh / cover
  ctx.globalAlpha = opacity
  ctx.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, meta.ox, meta.oy, meta.w, meta.h2)
  ctx.globalAlpha = 1
  return { canvas, bounds, meta, S }
}

function renderEffectLayer(img, p) {
  const renderer = Object.prototype.hasOwnProperty.call(RENDERERS, p.style) ? RENDERERS[p.style] : renderEngraved
  const effectParams = { ...p, np: true, drawLabels: false }
  const res = renderer(img, effectParams, true)
  if (p.style !== 'noisy' && p.style !== 'engraved' && p.tint > 0) mixEffectPhotoColors(img, res, p.tint)
  if (p.style !== 'noisy' && p.texture && p.grainAmount > 0) {
    res.grainLayer = createNoiseLayer(res.meta, p)
  }
  res.textured = textureEnabled(p) && (p.grainAmount > 0 || p.inkRoughness > 0 || p.paperTexture > 0)
  return res
}

function mixEffectPhotoColors(img, effect, amount) {
  const blend = Math.max(0, Math.min(100, amount)) / 100
  if (blend <= 0) return

  const { meta, S } = effect
  const photo = mk(W * S, H * S)
  const ctx = photo.getContext('2d', { willReadFrequently: true })
  const width = Math.max(1, Math.round(meta.w * S))
  const height = Math.max(1, Math.round(meta.h2 * S))
  const cover = Math.max(width / img.width, height / img.height)
  const sourceWidth = width / cover
  const sourceHeight = height / cover
  ctx.setTransform(S, 0, 0, S, 0, 0)
  ctx.drawImage(
    img,
    (img.width - sourceWidth) / 2,
    (img.height - sourceHeight) / 2,
    sourceWidth,
    sourceHeight,
    meta.ox,
    meta.oy,
    meta.w,
    meta.h2,
  )

  const x = Math.round(meta.ox * S)
  const y = Math.round(meta.oy * S)
  const pixels = ctx.getImageData(x, y, width, height)
  for (let i = 0; i < pixels.data.length; i += 4) {
    pixels.data[i] *= 0.84
    pixels.data[i + 1] *= 0.84
    pixels.data[i + 2] *= 0.84
  }
  ctx.putImageData(pixels, x, y)

  const effectCtx = effect.canvas.getContext('2d')
  effectCtx.save()
  effectCtx.globalCompositeOperation = 'source-atop'
  effectCtx.globalAlpha = blend
  effectCtx.drawImage(photo, 0, 0)
  effectCtx.restore()
}

export function render(img, p, transparent) {
  const geometry = getGeometry(img, p)
  const S = p.quality
  const strength = Math.max(0, Math.min(100, p.effectStrength)) / 100
  const base = renderBase(img, p, transparent, geometry.meta, geometry.bounds, S)
  const effect = p.style === 'none' || strength === 0 ? null : renderEffectLayer(img, p)
  if (effect && p.style !== 'noisy') {
    const ctx = base.canvas.getContext('2d')
    ctx.save()
    ctx.setTransform(S, 0, 0, S, 0, 0)
    ctx.globalAlpha = strength
    ctx.globalCompositeOperation = {
      multiply: 'multiply',
      overlay: 'overlay',
      'soft-light': 'soft-light',
      screen: 'screen',
      normal: 'source-over',
    }[p.blendMode] || 'multiply'
    ctx.drawImage(effect.canvas, 0, 0, W, H)
    ctx.restore()
  }
  if (effect && effect.grainLayer) {
    const ctx = base.canvas.getContext('2d')
    ctx.save()
    ctx.setTransform(S, 0, 0, S, 0, 0)
    ctx.globalAlpha = strength
    ctx.globalCompositeOperation = p.style === 'noisy' && p.noiseBlendMode === 'soft-light' ? 'soft-light' : 'overlay'
    ctx.drawImage(effect.grainLayer, 0, 0, W, H)
    ctx.restore()
  }

  const res = {
    ...base,
    paths: effect ? effect.paths : [],
    tint: null,
    tintSrc: null,
    text: layoutText(base.canvas.getContext('2d'), p, geometry.meta, geometry.bounds),
    textured: !!(effect && (effect.textured || (textureEnabled(p) && p.paperTexture > 0))),
    rasterized: true,
  }
  const ctx = res.canvas.getContext('2d')
  drawText(ctx, res.text)
  drawPerforations(res, p, transparent)
  return res
}

/** Crop a transparent render to just the stamp. */
export function cropArt(res) {
  const { canvas, bounds, S } = res
  const c = mk(bounds[2] * S, bounds[3] * S)
  c.getContext('2d').drawImage(canvas, bounds[0] * S, bounds[1] * S, c.width, c.height, 0, 0, c.width, c.height)
  return c
}

/** Build SVG output, embedding the raster composite when required. */
export function buildSVG(res, p, poster, posterCanvas, artCrop) {
  if (res.textured || res.rasterized) {
    const [x, y, width, height] = res.bounds
    let image, imageX, imageY, imageWidth, imageHeight
    if (poster) {
      image = posterCanvas
      if (!image) {
        image = mk(W * res.S, H * res.S)
        const ctx = image.getContext('2d')
        ctx.fillStyle = p.c4; ctx.fillRect(0, 0, image.width, image.height)
        ctx.drawImage(res.canvas, 0, 0)
      }
      imageX = 0; imageY = 0; imageWidth = W; imageHeight = H
    } else {
      image = artCrop || cropArt(res)
      imageX = x; imageY = y; imageWidth = width; imageHeight = height
    }
    const viewBox = poster ? [0, 0, W, H] : res.bounds
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox.join(' ')}" width="${viewBox[2]}" height="${viewBox[3]}">` +
      `<image x="${imageX}" y="${imageY}" width="${imageWidth}" height="${imageHeight}" href="${image.toDataURL('image/png')}"/></svg>`
  }
  const { meta: M, bounds: BX, paths, tint, text } = res
  let holes = ''
  if (M.fm) {
    const st = 26, [x0, y0, ww, hh] = BX
    const nx = Math.round(ww / st), ny = Math.round(hh / st)
    for (let i = 0; i <= nx; i++) { const x = f(x0 + (i * ww) / nx); holes += `<circle cx="${x}" cy="${y0}" r="9"/><circle cx="${x}" cy="${y0 + hh}" r="9"/>` }
    for (let i = 0; i <= ny; i++) { const y = f(y0 + (i * hh) / ny); holes += `<circle cx="${x0}" cy="${y}" r="9"/><circle cx="${x0 + ww}" cy="${y}" r="9"/>` }
  }
  const vb = poster ? [0, 0, W, H] : BX
  const paper = p.np ? '' :
    (M.fm || M.bt + M.bb > 0 ? `<rect x="${BX[0]}" y="${BX[1]}" width="${BX[2]}" height="${BX[3]}" fill="${p.c5}"/>` : '') +
    `<rect x="${M.ox}" y="${M.oy}" width="${M.w}" height="${M.h2}" fill="${p.c3}"/>`
  const tintEl = tint && M.tint > 0 ? `<image x="${M.ox}" y="${M.oy}" width="${M.w}" height="${M.h2}" opacity="${M.tint}" href="${tint}"/>` : ''
  const body = paths.map((q) => `<path fill="${q[0]}" d="${q[1]}"/>`).join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb.join(' ')}" width="${vb[2]}" height="${vb[3]}">` +
    (poster ? `<rect width="${W}" height="${H}" fill="${p.c4}"/>` : '') +
    `<defs><clipPath id="c"><rect x="${M.ox}" y="${M.oy}" width="${M.w}" height="${M.h2}"/></clipPath>` +
    `<mask id="m" maskUnits="userSpaceOnUse" x="${BX[0]}" y="${BX[1]}" width="${BX[2]}" height="${BX[3]}"><rect x="${BX[0]}" y="${BX[1]}" width="${BX[2]}" height="${BX[3]}" fill="#fff"/><g fill="#000">${holes}</g></mask></defs>` +
    `<g mask="url(#m)">${paper}${tintEl}<g clip-path="url(#c)"><g transform="translate(${f(M.ox + M.w / 2)} ${f(M.oy + M.h2 / 2)}) rotate(${f((M.a * 180) / Math.PI)})">${body}</g></g>${svgText(text)}</g></svg>`
}

/** Placeholder image shown before the user uploads one. */
export function demoImage() {
  return new Promise((resolve) => {
    const c = document.createElement('canvas'); c.width = 600; c.height = 760
    const g = c.getContext('2d')
    let r = g.createLinearGradient(0, 0, 0, 760); r.addColorStop(0, '#ddd'); r.addColorStop(1, '#222')
    g.fillStyle = r; g.fillRect(0, 0, 600, 760)
    r = g.createRadialGradient(300, 300, 10, 300, 300, 200); r.addColorStop(0, '#fff'); r.addColorStop(1, '#444')
    g.fillStyle = r; g.beginPath(); g.arc(300, 300, 200, 0, 7); g.fill()
    g.fillStyle = '#111'; g.beginPath(); g.ellipse(300, 700, 260, 200, 0, 0, 7); g.fill()
    g.fillStyle = '#bbb'; g.beginPath(); g.arc(240, 260, 34, 0, 7); g.arc(360, 260, 34, 0, 7); g.fill()
    const i = new Image(); i.onload = () => resolve(i); i.src = c.toDataURL()
  })
}
