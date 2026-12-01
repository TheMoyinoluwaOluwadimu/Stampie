import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { AsciiReveal, AsciiSkeleton } from 'ascii-reveal'
import './motion.css'
import { renderAsync } from './renderClient.js'
import { FONTS, LAYOUTS } from './text.js'
import { PALETTES, DEFAULTS, STYLE_OPTIONS, W, H, render, cropArt, buildSVG } from './engine.js'

function Tip({ text, title }) {
  const [pos, setPos] = useState(null)
  const show = (e) => {
    const r = e.currentTarget.getBoundingClientRect()
    const cx = r.left + r.width / 2
    const left = Math.min(Math.max(8, cx - 120), window.innerWidth - 248)
    const up = r.top > 150
    setPos({ left, top: up ? r.top - 12 : r.bottom + 12, transform: up ? 'translateY(-100%)' : undefined, '--ax': cx - left + 'px', down: !up })
  }
  const hide = () => setPos(null)
  const { down, ...style } = pos || {}
  return (
    <span
      className="tip" tabIndex={0} role="img" aria-label={(title ? title + ': ' : '') + text}
      onMouseEnter={show} onMouseLeave={hide} onFocus={show} onBlur={hide}
      onClick={(e) => { e.preventDefault(); e.stopPropagation(); pos ? hide() : show(e) }}
      onKeyDown={(e) => e.key === 'Escape' && hide()}
    ><svg className="info-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 11v5m0-8h.01" /></svg>{pos && createPortal(
      <span className={'tip-pop' + (down ? ' down' : '')} style={style}>{title && <b>{title}</b>}{text}</span>,
      document.body)}</span>
  )
}

function Slider({ label, tip, k, p, set, min, max, step = 1 }) {
  return (
    <>
      <div className="row"><span>{label}{tip && <Tip title={label.replace(/s*(.*)/, '')} text={tip} />}</span><b key={p[k]} className="bump">{p[k]}</b></div>
      <input type="range" min={min} max={max} step={step} value={p[k]} onChange={(e) => set(k, +e.target.value)} />
    </>
  )
}

function ColorField({ label, tip, k, p, set, onChange }) {
  return (
    <label><span>{label}{tip && <Tip title={label} text={tip} />}</span><input type="color" value={p[k]} onChange={(e) => onChange ? onChange(e.target.value) : set(k, e.target.value)} /></label>
  )
}

// Tiny diagrams of where text goes in each layout
const bar = (x, y, w, h) => <rect key={[x, y, w, h].join()} x={x} y={y} width={w} height={h} rx=".6" className="bar" />
const SCHEMATIC = {
  none: [<rect key="a" x="4" y="4" width="22" height="30" className="art" />],
  caption: [<rect key="a" x="4" y="4" width="22" height="24" className="art" />, bar(8, 30.5, 14, 2.5)],
  classic: [<rect key="a" x="4" y="11" width="22" height="17" className="art" />, bar(4, 4, 10, 2), bar(4, 7, 7, 1.2), bar(19, 4, 7, 4), bar(4, 31, 9, 2)],
  tabs: [<rect key="a" x="3" y="3" width="24" height="32" className="art" />, bar(3, 3, 11, 5), bar(17, 29, 10, 6)],
  modern: [<rect key="a" x="4" y="11" width="22" height="15" className="art" />, bar(4, 4, 12, 2.5), bar(4, 7.5, 8, 1.2), bar(4, 29, 12, 6), bar(19, 32, 7, 1.5)],
  inside: [<rect key="a" x="4" y="4" width="22" height="30" className="art" />, bar(6, 7, 8, 2), bar(6, 10, 6, 1.2), bar(20, 7, 5, 2), bar(5, 17, 1, 7), bar(25, 17, 1, 7), bar(17, 30, 8, 2)],
}
function Schematic({ id }) {
  return (
    <svg viewBox="0 0 30 38" width="38" height="48" aria-hidden="true">
      <rect x=".5" y=".5" width="29" height="37" rx="2" className="o" />{SCHEMATIC[id]}
    </svg>
  )
}

