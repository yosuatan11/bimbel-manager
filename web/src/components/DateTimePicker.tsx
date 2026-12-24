import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode, RefObject } from 'react'
import { Calendar, ChevronLeft, ChevronRight, Clock } from 'lucide-react'
import { wibTodayYMD } from './ui'

const MONTHS_ID = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
]
const HOURS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'))
const MINUTES = Array.from({ length: 12 }, (_, i) => String(i * 5).padStart(2, '0'))

const GAP = 6
const EDGE = 8
/** Tinggi bar atas yang menempel; field tidak digulir sampai ke baliknya. */
const TOP_BAR = 84

function fmtDisplayDate(ymd: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return 'Pilih tanggal'
  const [y, m, d] = ymd.split('-').map(Number)
  return `${d} ${MONTHS_ID[m - 1]?.slice(0, 3)} ${y}`
}

function scrollParent(el: HTMLElement): HTMLElement | null {
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(p).overflowY)) return p
  }
  return null
}

/**
 * Isian form tak terlihat. Perubahannya dikirim sebagai event input biasa, supaya form induk
 * tahu ada isian yang belum disimpan.
 */
function HiddenField({ name, value }: { name?: string; value: string }) {
  const ref = useRef<HTMLInputElement>(null)
  const sent = useRef(value)
  useEffect(() => {
    const el = ref.current
    if (!el || sent.current === value) return
    sent.current = value
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
    // React mengabaikan event bila nilainya sama dengan yang terakhir ia catat.
    el.value = ''
    set?.call(el, value)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  }, [value])
  return <input ref={ref} type="text" hidden name={name} value={value} onChange={() => {}} />
}

/** Batas bawah panel: di atas menu bawah HP bila menu itu tampil. */
function bottomEdge() {
  const nav = document.querySelector<HTMLElement>('.phone-nav')
  const box = nav?.getBoundingClientRect()
  const top = box && box.height > 0 ? box.top : window.innerHeight
  return Math.min(top, window.innerHeight) - EDGE
}

/**
 * Menaruh panel `popover` tepat di bawah kolomnya (atau di atas bila ruang bawah kurang),
 * dan mengikuti saat halaman digulir atau diubah ukurannya.
 */
export function useAnchoredPanel(
  open: boolean,
  fieldRef: RefObject<HTMLElement | null>,
  panelRef: RefObject<HTMLElement | null>,
  minWidth: number,
  layoutKey: string,
  maxWidth = 360,
) {
  useLayoutEffect(() => {
    const field = fieldRef.current
    const panel = panelRef.current
    if (!open || !field || !panel) return
    // Lapisan teratas browser, supaya panel tidak terpotong oleh pop-up yang bisa digulir.
    if (panel.showPopover && !panel.matches(':popover-open')) panel.showPopover()

    const place = () => {
      const box = field.getBoundingClientRect()
      const width = Math.min(Math.max(box.width, minWidth), maxWidth, window.innerWidth - EDGE * 2)
      panel.style.width = `${width}px`
      const height = panel.offsetHeight
      const floor = bottomEdge()
      let top = box.bottom + GAP
      // Toleransi 1px untuk pembulatan ukuran.
      if (top + height > floor + 1) {
        const above = box.top - GAP - height
        top = above >= EDGE ? above : Math.max(EDGE, floor - height)
      }
      panel.style.top = `${top}px`
      panel.style.left = `${Math.min(Math.max(box.left, EDGE), window.innerWidth - EDGE - width)}px`
    }

    place()
    // Ruang di bawah kurang: geser halaman secukupnya agar panel tetap di bawah kolom.
    const box = field.getBoundingClientRect()
    const short = box.bottom + GAP + panel.offsetHeight - bottomEdge()
    if (short > 0) {
      const by = Math.min(Math.ceil(short) + 1, Math.max(0, box.top - TOP_BAR))
      ;(scrollParent(field) ?? window).scrollBy({ top: by, behavior: 'instant' })
      place()
    }

    window.addEventListener('scroll', place, true)
    window.addEventListener('resize', place)
    return () => {
      window.removeEventListener('scroll', place, true)
      window.removeEventListener('resize', place)
    }
  }, [open, layoutKey, minWidth, maxWidth, fieldRef, panelRef])
}

