import {enablePull} from './pull.js'
import {enableReorder} from './reorder.js'

const $ = id => document.getElementById(id)
const linesUrl = location.hostname === 'finnnav.in' ? 'https://dd-backend.finnnav.in/headway/api/lines' : './api/lines'
const dialog = $('detailDialog')
const routes = [
  ['1','Broadway–7 Av','Local','e7332b'],
  ['2','7 Avenue','Express','e7332b'],
  ['3','7 Avenue','Express','e7332b'],
  ['4','Lexington Avenue','Express','00975b'],
  ['5','Lexington Avenue','Express','00975b'],
  ['6','Lexington Avenue','Local','00975b'],
  ['6X','Pelham Bay Park','Express','00975b','6'],
  ['7','Flushing','Local','a32b9b'],
  ['7X','Flushing','Express','a32b9b','7'],
  ['A','8 Avenue','Express','1764bd'],
  ['C','8 Avenue','Local','1764bd'],
  ['E','8 Avenue','Local','1764bd'],
  ['B','6 Avenue','Express','f56a21'],
  ['D','6 Avenue','Express','f56a21'],
  ['F','Queens Blvd / 6 Av','Express / Local','f56a21'],
  ['FX','Brooklyn','Express','f56a21','F'],
  ['M','Queens Boulevard','Local','f56a21'],
  ['G','Crosstown','Local','78ae38'],
  ['J','Nassau Street','Local','996331'],
  ['Z','Nassau Street','Express','996331'],
  ['L','14 St–Canarsie','Local','83868c'],
  ['N','Broadway','Express','f8cb14'],
  ['Q','Broadway','Express','f8cb14'],
  ['R','Broadway','Local','f8cb14'],
  ['W','Broadway','Local','f8cb14'],
  ['GS','42 Street','Shuttle','74767c','S'],
  ['FS','Franklin Avenue','Shuttle','74767c','S'],
  ['H','Rockaway Park','Shuttle','74767c','S'],
  ['SI','Staten Island','Railway','1764bd','SIR']
].map(([id,name,type,color,label=id],i) => ({id,name,type,color,label,i}))

const variants = new Set(['6X','7X','FX','Z'])
const uptownRoutes = new Set(['1','2','3','4','5','6','6X','A','B','C','D','Q'])

function stored(key) {
  try { return JSON.parse(localStorage.getItem(key)) }
  catch (error) { console.warn('Could not read saved settings', error) }
}
function save(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)) }
  catch (error) {
    console.warn(error)
    $('notice').hidden = false
    $('notice').textContent = 'Storage unavailable. Changes will only last until you close this page.'
  }
}

let pins = new Set(stored('pins'))
let customOrder = stored('customOrder') ?? []
const choices = stored('directions') ?? {}
let compact = stored('compact') ?? false
let pinnedOnly = false
let data = stored('directionalBoard')
let connection = navigator.onLine ? 'updating' : 'offline'
let busy = false
const isFresh = () => Math.abs(Date.now()-Date.parse(data?.updatedAt)) <= 90000
$('showInactive').checked = stored('showInactive') === true
$('sort').value = stored('sort') ?? 'line'
if ($('sort').selectedIndex < 0) $('sort').value = 'line'
const time = iso => new Date(iso).toLocaleTimeString([], {hour:'numeric',minute:'2-digit'})
// A sparse live estimate can be far off, so the timetable leads when there is one.
const usesSchedule = line => !!line.scheduledMinutes && (!line.liveMinutes || !!line.lowConfidence)
const minutes = line => usesSchedule(line) ? line.scheduledMinutes : line.liveMinutes
const difference = line => line.liveMinutes && line.scheduledMinutes && !line.lowConfidence ?
  line.liveMinutes-line.scheduledMinutes : null
const inactive = reading => !!reading?.inactive && !reading.liveMinutes
const trainName = line => `${line.label}${line.id.endsWith('X') ? ' express' : ''} train`

function comparison(line) {
  if (!line.liveMinutes) return ''
  if (line.lowConfidence) return '<span class="chip limited">Limited data</span>'
  const [low,high] = line.typicalRange ?? []
  const wide = high-low >= 3 && high-low > line.liveMinutes/2
  if (line.irregular || wide) return '<span class="chip irregular">Uneven</span>'
  const diff = difference(line)
  if (!diff) return ''
  const size = Math.abs(diff)
  const label = `${size} minute${size===1?'':'s'} ${diff>0?'longer':'shorter'} than scheduled`
  return `<span class="chip ${diff>0?'slow':'good'}" role="img" aria-label="${label}">${diff>0?'+':'−'}${size} min</span>`
}