// Preview with the ascii-reveal loading pattern: an ASCII skeleton holds the space while it renders,
// then the finished image decodes in through the character grid.
// `ratio` is width/height; `art` sizes the skeleton to the smaller art-only preview.
function Preview({ source, label, busy, ratio: initial, art }) {
  const ratio = source ? source.width / source.height : initial
  // Draw in the ref callback (not an effect) so the pixels exist before ascii-reveal measures the canvas.
  const draw = useCallback((c) => {
    if (!c || !source) return
    c.width = source.width; c.height = source.height
    c.getContext('2d').drawImage(source, 0, 0)
  }, [source])
  const showSkel = busy || !source
  return (
    <AsciiReveal className="reveal" preset="dither" loading={showSkel} shimmer={false} fallback={false}>
      {showSkel ? (
        <div className={'skelbox' + (art ? ' art' : '')} style={{ '--r': ratio }} role="status" aria-label="Rendering">
          <AsciiSkeleton variant="dither" rows={90} width="100%" height="100%" />
        </div>
      ) : (
        <canvas ref={draw} aria-label={label} />
      )}
    </AsciiReveal>
  )
}

function save(blob, name) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url; a.download = name
  document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}

const isRangeInput = (target) => target instanceof HTMLInputElement && target.type === 'range'

function makeNoiseSeed() {
  const value = new Uint32Array(1)
  if (globalThis.crypto && typeof globalThis.crypto.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(value)
    return value[0] || 1
  }
  return Math.floor(Math.random() * 0xFFFFFFFF) + 1
}

const SETTINGS_KEY = 'stampie-render-settings-v2'
const hasPhotoTint = (settings) => settings.paletteEnabled && settings.paletteApplies === 'photo'

function loadSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) || 'null')
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return { ...DEFAULTS }
    const settings = { ...DEFAULTS, ...saved }
    if (!STYLE_OPTIONS.some((style) => style.value === settings.style)) settings.style = 'none'
    if (!['paper', 'photo'].includes(settings.paletteApplies)) settings.paletteApplies = 'paper'
    if (settings.style === 'none') settings.paletteApplies = 'paper'
    if (!['multiply', 'overlay', 'soft-light', 'screen', 'normal'].includes(settings.blendMode)) settings.blendMode = 'multiply'
    if (!['overlay', 'soft-light'].includes(settings.noiseBlendMode)) settings.noiseBlendMode = 'overlay'
    if (!['auto', 'black', 'white', 'palette-shadow'].includes(settings.effectColor)) settings.effectColor = 'auto'
    settings.paletteEnabled = Boolean(settings.paletteEnabled)
    settings.texture = Boolean(settings.texture)
    if (hasPhotoTint(settings) && (settings.style === 'noisy' || settings.texture)) {
      settings.style = 'none'
      settings.texture = false
      settings.paletteApplies = 'paper'
    }
    settings.paperOverride = Boolean(settings.paperOverride)
    for (const key of ['effectStrength', 'originalOpacity', 'tint', 'grainAmount', 'grainSize', 'inkRoughness', 'paperTexture']) {
      const value = Number(settings[key])
      settings[key] = Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : DEFAULTS[key]
    }
    return settings
  } catch (error) {
    console.error('Could not load Stampie settings', error)
    return { ...DEFAULTS }
  }
}

