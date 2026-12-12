import { useEffect, useMemo } from 'react'
import { AdditiveBlending, CanvasTexture, FrontSide, SRGBColorSpace } from 'three'
import type { ContextPackKey } from '@chisel/contracts/packs'
import { stageRouteDecalsFor, type RouteDecalSpec } from '@chisel/contracts/stageAtmosphere'

function drawScanlines(ctx: CanvasRenderingContext2D, w: number, h: number, alpha = 0.14): void {
  ctx.save()
  ctx.fillStyle = `rgba(0,0,0,${alpha})`
  for (let y = 0; y < h; y += 6) ctx.fillRect(0, y, w, 2)
  ctx.restore()
}

function drawCornerBrackets(ctx: CanvasRenderingContext2D, w: number, h: number, color: string): void {
  const m = 18
  const len = Math.min(w, h) * 0.14
  ctx.save()
  ctx.strokeStyle = color
  ctx.lineWidth = 6
  ctx.shadowColor = color
  ctx.shadowBlur = 12
  for (const [cx, cy, dx, dy] of [
    [m, m, 1, 1],
    [w - m, m, -1, 1],
    [m, h - m, 1, -1],
    [w - m, h - m, -1, -1],
  ] as const) {
    ctx.beginPath()
    ctx.moveTo(cx + dx * len, cy)
    ctx.lineTo(cx, cy)
    ctx.lineTo(cx, cy + dy * len)
    ctx.stroke()
  }
  ctx.restore()
}

function drawHoloMap(ctx: CanvasRenderingContext2D, w: number, h: number, spec: RouteDecalSpec): void {
  ctx.clearRect(0, 0, w, h)
  const grad = ctx.createLinearGradient(0, 0, 0, h)
  grad.addColorStop(0, 'rgba(32, 238, 255, 0.24)')
  grad.addColorStop(0.5, 'rgba(18, 128, 210, 0.14)')
  grad.addColorStop(1, 'rgba(40, 245, 255, 0.28)')
  ctx.fillStyle = grad
  ctx.fillRect(10, 10, w - 20, h - 20)

  // Glowing isometric street grid & cyber sector blocks
  ctx.save()
  ctx.strokeStyle = spec.fg
  ctx.shadowColor = spec.fg
  ctx.shadowBlur = 10
  ctx.lineWidth = 3
  for (let i = 1; i < 9; i++) {
    const t = i / 9
    ctx.beginPath()
    ctx.moveTo(24, h * (0.14 + t * 0.62))
    ctx.lineTo(w - 24, h * (0.08 + t * 0.62))
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(w * t, h * 0.10)
    ctx.lineTo(w * (t * 0.85 + 0.08), h * 0.76)
    ctx.stroke()
  }
  // Highlighted transit route + pulsing sector pin
  ctx.strokeStyle = spec.border
  ctx.shadowColor = spec.border
  ctx.lineWidth = 7
  ctx.beginPath()
  ctx.moveTo(w * 0.16, h * 0.68)
  ctx.lineTo(w * 0.44, h * 0.46)
  ctx.lineTo(w * 0.66, h * 0.52)
  ctx.lineTo(w * 0.84, h * 0.22)
  ctx.stroke()
  for (const [px, py, r] of [[0.44, 0.46, 16], [0.84, 0.22, 12], [0.26, 0.30, 10]] as const) {
    ctx.beginPath()
    ctx.arc(w * px, h * py, r, 0, Math.PI * 2)
    ctx.stroke()
  }
  // Bottom telemetry bars & title
  ctx.fillStyle = spec.fg
  ctx.font = `800 ${Math.round(h * 0.075)}px monospace`
  ctx.textAlign = 'left'
  ctx.fillText(spec.text, 28, h * 0.86)
  for (let i = 0; i < 6; i++) {
    ctx.fillRect(28 + i * 38, h * 0.91, 26, 10)
  }
  ctx.restore()
  drawCornerBrackets(ctx, w, h, spec.fg)
  drawScanlines(ctx, w, h, 0.22)
}