function identity(line) {
  const {id} = line
  const direction = uptownRoutes.has(id) ?
    `<button class="direction" data-direction="${id}" aria-expanded="false" aria-controls="to-${id}" aria-describedby="to-${id}">
      <span class="bound"></span><span class="tooltip" id="to-${id}"></span>
    </button>` : '<span class="bound"></span>'
  return `<button data-pin="${id}"><span class="bullet ${id.endsWith('X')?'diamond':''}"><b>${line.label}</b></span></button>
    <span class="name">${direction}<small>${line.name}</small></span>`
}

const rendered = new WeakMap()

const percent = min => `${Math.min(min/40,1)*100}%`

function plot(line) {
  const {gapSeconds:g,scheduledMinutes,liveMinutes} = line
  const schedule = scheduledMinutes ? `<span class="marker" style="left:${percent(scheduledMinutes)}"></span>` : ''
  if (!liveMinutes || usesSchedule(line)) return schedule
  const span = (name,from,to) =>
    `<span class="${name}" style="left:${percent(from)};right:calc(100% - ${percent(to)})"></span>`
  const spread = g && g.count >= 4 && !line.lowConfidence
  const median = spread ? g.median/60 : liveMinutes
  const range = spread ? [g.p10/60,g.p90/60] : line.typicalRange
  const whiskers = range && !line.lowConfidence ? span('whiskers',...range) : ''
  const box = spread ? span('quartiles',g.p25/60,g.p75/60) : ''
  return `${whiskers}${box}${schedule}<span class="median" style="left:${percent(median)}"></span>`
}

function card(line, existing) {
  const {id,color,scheduledMinutes,liveMinutes,scheduledGaps,feedTime} = line
  const node = existing ?? document.createElement('article')
  if (!existing) {
    node.dataset.id = id
    node.setAttribute('aria-label',`${trainName(line)}, ${line.name}`)
    node.style.setProperty('--line',`#${color}`)
    node.innerHTML = `<div class="open">
        <div class="identity">${identity(line)}</div>
        <button class="reverse" data-reverse="${id}">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 8h17l-5-5m6 13H4l5 5"/></svg>
        </button>
        <span class="values"></span>
      </div>`
  }
  const value = minutes(line)
  const planned = usesSchedule(line)
  const combined = !!value && line.destinations?.length > 1
  const [low,high] = line.typicalRange ?? []
  const current = connection === 'ready' && isFresh()
  let prefix = 'About every'
  if (planned) prefix = 'Scheduled every'
  else if (line.lowConfidence) prefix = 'Est. every'
  else if (!line.irregular && low === value && high === value) prefix = 'Every'
  let caption = combined ? 'Combined service' : ''
  let hint = ''
  if (!data) caption = connection === 'updating' ? 'Checking service…' : 'Unavailable'
  else if (inactive(line)) {
    caption = current ? 'No service next hour' : 'No service at last update'
    hint = current ? 'No trains scheduled or predicted for the next hour.' : 'Current service is unknown.'
  } else if (liveMinutes && planned) {
    hint = `Too few predictions for a reliable ${liveMinutes} min estimate.`
  } else if (liveMinutes) {
    if (low && low !== high) hint = `Typical gaps: ${low}–${high} min.`
    else if (line.lowConfidence) hint = 'Based on limited predictions.'
    if (hint) hint += '\n'
    hint += scheduledMinutes ? `Scheduled: ${scheduledMinutes} min.` : 'No matching timetable.'
  } else {
    if (scheduledMinutes) {
      hint = 'Timetable only. No live estimate available.'
    } else {
      caption = feedTime ? 'Not enough data' : 'Data unavailable'
      hint = feedTime ? 'Too few trains to estimate an interval.' : 'Live data is unavailable right now.'
    }
  }
  if (planned && scheduledGaps?.length > 1) {
    hint += ` ${current?'Next gaps':'Saved gaps'}: ${scheduledGaps.join(', ')} min.`
  }
  if (combined && !uptownRoutes.has(id)) hint += ' Individual branches may run less often.'
  const tag = hint ? 'button' : 'span'
  const label = [value ? `${prefix} ${value} min` : 'No interval',caption].filter(Boolean).join(', ')
  const values = `
      <span class="scale" aria-hidden="true">
        ${plot(line)}
        <span class="ticks"><span>0</span><span>10</span><span>20</span><span>30</span><span>40</span></span>
      </span>
      <${tag} class="reading"${hint ? ` data-reading="${id}" aria-label="${label}" aria-expanded="false" aria-controls="hint-${id}" aria-describedby="hint-${id}"` : ''}>
        ${value?`<span class="prefix">${prefix}</span> `:''}<span class="metric${planned || (!value && !inactive(line) && data)?' unavailable':''}">${value?`${value} <span>min</span>`:'—'}</span>
        ${caption?`<small>${caption}</small>`:''}
        ${hint?`<span class="tooltip" id="hint-${id}">${hint}</span>`:''}
      </${tag}>
      ${comparison(line)}`
  const pinned = pins.has(id)
  const terminals = line.destinations?.join('\n')
  const state = `${line.bound}/${line.otherBound}/${terminals}/${pinned}/${values}`
  if (rendered.get(node) === state) return node
  rendered.set(node,state)
  const button = node.querySelector('[data-pin]')
  node.classList.toggle('multiple',line.destinations?.length > 1 && !uptownRoutes.has(id))
  node.querySelector('.bound').textContent = line.bound
  const direction = node.querySelector('.direction')
  if (direction) {
    direction.setAttribute('aria-label',line.bound)
    direction.querySelector('.tooltip').textContent = terminals ?
      `${terminals}${combined?'\nEach branch may run less often.':''}` : 'Destination unavailable'
  }
  const reverse = node.querySelector('.reverse')
  reverse.title = `Switch direction: ${line.otherBound}`
  reverse.setAttribute('aria-label',`${trainName(line)}, ${line.bound}. ${reverse.title}`)
  button.setAttribute('aria-label',`Pin ${trainName(line)}, ${line.bound}, ${line.name}`)
  button.ariaPressed = pinned
  button.title = `${pinned ? 'Unpin' : 'Pin'} line. Drag or use arrow keys to reorder.`
  const expanded = node.querySelector('.reading')?.ariaExpanded === 'true'
  node.querySelector('.values').innerHTML = values
  const reading = node.querySelector('button.reading')
  if (reading && expanded) reading.ariaExpanded = true
  return node
}

