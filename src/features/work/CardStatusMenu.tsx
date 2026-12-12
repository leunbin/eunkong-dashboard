import { useEffect, useRef } from 'react'
import { statuses, statusLabels, type Status } from '../../storage/types'
import type { CardMenu } from './WorkBoard'

type Props = {
  cardMenu: CardMenu
  setCardMenu: (menu?: CardMenu) => void
  move: (id: string, status: Status) => Promise<void>
}

export function CardStatusMenu({ cardMenu, setCardMenu, move }: Props) {
  const cardMenuElement = useRef<HTMLDivElement>(null)

  useEffect(() => {
    cardMenuElement.current?.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus({ preventScroll: true })
    const closeOutside = (event: PointerEvent) => {
      if (!(event.target instanceof Node)) return
      if (!cardMenuElement.current?.contains(event.target) && !cardMenu.trigger.contains(event.target)) setCardMenu(undefined)
    }
    const closeOnMove = (event: Event) => {
      if (!(event.target instanceof Node && cardMenuElement.current?.contains(event.target))) setCardMenu(undefined)
    }
    document.addEventListener('pointerdown', closeOutside)
    window.addEventListener('scroll', closeOnMove, true)
    window.addEventListener('resize', closeOnMove)
    return () => {
      document.removeEventListener('pointerdown', closeOutside)
      window.removeEventListener('scroll', closeOnMove, true)
      window.removeEventListener('resize', closeOnMove)
    }
  }, [cardMenu, setCardMenu])

  return <div ref={cardMenuElement} className="card-status-menu" role="menu" aria-label="카드 상태"
    style={{ left: cardMenu.left, top: cardMenu.top }} onKeyDown={event => {
      if (event.key === 'Escape' || event.key === 'Tab') {
        if (event.key === 'Escape') event.preventDefault()
        cardMenu.trigger.focus()
        setCardMenu(undefined)
      } else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
        event.preventDefault()
        const choices = Array.from(event.currentTarget.querySelectorAll('button'))
        const index = choices.indexOf(document.activeElement as HTMLButtonElement)
        const step = event.key === 'ArrowDown' ? 1 : -1
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? choices.length - 1
          : (index + step + choices.length) % choices.length
        choices[next]?.focus()
      }
    }}>
    {statuses.map(status => <button type="button" role="menuitemradio" aria-checked={status === cardMenu.status}
      className={status} key={status} onClick={() => {
        setCardMenu(undefined)
        cardMenu.trigger.focus()
        void move(cardMenu.id, status)
      }}><span className="status-dot" aria-hidden="true" />{statusLabels[status]}</button>)}
  </div>
}