function drawNeonKanji(ctx: CanvasRenderingContext2D, w: number, h: number, spec: RouteDecalSpec): void {
  ctx.clearRect(0, 0, w, h)
  // Subtle dark wire-frame backing + bright glowing outer neon tube cage
  ctx.fillStyle = 'rgba(12, 6, 22, 0.38)'
  ctx.fillRect(14, 14, w - 28, h - 28)
  ctx.save()
  ctx.strokeStyle = spec.border
  ctx.shadowColor = spec.border
  ctx.shadowBlur = 24
  ctx.lineWidth = 10
  ctx.strokeRect(18, 18, w - 36, h - 36)
  ctx.strokeStyle = '#ffffff'
  ctx.lineWidth = 3
  ctx.strokeRect(18, 18, w - 36, h - 36)

  // Glowing neon kanji / cyber glyph strokes
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = `900 ${Math.round(h * 0.56)}px system-ui, -apple-system, sans-serif`
  ctx.shadowColor = spec.fg
  ctx.shadowBlur = 28
  ctx.strokeStyle = spec.fg
  ctx.lineWidth = 10
  ctx.strokeText(spec.text, w / 2, h * (spec.subtext ? 0.44 : 0.52))
  ctx.fillStyle = '#fff6ff'
  ctx.fillText(spec.text, w / 2, h * (spec.subtext ? 0.44 : 0.52))
  if (spec.subtext) {
    ctx.font = `800 ${Math.round(h * 0.16)}px monospace`
    ctx.shadowColor = spec.border
    ctx.shadowBlur = 14
    ctx.fillStyle = spec.border
    ctx.fillText(spec.subtext, w / 2, h * 0.80)
  }
  ctx.restore()
}

function drawAdSneaker(ctx: CanvasRenderingContext2D, w: number, h: number, spec: RouteDecalSpec): void {
  const grad = ctx.createLinearGradient(0, 0, w, h)
  grad.addColorStop(0, '#0d4f72')
  grad.addColorStop(0.55, '#19a5c8')
  grad.addColorStop(1, '#58f2ff')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, w, h)
  // Speed wave swoosh across background
  ctx.fillStyle = 'rgba(255,255,255,0.18)'
  ctx.beginPath()
  ctx.moveTo(0, h * 0.72)
  ctx.quadraticCurveTo(w * 0.45, h * 0.35, w, h * 0.58)
  ctx.lineTo(w, h)
  ctx.lineTo(0, h)
  ctx.closePath()
  ctx.fill()
  // Stylized Synty SIKE cyber sneaker silhouette
  ctx.save()
  ctx.translate(w * 0.54, h * 0.56)
  ctx.rotate(-0.14)
  ctx.fillStyle = '#f4f8ff'
  ctx.beginPath()
  ctx.moveTo(-w * 0.30, h * 0.16)
  ctx.lineTo(w * 0.30, h * 0.16)
  ctx.lineTo(w * 0.28, h * 0.02)
  ctx.lineTo(w * 0.06, -h * 0.06)
  ctx.lineTo(-w * 0.06, -h * 0.28)
  ctx.lineTo(-w * 0.26, -h * 0.20)
  ctx.closePath()
  ctx.fill()
  // Crimson heel & neon X stripe
  ctx.fillStyle = '#ff3868'
  ctx.fillRect(-w * 0.30, h * 0.12, w * 0.60, h * 0.07)
  ctx.strokeStyle = '#ff3868'
  ctx.lineWidth = 10
  ctx.beginPath()
  ctx.moveTo(-w * 0.12, -h * 0.08)
  ctx.lineTo(w * 0.10, h * 0.08)
  ctx.moveTo(w * 0.08, -h * 0.10)
  ctx.lineTo(-w * 0.08, h * 0.08)
  ctx.stroke()
  ctx.restore()
  // Bold SIKE typography
  ctx.save()
  ctx.font = `900 ${Math.round(h * 0.30)}px system-ui, sans-serif`
  ctx.fillStyle = '#082038'
  ctx.fillText(spec.text, 28, h * 0.28)
  ctx.fillStyle = '#ffffff'
  ctx.fillText(spec.text, 24, h * 0.26)
  if (spec.subtext) {
    ctx.font = `800 ${Math.round(h * 0.11)}px monospace`
    ctx.fillStyle = '#ffe868'
    ctx.fillText(spec.subtext, 26, h * 0.42)
  }
  ctx.restore()
  drawCornerBrackets(ctx, w, h, '#80faff')
  drawScanlines(ctx, w, h, 0.10)
}

