export function enableReorder(board, move) {
  const pinned = () => [...board.querySelectorAll('[data-move]:not([hidden])')]
  board.addEventListener('keydown', event => {
    const handle = event.target.closest('[data-move]')
    const step = {ArrowUp:-1,ArrowLeft:-1,ArrowDown:1,ArrowRight:1}[event.key]
    if (!handle || !step) return
    event.preventDefault()
    move(handle.dataset.move,pinned().indexOf(handle)+step)
  })

  board.addEventListener('pointerdown', event => {
    const handle = event.target.closest('[data-move]')
    if (!handle || !event.isPrimary || event.button !== 0) return
    const cards = pinned().map(button=>button.closest('article'))
    const card = handle.closest('article')
    const origin = card.getBoundingClientRect()
    const startScroll = scrollY
    let target = card
    let frame
    let x = event.clientX, y = event.clientY
    handle.setPointerCapture(event.pointerId)
    card.classList.add('dragging')

    function update() {
      const dy = y-event.clientY+scrollY-startScroll
      card.style.transform = `translate(${x-event.clientX}px,${dy}px)`
      const cx = origin.left+origin.width/2+x-event.clientX
      const cy = origin.top+origin.height/2+y-event.clientY
      let distance = Infinity
      target.classList.remove('drop')
      for (const node of cards) {
        const rect = node === card ? origin : node.getBoundingClientRect()
        const top = rect.top + (node === card ? startScroll-scrollY : 0)
        const d = Math.hypot(rect.left+rect.width/2-cx,top+rect.height/2-cy)
        if (d < distance) {
          target = node
          distance = d
        }
      }
      if (target !== card) target.classList.add('drop')
      const speed = y < 48 ? -10 : y > innerHeight-48 ? 10 : 0
      if (speed) {
        window.scrollBy(0,speed)
        frame = requestAnimationFrame(update)
      }
    }
    function finish(end) {
      if (end.pointerId !== event.pointerId) return
      cancelAnimationFrame(frame)
      handle.onpointermove = handle.onpointerup = handle.onlostpointercapture = null
      card.classList.remove('dragging')
      card.style.transform = ''
      target.classList.remove('drop')
      if (end.type === 'pointerup') move(handle.dataset.move,cards.indexOf(target))
    }
    handle.onpointermove = next => {
      if (next.pointerId !== event.pointerId) return
      x = next.clientX
      y = next.clientY
      cancelAnimationFrame(frame)
      update()
    }
    handle.onpointerup = handle.onlostpointercapture = finish
  })
}
