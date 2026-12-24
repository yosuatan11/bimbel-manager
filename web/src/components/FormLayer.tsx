import { ArrowLeft, ChevronDown, Ellipsis, Trash2, X } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import type { ReactNode, RefObject } from 'react'
import { Button, PageHeader } from './ui'

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([type=hidden]):not([hidden]):not([disabled]), select:not([disabled]):not([tabindex="-1"]), textarea:not([disabled])'

/**
 * Pop-up untuk form pendek (sampai sekitar 7 isian); di HP menjadi lembar dari bawah.
 * Form yang lebih panjang memakai FormPage.
 */
export function FormModal({
  title,
  subtitle,
  onClose,
  onDirty,
  wide = false,
  children,
}: {
  title: string
  /** Satu kalimat pendek di bawah judul. */
  subtitle?: string
  onClose: () => void
  onDirty: (dirty: boolean) => void
  wide?: boolean
  children: ReactNode
}) {
  const titleId = useId()
  const layerRef = useRef<HTMLDivElement>(null)
  const boxRef = useRef<HTMLDivElement>(null)
  const latest = useRef({ onClose, onDirty })
  latest.current = { onClose, onDirty }

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null
    const box = boxRef.current
    if (box && !box.contains(document.activeElement)) {
      // Di HP jangan langsung memunculkan keyboard.
      const field = window.matchMedia('(min-width: 640px)').matches
        ? box.querySelector<HTMLElement>('form input:not([type=hidden]):not([hidden]):not([type=checkbox]), form [role=combobox], form textarea')
        : null
      ;(field ?? box).focus()
    }
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    const onKey = (e: KeyboardEvent) => {
      // Konfirmasi yang terbuka di atasnya menangani tombolnya sendiri.
      const layers = document.querySelectorAll('.fixed.inset-0:not(.app-bg)')
      if (layers[layers.length - 1] !== layerRef.current) return
      if (e.key === 'Escape') {
        if (document.querySelector('[data-date-panel]')) return
        // Tanpa ini, Escape yang sama langsung menutup peringatan yang baru muncul.
        e.stopImmediatePropagation()
        latest.current.onClose()
      } else if (e.key === 'Tab' && boxRef.current) {
        const items = [...boxRef.current.querySelectorAll<HTMLElement>(FOCUSABLE)]
        const first = items[0]
        const last = items[items.length - 1]
        const active = document.activeElement
        if (e.shiftKey && (active === first || active === boxRef.current)) {
          e.preventDefault()
          last?.focus()
        } else if (!e.shiftKey && active === last) {
          e.preventDefault()
          first?.focus()
        }
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      document.body.style.overflow = overflow
      latest.current.onDirty(false)
      opener?.focus?.()
    }
  }, [])

  return (
    <div
      ref={layerRef}
      onClick={(e) => {
        // HP: ketuk area gelap di luar lembar untuk menutup (tetap ditanya bila ada isian).
        if (e.target === e.currentTarget && isPhone()) onClose()
      }}
      className="fixed inset-0 z-50 m-0! flex items-end justify-center bg-black/30 backdrop-blur-[1px] sm:items-center sm:p-4"
    >
      <div
        ref={boxRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onChange={() => onDirty(true)}
        className={`sheet-rise flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-[24px] bg-white shadow-[0_-12px_40px_rgba(16,33,25,0.18)] outline-none sm:max-h-[90vh] sm:rounded-[20px] sm:shadow-xl ${wide ? 'sm:max-w-2xl' : 'sm:max-w-lg'}`}
      >
        <SheetHeader boxRef={boxRef} onClose={onClose}>
          <h2 id={titleId} className="break-words text-[19px] font-bold leading-tight tracking-tight sm:text-[17px]">
            {title}
          </h2>
          {subtitle && <p className="mt-1 text-[14px] text-[#5d6b63] sm:text-[13.5px]">{subtitle}</p>}
        </SheetHeader>
        <div className="sheet-body min-h-0 flex-1 overflow-y-auto overscroll-contain p-5 pb-[calc(20px+env(safe-area-inset-bottom))] sm:pb-5">
          {children}
        </div>
      </div>
    </div>
  )
}

function isPhone() {
  return !window.matchMedia('(min-width: 640px)').matches
}

/**
 * Kepala lembar: judul dan tombol tutup. Di HP kepala ini juga pegangan: ditarik ke bawah lebih dari
 * sepertiga tinggi lembar, atau dikibas cepat, untuk menutup; selain itu lembar kembali ke tempatnya.
 */