function rank(line) {
  const value = minutes(line)
  switch ($('sort').value) {
    case 'fast': return value ?? Infinity
    case 'slow': return value ? -value : Infinity
    case 'gap': return -(difference(line) ?? -Infinity)
    default: return line.i
  }
}

function directionLabel(id, reading, side) {
  if (uptownRoutes.has(id)) return side === 'N' ? 'Uptown' : 'Downtown'
  if (reading?.destinations?.length) return `To ${reading.destinations.join(' / ')}`
  return side === 'N' ? 'Northbound' : 'Southbound'
}

// Session-only: once a line has data, its default direction stays put across refreshes.
const defaultSides = {}
function lines() {
  return routes.map(route => {
    const line = data?.lines.find(line=>line.id===route.id)
    const directions = line?.directions
    const defaultSide = defaultSides[route.id] ?? (directions && !minutes(directions.N) &&
      (minutes(directions.S) || (inactive(directions.N) && !inactive(directions.S))) ? 'S' : 'N')
    if (directions && (minutes(directions.N) || minutes(directions.S))) defaultSides[route.id] = defaultSide
    const side = choices[route.id] ?? defaultSide
    const opposite = side === 'N' ? 'S' : 'N'
    return {
      ...route, ...directions?.[side], feedTime:line?.feedTime, side,
      dormant:inactive(directions?.N) && inactive(directions?.S),
      bound:directionLabel(route.id,directions?.[side],side),
      otherBound:directionLabel(route.id,directions?.[opposite],opposite)
    }
  })
}