/** Kolom berbentuk tombol dengan panel yang terbuka tepat di bawahnya. */
function PanelField({
  label,
  text,
  empty = false,
  icon,
  minWidth,
  open,
  setOpen,
  layoutKey,
  fieldRef,
  children,
}: {
  label: string
  text: string
  empty?: boolean
  icon: ReactNode
  minWidth: number
  open: boolean
  setOpen: (open: boolean) => void
  /** Berubah saat isi panel berganti ukuran. */
  layoutKey: string
  fieldRef: RefObject<HTMLButtonElement | null>
  children: ReactNode
}) {
  const rootRef = useRef<HTMLDivElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const labelId = useId()
  const close = useRef(setOpen)
  close.current = setOpen

  useAnchoredPanel(open, fieldRef, panelRef, minWidth, layoutKey)

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      // Escape cukup menutup panel, bukan sekalian formulirnya.
      e.stopImmediatePropagation()
      close.current(false)
      fieldRef.current?.focus()
    }
    const onDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) close.current(false)
    }
    window.addEventListener('keydown', onKey, true)
    document.addEventListener('pointerdown', onDown)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      document.removeEventListener('pointerdown', onDown)
    }
  }, [open, fieldRef])

  return (
    <div
      ref={rootRef}
      className="flex flex-col gap-1.5"
      onBlur={(e) => {
        if (e.relatedTarget && !rootRef.current?.contains(e.relatedTarget)) setOpen(false)
      }}
    >
      <span id={labelId} className="block text-[13.5px] font-medium text-[#59665f]">
        {label}
      </span>
      <button
        ref={fieldRef}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-describedby={labelId}
        onClick={() => setOpen(!open)}
        className="flex h-[40px] w-full cursor-pointer items-center justify-between gap-2 rounded-xl border border-[#cbd5cf] bg-white px-3 text-[13px] text-[#141c18] transition-colors hover:border-[#316e4d] aria-expanded:border-[#1f5d40] max-md:text-[16px]"
      >
        <span className={`tabular truncate ${empty ? 'text-[#5d6b63]' : 'font-medium'}`}>{text}</span>
        <span aria-hidden className="shrink-0 text-[#1f5d40]">
          {icon}
        </span>
      </button>
      {open && (
        <div
          ref={panelRef}
          popover="manual"
          role="dialog"
          aria-labelledby={labelId}
          data-date-panel
          className="fixed inset-auto m-0 max-h-[calc(100dvh-16px)] space-y-2 overflow-y-auto rounded-2xl border border-[#dce3df] bg-white p-3 text-[#141c18] shadow-[0_16px_40px_rgba(16,33,25,0.18)]"
        >
          {children}
        </div>
      )}
    </div>
  )
}

function TimeColumn({
  label,
  options,
  value,
  onPick,
}: {
  label: string
  options: string[]
  value: string
  onPick: (value: string) => void
}) {
  const listRef = useRef<HTMLDivElement>(null)
  // Buka dengan pilihan sekarang di tengah daftar; dijalankan setelah panelnya tampil dan punya ukuran.
  useEffect(() => {
    const list = listRef.current
    const on = list?.querySelector<HTMLElement>('[aria-pressed=true]')
    if (list && on) list.scrollTop = on.offsetTop - (list.clientHeight - on.offsetHeight) / 2
  }, [])
  const onKey = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const step = e.key === 'ArrowDown' ? 'nextElementSibling' : e.key === 'ArrowUp' ? 'previousElementSibling' : null
    if (!step) return
    e.preventDefault()
    ;(document.activeElement?.[step] as HTMLElement | null)?.focus()
  }
  return (
    <div className="min-w-0 flex-1">
      <div className="pb-1 text-center text-[12.5px] text-[#5d6b63]">{label}</div>
      <div
        ref={listRef}
        role="group"
        aria-label={label}
        onKeyDown={onKey}
        className="relative h-[204px] overflow-y-auto overscroll-contain rounded-xl bg-[#f5f8f6] p-1"
      >
        {options.map((o) => (
          <button
            key={o}
            type="button"
            aria-pressed={o === value}
            tabIndex={o === value ? 0 : -1}
            onClick={() => onPick(o)}
            className={`tabular block h-10 min-h-0 w-full cursor-pointer rounded-lg text-[15px] ${
              o === value ? 'bg-[#1f5d40] font-bold text-white' : 'font-medium hover:bg-[#e4f0e9]'
            }`}
          >
            {o}
          </button>
        ))}
      </div>
    </div>
  )
}