function SheetHeader({
  boxRef,
  onClose,
  children,
}: {
  boxRef: RefObject<HTMLDivElement | null>
  onClose: () => void
  children: ReactNode
}) {
  const drag = useRef<{ y: number; t: number; dy: number } | null>(null)
  const settle = (el: HTMLElement) => {
    el.style.transition = 'transform 200ms cubic-bezier(0.22, 1, 0.36, 1)'
    el.style.transform = ''
  }
  return (
    <div
      onPointerDown={(e) => {
        const el = boxRef.current
        if (!el || !isPhone() || (e.target as HTMLElement).closest('button')) return
        e.currentTarget.setPointerCapture(e.pointerId)
        el.style.transition = 'none'
        drag.current = { y: e.clientY, t: e.timeStamp, dy: 0 }
      }}
      onPointerMove={(e) => {
        const d = drag.current
        const el = boxRef.current
        if (!d || !el) return
        d.dy = Math.max(0, e.clientY - d.y)
        el.style.transform = `translateY(${d.dy}px)`
      }}
      onPointerUp={(e) => {
        const d = drag.current
        const el = boxRef.current
        drag.current = null
        if (!d || !el) return
        const fast = d.dy / Math.max(1, e.timeStamp - d.t) > 0.6
        settle(el)
        if (d.dy > el.offsetHeight / 3 || (fast && d.dy > 40)) onClose()
      }}
      onPointerCancel={() => {
        drag.current = null
        if (boxRef.current) settle(boxRef.current)
      }}
      className="flex shrink-0 touch-none items-start justify-between sm:items-center gap-3 border-b border-[#e6ede9] py-4 pl-5 pr-3 sm:touch-auto sm:py-3"
    >
      <div className="min-w-0 pt-1.5 sm:pt-0">{children}</div>
      <button
        type="button"
        aria-label="Tutup"
        onClick={onClose}
        className="grid h-11 w-11 shrink-0 cursor-pointer place-items-center rounded-xl text-[#4a5a51] hover:bg-[#f1f7f3]"
      >
        <X size={22} aria-hidden />
      </button>
    </div>
  )
}

export function BackLink({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="-ml-1 inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-xl px-2.5 text-[14.5px] font-semibold text-[#1f5d40] hover:bg-white/70"
    >
      <ArrowLeft size={18} aria-hidden /> {children}
    </button>
  )
}

/** Lebar layar HP (di bawah 640px), ikut berubah saat jendela diubah ukurannya. */
export function useIsPhone() {
  const [phone, setPhone] = useState(isPhone)
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 640px)')
    const on = () => setPhone(!mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  return phone
}

/**
 * Form panjang: halaman sendiri di layar lebar; di HP menjadi lembar dari bawah yang sama dengan FormModal,
 * di atas halaman asalnya.
 */
export function FormPage({
  title,
  subtitle,
  back,
  onBack,
  children,
}: {
  title: string
  subtitle?: string
  back: string
  onBack: () => void
  children: ReactNode
}) {
  const phone = useIsPhone()
  if (phone) {
    return (
      <FormModal title={title} subtitle={subtitle} onClose={onBack} onDirty={() => {}}>
        {children}
      </FormModal>
    )
  }
  return (
    <div className="max-w-6xl space-y-4">
      <BackLink onClick={onBack}>{back}</BackLink>
      <PageHeader title={title} subtitle={subtitle} />
      <section className="form-page rounded-[20px] border border-white bg-white/80 p-5 shadow-[0_0_0_1px_rgba(23,64,44,0.05),0_8px_24px_rgba(23,64,44,0.06)] sm:p-6">
        {children}
      </section>
    </div>
  )
}

export interface MenuAction {
  label: string
  danger?: boolean
  icon?: ReactNode
  onSelect?: () => void
  /** Berkas yang diunduh; dipakai sebagai ganti `onSelect`. */
  href?: string
}