// Ranks change only with new data or a new sort, so switching direction never moves a card.
let ranking = {}
function render(movedId) {
  if ($('board').querySelector('.dragging')) return
  const focused = document.activeElement
  const focusedCard = focused?.closest('#board article')
  const focusedIndex = focusedCard ? [...$('board').children].indexOf(focusedCard) : -1
  const focusedKind = ['pin','reverse','reading','direction'].find(kind=>focused?.dataset[kind])
  const expanded = focused?.ariaExpanded === 'true'
  if (!pins.size) pinnedOnly = false
  const all = lines()
  const sort = $('sort').value
  if (ranking.data !== data || ranking.sort !== sort) {
    ranking = {data,sort,ranks:new Map(all.map(line=>[line.id,rank(line)]))}
  }
  const {ranks} = ranking
  const visible = all.filter(({id,dormant}) => pins.has(id) ||
    (!pinnedOnly && ($('showInactive').checked || !dormant || !variants.has(id))))
  const custom = sort === 'custom'
  const order = [...new Set([...pins,...customOrder,...routes.map(route=>route.id)])]
  visible.sort((a,b) => Number(pins.has(b.id))-Number(pins.has(a.id)) ||
    (custom ? order.indexOf(a.id)-order.indexOf(b.id) : ranks.get(a.id)-ranks.get(b.id)))
  $('count').textContent = pins.size
  $('favorites').hidden = !pins.size
  $('favorites').ariaPressed = pinnedOnly
  $('cards').ariaPressed = !compact
  $('rows').ariaPressed = compact
  const board = $('board')
  const existing = new Map([...board.querySelectorAll('article')].map(node=>[node.dataset.id,node]))
  const before = new Map()
  if (movedId && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    for (const node of existing.values()) before.set(node,node.getBoundingClientRect())
  }
  // Measure the dragged card at release, then lay it out without the pointer offset.
  if (existing.has(movedId)) existing.get(movedId).style.transform = ''
  board.classList.toggle('compact',compact)
  visible.forEach((line,i) => {
    const node = card(line,existing.get(line.id))
    existing.delete(line.id)
    if (board.children[i] !== node) board.insertBefore(node,board.children[i] ?? null)
  })
  for (const node of existing.values()) node.remove()
  if (movedId) {
    for (const node of board.children) {
      for (const animation of node.getAnimations()) animation.cancel()
      const old = before.get(node)
      if (!old) continue
      const rect = node.getBoundingClientRect()
      if ((old.bottom <= 0 && rect.bottom <= 0) ||
          (old.top >= innerHeight && rect.top >= innerHeight)) continue
      const dx = old.left-rect.left, dy = old.top-rect.top
      if (!dx && !dy) continue
      const zIndex = node.dataset.id === movedId ? 2 : 1
      // Animate only the visible trip, then settle into the offscreen grid slot.
      const exit = rect.bottom <= 0 || rect.top >= innerHeight
      const endY = rect.bottom <= 0 ? -rect.bottom : innerHeight-rect.top
      node.animate([
        {transform:`translate(${dx}px,${dy}px)`,zIndex},
        {transform:exit ? `translate(${dx}px,${endY}px)` : 'none',zIndex}
      ], exit ? {duration:320,easing:'ease-in'} :
        {duration:240,easing:'cubic-bezier(.2,.8,.25,1)'})
    }
  }
  if (focusedCard) {
    // Replacing or moving a focused control drops focus. If its card is gone, use its neighbor.
    const next = focusedCard.isConnected ? focusedCard : board.children[Math.min(focusedIndex,board.children.length-1)]
    const target = (next === focusedCard && next.querySelector(`[data-${focusedKind}]:not([hidden])`)) ||
      next?.querySelector('[data-pin]') || $('options')
    target.focus({preventScroll:true})
    if (expanded && target.matches('[aria-expanded]')) target.ariaExpanded = true
  }
  const live = connection === 'ready' && isFresh() && data.lines.some(({directions})=>directions.N.liveMinutes || directions.S.liveMinutes)
  const failed = connection === 'offline' || connection === 'failed'
  const saved = !!data && (failed || !isFresh())
  $('status').classList.toggle('live',live)
  $('state').textContent = {
    updating:data?'Updating…':'Connecting…',
    offline:'Offline',
    failed:data?'Saved':'Unavailable',
    ready:live?'Live':'No live data'
  }[connection]
  $('status').disabled = !data
  $('updated').textContent = data ? `Updated ${time(data.updatedAt)}` : ''
  const message = saved ? `Saved snapshot · ${new Date(data.updatedAt).toLocaleString()}` :
    failed ? 'Unable to load service. Check your connection and refresh.' :
    live || connection === 'updating' ? '' : 'All live intervals are unavailable. Showing scheduled intervals where possible.'
  $('notice').classList.toggle('stale',saved)
  $('notice').hidden = !message
  if ($('notice').textContent !== message) $('notice').textContent = message
  placeTooltips()
}

