const START = 12
const THRESHOLD = 96
const MIN_VISIBLE = 500

let refreshBoard, isBusy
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
const blocked = () => document.querySelector('dialog[open]') ||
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
  gesture?.listeners.abort()
  gesture = null
}

async function refresh() {
  show('Refreshing…', 1)
  refreshedAt = performance.now()
  await refreshBoard()
  clearTimeout(hideTimer)
  hideTimer = setTimeout(hide, Math.max(0, MIN_VISIBLE - (performance.now() - refreshedAt)))
}

function onStart(event) {
  cancel()
  if (event.touches.length !== 1 || blocked()) return
  if (event.target.closest?.('select, input, textarea, [contenteditable], [data-move]')) return
  const {clientX:x, clientY:y} = event.touches[0]
  const card = x > 24 && x < innerWidth-24 && event.target.closest?.('#board article')
  if (!atTop() && !card) return
  const listeners = new AbortController()
  gesture = {x, y, card, distance:0, pulling:false, swiping:false, top:atTop(), busy:isBusy(), listeners}
  // A refresh can replace the touched node, and its events then no longer reach document.
  const options = {passive:false,signal:listeners.signal}
  event.target.addEventListener('touchmove', onMove, options)
  event.target.addEventListener('touchend', onEnd, options)
  event.target.addEventListener('touchcancel', cancel, options)
}

function onMove(event) {
  if (!gesture) return
  if (event.touches.length !== 1 || blocked()) return cancel()
  gesture.busy ||= isBusy()
  const dx = event.touches[0].clientX - gesture.x
  const dy = event.touches[0].clientY - gesture.y
  if (!gesture.swiping && !gesture.pulling && Math.max(Math.abs(dx),Math.abs(dy)) <= 8) return
  if (!gesture.pulling && (gesture.swiping || Math.abs(dx) > Math.max(8,Math.abs(dy)*1.5))) {
    if (!gesture.card || !event.cancelable) return cancel()
    event.preventDefault()
    gesture.swiping = true
    gesture.distance = Math.abs(dx) > Math.abs(dy)*1.5 ? Math.abs(dx) : 0
    return
  }
  if (!atTop() || !gesture.top) return cancel()
  if (!gesture.pulling) {
    if (dy < -8 || Math.abs(dx) > Math.max(8, dy)) return cancel()
    if (dy <= Math.abs(dx)) return
  }
  // Busy rules out a pull for the whole gesture, but a short move can still become a swipe.
  if (gesture.busy) {
    if (gesture.pulling || dy >= START) cancel()
    return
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
  if (gesture?.swiping) {
    if (event.cancelable) event.preventDefault()
    if (gesture.distance >= 56) gesture.card.querySelector('.reverse').click()
    return cancel()
  }
  if (!gesture?.pulling) return cancel()
  if (event.cancelable) event.preventDefault()
  const ready = gesture.distance >= THRESHOLD && atTop() && !blocked() && !isBusy()
  cancel()
  if (ready) refresh()
}

export function enablePull(refresh, busy) {
  refreshBoard = refresh
  isBusy = busy
  document.body.append(pill)
  document.addEventListener('touchstart', onStart, {passive:true})
  window.addEventListener('offline', cancel)
  document.addEventListener('visibilitychange', () => { if (document.hidden) cancel() })
}