function drawAdBlaster(ctx: CanvasRenderingContext2D, w: number, h: number, spec: RouteDecalSpec): void {
  const grad = ctx.createLinearGradient(0, 0, w, h)
  grad.addColorStop(0, '#2a0d4e')
  grad.addColorStop(0.5, '#6a1b9a')
  grad.addColorStop(1, '#d832a8')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, w, h)
  // Stylized sci-fi plasma blaster vector silhouette
  ctx.save()
  ctx.translate(w * 0.56, h * 0.58)
  ctx.rotate(-0.18)
  ctx.fillStyle = '#20263a'
  ctx.fillRect(-w * 0.28, -h * 0.12, w * 0.58, h * 0.20)
  ctx.fillStyle = '#7e88a6'
  ctx.fillRect(-w * 0.22, -h * 0.18, w * 0.44, h * 0.10)
  // Glowing cyan energy core & barrel
  ctx.fillStyle = '#52f8ff'
  ctx.shadowColor = '#52f8ff'
  ctx.shadowBlur = 18
  ctx.fillRect(-w * 0.10, -h * 0.05, w * 0.32, h * 0.06)
  ctx.fillStyle = '#ff62d4'
  ctx.fillRect(-w * 0.24, h * 0.06, w * 0.14, h * 0.20)
  ctx.restore()
  ctx.save()
  ctx.font = `900 ${Math.round(h * 0.22)}px system-ui, sans-serif`
  ctx.shadowColor = '#52f8ff'
  ctx.shadowBlur = 14
  ctx.fillStyle = '#8efcff'
  ctx.fillText(spec.text, 24, h * 0.24)
  if (spec.subtext) {
    ctx.font = `800 ${Math.round(h * 0.14)}px monospace`
    ctx.fillStyle = '#ffd862'
    ctx.fillText(spec.subtext, 24, h * 0.42)
  }
  ctx.restore()
  drawCornerBrackets(ctx, w, h, '#ff6ee0')
  drawScanlines(ctx, w, h, 0.12)
}