export default function App() {
  const [p, setP] = useState(loadSettings)
  const previousEffectRef = useRef(p.style === 'noisy' ? 'none' : p.style)
  const [img, setImg] = useState(null)
  const [res, setRes] = useState(null)
  const [busy, setBusy] = useState(false)
  const [isAdjusting, setIsAdjusting] = useState(false)
  const [renderPending, setRenderPending] = useState(false)
  const [scope, setScope] = useState('art')
  const [fmt, setFmt] = useState('PNG')
  const [showBackground, setShowBackground] = useState(true)
  const [saved, setSaved] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [exportError, setExportError] = useState('')
  const [notice, setNotice] = useState('')
  const [showExportOptions, setShowExportOptions] = useState(false)
  const [dragOver, setDragOver] = useState(false)
  const fileInput = useRef(null)
  const hasRenderedRef = useRef(false)
  const lastRenderedImageRef = useRef(null)
  const noticeTimerRef = useRef(null)
  const set = (k, v) => setP((o) => ({ ...o, [k]: v }))
  const showCompatibilityNotice = () => {
    setNotice('Noisy and Texture are unavailable with Photo tint. Effect reverted and Texture turned off.')
    window.clearTimeout(noticeTimerRef.current)
    noticeTimerRef.current = window.setTimeout(() => setNotice(''), 2600)
  }

  useEffect(() => () => window.clearTimeout(noticeTimerRef.current), [])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(p))
      } catch (error) {
        console.error('Could not save Stampie settings', error)
      }
    }, 200)
    return () => window.clearTimeout(timer)
  }, [p])

  useEffect(() => {
    if (!img) return
    if (lastRenderedImageRef.current !== img) {
      lastRenderedImageRef.current = img
      hasRenderedRef.current = false
    }
    const initialDraft = !hasRenderedRef.current && p.quality > 1 && !isAdjusting
    const draft = isAdjusting || initialDraft
    const quality = isAdjusting ? 0.5 : initialDraft ? 1 : p.quality
    if (!hasRenderedRef.current) setBusy(true)
    setRenderPending(true)
    setRes((current) => current ? { ...current, draft: true } : current)
    let done = false
    let settle
    const id = setTimeout(() => {
      renderAsync(img, quality === p.quality ? p : { ...p, quality }).then(
        (out) => {
          if (done || !out) return
          setRes({ ...out, draft }); setBusy(false); setRenderPending(draft)
          hasRenderedRef.current = true
          if (!initialDraft) return
          settle = setTimeout(() => {
            renderAsync(img, p).then((full) => {
              if (!done && full) { setRes({ ...full, draft: false }); setBusy(false); setRenderPending(false) }
            }, () => { if (!done) { setBusy(false); setRenderPending(false) } })
          }, 350)
        },
        () => { if (!done) { setBusy(false); setRenderPending(false) } },
      )
    }, isAdjusting || p.style === 'none' ? 0 : 80)
    return () => { done = true; clearTimeout(id); clearTimeout(settle) }
  }, [img, p, isAdjusting])

  useEffect(() => {
    if (!isAdjusting) return
    const finishAdjustment = () => setIsAdjusting(false)
    window.addEventListener('pointerup', finishAdjustment)
    window.addEventListener('pointercancel', finishAdjustment)
    window.addEventListener('keyup', finishAdjustment)
    window.addEventListener('blur', finishAdjustment)
    return () => {
      window.removeEventListener('pointerup', finishAdjustment)
      window.removeEventListener('pointercancel', finishAdjustment)
      window.removeEventListener('keyup', finishAdjustment)
      window.removeEventListener('blur', finishAdjustment)
    }
  }, [isAdjusting])

  const load = (file) => {
    if (!file) return
    hasRenderedRef.current = false
    setP((current) => ({ ...current, style: 'none', paletteEnabled: false, paletteApplies: 'paper' }))
    previousEffectRef.current = 'none'
    const url = URL.createObjectURL(file)
    const i = new Image()
    i.onload = () => setImg(i)
    i.src = url
  }

  const chooseImage = () => fileInput.current?.click()
  const changeStyle = (style) => {
    if (style === 'noisy' && hasPhotoTint(p)) return
    if (style !== 'noisy') previousEffectRef.current = style
    setP((current) => ({
      ...current,
      style,
      ...(style === 'none' && current.paletteApplies === 'photo' ? { paletteApplies: 'paper' } : {}),
      ...(style === 'halftone' && current.an < 0 ? { an: 0 } : {}),
    }))
  }
  const changePaletteSettings = (updates) => {
    const proposed = { ...p, ...updates }
    if (hasPhotoTint(proposed) && (proposed.style === 'noisy' || proposed.texture)) showCompatibilityNotice()
    setP((current) => {
      const next = { ...current, ...updates }
      if (hasPhotoTint(next) && (next.style === 'noisy' || next.texture)) {
        next.style = previousEffectRef.current === 'noisy' ? 'none' : previousEffectRef.current
        next.texture = false
        if (next.style === 'none') next.paletteApplies = 'paper'
      }
      return next
    })
  }
  const changeTexture = (texture) => {
    if (texture && hasPhotoTint(p)) return
    set('texture', texture)
  }
  const handleImageChange = (e) => {
    load(e.target.files[0])
    e.target.value = ''
  }

  const handleDragOver = (e) => {
    e.preventDefault()
    if (Array.from(e.dataTransfer.types).includes('Files')) setDragOver(true)
  }
  const handleDragLeave = (e) => {
    if (!e.currentTarget.contains(e.relatedTarget)) setDragOver(false)
  }
  const handleDrop = (e) => {
    e.preventDefault()
    setDragOver(false)
    load(e.dataTransfer.files[0])
  }

  const download = async () => {
    if (!res || res.draft || isAdjusting || renderPending || exporting) return
    setExporting(true)
    setSaved(false)
    setExportError('')
    await new Promise((resolve) => setTimeout(resolve, 40))
    try {
      const poster = scope === 'poster'
      const base = poster ? 'stampie-poster' : 'stampie-art'
      if (fmt === 'SVG') {
        save(new Blob([buildSVG(res.art, p, poster, res.poster.canvas, res.crop)], { type: 'image/svg+xml' }), base + '.svg')
      } else {
        let src = poster ? res.poster.canvas : res.crop
        if (fmt === 'JPG') {
          const c = document.createElement('canvas')
          c.width = src.width; c.height = src.height
          const x = c.getContext('2d')
          x.fillStyle = p.c4; x.fillRect(0, 0, c.width, c.height); x.drawImage(src, 0, 0)
          src = c
        }
        const type = { PNG: 'image/png', WebP: 'image/webp', JPG: 'image/jpeg' }[fmt]
        const ext = { PNG: 'png', WebP: 'webp', JPG: 'jpg' }[fmt]
        const blob = await new Promise((resolve, reject) => {
          src.toBlob((result) => result ? resolve(result) : reject(new Error('Could not create the export file.')), type, 0.95)
        })
        save(blob, `${base}.${ext}`)
      }
      setSaved(true)
      setTimeout(() => setSaved(false), 1600)
    } catch (error) {
      console.error('Image export failed', error)
      setExportError(error instanceof Error ? error.message : String(error))
    } finally {
      setExporting(false)
    }
  }

  return (
    <>
    <a className="skip-link" href="#preview">Skip to preview</a>
    <div
      className="app"
      onPointerDownCapture={(e) => { if (isRangeInput(e.target)) setIsAdjusting(true) }}
      onPointerUpCapture={() => setIsAdjusting(false)}
      onPointerCancelCapture={() => setIsAdjusting(false)}
      onKeyDownCapture={(e) => { if (isRangeInput(e.target)) setIsAdjusting(true) }}
      onKeyUpCapture={() => setIsAdjusting(false)}
      onBlurCapture={(e) => { if (isRangeInput(e.target)) setIsAdjusting(false) }}
    >
      <header className="appbar">
        <span className="brand-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24"><path d="M7 3.5h10v3a3 3 0 0 1 3 3V14H4V9.5a3 3 0 0 1 3-3v-3ZM4 14h16v6H4z" /><path d="M8 17h.01M12 17h.01M16 17h.01" /></svg>
        </span>
        <div className="brand-copy">
          <h1>Stampie</h1>
          <p>Turn any image into a stylized stamp print.</p>
        </div>
      </header>
      <aside className="panel side left">
        <input ref={fileInput} type="file" accept="image/*" hidden onChange={handleImageChange} />
        {img && (
          <button type="button" className="replace-image" onClick={chooseImage}>
            <svg className="action-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 16V4m0 0L7 9m5-5 5 5M5 14v5h14v-5" /></svg>
            Replace image
          </button>
        )}
        <h2>Design</h2>
        <label className="style-control">
          <span>Effect<Tip title="Effect" text="Choose None for the original photo or apply one of the print effects." />
            {hasPhotoTint(p) && <Tip title="Noisy unavailable" text="Noisy works with the original photo look" />}
          </span>
          <select value={p.style} onChange={(e) => changeStyle(e.target.value)}>
            {STYLE_OPTIONS.map((style) => (
              <option
                key={style.value}
                value={style.value}
                disabled={style.value === 'noisy' && hasPhotoTint(p)}
                title={style.value === 'noisy' && hasPhotoTint(p) ? 'Noisy works with the original photo look' : undefined}
              >{style.label}</option>
            ))}
          </select>
        </label>
        <label className="chk">
          <input type="checkbox" checked={p.paletteEnabled} onChange={(e) => changePaletteSettings({ paletteEnabled: e.target.checked })} />
          Palette<Tip title="Palette" text="Apply the selected palette to the stamp paper or tint the photo." />
        </label>
        {p.paletteEnabled && (
          <label className="style-control">
            <span>Palette applies to</span>
            <select value={p.paletteApplies} onChange={(e) => changePaletteSettings({ paletteApplies: e.target.value })}>
              <option value="paper">Stamp paper only</option>
              <option value="photo" disabled={p.style === 'none'}>Photo tint</option>
            </select>
          </label>
        )}
        {notice && <p className="compat-notice" role="status" aria-live="polite">{notice}</p>}
        {p.style !== 'none' && (
          <>
            <Slider label="Effect strength" tip="Blends the selected effect over the original photo. 0 shows the original." k="effectStrength" p={p} set={set} min={0} max={100} />
            <label className="style-control">
              <span>Blend mode</span>
              <select
                value={p.style === 'noisy' ? p.noiseBlendMode : p.blendMode}
                onChange={(e) => set(p.style === 'noisy' ? 'noiseBlendMode' : 'blendMode', e.target.value)}
              >
                {p.style === 'noisy' ? (
                  <>
                    <option value="overlay">Overlay</option>
                    <option value="soft-light">Soft light</option>
                  </>
                ) : (
                  <>
                    <option value="multiply">Multiply</option>
                    <option value="overlay">Overlay</option>
                    <option value="soft-light">Soft light</option>
                    <option value="screen">Screen</option>
                    <option value="normal">Normal</option>
                  </>
                )}
              </select>
            </label>
            <label className="style-control">
              <span>Effect colour</span>
              <select value={p.effectColor} onChange={(e) => set('effectColor', e.target.value)}>
                <option value="auto">Auto</option>
                <option value="black">Black</option>
                <option value="white">White</option>
                <option value="palette-shadow">Palette shadow</option>
              </select>
            </label>
            <Slider label="Original photo opacity" tip="Controls how strongly the original photo shows beneath the effect." k="originalOpacity" p={p} set={set} min={0} max={100} />
          </>
        )}

        {p.style !== 'none' && <label className="chk">
          <input
            type="checkbox"
            checked={p.texture || p.style === 'noisy'}
            disabled={p.style === 'noisy' || hasPhotoTint(p)}
            title={hasPhotoTint(p) ? 'Texture works with the original photo look.' : undefined}
            onChange={(e) => changeTexture(e.target.checked)}
          />
          Texture<Tip title="Texture" text={hasPhotoTint(p) ? 'Texture works with the original photo look.' : 'Apply seeded grain and paper/ink texture to any effect. Noisy always enables texture.'} />
        </label>}
        {p.style !== 'none' && (p.texture || p.style === 'noisy') && (
          <>
            <h2>Texture controls</h2>
            <Slider label="Grain amount" tip="Controls grain contrast around mid-gray." k="grainAmount" p={p} set={set} min={0} max={100} />
            <Slider label="Grain size" tip="Controls the size of grain blocks relative to the stamp." k="grainSize" p={p} set={set} min={0} max={100} />
            <Slider label="Ink roughness" tip="Adds subtle roughness to the stamp paper edge without moving the perforations." k="inkRoughness" p={p} set={set} min={0} max={100} />
            <Slider label="Paper texture" tip={p.style === 'noisy' ? 'Adds fibre to the paper and speckle and fine scratches over the photo.' : 'Adds deterministic fibre and speckle to the paper colour.'} k="paperTexture" p={p} set={set} min={0} max={100} />
            <div className="noise-tools">
              <button type="button" onClick={() => set('noiseSeed', makeNoiseSeed())}>Reshuffle</button>
              <span className="noise-seed">Seed: {p.noiseSeed}</span>
            </div>
          </>
        )}

        {p.style === 'halftone' && (
          <>
            <h2>Halftone controls</h2>
            <Slider label="Dot size" tip="Sets the maximum dot diameter; darker areas use larger dots." k="dotSize" p={p} set={set} min={0} max={100} />
            <Slider label="Dot spacing" tip="Distance between grid dots. Lower values make a denser pattern." k="dotSpacing" p={p} set={set} min={0} max={100} />
            <div className="cols">
              <label><span>Dot shape</span>
                <select value={p.dotShape} onChange={(e) => set('dotShape', e.target.value)}>
                  <option value="round">Round</option>
                  <option value="square">Square</option>
                  <option value="diamond">Diamond</option>
                  <option value="line">Line</option>
                </select>
              </label>
            </div>
            <Slider label="Grid angle" tip="Rotates the halftone grid from 0 to 90 degrees." k="an" p={p} set={set} min={0} max={90} />
            <Slider label="Contrast" tip="Controls how strongly the image tones affect dot size and colour." k="halftoneContrast" p={p} set={set} min={0} max={100} />
          </>
        )}

        {p.style === 'engraved' && (
          <>
            <h2>Engraved controls</h2>
            <Slider label="Line spacing (lower = finer)" tip="Distance between lines. Lower numbers give finer, more detailed lines but take longer to render." k="sp" p={p} set={set} min={1.5} max={14} step={0.5} />
            <Slider label="Line weight" tip="How thick the lines get. Dark areas of the image get thicker lines, light areas thinner." k="wt" p={p} set={set} min={20} max={150} />
            <Slider label="Detail sharpening" tip="Sharpens edges in your image before the lines are drawn so small details stand out more." k="dt" p={p} set={set} min={0} max={100} />
            <div className="cols">
              <label><span>Curve style<Tip title="Curve style" text="Shape of the lines: Wave is smooth, Ripple adds a second wave, Flowing drifts more freely, Straight has no waves." /></span>
                <select value={p.cs} onChange={(e) => set('cs', e.target.value)}>
                  <option value="wave">Wave</option>
                  <option value="ripple">Ripple</option>
                  <option value="flow">Flowing</option>
                  <option value="straight">Straight</option>
                </select>
              </label>
            </div>
            <Slider label="Wave amount" tip="How tall the waves are. 0 gives straight lines." k="am" p={p} set={set} min={0} max={20} step={0.5} />
            <Slider label="Wave frequency" tip="How tightly packed the waves are along each line. Higher means more, smaller waves." k="fr" p={p} set={set} min={2} max={160} />
            <Slider label="Ripple tilt (diagonal movement)" tip="Slants the wave pattern from line to line so the ripples move diagonally. 0 is no slant." k="tl" p={p} set={set} min={-100} max={100} />
            <Slider label="Image warp" tip="Bends the lines to follow the shapes in your image, giving a 3D feel." k="wp" p={p} set={set} min={0} max={200} />
            <Slider label="Angle" tip="Rotates the whole line pattern, in degrees." k="an" p={p} set={set} min={-90} max={90} />
          </>
        )}

        {p.style !== 'none' && (
          <>
            <h2>Image</h2>
            <Slider label="Brightness" tip="Makes the image lighter or darker before the effect is drawn." k="br" p={p} set={set} min={-50} max={50} />
            {p.style !== 'halftone' && <Slider label="Contrast" tip="Increases the difference between light and dark. Higher gives bolder, more graphic results." k="co" p={p} set={set} min={50} max={250} />}
            <label className="chk"><input type="checkbox" checked={p.inv} onChange={(e) => set('inv', e.target.checked)} /> Invert<Tip title="Invert" text="Swaps light and dark tones in the image effect." /></label>
          </>
        )}
        <label className="chk"><input type="checkbox" checked={p.frame} onChange={(e) => set('frame', e.target.checked)} /> Stamp frame with perforations<Tip title="Stamp frame" text="Adds a paper border with punched holes around the edge, like a postage stamp." /></label>
        <div className="cols">
          <label><span>Render quality<Tip title="Render quality" text="Higher quality makes sharper output but renders slower. Use Standard while editing, Ultra for the final export." /></span>
            <select value={p.quality} onChange={(e) => set('quality', +e.target.value)}>
              <option value={1}>Standard</option>
              <option value={2}>High (2×)</option>
              <option value={3}>Ultra (3×)</option>
            </select>
          </label>
        </div>

      </aside>

      <main id="preview" className={'stage' + (dragOver ? ' drag-over' : '')} onDragOver={handleDragOver} onDragLeave={handleDragLeave} onDrop={handleDrop}>
        <label className="chk preview-toggle">
          <input type="checkbox" checked={showBackground} onChange={(e) => setShowBackground(e.target.checked)} />
          Show background
        </label>
        {img ? (
          <>
            <div className={showBackground ? '' : 'chk-bg'}>
              <Preview
                source={showBackground ? res?.poster.canvas : res?.crop}
                label={showBackground ? 'Poster preview' : 'Art only, transparent background'}
                busy={busy}
                ratio={showBackground ? W / H : 0.8}
                art={!showBackground}
              />
            </div>
            <span className="hint">
              {showBackground
                ? `Poster preview (${W}×${H} base size)`
                : 'Art only; checkerboard indicates transparency and is not saved.'}
            </span>
          </>
        ) : (
          <div className="upload-empty">
            <button type="button" className="upload-primary" onClick={chooseImage}>
              <svg className="action-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 16V4m0 0L7 9m5-5 5 5M5 14v5h14v-5" /></svg>
              Upload image
            </button>
            <p>Click to choose an image, or drag and drop one here</p>
          </div>
        )}
      </main>

      <aside className="panel side right">
        <h2>Palettes<Tip title="Palettes" text="One-click colour sets. They fill in all the colour pickers below, which you can still adjust." /></h2>
        <div className="pre">
          {Object.entries(PALETTES).map(([name, c], i) => (
            <button key={name} className="pal" style={{ '--i': i }} onClick={() => setP((o) => ({ ...o, c1: c[0], c2: c[1], c3: c[2], c4: c[3], c5: c[2], paperOverride: false }))}>
              <span className="dots">{c.map((x) => <i key={x} style={{ background: x }} />)}</span>{name}
            </button>
          ))}
        </div>
        <div className="cols">
          <ColorField label="Line shadows" tip="Colour of the thickest, darkest parts of the lines (the shadows in your image)." k="c1" p={p} set={set} />
          <ColorField label="Line highlights" tip="Colour of the thinnest, lightest parts of the lines (the highlights). Lines blend between this and the shadow colour." k="c2" p={p} set={set} />
          <ColorField label="Paper" tip="Colour of the paper behind the photo, inside the stamp." k="c3" p={p} set={set} onChange={(value) => setP((o) => ({ ...o, c3: value, paperOverride: true }))} />
          <ColorField label="Border paper" tip="Colour of the stamp border only. It does not change the art or the tint." k="c5" p={p} set={set} onChange={(value) => setP((o) => ({ ...o, c5: value, paperOverride: true }))} />
          <ColorField label="Background" tip="Colour behind the whole stamp. It also shows through the perforation holes." k="c4" p={p} set={set} />
        </div>
        {p.style !== 'none' && p.paletteEnabled && p.paletteApplies === 'photo' && (
          <Slider label="Photo tint (colour blend)" tip="Blends the photo with colours from the selected palette." k="tint" p={p} set={set} min={0} max={100} />
        )}

        <h2>Text<Tip title="Text" text="Add text to your stamp. Most layouts reserve space around the picture; Inside frame overlays text directly on the artwork." /></h2>
        <div className="opts lay">
          {Object.entries(LAYOUTS).map(([id, l]) => (
            <button key={id} className={'opt' + (p.lay === id ? ' on' : '')} aria-pressed={p.lay === id} onClick={() => set('lay', id)}>
              <Schematic id={id} /><span>{l.label}</span>
            </button>
          ))}
        </div>
        {p.lay !== 'none' && (
          <>
            <div className="opts fnt">
              {Object.entries(FONTS).map(([id, fo]) => (
                <button key={id} className={'opt' + (p.fnt === id ? ' on' : '')} aria-pressed={p.fnt === id} onClick={() => set('fnt', id)}>
                  <b style={{ fontFamily: fo.family, fontWeight: fo.weight, letterSpacing: fo.track + 'em' }}>{fo.upper ? 'AB' : 'Ab'}</b><span>{fo.label}</span>
                </button>
              ))}
            </div>
            {LAYOUTS[p.lay].fields.map(([k, label]) => (
              <label className="txt" key={k}><span>{label}</span>
                <input type="text" value={p[k]} maxLength={40} onChange={(e) => set(k, e.target.value)} />
              </label>
            ))}
            {p.lay === 'inside' && <Slider label="Text padding" tip="Distance from the frame edge. Increase it to move the text inward." k="tpad" p={p} set={set} min={16} max={96} step={2} />}
            <Slider label="Text size" tip="Scales all the text; placement depends on the selected layout." k="tz" p={p} set={set} min={60} max={160} />
            <div className="cols"><ColorField label="Text colour" tip="Colour of the stamp text." k="tc" p={p} set={set} /></div>
          </>
        )}

        <div className="export-dock">
          <div className="export-popover" id="export-options" role="region" aria-label="Export options" hidden={!showExportOptions}>
            <h2 className="export-options-title">Export options</h2>
            <label className="chk"><input type="checkbox" checked={p.np} onChange={(e) => set('np', e.target.checked)} /> Transparent paper<Tip title="Transparent paper" text="Removes the stamp paper and frame fill. The original photo and any effect remain, with transparent space around the stamp." /></label>
            <div className="cols">
              <label><span>Scope<Tip title="Scope" text="Art only exports just the stamp. Full poster includes the background around it." /></span>
                <select value={scope} onChange={(e) => setScope(e.target.value)}>
                  <option value="art">Art only</option>
                  <option value="poster">Full poster</option>
                </select>
              </label>
              <label><span>Format<Tip title="Format" text="PNG and WebP keep transparency. JPG is smallest but has no transparency. SVG embeds the composed photo and effect so it matches the preview." /></span>
                <select value={fmt} onChange={(e) => setFmt(e.target.value)}>
                  <option>PNG</option><option>SVG</option><option>WebP</option><option>JPG</option>
                </select>
              </label>
            </div>
          </div>
          <div className="export-actions">
            <button className={'dl' + (saved ? ' ok' : '')} onClick={download} disabled={!res || res.draft || isAdjusting || renderPending || exporting} aria-busy={exporting} aria-live="polite">
              {exporting && <span className="export-spinner" aria-hidden="true" />}
              {!exporting && (saved ? (
                <svg className="action-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 4 4L19 6" /></svg>
              ) : (
                <svg className="action-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12m0 0 5-5m-5 5-5-5M5 18v3h14v-3" /></svg>
              ))}
              <span>{exporting ? 'Exporting…' : saved ? 'Downloaded' : 'Download'}</span>
            </button>
            <button type="button" className="export-options-toggle" aria-expanded={showExportOptions} aria-controls="export-options" onClick={() => setShowExportOptions((open) => !open)}>
              <svg className="action-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h9m4 0h3M4 17h3m4 0h9M13 4v6M9 14v6" /></svg>
              Options
            </button>
          </div>
          {exportError && <p className="export-error" role="alert">{exportError}</p>}
        </div>
      </aside>
    </div>
    </>
  )
}
