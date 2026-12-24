const START = 12
const THRESHOLD = 96
const MIN_VISIBLE = 500

const button = document.getElementById('refresh')
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')
const pill = document.createElement('div')
pill.id = 'pullRefresh'
pill.setAttribute('aria-hidden', 'true')
pill.style.cssText = `
  position:fixed; z-index:10; top:calc(env(safe-area-inset-top) + 12px); left:50%;
  padding:8px 14px; border-radius:99px; background:var(--ink); color:var(--surface);
  font-size:14px; white-space:nowrap; pointer-events:none; opacity:0; visibility:hidden;
`

let gesture = null
let hideTimer
let refreshedAt = 0

const atTop = () => window.scrollY <= 0
const blocked = () => button.disabled || document.querySelector('dialog[open]') ||
  (window.visualViewport?.scale ?? 1) > 1.01

function show(text, progress) {
  clearTimeout(hideTimer)
  pill.textContent = text
  pill.style.transition = 'none'
  pill.style.visibility = 'visible'
  pill.style.opacity = reducedMotion.matches ? 1 : progress
  pill.style.transform = `translate(-50%, ${reducedMotion.matches ? 0 : (progress - 1) * 24}px)`
}

function hide() {
  clearTimeout(hideTimer)
  pill.style.transition = reducedMotion.matches ? 'none' : 'opacity .16s, visibility .16s'
  pill.style.opacity = 0
  pill.style.visibility = 'hidden'
}

function cancel() {
  if (gesture?.pulling) hide()
  gesture = null
}

function refresh() {
  show('Refreshing…', 1)
  refreshedAt = performance.now()
  button.click()
  if (!button.disabled) settle()
}

function settle() {
  clearTimeout(hideTimer)
  hideTimer = setTimeout(hide, Math.max(0, MIN_VISIBLE - (performance.now() - refreshedAt)))
}

function onStart(event) {
  cancel()
  if (event.touches.length !== 1 || !atTop() || blocked()) return
  if (event.target.closest?.('select, input, textarea, [contenteditable]')) return
  const {clientX:x, clientY:y} = event.touches[0]
  gesture = {x, y, distance:0, pulling:false}
}

function onMove(event) {
  if (!gesture) return
  if (event.touches.length !== 1 || !atTop() || blocked()) return cancel()
  const dx = event.touches[0].clientX - gesture.x
  const dy = event.touches[0].clientY - gesture.y
  if (!gesture.pulling) {
    if (dy < -8 || Math.abs(dx) > Math.max(8, dy)) return cancel()
    if (dy <= Math.abs(dx)) return
  }
  // Claim the first downward move; browsers ignore preventDefault once scrolling starts.
  if (event.cancelable) event.preventDefault()
  gesture.distance = dy
  if (dy < START && !gesture.pulling) return
  gesture.pulling = true
  const progress = Math.min(1, Math.max(0, (dy - START) / (THRESHOLD - START)))
  show(progress === 1 ? 'Release to refresh' : 'Pull to refresh', progress)
}

function onEnd(event) {
  if (!gesture?.pulling) return cancel()
  if (event.cancelable) event.preventDefault()
  const ready = gesture.distance >= THRESHOLD && atTop() && !blocked()
  cancel()
  if (ready) refresh()
}

if (button) {
  document.body.append(pill)
  document.addEventListener('touchstart', onStart, {passive:true})
  document.addEventListener('touchmove', onMove, {passive:false})
  document.addEventListener('touchend', onEnd, {passive:false})
  document.addEventListener('touchcancel', cancel)
  // The app may replace the touched node after a refresh, so later touch events would never bubble here.
  new MutationObserver(() => {
    if (button.disabled) cancel()
    else settle()
  }).observe(button, {attributes:true, attributeFilter:['disabled']})
  window.addEventListener('offline', cancel)
  document.addEventListener('visibilitychange', () => { if (document.hidden) cancel() })
}