function drawAdSoda(ctx: CanvasRenderingContext2D, w: number, h: number, spec: RouteDecalSpec): void {
  const grad = ctx.createLinearGradient(0, 0, w, h)
  grad.addColorStop(0, '#072a20')
  grad.addColorStop(0.55, '#125c42')
  grad.addColorStop(1, '#1e8a5c')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, w, h)
  // Tilted glossy aluminum Fresh Air can illustration on the left
  ctx.save()
  ctx.translate(w * 0.22, h * 0.52)
  ctx.rotate(-0.18)
  ctx.fillStyle = '#2ce68a'
  ctx.fillRect(-w * 0.10, -h * 0.32, w * 0.20, h * 0.64)
  ctx.fillStyle = '#d4f6e8'
  ctx.fillRect(-w * 0.09, -h * 0.36, w * 0.18, h * 0.05)
  ctx.fillRect(-w * 0.09, h * 0.31, w * 0.18, h * 0.05)
  ctx.fillStyle = '#093424'
  ctx.fillRect(-w * 0.10, -h * 0.08, w * 0.20, h * 0.18)
  ctx.fillStyle = '#8cffc8'
  ctx.font = `900 ${Math.round(h * 0.11)}px monospace`
  ctx.textAlign = 'center'
  ctx.fillText('O₂', 0, h * 0.05)
  ctx.restore()
  // Crisp floating bubbles
  ctx.strokeStyle = 'rgba(140, 255, 200, 0.7)'
  ctx.lineWidth = 4
  for (const [bx, by, r] of [[0.34, 0.24, 12], [0.38, 0.40, 8], [0.31, 0.76, 10]] as const) {
    ctx.beginPath()
    ctx.arc(w * bx, h * by, r, 0, Math.PI * 2)
    ctx.stroke()
  }
  ctx.save()
  ctx.textAlign = 'left'
  ctx.fillStyle = '#e8fff4'
  ctx.shadowColor = '#4eff9e'
  ctx.shadowBlur = 12
  ctx.font = `900 ${Math.round(h * 0.24)}px system-ui, sans-serif`
  ctx.fillText(spec.text, w * 0.40, h * 0.44)
  if (spec.subtext) {
    ctx.font = `700 ${Math.round(h * 0.14)}px monospace`
    ctx.fillStyle = '#7effb8'
    ctx.fillText(spec.subtext, w * 0.40, h * 0.70)
  }
  ctx.restore()
  drawCornerBrackets(ctx, w, h, '#5cffaa')
  drawScanlines(ctx, w, h, 0.10)
}

function drawAdRamen(ctx: CanvasRenderingContext2D, w: number, h: number, spec: RouteDecalSpec): void {
  const grad = ctx.createLinearGradient(0, 0, w, h)
  grad.addColorStop(0, '#3a0a18')
  grad.addColorStop(0.5, '#921a28')
  grad.addColorStop(1, '#d84a1e')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, w, h)
  // Stylized glowing steaming ramen bowl + chopsticks on left
  ctx.save()
  ctx.translate(w * 0.17, h * 0.56)
  ctx.fillStyle = '#ffcb42'
  ctx.shadowColor = '#ffaa28'
  ctx.shadowBlur = 14
  ctx.beginPath()
  ctx.arc(0, 0, h * 0.26, 0, Math.PI)
  ctx.closePath()
  ctx.fill()
  // Chopsticks & steam waves
  ctx.strokeStyle = '#fff4c8'
  ctx.lineWidth = 6
  ctx.beginPath()
  ctx.moveTo(-h * 0.10, -h * 0.04)
  ctx.lineTo(h * 0.28, -h * 0.30)
  ctx.moveTo(0, -h * 0.02)
  ctx.lineTo(h * 0.34, -h * 0.20)
  ctx.stroke()
  ctx.restore()
  ctx.save()
  ctx.textAlign = 'left'
  ctx.fillStyle = '#ffe95c'
  ctx.shadowColor = '#ff9c28'
  ctx.shadowBlur = 18
  ctx.font = `900 ${Math.round(h * 0.34)}px system-ui, sans-serif`
  ctx.fillText(spec.text, w * 0.31, h * 0.46)
  if (spec.subtext) {
    ctx.fillStyle = '#ffffff'
    ctx.font = `800 ${Math.round(h * 0.17)}px system-ui, sans-serif`
    ctx.fillText(spec.subtext, w * 0.31, h * 0.78)
  }
  ctx.restore()
  drawCornerBrackets(ctx, w, h, '#ffcf48')
  drawScanlines(ctx, w, h, 0.10)
}