// Opens below the reading, or above when there is no room, clear of the sticky notice.
function placeTooltips() {
  const gap = 8
  for (const trigger of document.querySelectorAll('#board button[aria-expanded]:is(:hover,[aria-expanded=true])')) {
    const tooltip = trigger.querySelector('.tooltip')
    const box = trigger.getBoundingClientRect()
    const {height,width} = tooltip.getBoundingClientRect()
    tooltip.style.left = `${Math.max(gap,Math.min(box.left,innerWidth-width-gap))-box.left}px`
    let y = box.bottom
    // Once its reading scrolls away, the tooltip goes with it.
    if (height && box.bottom > 0 && box.top < innerHeight) {
      const inset = (node,side) => parseFloat(getComputedStyle(node)[side])
      const top = gap + Math.max(inset(document.querySelector('header'),'paddingTop'),$('notice').getBoundingClientRect().bottom)
      const bottom = innerHeight - gap - inset(document.body,'paddingBottom')
      if ((trigger.matches('.direction') || y+height > bottom) && box.top-height >= top) y = box.top-height
      y = Math.max(top,Math.min(y,bottom-height))
    }
    tooltip.style.top = `${y-box.top}px`
  }
}
document.addEventListener('pointerover', event => {
  if (event.target.closest('#board button[aria-expanded]')) placeTooltips()
})
window.addEventListener('scroll',placeTooltips,{passive:true})
window.addEventListener('resize',placeTooltips)

document.addEventListener('click', event => {
  const trigger = event.target.closest('button[aria-expanded]')
  if (trigger) trigger.ariaExpanded = trigger.ariaExpanded !== 'true'
  placeTooltips()
})
document.addEventListener('focusout', event => {
  if (event.target.matches('button[aria-expanded]')) event.target.ariaExpanded = false
})
document.addEventListener('pointerdown', event => {
  for (const trigger of document.querySelectorAll('button[aria-expanded=true]')) {
    if (!trigger.contains(event.target)) trigger.ariaExpanded = false
  }
})
document.addEventListener('keydown', event => {
  if (event.key === 'Escape') {
    for (const trigger of document.querySelectorAll('button[aria-expanded=true]')) trigger.ariaExpanded = false
  }
})

async function refresh() {
  // Runs before the busy check: a request frozen in the background must not keep old data marked Live.
  if (connection === 'offline' || (data && !isFresh())) {
    connection = navigator.onLine ? 'updating' : 'offline'
    render()
  }
  if (busy) return
  busy = true
  try {
    const res = await fetch(linesUrl,{signal:AbortSignal.timeout(12000)})
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const next = await res.json()
    if (!next.lines?.length || !next.lines.every(line=>line.directions?.N && line.directions.S) ||
        !Date.parse(next.updatedAt)) throw new Error('Invalid board')
    data = next
    connection = isFresh() ? 'ready' : 'failed'
    save('directionalBoard',data)
  } catch (error) {
    console.error('Service refresh failed',error)
    connection = navigator.onLine ? 'failed' : 'offline'
  } finally {
    busy = false
    render()
  }
}

