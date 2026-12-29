/**
 * The interface font has an 8 px grid. A text size keeps whole device pixels
 * only when it is a multiple of 8 device pixels. This module sets the text
 * sizes from the pixel ratio and the width of the screen.
 */

const GRID = 8
/** A screen of this width has space for the larger body text. */
const WIDE = 900

function sizes(ratio: number, wide: boolean): Readonly<Record<string, number>> {
  const px = (deviceScale: number): number => (GRID * Math.max(1, deviceScale)) / ratio
  return {
    '--fs-tiny': px(Math.round(ratio)),
    '--fs-body': px(Math.round((wide ? 1.5 : 1.34) * ratio)),
    '--fs-title': px(Math.ceil(1.6 * ratio)),
    '--fs-big': px(Math.round(2.4 * ratio)),
    '--fs-huge': px(Math.round(4 * ratio)),
  }
}

function applySizes(): void {
  for (const [name, value] of Object.entries(sizes(window.devicePixelRatio, window.innerWidth >= WIDE))) {
    document.documentElement.style.setProperty(name, `${value}px`)
  }
}

/** Sets the text sizes now and again after each change of the screen. */
export function installPixelText(): void {
  applySizes()
  window.addEventListener('resize', applySizes)
  const watch = (): void => {
    window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`).addEventListener(
      'change',
      () => {
        applySizes()
        watch()
      },
      { once: true },
    )
  }
  watch()
}