function drawAdPhone(ctx: CanvasRenderingContext2D, w: number, h: number, spec: RouteDecalSpec): void {
  const grad = ctx.createLinearGradient(0, 0, w, h)
  grad.addColorStop(0, '#0d0e1a')
  grad.addColorStop(0.6, '#1c1832')
  grad.addColorStop(1, '#3c1642')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, w, h)
  // Glowing smartphone graphic on the right
  ctx.save()
  ctx.translate(w * 0.80, h * 0.50)
  ctx.rotate(0.16)
  ctx.fillStyle = '#141928'
  ctx.strokeStyle = '#62f2ff'
  ctx.lineWidth = 5
  ctx.fillRect(-w * 0.09, -h * 0.34, w * 0.18, h * 0.68)
  ctx.strokeRect(-w * 0.09, -h * 0.34, w * 0.18, h * 0.68)
  const sg = ctx.createLinearGradient(-20, -40, 20, 40)
  sg.addColorStop(0, '#ff46b8')
  sg.addColorStop(1, '#3ef4ff')
  ctx.fillStyle = sg
  ctx.fillRect(-w * 0.07, -h * 0.28, w * 0.14, h * 0.52)
  ctx.restore()
  ctx.save()
  ctx.textAlign = 'left'
  ctx.fillStyle = '#ffffff'
  ctx.font = `900 ${Math.round(h * 0.30)}px system-ui, sans-serif`
  ctx.fillText(spec.text, 28, h * 0.42)
  if (spec.subtext) {
    ctx.fillStyle = '#ff68cc'
    ctx.font = `700 ${Math.round(h * 0.16)}px system-ui, sans-serif`
    ctx.fillText(spec.subtext, 28, h * 0.72)
  }
  ctx.restore()
  drawCornerBrackets(ctx, w, h, '#ff52c2')
  drawScanlines(ctx, w, h, 0.10)
}

function drawVendingCat(ctx: CanvasRenderingContext2D, w: number, h: number, spec: RouteDecalSpec): void {
  ctx.fillStyle = '#091224'
  ctx.fillRect(0, 0, w, h)
  ctx.save()
  ctx.strokeStyle = spec.fg
  ctx.shadowColor = spec.fg
  ctx.shadowBlur = 16
  ctx.lineWidth = 8
  // Cute Synty 01.png glowing neon cyber-cat eyes & whiskers
  const cy = h * 0.50
  for (const s of [-1, 1]) {
    ctx.beginPath()
    ctx.arc(w * (0.5 + s * 0.20), cy - h * 0.04, h * 0.16, Math.PI * 1.1, Math.PI * 1.9)
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(w * (0.5 + s * 0.34), cy + h * 0.04)
    ctx.lineTo(w * (0.5 + s * 0.44), cy)
    ctx.moveTo(w * (0.5 + s * 0.34), cy + h * 0.14)
    ctx.lineTo(w * (0.5 + s * 0.44), cy + h * 0.18)
    ctx.stroke()
  }
  // Tiny cat mouth ":3"
  ctx.beginPath()
  ctx.arc(w * 0.46, cy + h * 0.14, h * 0.06, 0, Math.PI)
  ctx.arc(w * 0.54, cy + h * 0.14, h * 0.06, 0, Math.PI)
  ctx.stroke()
  ctx.restore()
  drawCornerBrackets(ctx, w, h, spec.border)
  drawScanlines(ctx, w, h, 0.16)
}

function drawLightboxSheen(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.save()
  const sheen = ctx.createLinearGradient(0, 0, w * 0.7, h)
  sheen.addColorStop(0, 'rgba(255,255,255,0.16)')
  sheen.addColorStop(0.28, 'rgba(255,255,255,0.03)')
  sheen.addColorStop(0.55, 'rgba(255,255,255,0.0)')
  sheen.addColorStop(1, 'rgba(0,0,0,0.16)')
  ctx.fillStyle = sheen
  ctx.fillRect(0, 0, w, h)
  ctx.strokeStyle = 'rgba(255,255,255,0.22)'
  ctx.lineWidth = 4
  ctx.strokeRect(4, 4, w - 8, h - 8)
  ctx.restore()
}

