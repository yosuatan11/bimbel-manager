import { Children, isValidElement, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode, SelectHTMLAttributes } from 'react'
import { Check, ChevronDown, Search } from 'lucide-react'
import { useAnchoredPanel } from './DateTimePicker'

type Option = { value: string; label: string; disabled: boolean }

/** Daftar sepanjang ini atau lebih mendapat kolom cari di atasnya. */
const SEARCH_FROM = 9

function textOf(node: ReactNode): string {
  if (node == null || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join('')
  if (isValidElement<{ children?: ReactNode }>(node)) return textOf(node.props.children)
  return ''
}

/** Pilihan kosong berbunyi "Pilih ..." adalah ajakan memilih, bukan nilai. */
function isPrompt(o: Option) {
  return o.value === '' && /^pilih/i.test(o.label.trim())
}

function readOptions(children: ReactNode): Option[] {
  const out: Option[] = []
  Children.forEach(children, (child) => {
    if (!isValidElement<{ value?: unknown; children?: ReactNode; disabled?: boolean }>(child)) return
    if (child.type === 'option') {
      const label = textOf(child.props.children)
      out.push({
        value: child.props.value == null ? label : String(child.props.value),
        label,
        disabled: !!child.props.disabled,
      })
    } else {
      out.push(...readOptions(child.props.children))
    }
  })
  return out
}

/**
 * Pengganti `<select>` dengan daftar pilihan bergaya aplikasi, terbuka tepat di bawah kolomnya.
 *
 * `<select>` asli tetap ada (tak terlihat, di balik tombol), sehingga `name`, `required`,
 * `defaultValue`, `value` + `onChange`, dan reset form bekerja seperti biasa.
 */
export function Dropdown({
  className = '',
  children,
  id,
  'aria-label': ariaLabel,
  'aria-labelledby': ariaLabelledBy,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement>) {
  const options = useMemo(() => readOptions(children), [children])
  const selectRef = useRef<HTMLSelectElement>(null)
  const fieldRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const listId = useId()
  const [current, setCurrent] = useState<string>(() =>
    String(props.value ?? props.defaultValue ?? options.find((o) => !o.disabled)?.value ?? ''),
  )
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(-1)
  const [invalid, setInvalid] = useState(false)

  // Nilai yang benar selalu ada di <select> asli: ikuti setelah setiap render dan setelah reset form.
  useLayoutEffect(() => {
    const v = selectRef.current?.value ?? ''
    if (v !== current) setCurrent(v)
  })
  useEffect(() => {
    const form = selectRef.current?.form
    if (!form) return
    const onReset = () => setTimeout(() => setCurrent(selectRef.current?.value ?? ''))
    form.addEventListener('reset', onReset)
    return () => form.removeEventListener('reset', onReset)
  }, [])

  const searchable = options.length >= SEARCH_FROM
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    return q ? options.filter((o) => o.label.toLowerCase().includes(q)) : options
  }, [options, query])

  const chosen = options.find((o) => o.value === current)
  const empty = !chosen || isPrompt(chosen)

  useAnchoredPanel(open, fieldRef, panelRef, 200, `${shown.length}`, 480)

  // Saat terbuka: sorot pilihan sekarang dan gulir ke sana.
  useEffect(() => {
    if (!open) return
    const i = shown.findIndex((o) => o.value === current)
    setActive(i >= 0 ? i : shown.findIndex((o) => !o.disabled))
    if (searchable && window.matchMedia('(hover: hover)').matches) searchRef.current?.focus()
    // Hanya saat baru dibuka.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  useEffect(() => {
    if (!open || active < 0) return
    listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [open, active])

  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node
      if (!rootRef.current?.contains(t) && !panelRef.current?.contains(t)) close(false)
    }
    document.addEventListener('pointerdown', onDown)
    return () => document.removeEventListener('pointerdown', onDown)
  }, [open])

  function close(refocus = true) {
    setOpen(false)
    setQuery('')
    if (refocus) fieldRef.current?.focus()
  }

  function choose(o: Option) {
    if (o.disabled) return
    const el = selectRef.current
    if (el && el.value !== o.value) {
      const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set
      set?.call(el, o.value)
      // Event asli, supaya onChange milik pemanggil dan penanda "ada perubahan" pada form ikut jalan.
      el.dispatchEvent(new Event('input', { bubbles: true }))
      el.dispatchEvent(new Event('change', { bubbles: true }))
    }
    setCurrent(el?.value ?? o.value)
    setInvalid(false)
    close()
  }

  function step(from: number, by: number) {
    if (!shown.length) return -1
    let i = from
    for (let n = 0; n < shown.length; n++) {
      i = (i + by + shown.length) % shown.length
      if (!shown[i].disabled) return i
    }
    return -1
  }

  function onKey(e: ReactKeyboardEvent) {
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) {
        e.preventDefault()
        setOpen(true)
      }
      return
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      setActive((a) => step(a, e.key === 'ArrowDown' ? 1 : -1))
    } else if (e.key === 'Home' || e.key === 'End') {
      if (e.target === searchRef.current) return
      e.preventDefault()
      setActive(e.key === 'Home' ? step(-1, 1) : step(shown.length, -1))
    } else if (e.key === 'Enter' || (e.key === ' ' && e.target !== searchRef.current)) {
      e.preventDefault()
      if (shown[active]) choose(shown[active])
    } else if (e.key === 'Escape') {
      // Escape cukup menutup daftar, bukan sekalian formulirnya.
      e.preventDefault()
      e.stopPropagation()
      e.nativeEvent.stopImmediatePropagation()
      close()
    } else if (e.key === 'Tab') {
      close(false)
    }
  }

  const disabled = !!props.disabled
  const activeId = active >= 0 && shown[active] ? `${listId}-${active}` : undefined

  return (
    <div ref={rootRef} className={`relative ${className.includes('w-') ? '' : 'w-full'} ${className}`}>
      <select
        ref={selectRef}
        {...props}
        id={id ? `${id}-native` : undefined}
        tabIndex={-1}
        aria-hidden
        onFocus={() => fieldRef.current?.focus()}
        onInvalid={(e) => {
          setInvalid(true)
          props.onInvalid?.(e)
        }}
        className="pointer-events-none absolute inset-0 h-full w-full opacity-0"
      >
        {children}
      </select>
      <button
        ref={fieldRef}
        id={id}
        type="button"
        disabled={disabled}
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open && !searchable ? activeId : undefined}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        aria-invalid={invalid || undefined}
        onClick={() => (open ? close() : setOpen(true))}
        onKeyDown={onKey}
        className={`flex h-full min-h-[40px] w-full cursor-pointer items-center justify-between gap-2 rounded-xl border bg-white px-3 text-left text-[13px] text-[#141c18] transition-colors hover:border-[#316e4d] disabled:cursor-not-allowed disabled:opacity-50 aria-expanded:border-[#1f5d40] max-md:text-[16px] ${
          invalid ? 'border-[#c2410c]' : 'border-[#cbd5cf]'
        }`}
      >
        <span className={`min-w-0 truncate ${empty ? 'text-[#5d6b63]' : 'font-medium'}`}>
          {chosen?.label || 'Pilih...'}
        </span>
        <ChevronDown
          aria-hidden
          size={16}
          className={`shrink-0 text-[#1f5d40] transition-transform motion-reduce:transition-none ${open ? 'rotate-180' : ''}`}
        />
      </button>
      {open && (
        <div
          ref={panelRef}
          popover="manual"
          data-date-panel
          onKeyDown={onKey}
          className="fixed inset-auto m-0 flex max-h-[min(360px,calc(100dvh-16px))] flex-col overflow-hidden rounded-2xl border border-[#dce3df] bg-white p-1.5 text-[#141c18] shadow-[0_16px_40px_rgba(16,33,25,0.18)]"
        >
          {searchable && (
            <label className="mb-1.5 flex h-10 shrink-0 items-center gap-2 rounded-xl bg-[#f5f8f6] px-3 text-[#5d6b63]">
              <Search aria-hidden size={15} className="shrink-0" />
              <input
                ref={searchRef}
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value)
                  setActive(0)
                }}
                placeholder="Cari..."
                aria-label="Cari pilihan"
                role="combobox"
                aria-expanded
                aria-controls={listId}
                aria-activedescendant={activeId}
                className="h-full min-w-0 flex-1 bg-transparent text-[13px] text-[#141c18] outline-none placeholder:text-[#7a877f] max-md:text-[16px]"
              />
            </label>
          )}
          <div
            ref={listRef}
            id={listId}
            role="listbox"
            aria-label={ariaLabel}
            className="min-h-0 overflow-y-auto overscroll-contain"
          >
            {shown.length === 0 && <p className="px-3 py-2.5 text-[13px] text-[#5d6b63]">Tidak ada yang cocok.</p>}
            {shown.map((o, i) => {
              const on = o.value === current
              return (
                <div
                  key={`${o.value}-${i}`}
                  id={`${listId}-${i}`}
                  data-index={i}
                  role="option"
                  aria-selected={on}
                  aria-disabled={o.disabled || undefined}
                  onPointerEnter={() => !o.disabled && setActive(i)}
                  onClick={() => choose(o)}
                  className={`flex min-h-10 cursor-pointer items-center justify-between gap-2 rounded-lg px-3 py-2 text-[13.5px] max-md:text-[15px] ${
                    o.disabled
                      ? 'cursor-not-allowed text-[#9aa59f]'
                      : on
                        ? 'bg-[#e4f0e9] font-semibold text-[#1f5d40]'
                        : i === active
                          ? 'bg-[#f0f5f2]'
                          : ''
                  } ${isPrompt(o) && !on ? 'text-[#5d6b63]' : ''}`}
                >
                  <span className="min-w-0">{o.label}</span>
                  {on && <Check aria-hidden size={15} className="shrink-0" />}
                </div>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}
