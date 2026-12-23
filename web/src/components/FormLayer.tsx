import { ArrowLeft, ChevronDown, Ellipsis, X } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Button, PageHeader } from './ui'

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([type=hidden]):not([hidden]):not([disabled]), select:not([disabled]), textarea:not([disabled])'

/**
 * Pop-up untuk form pendek (sampai sekitar 7 isian); layar penuh di HP.
 * Form yang lebih panjang memakai FormPage.
 */
export function FormModal({
  title,
  onClose,
  onDirty,
  wide = false,
  children,
}: {
  title: string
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
        ? box.querySelector<HTMLElement>('form input:not([type=hidden]):not([hidden]):not([type=checkbox]), form select, form textarea')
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
      className="fixed inset-0 z-50 m-0! flex items-stretch justify-center bg-black/30 backdrop-blur-[1px] sm:items-center sm:p-4"
    >
      <div
        ref={boxRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onChange={() => onDirty(true)}
        className={`flex w-full flex-col bg-white outline-none sm:max-h-[90vh] sm:rounded-[20px] sm:shadow-xl ${wide ? 'sm:max-w-2xl' : 'sm:max-w-lg'}`}
      >
        <div className="flex items-center justify-between gap-3 border-b border-[#e6ede9] py-3 pl-5 pr-3">
          <h2 id={titleId} className="min-w-0 break-words text-[17px] font-bold tracking-tight">
            {title}
          </h2>
          <button
            type="button"
            aria-label="Tutup"
            onClick={onClose}
            className="grid h-11 w-11 shrink-0 cursor-pointer place-items-center rounded-xl text-[#4a5a51] hover:bg-[#f1f7f3]"
          >
            <X size={20} aria-hidden />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-5">{children}</div>
      </div>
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

/** Halaman sendiri untuk form panjang. */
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
  return (
    <div className="max-w-4xl space-y-4">
      <BackLink onClick={onBack}>{back}</BackLink>
      <PageHeader title={title} subtitle={subtitle} />
      <section className="rounded-[20px] border border-white bg-white/80 p-5 shadow-[0_0_0_1px_rgba(23,64,44,0.05),0_8px_24px_rgba(23,64,44,0.06)] sm:p-6">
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

/** Aksi di kepala halaman: berjajar di layar lebar; di HP tinggal aksi utama dan satu tombol "Lainnya". */
export function HeaderActions({ more, children }: { more: MenuAction[]; children: ReactNode }) {
  return (
    <div className="flex w-full items-center gap-2 sm:w-auto sm:flex-wrap">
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
      <div className="flex gap-2 max-sm:min-w-0 max-sm:flex-1 max-sm:[&>button]:flex-1">{children}</div>
      <div className="sm:hidden">
        <MoreMenu actions={more} />
      </div>
    </div>
  )
}