/** Aksi yang jarang dipakai, dikumpulkan di satu tombol. */
export function MoreMenu({
  label = 'Lainnya',
  name,
  size,
  compact,
  actions,
}: {
  label?: string
  /** Nama untuk pembaca layar bila tombolnya berulang di daftar. */
  name?: string
  size?: 'sm' | 'md'
  /** Hanya ikon titik tiga; wajib disertai `name`. */
  compact?: boolean
  actions: MenuAction[]
}) {
  const [open, setOpen] = useState(false)
  const [toLeft, setToLeft] = useState(false)
  const [upward, setUpward] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      setOpen(false)
      ref.current?.querySelector('button')?.focus()
    }
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  if (actions.length === 0) return null
  // Satu aksi saja tidak perlu disembunyikan di menu: tampilkan langsung.
  if (actions.length === 1) {
    const a = actions[0]
    const what = name ? `${a.label}: ${name.replace(/^Aksi (\w+ )?/, '')}` : a.label
    if (a.href) {
      return (
        <a
          href={a.href}
          download
          className="inline-flex min-h-[44px] items-center gap-1.5 whitespace-nowrap rounded-xl border border-[#dce3df] bg-white px-3.5 text-[14.5px] font-semibold text-[#141c18] hover:bg-[#f4f8f5]"
        >
          {a.icon} {a.label}
        </a>
      )
    }
    if (compact && a.danger) {
      return (
        <button
          type="button"
          aria-label={what}
          title={a.label}
          onClick={a.onSelect}
          className={`grid shrink-0 cursor-pointer place-items-center rounded-xl text-[#6b7a71] transition-colors hover:bg-[#fdecea] hover:text-[#a32a20] ${
            size === 'sm' ? 'h-11 w-11 sm:h-9 sm:w-9' : 'h-11 w-11'
          }`}
        >
          {a.icon ?? <Trash2 size={18} aria-hidden />}
        </button>
      )
    }
    return (
      <Button type="button" size={size} variant="secondary" onClick={a.onSelect}>
        {a.icon} {a.label}
      </Button>
    )
  }
  return (
    <div ref={ref} className="relative">
      <Button
        type="button"
        size={size}
        variant="secondary"
        aria-expanded={open}
        aria-label={name}
        onClick={(e) => {
          // Panel selebar 224px dibuka ke arah yang masih muat di layar.
          const box = e.currentTarget.getBoundingClientRect()
          setToLeft(box.right < 240)
          // Dekat dasar layar dibuka ke atas; di HP ada menu bawah setinggi sekitar 80px.
          const height = actions.length * 44 + 20
          const floor = window.innerHeight - (window.innerWidth < 768 ? 92 : 8)
          setUpward(box.bottom + height > floor && box.top > height + 80)
          setOpen((v) => !v)
        }}
      >
        {compact ? <Ellipsis size={20} aria-hidden /> : <>{label} <ChevronDown size={16} aria-hidden /></>}
      </Button>
      {open && (
        <div
          className={`absolute z-30 w-56 ${upward ? 'bottom-full mb-1.5' : 'top-full mt-1.5'} rounded-2xl border border-[#dce3df] bg-white p-1.5 shadow-[0_12px_32px_rgba(23,64,44,0.16)] ${toLeft ? 'left-0' : 'right-0'}`}
        >
          {actions.map((a) => {
            const look = `flex min-h-[44px] w-full cursor-pointer items-center gap-2.5 rounded-xl px-3 text-left text-[14.5px] font-medium ${
              a.danger ? 'text-[#a32a20] hover:bg-[#fdecea]' : 'hover:bg-[#f1f7f3]'
            }`
            return a.href ? (
              <a key={a.label} href={a.href} download onClick={() => setOpen(false)} className={look}>
                {a.icon} {a.label}
              </a>
            ) : (
              <button
                key={a.label}
                type="button"
                onClick={() => {
                  setOpen(false)
                  a.onSelect?.()
                }}
                className={look}
              >
                {a.icon} {a.label}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

/**
 * Aksi di kepala halaman: berjajar di layar lebar; di HP aksi lain masuk tombol "Lainnya".
 * Aksi utama di HP ditaruh di area jempol:
 * - `fab`: tombol bulat "+" di kanan bawah, untuk menambah sesuatu di halaman daftar;
 * - `dock`: bilah di bawah layar, untuk aksi utama halaman detail.
 */
export function HeaderActions({
  more,
  placement = 'inline',
  children,
}: {
  more: MenuAction[]
  /** `compact`: tanpa aksi utama di kepala; di HP sisanya jadi "…" di samping judul. */
  placement?: 'inline' | 'fab' | 'dock' | 'compact'
  children?: ReactNode
}) {
  return (
    <div
      className={`flex items-center gap-2 sm:w-auto sm:flex-wrap ${
        // Ikon "…" muat di samping judul; satu tombol berteks diletakkan di bawah judul.
        placement === 'inline' ? 'w-full' : more.length > 1 ? 'header-compact' : ''
      }`}
    >
      {more.map((a) =>
        a.href ? (
          <a
            key={a.label}
            href={a.href}
            download
            className="hidden min-h-[44px] items-center gap-1.5 rounded-xl border border-[#dce3df] bg-white px-4 text-[14.5px] font-semibold hover:bg-[#f4f8f5] sm:inline-flex"
          >
            {a.icon} {a.label}
          </a>
        ) : (
          <Button key={a.label} variant="secondary" className="max-sm:hidden" onClick={a.onSelect}>
            {a.icon} {a.label}
          </Button>
        ),
      )}
      {placement !== 'compact' && (
      <div
        className={
          placement === 'fab'
            ? 'fab-slot flex gap-2'
            : placement === 'dock'
              ? 'dock-slot flex gap-2'
              : 'flex gap-2 max-sm:min-w-0 max-sm:flex-1 max-sm:[&>button]:flex-1'
        }
      >
        {children}
      </div>
      )}
      <div className="sm:hidden">
        {placement === 'inline' ? <MoreMenu actions={more} /> : <MoreMenu compact name="Aksi lainnya" actions={more} />}
      </div>
    </div>
  )
}
