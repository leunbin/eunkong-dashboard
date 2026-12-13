import type { Ref } from 'react'

type Props<T> = {
  element: Ref<HTMLDivElement>
  left: number
  top: number
  maxHeight: number
  options: T[]
  selectedIndex: number
  onChoose: (option: T) => void
}

export function SlashMenu<T extends { name: string }>({
  element, left, top, maxHeight, options, selectedIndex, onChoose,
}: Props<T>) {
  return <div ref={element} className="rich-commands" role="listbox" aria-label="문서 명령"
    style={{ left, top, maxHeight }}>
    {options.map((command, index) => <button type="button" role="option" key={command.name+index}
      aria-selected={index === selectedIndex} onMouseDown={event => event.preventDefault()}
      onClick={() => onChoose(command)}>{command.name}</button>)}
  </div>
}
