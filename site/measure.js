import { prepareWithSegments, measureLineStats } from './vendor/pretext/layout.js'

const labels = new Map()
const prepared = new Map()
let scheduled = 0

function measure() {
  scheduled = 0
  const updates = []
  for (const [label, box] of labels) {
    if (!label.isConnected) {
      observer.unobserve(label)
      labels.delete(label)
      continue
    }
    const text = label.textContent.trim()
    if (!box || !text || !label.getClientRects().length) continue
    const style = getComputedStyle(label)
    const font = style.fontWeight + ' ' + style.fontSize + ' Arial'
    const spacing = parseFloat(style.letterSpacing) || 0
    const key = JSON.stringify([text, font, spacing])
    let metrics = prepared.get(key)
    try {
      if (!metrics) {
        if (prepared.size >= 128) prepared.clear()
        metrics = prepareWithSegments(text, font, { letterSpacing: spacing })
        prepared.set(key, metrics)
      }
      const result = measureLineStats(metrics, Math.max(1, box.inlineSize - 2))
      updates.push([label, result.lineCount > 1 || result.maxLineWidth > box.inlineSize ? 'wrap' : 'single'])
    } catch {
      updates.push([label, 'unavailable'])
    }
  }
  for (const [label, fit] of updates) label.dataset.fit = fit
}

const observer = new ResizeObserver(entries => {
  for (const entry of entries) labels.set(entry.target, entry.contentBoxSize[0])
  if (!scheduled) scheduled = requestAnimationFrame(measure)
})

export function measureControls(root = document) {
  for (const control of root.querySelectorAll('button')) {
    if (labels.has(control)) continue
    labels.set(control, null)
    observer.observe(control)
  }
}