function TimeColumns({ value, onChange, onDone }: { value: string; onChange: (v: string) => void; onDone?: () => void }) {
  const [hh = '15', mm = '00'] = value ? value.split(':') : []
  const minutes = MINUTES.includes(mm) ? MINUTES : [...MINUTES, mm].sort()
  return (
    <div className="flex gap-2">
      <TimeColumn label="Jam" options={HOURS} value={hh} onPick={(h) => onChange(`${h}:${mm}`)} />
      <TimeColumn
        label="Menit"
        options={minutes}
        value={mm}
        onPick={(m) => {
          onChange(`${hh}:${m}`)
          onDone?.()
        }}
      />
    </div>
  )
}

/** Kolom jam. Pakai `value` bila nilainya dipegang induk, atau `defaultValue` untuk form biasa. */
export function TimePicker({
  name,
  label,
  value,
  defaultValue = '15:00',
  onChange,
}: {
  name?: string
  label: string
  value?: string
  defaultValue?: string
  onChange?: (value: string) => void
}) {
  const [inner, setInner] = useState(defaultValue)
  const [open, setOpen] = useState(false)
  const fieldRef = useRef<HTMLButtonElement>(null)
  const time = value ?? inner
  return (
    <div>
      <HiddenField name={name} value={time} />
      <PanelField
        label={label}
        text={time || 'Pilih jam'}
        empty={!time}
        icon={<Clock size={16} />}
        minWidth={190}
        open={open}
        setOpen={setOpen}
        layoutKey="time"
        fieldRef={fieldRef}
      >
        <TimeColumns
          value={time}
          onChange={(v) => {
            setInner(v)
            onChange?.(v)
          }}
          onDone={() => {
            setOpen(false)
            fieldRef.current?.focus()
          }}
        />
      </PanelField>
    </div>
  )
}

