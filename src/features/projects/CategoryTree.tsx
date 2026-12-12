import { ChevronRight, Folder, FolderOpen, Plus } from 'lucide-react'
import { type Category } from '../../storage/types'
import { categoryKey } from '../../storage/categories'

type Props = {
  categories: Category[]
  active: string | undefined
  expanded: Set<string>
  busy: boolean
  onToggle: (key: string) => void
  onSelect: (category: Category) => void
  onAdd: (category: Category) => void
}

export function CategoryTree(props: Props) {
  return <ul className="category-tree">
    {props.categories.map(category => {
      const { name } = category.directory
      const key = categoryKey(category.path)
      const expanded = props.expanded.has(key)
      const selected = props.active === key
      return <li key={key}>
        <div className={'category-row' + (selected ? ' selected' : '')}>
          {category.children.length > 0
            ? <button className="tree-toggle icon-button" title={expanded ? '하위 폴더 접기' : '하위 폴더 펼치기'}
                aria-label={name + (expanded ? ' 하위 폴더 접기' : ' 하위 폴더 펼치기')} aria-expanded={expanded}
                onClick={() => props.onToggle(key)}><ChevronRight size={13} /></button>
            : <span className="tree-spacer" />}
          <button className="category-select" aria-current={selected ? 'page' : undefined} title={name}
            disabled={props.busy} onClick={() => props.onSelect(category)}>
            {expanded ? <FolderOpen size={15} /> : <Folder size={15} />}<span>{name}</span>
          </button>
          <button className="icon-button tree-add" aria-label={name + ' 하위 폴더 추가'} title="하위 폴더 추가"
            disabled={props.busy} onClick={() => props.onAdd(category)}><Plus size={15} /></button>
        </div>
        {expanded && category.children.length > 0 && <CategoryTree {...props} categories={category.children} />}
      </li>
    })}
  </ul>
}
