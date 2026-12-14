import { tr } from '../../shared/i18n'
import { useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react'
import { Check, ChevronDown, ListFilter, Search, SearchX, X, type LucideIcon } from 'lucide-react'
import { normalize } from '../../shared/geo'
import { Modal, useModal } from './Modal'

type Id = string | number
export type Choice<T extends Id> = {
  value: T
  label: string
  detail?: string
  group?: string
}
type ChoiceProps<T extends Id> = {
  label: string
  value: T
  options: Choice<T>[]
  onChange: (value: T) => void
  icon?: LucideIcon
  trigger?: string
  compact?: boolean
  disabled?: boolean
  search?: string
}

function ChoiceMenu<T extends Id>({
  label,
  value,
  options,
  onChange,
  icon,
  search,
  close,
}: ChoiceProps<T> & { close: () => void }) {
  const listId = useId()
  const modal = useModal(close)
  const [query, setQuery] = useState('')
  const [highlight, setHighlight] = useState(value)
  const selected = useRef<HTMLButtonElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const searchText = normalize(query)
  const shown = searchText
    ? options.filter((o) => normalize(o.label + ' ' + (o.detail ?? '')).includes(searchText))
    : options
  const index = Math.max(
    0,
    shown.findIndex((o) => o.value === highlight),
  )
  const active = shown[index]
  const currentId = active && listId + '-' + index

  useLayoutEffect(() => {
    selected.current?.scrollIntoView({ block: 'nearest' })
  }, [index, query])

  function choose(option: Choice<T>) {
    void modal.finish(() => onChange(option.value))
  }
  function navigate(e: KeyboardEvent<HTMLElement>) {
    if (!active) return
    if (e.key === 'Enter' || (e.key === ' ' && !search)) {
      e.preventDefault()
      choose(active)
      return
    }
    let next = index
    if (e.key === 'ArrowDown') next++
    else if (e.key === 'ArrowUp') next--
    else if (e.key === 'Home' && !query) next = 0
    else if (e.key === 'End' && !query) next = shown.length - 1
    else return
    e.preventDefault()
    setHighlight(shown[Math.max(0, Math.min(shown.length - 1, next))].value)
  }
  return (
    <Modal title={label} icon={icon ?? ListFilter} control={modal} className="choice-modal">
      {search && (
        <div className="filter-field choice-filter">
          <Search size={17} />
          <input
            ref={input}
            type="text"
            role="combobox"
            autoComplete="off"
            aria-label={search}
            placeholder={search}
            aria-autocomplete="list"
            aria-controls={listId}
            aria-expanded
            aria-activedescendant={currentId}
            value={query}
            data-autofocus
            onKeyDown={navigate}
            onChange={(e) => {
              setQuery(e.target.value)
              setHighlight(e.target.value ? (options[0]?.value ?? value) : value)
            }}
          />
          {query && (
            <button
              type="button"
              className="icon-btn"
              aria-label={tr('Effacer la recherche')}
              onClick={() => {
                setQuery('')
                setHighlight(value)
                input.current?.focus()
              }}
            >
              <X size={15} />
            </button>
          )}
        </div>
      )}
      <div
        className="choice-body"
        style={search ? ({ '--rows': Math.max(2, options.length) } as CSSProperties) : undefined}
      >
        <div
          id={listId}
          role="listbox"
          aria-label={label}
          aria-activedescendant={currentId}
          tabIndex={search ? -1 : 0}
          data-autofocus={search ? undefined : true}
          className="choice-list"
          onKeyDown={navigate}
        >
          {shown.map((option, i) => (
            <div role="presentation" key={option.value}>
              {option.group && shown[i - 1]?.group !== option.group && (
                <div className="choice-group">{option.group}</div>
              )}
              <button
                type="button"
                role="option"
                id={listId + '-' + i}
                ref={i === index ? selected : undefined}
                aria-selected={value === option.value}
                tabIndex={-1}
                className={'choice-option' + (i === index ? ' highlighted' : '')}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => choose(option)}
              >
                <span>{option.label}</span>
                {option.detail && <small>{option.detail}</small>}
                {value === option.value && <Check size={18} />}
              </button>
            </div>
          ))}
        </div>
        {!active && (
          <div className="empty" role="status">
            <SearchX size={23} />
            {tr('Aucun résultat pour cette recherche.')}
          </div>
        )}
      </div>
    </Modal>
  )
}

export function ChoiceField<T extends Id>(props: ChoiceProps<T>) {
  const { label, value, options, icon: Icon, disabled, compact } = props
  const [open, setOpen] = useState(false)
  const current = options.find((option) => option.value === value)
  const valueId = useId()
  return (
    <>
      <button
        type="button"
        className={'picker-field' + (compact ? ' compact-field' : '')}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={label}
        aria-describedby={valueId}
        disabled={disabled || !options.length}
        onClick={() => setOpen(true)}
      >
        {Icon && !compact && <Icon aria-hidden size={17} />}
        <span id={valueId}>
          {props.trigger ?? current?.label ?? tr('Choisir')}
          {!props.trigger && !compact && current?.detail && ' · ' + current.detail}
        </span>
        <ChevronDown size={16} aria-hidden />
      </button>
      {open && <ChoiceMenu {...props} close={() => setOpen(false)} />}
    </>
  )
}