function drawBladeVertical(ctx: CanvasRenderingContext2D, w: number, h: number, spec: RouteDecalSpec): void {
  const grad = ctx.createLinearGradient(0, 0, w, h)
  grad.addColorStop(0, spec.bg)
  grad.addColorStop(1, '#090616')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, w, h)
  ctx.save()
  // Dual glowing vertical neon tube rails on left & right edges
  ctx.strokeStyle = spec.border
  ctx.shadowColor = spec.border
  ctx.shadowBlur = 22
  ctx.lineWidth = 12
  ctx.strokeRect(14, 14, w - 28, h - 28)
  ctx.strokeStyle = '#ffffff'
  ctx.lineWidth = 3
  ctx.strokeRect(14, 14, w - 28, h - 28)
  // Vertically stacked glowing kanji characters (Synty Neo-Tokyo street blade)
  const chars = [...spec.text]
  const usableH = h * (spec.subtext ? 0.78 : 0.86)
  const step = usableH / Math.max(1, chars.length)
  const fontSize = Math.round(Math.min(w * 0.58, step * 0.78))
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = `900 ${fontSize}px system-ui, -apple-system, sans-serif`
  ctx.shadowColor = spec.fg
  ctx.shadowBlur = 24
  ctx.strokeStyle = spec.fg
  ctx.lineWidth = 8
  chars.forEach((ch, idx) => {
    const cy = h * 0.08 + step * (idx + 0.5)
    ctx.strokeText(ch, w / 2, cy)
    ctx.fillStyle = '#fff8ff'
    ctx.fillText(ch, w / 2, cy)
  })
  if (spec.subtext) {
    ctx.font = `800 ${Math.round(w * 0.16)}px monospace`
    ctx.shadowColor = spec.border
    ctx.shadowBlur = 12
    ctx.fillStyle = spec.border
    ctx.fillText(spec.subtext, w / 2, h * 0.91)
  }
  ctx.restore()
  drawLightboxSheen(ctx, w, h)
  drawScanlines(ctx, w, h, 0.14)
}

function drawHoloKoi(ctx: CanvasRenderingContext2D, w: number, h: number, spec: RouteDecalSpec): void {
  ctx.clearRect(0, 0, w, h)
  const cx = w / 2
  const cy = h / 2
  const r = Math.min(w, h) * 0.36
  ctx.save()
  // Concentric translucent cyan targeting rings & tick marks
  ctx.strokeStyle = spec.fg
  ctx.shadowColor = spec.fg
  ctx.shadowBlur = 18
  ctx.lineWidth = 5
  ctx.beginPath()
  ctx.arc(cx, cy, r, 0, Math.PI * 2)
  ctx.stroke()
  ctx.lineWidth = 3
  ctx.setLineDash([18, 12])
  ctx.beginPath()
  ctx.arc(cx, cy, r * 0.78, 0, Math.PI * 2)
  ctx.stroke()
  ctx.setLineDash([])
  // Twin glowing abstract holographic koi/dragon sweeping arcs
  ctx.strokeStyle = spec.border
  ctx.shadowColor = spec.border
  ctx.lineWidth = 10
  ctx.beginPath()
  ctx.arc(cx, cy, r * 0.52, -Math.PI * 0.85, Math.PI * 0.15)
  ctx.stroke()
  ctx.strokeStyle = '#c8ffff'
  ctx.shadowColor = spec.fg
  ctx.lineWidth = 8
  ctx.beginPath()
  ctx.arc(cx, cy, r * 0.52, Math.PI * 0.15, Math.PI * 1.15)
  ctx.stroke()
  // Telemetry ticks & glowing label
  ctx.strokeStyle = spec.fg
  ctx.lineWidth = 4
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2
    ctx.beginPath()
    ctx.moveTo(cx + Math.cos(a) * r * 1.04, cy + Math.sin(a) * r * 1.04)
    ctx.lineTo(cx + Math.cos(a) * r * 1.18, cy + Math.sin(a) * r * 1.18)
    ctx.stroke()
  }
  ctx.fillStyle = '#e8ffff'
  ctx.font = `900 ${Math.round(h * 0.11)}px monospace`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(spec.text, cx, cy)
  ctx.restore()
  drawScanlines(ctx, w, h, 0.24)
}

