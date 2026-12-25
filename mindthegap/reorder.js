export function enableReorder(board, move) {
  board.addEventListener('keydown', event => {
    const handle = event.target.closest('[data-pin]')
    const step = {ArrowUp:-1,ArrowLeft:-1,ArrowDown:1,ArrowRight:1}[event.key]
    if (!handle || !step) return
    event.preventDefault()
    const to = [...board.children].indexOf(handle.closest('article'))+step
    if (to >= 0 && to < board.children.length) move(handle.dataset.pin,to)
  })

  let dragged
  board.addEventListener('click', event => {
    if (dragged && event.detail) event.stopImmediatePropagation()
  },true)
  board.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0) return
    dragged = false
    const handle = event.target.closest('[data-pin]')
    if (!handle) return
    const cards = [...board.children]
    const card = handle.closest('article')
    const from = cards.indexOf(card)
    const origin = handle.getBoundingClientRect()
    const startScroll = scrollY
    let slots
    let target = card
    let frame
    let x = event.clientX, y = event.clientY
    handle.setPointerCapture(event.pointerId)

    function update(scroll = true) {
      const speed = y < 56 ? -12 : y > innerHeight-56 ? 12 : 0
      if (scroll && speed) {
        const previous = scrollY
        window.scrollBy(0,speed)
        if (scrollY !== previous) frame = requestAnimationFrame(()=>update())
      }
      const left = origin.left+x-event.clientX
      const top = origin.top+y-event.clientY+scrollY-startScroll
      const slot = slots[from].rect
      card.style.transform = `translate(${left-slot.left}px,${top-slot.top}px)`
      const cx = left+origin.width/2
      const cy = top+origin.height/2
      let distance = Infinity
      let nearest = cards[0]
      for (const {node,rect} of slots) {
        if (cy < slots[0].rect.top) break
        const d = Math.hypot(rect.left+rect.width/2-cx,rect.top+rect.height/2-cy)
        if (d < distance) {
          nearest = node
          distance = d
        }
      }
      if (nearest !== target) {
        target.classList.remove('drop')
        target = nearest
        if (target !== card) target.classList.add('drop')
      }
    }
    function finish(end) {
      if (end.pointerId !== event.pointerId) return
      cancelAnimationFrame(frame)
      handle.onpointermove = handle.onpointerup = handle.onlostpointercapture = null
      if (!dragged) return
      const dropped = end.type === 'pointerup'
      if (dropped) {
        x = end.clientX
        y = end.clientY
        update(false)
      }
      card.classList.remove('dragging')
      target.classList.remove('drop')
      const to = dropped ? cards.indexOf(target) : from
      const pinFirst = dropped && from === 0 && to === 0 && y-event.clientY+scrollY-startScroll < -20
      move(handle.dataset.pin,to,pinFirst)
    }
    handle.onpointermove = next => {
      if (next.pointerId !== event.pointerId) return
      x = next.clientX
      y = next.clientY
      if (!dragged) {
        if (Math.hypot(x-event.clientX,y-event.clientY) < 7) return
        dragged = true
        card.classList.add('dragging')
        for (const node of cards) {
          for (const animation of node.getAnimations()) animation.cancel()
        }
        slots = cards.map(node=>({node,rect:node.querySelector('[data-pin]').getBoundingClientRect()}))
      }
      cancelAnimationFrame(frame)
      update()
    }
    handle.onpointerup = handle.onlostpointercapture = finish
  })
}
