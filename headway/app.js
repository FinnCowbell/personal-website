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
const choices = stored('directions') ?? {}
let compact = stored('compact') ?? false
let pinnedOnly = false
let data = stored('directionalBoard')
let offline = !!data
let busy = false
$('showInactive').checked = stored('showInactive') === true
$('sort').value = stored('sort') ?? 'line'
if ($('sort').selectedIndex < 0) $('sort').value = 'line'
const time = iso => new Date(iso).toLocaleTimeString([], {hour:'numeric',minute:'2-digit'})
const minutes = line => line.liveMinutes ?? line.scheduledMinutes
const difference = line => line.liveMinutes && line.scheduledMinutes ? line.liveMinutes-line.scheduledMinutes : null
const inactive = reading => !!reading?.inactive && !reading.liveMinutes
const trainName = line => `${line.label}${line.id.endsWith('X') ? ' express' : ''} train`

function comparison(line) {
  if (!line.liveMinutes) return ''
  if (line.irregular) return '<span class="chip irregular">Irregular</span>'
  if (line.lowConfidence) return '<span class="chip limited">Limited data</span>'
  const diff = difference(line)
  if (diff === null) return ''
  if (!diff) return '<span class="chip good">As expected</span>'
  const size = Math.abs(diff)
  const label = `${size} minute${size===1?'':'s'} ${diff>0?'longer':'shorter'} than scheduled`
  return `<span class="chip ${diff>0?'slow':'good'}" role="img" aria-label="${label}">${diff>0?'+':'−'}${size} min</span>`
}

function identity(line) {
  return `<span class="bullet ${line.id.endsWith('X')?'diamond':''}"><b>${line.label}</b></span>
    <span class="name"><span class="bound"></span><small>${line.name}</small></span>`
}

const rendered = new WeakMap()