function drawPosterCyber(ctx: CanvasRenderingContext2D, w: number, h: number, spec: RouteDecalSpec): void {
  const grad = ctx.createLinearGradient(0, 0, w, h)
  grad.addColorStop(0, spec.bg)
  grad.addColorStop(1, '#180c2e')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, w, h)
  // Bold diagonal Synty graphic stripe
  ctx.fillStyle = spec.border
  ctx.beginPath()
  ctx.moveTo(0, h * 0.62)
  ctx.lineTo(w, h * 0.34)
  ctx.lineTo(w, h * 0.58)
  ctx.lineTo(0, h * 0.86)
  ctx.closePath()
  ctx.fill()
  // Stylized geometric cyber helmet / visor emblem
  ctx.save()
  ctx.translate(w * 0.5, h * 0.42)
  ctx.fillStyle = '#0d1424'
  ctx.beginPath()
  ctx.moveTo(-w * 0.24, -h * 0.14)
  ctx.lineTo(w * 0.24, -h * 0.14)
  ctx.lineTo(w * 0.18, h * 0.16)
  ctx.lineTo(-w * 0.18, h * 0.16)
  ctx.closePath()
  ctx.fill()
  ctx.fillStyle = spec.fg
  ctx.shadowColor = spec.fg
  ctx.shadowBlur = 16
  ctx.fillRect(-w * 0.19, -h * 0.05, w * 0.38, h * 0.08)
  ctx.restore()
  ctx.save()
  ctx.textAlign = 'center'
  ctx.fillStyle = '#ffffff'
  ctx.font = `900 ${Math.round(w * 0.18)}px system-ui, sans-serif`
  ctx.fillText(spec.text, w / 2, h * 0.18)
  if (spec.subtext) {
    ctx.fillStyle = '#ffe868'
    ctx.font = `800 ${Math.round(w * 0.10)}px monospace`
    ctx.fillText(spec.subtext, w / 2, h * 0.90)
  }
  ctx.restore()
  drawCornerBrackets(ctx, w, h, spec.fg)
  drawLightboxSheen(ctx, w, h)
  drawScanlines(ctx, w, h, 0.12)
}