/** Kolom tanggal, bisa dengan jam. */
export function DateTimePicker({
  name,
  label,
  defaultValue,
  defaultTime = '15:00',
  withTime = false,
  disablePast = false,
  clearable = false,
  onChange,
}: {
  name?: string
  label: string
  defaultValue: string
  /** Jam awal saat `defaultValue` kosong. */
  defaultTime?: string
  withTime?: boolean
  disablePast?: boolean
  /** Boleh dikosongkan. */
  clearable?: boolean
  onChange?: (value: string) => void
}) {
  const todayYMD = wibTodayYMD()
  const [dateVal, setDateVal] = useState(defaultValue.slice(0, 10))
  const [timeVal, setTimeVal] = useState(withTime && defaultValue.includes('T') ? defaultValue.slice(11, 16) : defaultTime)
  const [open, setOpen] = useState(false)
  const [view, setView] = useState<'date' | 'time'>('date')
  const fieldRef = useRef<HTMLButtonElement>(null)

  const [viewMonth, setViewMonth] = useState(() => {
    const [y, m] = (dateVal || todayYMD).split('-').map(Number)
    return new Date(y, m - 1, 1)
  })

  const cells = useMemo(() => {
    const y = viewMonth.getFullYear()
    const m = viewMonth.getMonth()
    const firstDow = new Date(y, m, 1).getDay()
    const daysInMonth = new Date(y, m + 1, 0).getDate()
    const list: Array<{ day: number | null; key: string }> = []
    for (let i = 0; i < firstDow; i++) list.push({ day: null, key: `e-${i}` })
    for (let d = 1; d <= daysInMonth; d++) {
      const key = `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`
      list.push({ day: d, key })
    }
    return list
  }, [viewMonth])

  const join = (date: string, time: string) => (!date ? '' : withTime ? `${date}T${time}` : date)
  const update = (date: string, time: string) => {
    setDateVal(date)
    setTimeVal(time)
    onChange?.(join(date, time))
  }
  const toggle = (next: boolean) => {
    if (next) setView('date')
    setOpen(next)
  }
  const done = () => {
    setOpen(false)
    fieldRef.current?.focus()
  }
  const moveMonth = (by: number) => setViewMonth(new Date(viewMonth.getFullYear(), viewMonth.getMonth() + by, 1))
  const arrow =
    'grid h-10 min-h-0 w-10 cursor-pointer place-items-center rounded-lg text-[#46544c] hover:bg-[#f1f7f3]'

  return (
    <div>
      <HiddenField name={name} value={join(dateVal, timeVal)} />
      <PanelField
        label={label}
        text={fmtDisplayDate(dateVal) + (withTime && dateVal ? ` · ${timeVal} WIB` : '')}
        empty={!dateVal}
        icon={<Calendar size={16} />}
        minWidth={296}
        open={open}
        setOpen={toggle}
        layoutKey={`${view}-${cells.length}`}
        fieldRef={fieldRef}
      >
        {view === 'date' ? (
          <>
            <div className="flex items-center justify-between">
              <button type="button" aria-label="Bulan sebelumnya" onClick={() => moveMonth(-1)} className={arrow}>
                <ChevronLeft size={18} aria-hidden />
              </button>
              <span className="text-[14.5px] font-bold">
                {MONTHS_ID[viewMonth.getMonth()]} {viewMonth.getFullYear()}
              </span>
              <button type="button" aria-label="Bulan berikutnya" onClick={() => moveMonth(1)} className={arrow}>
                <ChevronRight size={18} aria-hidden />
              </button>
            </div>

            <div className="grid grid-cols-7 text-center text-[12.5px] text-[#5d6b63]">
              {['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'].map((d) => (
                <div key={d} className="py-1">
                  {d}
                </div>
              ))}
            </div>

            <div className="tabular grid grid-cols-7 gap-0.5 text-center text-[14px]">
              {cells.map((c) => {
                if (!c.day) return <div key={c.key} />
                const selected = c.key === dateVal
                const disabled = disablePast && c.key < todayYMD
                return (
                  <button
                    key={c.key}
                    type="button"
                    disabled={disabled}
                    aria-pressed={selected}
                    onClick={() => {
                      update(c.key, timeVal)
                      if (!withTime) done()
                    }}
                    className={`flex h-9 min-h-0 items-center justify-center rounded-lg transition-colors max-md:h-10 ${
                      disabled
                        ? 'cursor-not-allowed text-slate-300'
                        : selected
                          ? 'cursor-pointer bg-[#1f5d40] font-bold text-white'
                          : c.key === todayYMD
                            ? 'cursor-pointer bg-[#e4f0e9] font-bold text-[#17513a]'
                            : 'cursor-pointer font-medium hover:bg-[#eaf3ee]'
                    }`}
                  >
                    {c.day}
                  </button>
                )
              })}
            </div>
          </>
        ) : (
          <TimeColumns value={timeVal} onChange={(v) => update(dateVal || todayYMD, v)} />
        )}

        {(withTime || clearable) && (
          <div className="flex items-center gap-2 border-t border-[#eef2ef] pt-2">
            {withTime && (
              <button
                type="button"
                onClick={() => setView(view === 'date' ? 'time' : 'date')}
                className="flex h-10 min-h-0 cursor-pointer items-center gap-2 rounded-lg border border-[#cbd5cf] px-3 text-[14px] font-semibold hover:border-[#316e4d]"
              >
                {view === 'date' ? (
                  <>
                    <Clock size={16} aria-hidden className="text-[#1f5d40]" />
                    <span className="sr-only">Ubah jam</span> <span className="tabular">{timeVal}</span>
                  </>
                ) : (
                  <>
                    <Calendar size={16} aria-hidden className="text-[#1f5d40]" /> Tanggal
                  </>
                )}
              </button>
            )}
            {clearable && dateVal && (
              <button
                type="button"
                onClick={() => {
                  update('', timeVal)
                  done()
                }}
                className="h-10 min-h-0 cursor-pointer rounded-lg px-2 text-[14px] font-semibold text-[#a32a20] hover:bg-[#fdecea]"
              >
                Kosongkan
              </button>
            )}
            {withTime && (
              <button
                type="button"
                onClick={done}
                className="ml-auto h-10 min-h-0 cursor-pointer rounded-lg bg-[#1f5d40] px-4 text-[14px] font-semibold text-white hover:bg-[#184a33]"
              >
                Selesai
              </button>
            )}
          </div>
        )}
      </PanelField>
    </div>
  )
}