function card(line, existing) {
  const {id,color,scheduledMinutes,liveMinutes,scheduledGaps,feedTime} = line
  const node = existing ?? document.createElement('article')
  if (!existing) {
    node.dataset.id = id
    node.setAttribute('aria-label',`${trainName(line)}, ${line.name}`)
    node.style.setProperty('--line',`#${color}`)
    node.innerHTML = `<div class="open">
        <div class="heading">
          <button class="identity" data-pin="${id}">${identity(line)}</button>
          <button class="reverse" data-reverse="${id}">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 8h17l-5-5m6 13H4l5 5"/></svg>
          </button>
        </div>
        <span class="values"></span>
      </div>
      <button class="grip" data-move="${id}" aria-label="Reorder ${trainName(line)}. Drag or use arrow keys." hidden>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6h.1M15 6h.1M9 12h.1M15 12h.1M9 18h.1M15 18h.1" stroke-width="3.5"/></svg>
      </button>`
  }
  const value = minutes(line)
  const [low,high] = line.typicalRange ?? []
  const reliable = liveMinutes && !line.irregular && !line.lowConfidence && low <= value && value <= high
  const range = reliable && high-low >= 3
  const amount = range ? `${low}–${high}` : value
  let prefix = 'About every'
  if (!liveMinutes) prefix = 'Scheduled every'
  else if (line.irregular) prefix = 'Roughly every'
  else if (line.lowConfidence) prefix = 'Est. every'
  else if (range || (reliable && low === high)) prefix = 'Every'
  let caption, hint = '', missing = false
  if (!data) caption = offline ? 'Unavailable' : 'Checking service…'
  else if (inactive(line)) {
    caption = 'No service next hour'
    hint = 'No trains are scheduled or predicted in this direction in the next hour.'
  } else if (liveMinutes) {
    caption = scheduledMinutes ? `${compact?'Sched.':'Scheduled'} ${scheduledMinutes} min` : 'No schedule match'
    missing = !scheduledMinutes
    hint = `${offline?'Saved':'Predicted'} spacing: ${liveMinutes} min between trains, not time to arrival.`
    if (low && low !== high) hint += ` Typical gaps: ${low}–${high} min.`
    if (line.irregular) hint += ' Trains are bunched, leaving longer gaps.'
    if (line.lowConfidence) hint += ' Few predictions are available.'
    hint += scheduledMinutes ? ` Scheduled: ${scheduledMinutes} min.` : ' No matching timetable.'
    hint += ` Based on ${line.samples} platform${line.samples===1?'':'s'}.`
  } else {
    missing = true
    if (scheduledMinutes) {
      caption = 'No live estimate'
      hint = 'Not enough data. Showing the expected interval between trains from the MTA timetable, not a live arrival time.'
    } else {
      caption = feedTime ? 'Not enough data' : 'Data unavailable'
      hint = feedTime ? 'Too few trains to estimate an interval.' : 'Live data is unavailable right now.'
    }
  }
  const varies = !!scheduledMinutes && scheduledGaps?.length > 1
  if (varies) hint += `${hint?' ':''}Next scheduled gaps: ${scheduledGaps.join(', ')} min.`
  const step = (1 + Math.floor(Math.max(liveMinutes ?? 0,scheduledMinutes ?? 0)/30))*10
  const percent = min => `${min/(3*step)*100}%`
  const tag = hint ? 'button' : 'span'
  const captionClass = [missing && liveMinutes && 'unavailable', varies && 'varies'].filter(Boolean).join(' ')
  const values = `
      <span class="scale" aria-hidden="true">
        ${value?`<span class="duration" style="width:${percent(value)}"></span>`:''}
        ${liveMinutes && scheduledMinutes?`<span class="marker" style="left:${percent(scheduledMinutes)}"></span>`:''}
        <span class="ticks"><span>0</span><span>${step}</span><span>${step*2}</span><span>${step*3}</span></span>
      </span>
      <${tag} class="reading"${hint ? ` data-reading="${id}" aria-label="${value?`${prefix} ${amount} min`:'No interval'}, ${caption}" aria-expanded="false" aria-controls="hint-${id}" aria-describedby="hint-${id}"` : ''}>
        ${value?`<span class="prefix">${prefix}</span> `:''}<span class="metric${missing && !liveMinutes?' unavailable':''}">${value?`${amount} <span>min</span>`:'—'}</span>
        <small${captionClass?` class="${captionClass}"`:''}>${caption}</small>
        ${hint?`<span class="tooltip" id="hint-${id}">${hint}</span>`:''}
      </${tag}>
      ${comparison(line)}`
  const pinned = pins.has(id)
  const terminals = line.destinations?.join(' / ')
  const state = `${line.bound}/${line.otherBound}/${terminals}/${pinned}/${values}`
  if (rendered.get(node) === state) return node
  rendered.set(node,state)
  const button = node.querySelector('.identity')
  node.querySelector('.bound').textContent = line.bound
  const reverse = node.querySelector('.reverse')
  reverse.title = `Switch direction: ${line.otherBound}`
  reverse.setAttribute('aria-label',`${trainName(line)}, ${line.bound}. ${reverse.title}`)
  button.setAttribute('aria-label',`Pin ${trainName(line)}, ${line.bound}, ${line.name}`)
  button.ariaPressed = pinned
  button.title = pinned ? 'Unpin line' : 'Pin line'
  const expanded = node.querySelector('.reading')?.ariaExpanded === 'true'
  node.querySelector('.values').innerHTML = values
  const reading = node.querySelector('button.reading')
  if (reading && terminals) reading.querySelector('.tooltip').prepend(`To ${terminals}. `)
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

function lines() {
  return routes.map(route => {
    const line = data?.lines.find(line=>line.id===route.id)
    const directions = line?.directions
    const defaultSide = directions && !minutes(directions.N) &&
      (minutes(directions.S) || (inactive(directions.N) && !inactive(directions.S))) ? 'S' : 'N'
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

function render(movedId) {
  const focused = document.activeElement
  const focusedCard = focused?.closest('#board article')
  const focusedIndex = focusedCard ? [...$('board').children].indexOf(focusedCard) : -1
  const focusedKind = ['pin','reverse','reading','move'].find(kind=>focused?.dataset[kind])
  const expanded = focused?.ariaExpanded === 'true'
  if (!pins.size) pinnedOnly = false
  const visible = lines().filter(({id,dormant}) => pins.has(id) ||
    (!pinnedOnly && ($('showInactive').checked || !dormant || !variants.has(id))))
  const custom = $('sort').value === 'custom'
  const order = [...pins]
  visible.sort((a,b) => Number(pins.has(b.id))-Number(pins.has(a.id)) ||
    (custom && pins.has(a.id) ? order.indexOf(a.id)-order.indexOf(b.id) : rank(a)-rank(b)))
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
  board.classList.toggle('compact',compact)
  visible.forEach((line,i) => {
    const node = card(line,existing.get(line.id))
    const grip = node.querySelector('.grip')
    const hideGrip = !custom || pins.size < 2 || !pins.has(line.id)
    if (grip.hidden !== hideGrip) grip.hidden = hideGrip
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
      next?.querySelector('.identity') || $('options')
    target.focus({preventScroll:true})
    if (expanded && target.matches('.reading')) target.ariaExpanded = true
  }
  if (!data && !offline) return
  const live = !offline && data.lines.some(({directions})=>directions.N.liveMinutes || directions.S.liveMinutes)
  $('status').classList.toggle('live',live)
  $('state').textContent = offline?'Offline':live?'Live':'No live data'
  $('status').disabled = !data
  $('updated').textContent = data ? `Updated ${time(data.updatedAt)}` : ''
  const message = offline ? (data ? `Saved snapshot from ${new Date(data.updatedAt).toLocaleString()}. Times are not current.` : 'Unable to load service. Check your connection and refresh.') :
    live ? '' : 'All live intervals are unavailable. Showing scheduled intervals where possible.'
  $('notice').hidden = !message
  if ($('notice').textContent !== message) $('notice').textContent = message
}

document.addEventListener('click', event => {
  const trigger = event.target.closest('button[aria-expanded]')
  if (trigger) trigger.ariaExpanded = trigger.ariaExpanded !== 'true'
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
  if (busy) return
  busy = true
  try {
    const res = await fetch(linesUrl,{signal:AbortSignal.timeout(12000)})
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const next = await res.json()
    if (!next.lines?.length || !next.lines.every(line=>line.directions?.N && line.directions.S) ||
        !Date.parse(next.updatedAt)) throw new Error('Invalid board')
    data = next
    offline = false
    save('directionalBoard',data)
  } catch (error) {
    console.error('Service refresh failed',error)
    offline = true
  } finally {
    busy = false
    render()
  }
}

$('board').onclick = event => {
  const target = event.target.closest('button')
  if (!target || target.matches('.reading, .grip')) return
  const {pin,reverse} = target.dataset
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
    <p>Every 30 seconds, we check MTA predictions for the next hour. We average up to three gaps at each platform. The bar shows the median of those averages for your direction. When spacing varies, we show a typical range, leaving out the shortest and longest 10% of gaps. Tap the frequency for details.</p>
    <p>Longer bars mean more minutes between trains. The vertical mark shows the scheduled interval for this time in New York. It changes throughout the day, including peak and off-peak hours.</p>
    <p>We match each platform’s first prediction to the nearest scheduled start of a gap, then compare up to the same number of gaps. This accounts for planned changes in frequency. <b>+2 min</b> means trains are two minutes farther apart than scheduled.</p>
    <p><b>Irregular</b> means some trains are bunched together, leaving longer gaps than scheduled. <b>Limited data</b> means the estimate uses few predictions.</p>
    <p>Use the arrows to switch direction. Tap a line to pin or unpin it. Choose Custom pins to drag pinned lines into order. Pins and directions stay on this device.</p>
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
enableReorder($('board'), (id,to) => {
  const order = [...pins]
  const from = order.indexOf(id)
  if (from < 0 || from === to || to < 0 || to >= order.length) return
  order.splice(from,1)
  order.splice(to,0,id)
  pins = new Set(order)
  save('pins',order)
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
window.addEventListener('offline',()=>{offline=true;render()})
document.addEventListener('visibilitychange',()=>{if(!document.hidden) refresh()})
render()
refresh()
setInterval(()=>{if(!document.hidden) refresh()},30000)
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(console.error)