let dismissingPin
document.addEventListener('pointerdown', event => {
  dismissingPin = document.querySelector('#board [aria-expanded=true]') && event.target.closest('[data-pin]')
},true)
$('board').onclick = event => {
  const target = event.target.closest('button')
  if (!target || target.matches('[aria-expanded]')) return
  const {pin,reverse} = target.dataset
  if (pin && event.detail && target === dismissingPin) return
  if (reverse) {
    const current = lines().find(route=>route.id===reverse)
    choices[reverse] = current.side === 'N' ? 'S' : 'N'
    save('directions',choices)
    return render(reverse)
  }
  if (pin) {
    if (pins.has(pin)) pins.delete(pin)
    else pins.add(pin)
    save('pins',[...pins])
  }
  render(pin)
}
const darkMode = matchMedia('(prefers-color-scheme: dark)')
$('theme').value = document.documentElement.style.colorScheme || 'system'
function applyTheme() {
  const theme = $('theme').value
  document.documentElement.style.colorScheme = theme === 'system' ? '' : theme
  document.querySelector('meta[name="theme-color"]').content =
    getComputedStyle(document.documentElement).backgroundColor
}
$('theme').onchange = () => {
  applyTheme()
  save('theme',$('theme').value)
}
darkMode.addEventListener('change',applyTheme)
applyTheme()
$('options').onclick = () => $('settings').showModal()
$('about').onclick = () => {
  $('settings').close()
  dialog.setAttribute('aria-labelledby','detailsTitle')
  $('details').innerHTML = `<h2 id="detailsTitle">About Mind the Gap</h2>
    <p>Mind the Gap estimates how often NYC subway trains run, not how long until the next train arrives.</p>
    <p>Every 30 seconds, we check MTA predictions for the next hour. We average up to three gaps at each platform and show the median for your direction. Tap the frequency for spacing and schedule details. Tap Uptown or Downtown for destinations.</p>
    <p><b>Combined</b> means the interval counts trains to more than one destination. Trains to just one of them may run less often.</p>
    <p>Whiskers show typical gaps. The dashed line marks the schedule. A box shows the middle 50% of predictions, with a solid line at the median. Without a box, the solid line marks the headline estimate. The scale stops at 40 minutes.</p>
    <p>We match each platform’s first prediction to the nearest scheduled start of a gap, then compare up to the same number of gaps. This accounts for planned changes in frequency. <b>+2 min</b> means trains are two minutes farther apart than scheduled.</p>
    <p><b>Uneven</b> means trains are bunched or the gaps vary widely. <b>Limited data</b> means there are too few predictions for a reliable estimate, so we show and sort by the scheduled interval. Without a timetable, we show the live estimate as <b>Est.</b></p>
    <p>Swipe a line or tap its arrows to switch direction. Tap the line icon to pin or unpin. Drag it or use arrow keys to reorder. Drop at the top to pin, or below the pins to unpin. Choose Custom to return to your saved order.</p>
    <p>Mind the Gap processes MTA data on its own server. Estimates may lag behind real time.</p>
    <p>Install from your browser menu or Share → Add to Home Screen.</p>
    <a href="${linesUrl}" target="_blank" rel="noopener">Open REST API ↗</a>`
  dialog.showModal()
}
for (const modal of [dialog,$('settings')]) {
  modal.onclick = event => { if (event.target === modal) modal.close() }
}
$('favorites').onclick = () => { pinnedOnly = !pinnedOnly; render() }
for (const id of ['cards','rows']) $(id).onclick = () => {
  compact = id === 'rows'
  save('compact',compact)
  $('settings').close()
  render()
}
$('showInactive').onchange = () => {
  save('showInactive',$('showInactive').checked)
  render()
}
$('sort').onchange = () => {
  save('sort',$('sort').value)
  $('settings').close()
  render()
}
enablePull(refresh,()=>busy)
enableReorder($('board'), (id,to,pinFirst) => {
  const order = [...$('board').children].map(node=>node.dataset.id)
  const from = order.indexOf(id)
  if (from === to && !pinFirst) return render(id)
  order.splice(from,1)
  order.splice(to,0,id)
  if (to === 0 || to < pins.size) pins.add(id)
  else pins.delete(id)
  pins = new Set(order.filter(key=>pins.has(key)))
  if (!pinnedOnly) {
    customOrder = [...new Set([...order,...customOrder])]
    save('customOrder',customOrder)
  }
  save('pins',[...pins])
  $('sort').value = 'custom'
  save('sort','custom')
  render(id)
  $('orderStatus').textContent = `${id} moved to position ${to+1} of ${order.length}`
})

const standalone = matchMedia('(display-mode: standalone)')
const apple = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
let installPrompt
function suggestInstall() {
  $('install').hidden = standalone.matches || navigator.standalone || stored('installDismissed') ||
    !(installPrompt || apple || /Android/.test(navigator.userAgent))
}
window.addEventListener('beforeinstallprompt', event => {
  event.preventDefault()
  installPrompt = event
  suggestInstall()
})
window.addEventListener('appinstalled',()=>{ $('install').hidden = true })
standalone.onchange = suggestInstall
$('dismissInstall').onclick = () => {
  save('installDismissed',true)
  $('install').hidden = true
}
$('installApp').onclick = async () => {
  if (installPrompt) {
    const prompt = installPrompt
    installPrompt = null
    await prompt.prompt()
    return
  }
  $('details').innerHTML = `<h2 id="detailsTitle">Add to Home Screen</h2><p>${apple ?
    'In Safari, tap Share, then Add to Home Screen. If it’s missing, tap Edit Actions. Tap Add to finish.' :
    'In Chrome, open the ⋮ menu and choose Add to Home screen or Install app.'}</p>`
  dialog.setAttribute('aria-labelledby','detailsTitle')
  dialog.showModal()
}
suggestInstall()
window.addEventListener('online',refresh)
window.addEventListener('offline',()=>{connection='offline';render()})
document.addEventListener('visibilitychange',()=>{if(!document.hidden) refresh()})
render()
refresh()
setInterval(()=>{if(!document.hidden) refresh()},30000)
// Catches data expiring between refreshes, or during sleep without a visibility change.
setInterval(()=>{
  if (!document.hidden && data && !isFresh() && !$('notice').classList.contains('stale')) refresh()
},1000)
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(console.error)