function makeSignTexture(spec: RouteDecalSpec): CanvasTexture {
  const canvas = document.createElement('canvas')
  const aspect = spec.size[1] / spec.size[0]
  if (aspect > 1.2) {
    canvas.height = 512
    canvas.width = Math.max(128, Math.round(512 / aspect))
  } else {
    canvas.width = 512
    canvas.height = Math.max(128, Math.round(512 * aspect))
  }
  const ctx = canvas.getContext('2d')!
  const w = canvas.width
  const h = canvas.height
  const style = spec.style ?? 'sign'

  if (style === 'holo-map') {
    drawHoloMap(ctx, w, h, spec)
  } else if (style === 'neon-kanji') {
    drawNeonKanji(ctx, w, h, spec)
  } else if (style === 'blade-vertical') {
    drawBladeVertical(ctx, w, h, spec)
  } else if (style === 'holo-koi') {
    drawHoloKoi(ctx, w, h, spec)
  } else if (style === 'poster-cyber') {
    drawPosterCyber(ctx, w, h, spec)
  } else if (style === 'ad-sneaker') {
    drawAdSneaker(ctx, w, h, spec)
    drawLightboxSheen(ctx, w, h)
  } else if (style === 'ad-blaster') {
    drawAdBlaster(ctx, w, h, spec)
    drawLightboxSheen(ctx, w, h)
  } else if (style === 'ad-soda') {
    drawAdSoda(ctx, w, h, spec)
    drawLightboxSheen(ctx, w, h)
  } else if (style === 'ad-ramen') {
    drawAdRamen(ctx, w, h, spec)
    drawLightboxSheen(ctx, w, h)
  } else if (style === 'ad-phone') {
    drawAdPhone(ctx, w, h, spec)
    drawLightboxSheen(ctx, w, h)
  } else if (style === 'vending-cat') {
    drawVendingCat(ctx, w, h, spec)
  } else {
    ctx.fillStyle = spec.bg
    ctx.fillRect(0, 0, w, h)
    // Subtle dark cyber grid texture inside standard neon signs
    ctx.strokeStyle = 'rgba(255,255,255,0.06)'
    ctx.lineWidth = 2
    for (let x = 24; x < w; x += 32) {
      ctx.beginPath()
      ctx.moveTo(x, 0)
      ctx.lineTo(x, h)
      ctx.stroke()
    }
    ctx.save()
    ctx.strokeStyle = spec.border
    ctx.shadowColor = spec.border
    ctx.shadowBlur = 18
    ctx.lineWidth = 10
    ctx.strokeRect(12, 12, w - 24, h - 24)
    ctx.fillStyle = spec.fg
    ctx.shadowColor = spec.fg
    ctx.shadowBlur = 16
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    if (spec.subtext) {
      ctx.font = `900 ${Math.round(h * 0.42)}px system-ui, -apple-system, sans-serif`
      ctx.fillText(spec.text, w / 2, h * 0.40)
      ctx.font = `800 ${Math.round(h * 0.21)}px monospace`
      ctx.fillStyle = spec.border
      ctx.shadowColor = spec.border
      ctx.shadowBlur = 10
      ctx.fillText(spec.subtext, w / 2, h * 0.76)
    } else {
      ctx.font = `900 ${Math.round(h * 0.50)}px system-ui, -apple-system, sans-serif`
      ctx.fillText(spec.text, w / 2, h * 0.52)
    }
    ctx.restore()
    drawCornerBrackets(ctx, w, h, spec.fg)
    drawLightboxSheen(ctx, w, h)
    drawScanlines(ctx, w, h, 0.12)
  }

  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  texture.needsUpdate = true
  return texture
}

function SignDecal({ spec }: { spec: RouteDecalSpec }) {
  const texture = useMemo(() => makeSignTexture(spec), [spec])
  useEffect(() => () => texture.dispose(), [texture])
  const additiveHolo = spec.style === 'holo-map' || spec.style === 'neon-kanji' || spec.style === 'holo-koi'
  const material = spec.emissive ? (
    <meshBasicMaterial
      map={texture}
      color={additiveHolo ? '#ffffff' : '#f2f2f2'}
      side={FrontSide}
      transparent={additiveHolo}
      blending={additiveHolo ? AdditiveBlending : undefined}
      depthWrite={!additiveHolo}
      polygonOffset
      polygonOffsetFactor={-2}
      polygonOffsetUnits={-2}
      toneMapped={false}
    />
  ) : (
    <meshStandardMaterial
      map={texture}
      roughness={0.78}
      metalness={0.05}
      side={FrontSide}
      polygonOffset
      polygonOffsetFactor={-2}
      polygonOffsetUnits={-2}
    />
  )
  // Two independently oriented FrontSide faces prevent mirror-reversed text from behind.
  return (
    <group position={[...spec.position]} rotation={[0, spec.rotationY, 0]}>
      <mesh position={[0, 0, 0.015]}>
        <planeGeometry args={[spec.size[0], spec.size[1]]} />
        {material}
      </mesh>
      <mesh position={[0, 0, -0.015]} rotation={[0, Math.PI, 0]}>
        <planeGeometry args={[spec.size[0], spec.size[1]]} />
        {material}
      </mesh>
    </group>
  )
}

/** Crisp runtime-generated Canvas2D painted & holographic signage driven by `stage-atmosphere.json`. */
export function StageDecals({ context, layoutId }: { context: ContextPackKey; layoutId?: string }) {
  const decals = stageRouteDecalsFor(context, layoutId)
  if (decals.length === 0) return null
  return (
    <>
      {decals.map((spec) => <SignDecal key={spec.id} spec={spec} />)}
    </>
  )
}
