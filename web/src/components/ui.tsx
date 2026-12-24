import { useEffect, useId, useRef, useState } from 'react'
import { Dropdown } from './Dropdown'
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from 'react'
import { Eye, EyeOff, Plus, type LucideIcon } from 'lucide-react'

export function Button({
  variant = 'primary',
  size = 'md',
  className = '',
  loading = false,
  disabled,
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger'
  size?: 'sm' | 'md'
  loading?: boolean
}) {
  const base =
    'inline-flex items-center justify-center gap-1.5 whitespace-nowrap font-semibold rounded-xl transition-all disabled:opacity-50 cursor-pointer active:opacity-75'
  const sizes = {
    sm: 'h-9 px-3 text-[13px] max-md:text-[14px]',
    md: 'min-h-[44px] px-4 text-[14.5px]',
  }
  const variants = {
    primary:
      'bg-linear-to-b from-[#2b7a54] to-[#1f5d40] hover:from-[#256c4a] hover:to-[#184a33] text-white shadow-[0_1px_2px_rgba(16,33,25,0.18),inset_0_1px_0_rgba(255,255,255,0.14)]',
    secondary:
      'bg-white hover:bg-[#f4f8f5] text-[#141c18] border border-[#dce3df] hover:border-[#1f5d40]/50 shadow-[0_1px_2px_rgba(17,24,39,0.03)]',
    ghost: 'text-[#1f5d40] hover:bg-[#eaf3ee]',
    danger: 'bg-[#FEF2F2] hover:bg-rose-100 text-[#DC2626] border border-[#FECACA]',
  }
  return (
    <button
      className={`${base} ${sizes[size]} ${variants[variant]} ${className}`}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...props}
    >
      {loading && (
        <span
          aria-hidden
          className="h-3.5 w-3.5 shrink-0 animate-spin rounded-full border-2 border-current border-t-transparent"
        />
      )}
      {children}
    </button>
  )
}

export function Input({
  label,
  className = '',
  ...props
}: InputHTMLAttributes<HTMLInputElement> & { label?: string }) {
  const el = (
    <input
      className={`w-full h-[40px] px-3 bg-white border border-[#cbd5cf] rounded-xl text-[13px] text-[#141c18] placeholder:text-[#8b9690] transition-colors ${className}`}
      {...props}
    />
  )
  if (!label) return el
  return (
    <label className="block space-y-1.5">
      <span className="block text-[13.5px] font-medium text-[#59665f]">{label}</span>
      {el}
    </label>
  )
}


// Password field with a show/hide toggle. The caller supplies the field styling.
export function PasswordInput({ className = '', ...props }: Omit<InputHTMLAttributes<HTMLInputElement>, 'type'>) {
  const [visible, setVisible] = useState(false)
  const Icon = visible ? EyeOff : Eye
  return (
    <span className="relative block">
      <input {...props} type={visible ? 'text' : 'password'} className={`${className} !pr-12`} />
      <button
        type="button"
        aria-label={visible ? 'Sembunyikan kata sandi' : 'Lihat kata sandi'}
        onClick={() => setVisible((v) => !v)}
        className="absolute inset-y-0 right-0 grid w-12 cursor-pointer place-items-center rounded-xl text-[#4b5a52] hover:text-[#141c18]"
      >
        <Icon size={20} aria-hidden />
      </button>
    </span>
  )
}

export const fmtNum = (n: number | string | null | undefined) => {
  if (n === null || n === undefined || n === '') return ''
  const num = typeof n === 'number' ? n : Number(String(n).replace(/[^0-9-]/g, ''))
  return Number.isNaN(num) ? String(n) : num.toLocaleString('id-ID')
}

export function NumberInput({
  label,
  className = '',
  defaultValue,
  value,
  onInput,
  ...props
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & { label?: string }) {
  const format = (raw: string) => {
    const digits = raw.replace(/\D/g, '').replace(/^0+(?=\d)/, '')
    return digits === '' ? '' : Number(digits).toLocaleString('id-ID')
  }
  const el = (
    <input
      type="text"
      inputMode="numeric"
      autoComplete="off"
      className={`w-full h-[40px] px-3 bg-white border border-[#cbd5cf] rounded-xl text-[13px] text-[#141c18] placeholder:text-[#8b9690] transition-colors tabular ${className}`}
      defaultValue={defaultValue === undefined ? undefined : format(String(defaultValue))}
      value={value === undefined ? undefined : format(String(value))}
      onInput={(e) => {
        e.currentTarget.value = format(e.currentTarget.value)
        onInput?.(e)
      }}
      {...props}
    />
  )
  if (!label) return el
  return (
    <label className="block space-y-1.5">
      <span className="block text-[13.5px] font-medium text-[#59665f]">{label}</span>
      {el}
    </label>
  )
}

export function Select({
  label,
  className = '',
  children,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement> & { label?: string }) {
  const labelId = useId()
  const el = (
    <Dropdown className={className} aria-labelledby={label ? labelId : undefined} {...props}>
      {children}
    </Dropdown>
  )
  if (!label) return el
  return (
    <div className="space-y-1.5">
      <span id={labelId} className="block text-[13.5px] font-medium text-[#59665f]">
        {label}
      </span>
      {el}
    </div>
  )
}

export function Badge({
  tone = 'brand',
  children,
}: {
  tone?: 'brand' | 'warn' | 'danger' | 'neutral'
  children: ReactNode
}) {
  const tones = {
    brand: 'bg-[#DCFCE7] text-[#166534]',
    warn: 'bg-[#FEF3C7] text-[#92400E]',
    danger: 'bg-[#FEE2E2] text-[#B91C1C]',
    neutral: 'bg-[#e1e9e4] text-[#3f4d46]',
  }
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-lg text-[13px] font-semibold ${tones[tone]}`}>
      {children}
    </span>
  )
}

export function PageHeader({
  title,
  subtitle,
  action,
  tabs,
}: {
  title: ReactNode
  subtitle?: string
  action?: ReactNode
  /** PageTabs bagian ini; tampil tepat di bawah judul. */
  tabs?: ReactNode
}) {
  const header = (
    <div className="page-header flex flex-col justify-between gap-3 lg:flex-row lg:items-end">
      <div>
        <h1 className="text-[25px] sm:text-[28px] leading-tight font-bold tracking-[-0.02em] text-[#141c18]">{title}</h1>
        {subtitle && <p className="max-w-[75ch] text-[15px] text-[#4a5a51] mt-1">{subtitle}</p>}
      </div>
      {action && <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2 max-sm:w-full max-sm:[&>*]:max-w-full">{action}</div>}
    </div>
  )
  if (!tabs) return header
  return (
    <>
      {header}
      {tabs}
    </>
  )
}

/**
 * Tab halaman: pindah antarbagian satu menu (mis. Jadwal / Nilai / Jam Kosong).
 * Bergaris bawah, sama lebar di HP, dan menempel di bawah bilah atas saat digulir.
 * Untuk menyaring isi daftar pakai SubTabBar.
 */
export function PageTabs({
  items,
  active,
  onChange,
}: {
  items: Array<{ id: string; label: string; count?: number }>
  active: string
  onChange: (id: string) => void
}) {
  const sentinel = useRef<HTMLDivElement>(null)
  const [stuck, setStuck] = useState(false)
  useEffect(() => {
    const el = sentinel.current
    if (!el) return
    // Penanda setinggi 0 tepat di atas tab: begitu lewat di bawah bilah atas, tab sedang menempel.
    const io = new IntersectionObserver(([e]) => setStuck(!e.isIntersecting && e.boundingClientRect.top < 80), {
      rootMargin: '-61px 0px 0px 0px',
    })
    io.observe(el)
    return () => io.disconnect()
  }, [])
  if (items.length < 2) return null
  return (
    <>
    <div ref={sentinel} aria-hidden className="m-0! h-0" />
    <div className="page-tabs" data-stuck={stuck || undefined}>
      <div role="tablist" className="flex gap-1 border-b border-[#dbe5df]">
        {items.map((item) => {
          const on = active === item.id
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={on}
              onClick={() => onChange(item.id)}
              className={`relative -mb-px inline-flex min-h-[48px] flex-1 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap border-b-[3px] px-3 text-[15px] font-semibold transition-colors sm:flex-none sm:px-4 ${
                on ? 'border-[#1f5d40] text-[#1f5d40]' : 'border-transparent text-[#5d6b63] hover:text-[#141c18]'
              }`}
            >
              {item.label}
              {!!item.count && (
                <span className="grid h-5 min-w-5 place-items-center rounded-full bg-[#fde7c7] px-1.5 text-[12px] font-bold text-[#92400e]">
                  {item.count}
                </span>
              )}
            </button>
          )
        })}
      </div>
    </div>
    </>
  )
}

/**
 * Tombol tambah di kepala sebuah bagian: teks hijau tanpa kotak, sebaris dengan judulnya.
 * Ditaruh di `action` Panel supaya dekat dengan daftar yang ditambahinya.
 */
export function SectionAdd({
  label = 'Tambah',
  name,
  plus = true,
  onClick,
}: {
  label?: string
  /** Nama lengkap untuk pembaca layar, mis. "Tambah pilihan jam". */
  name?: string
  plus?: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      aria-label={name}
      onClick={onClick}
      className="section-add -my-2 -mr-2 inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-xl px-2.5 text-[14.5px] font-semibold text-[#1f5d40] transition-colors hover:bg-[#eaf3ee]"
    >
      {plus && <Plus size={17} strokeWidth={2.4} aria-hidden />}
      {label}
    </button>
  )
}

export function Panel({
  title,
  subtitle,
  action,
  children,
  className = '',
}: {
  title?: string
  subtitle?: string
  action?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <section
      className={`min-w-0 bg-white/80 border border-white rounded-[20px] shadow-[0_0_0_1px_rgba(23,64,44,0.05),0_8px_24px_rgba(23,64,44,0.06)] ${className}`}
    >
      {(title || action) && (
        <div className="px-4 py-3.5 sm:px-5 border-b border-[#EEF2EF] flex flex-wrap items-center justify-between gap-3">
          <div>
            {title && <h2 className="text-[17px] font-bold tracking-tight text-[#141c18]">{title}</h2>}
            {subtitle && <p className="text-[14px] text-[#5d6b63] mt-0.5">{subtitle}</p>}
          </div>
          {action && <div className="min-w-0 max-w-full max-sm:w-full">{action}</div>}
        </div>
      )}
      <div className="p-4 sm:p-5">{children}</div>
    </section>
  )
}

/**
 * Tampilan tombol kecil berlabel (seperti "Detail", "Lihat") untuk baris yang seluruhnya
 * sudah berupa tombol, jadi tidak boleh berisi tombol lagi. Sama dengan Button secondary sm.
 */
export function RowAction({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex h-9 shrink-0 items-center justify-center whitespace-nowrap rounded-xl border border-[#dce3df] bg-white px-3 text-[13px] font-semibold text-[#141c18] shadow-[0_1px_2px_rgba(17,24,39,0.03)] transition-colors group-hover:border-[#1f5d40]/50 group-hover:bg-[#f4f8f5] max-md:text-[14px]">
      {children}
    </span>
  )
}

/**
 * Satu baris daftar yang membuka halaman detail: tombol "Detail" di kanan, seperti tombol
 * aksi di Tagihan. Seluruh baris juga bisa diklik; aksi lain di `aside` tetap terpisah.
 */
export function ListRow({
  title,
  meta,
  aside,
  onOpen,
  openLabel = 'Detail',
  children,
}: {
  title: ReactNode
  meta?: ReactNode
  /** Lencana atau angka di kanan, sebelum tombol buka. */
  aside?: ReactNode
  onOpen?: () => void
  openLabel?: string
  children?: ReactNode
}) {
  return (
    <div className="group relative flex items-center justify-between gap-x-3 py-3 first:pt-0 last:pb-0">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[14px] font-semibold text-[#141c18]">{title}</div>
        {meta && <p className="tabular text-[14px] text-[#5d6b63]">{meta}</p>}
        {children}
      </div>
      {(aside || onOpen) && (
        <div className="flex shrink-0 items-center gap-2">
          {aside && <div className="relative z-[1] flex items-center gap-2">{aside}</div>}
          {onOpen && (
            <Button
              size="sm"
              variant="secondary"
              onClick={onOpen}
              className="after:absolute after:inset-0 after:content-[''] group-hover:border-[#1f5d40]/50 group-hover:bg-[#f4f8f5]"
            >
              {openLabel}
            </Button>
          )}
        </div>
      )}
    </div>
  )
}

/**
 * Daftar panjang ditampilkan bertahap: `step` butir dulu, lalu tombol "Tampilkan lagi".
 * Kembali ke awal setiap kali `resetKey` berubah (misalnya saat saringan diganti).
 */
export function Paged<T>({
  items,
  step = 20,
  resetKey = '',
  wrapMore = (more) => <div className="pt-3">{more}</div>,
  children,
}: {
  items: T[]
  step?: number
  resetKey?: string
  /** Pembungkus tombol "Tampilkan lagi", misalnya baris tabel. */
  wrapMore?: (more: ReactNode) => ReactNode
  children: (item: T) => ReactNode
}) {
  const [limit, setLimit] = useState(step)
  useEffect(() => setLimit(step), [resetKey, step])
  const rest = items.length - limit
  return (
    <>
      {items.slice(0, limit).map(children)}
      {rest > 0 &&
        wrapMore(
          <Button type="button" variant="secondary" className="w-full" onClick={() => setLimit((n) => n + step)}>
            Tampilkan {Math.min(step, rest)} lagi
            <span className="font-medium text-[#5d6b63]">· sisa {rest}</span>
          </Button>,
        )}
    </>
  )
}

/**
 * Saringan isi daftar (segmented control): jalur abu, pilihan aktif putih. Di HP selebar layar dengan
 * ruas sama lebar; bila tidak muat, digeser dan yang aktif selalu terlihat. Untuk pindah bagian pakai PageTabs.
 */
/**
 * Satu kelompok isian berjudul di form panjang (8 isian atau lebih). Layar lebar: judul dan
 * penjelasan di kolom kiri, isian di kanan. HP/tablet: judul di atas isian.
 * Isian selebar kolom isian: `sm:col-span-full`.
 */
export function FormSection({
  title,
  desc,
  cols = 2,
  children,
}: {
  title: string
  desc?: string
  cols?: 1 | 2
  children: ReactNode
}) {
  return (
    <section className="border-t border-[#eef2ef] pt-5 first-of-type:border-t-0 first-of-type:pt-0 lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,2.2fr)] lg:gap-x-10 lg:pt-6">
      <div className="max-lg:mb-3">
        <h3 className="text-[15px] font-bold tracking-tight text-[#141c18]">{title}</h3>
        {desc && <p className="mt-1 max-w-[300px] text-[14px] leading-relaxed text-[#5d6b63] max-lg:hidden">{desc}</p>}
      </div>
      <div className={`grid gap-3 ${cols === 2 ? 'sm:grid-cols-2' : ''}`}>{children}</div>
    </section>
  )
}

/** Warna lembut ikon kartu angka: latar + teks. */
export const STAT_TONE = {
  green: 'bg-[#e2f1e8] text-[#1f5d40]',
  blue: 'bg-[#e8ecfa] text-[#3b4aa0]',
  amber: 'bg-[#fdf0dc] text-[#8a4b06]',
  teal: 'bg-[#dff1ef] text-[#1d6b62]',
}

export interface StatItem {
  label: string
  value: string
  hint?: string
  warn?: boolean
  icon: LucideIcon
  tone: keyof typeof STAT_TONE
}

/** Kartu angka dengan ikon, sama seperti di Beranda. */
export function StatCards({ items }: { items: StatItem[] }) {
  return (
    <div className={`grid grid-cols-2 gap-3 sm:gap-4 ${items.length === 3 ? 'max-sm:[&>*:last-child]:col-span-2 sm:grid-cols-3' : 'lg:grid-cols-4'}`}>
      {items.map((st) => (
        <div
          key={st.label}
          className="min-w-0 rounded-[18px] border border-white bg-white/80 px-3.5 py-3 shadow-[0_0_0_1px_rgba(23,64,44,0.05),0_8px_24px_rgba(23,64,44,0.06)] sm:px-4 sm:py-3.5"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="min-w-0 truncate text-[13.5px] text-[#5d6b63]">{st.label}</span>
            <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-[10px] ${STAT_TONE[st.tone]}`}>
              <st.icon size={17} aria-hidden />
            </span>
          </div>
          <div className="tabular -mt-0.5 truncate text-[22px] font-bold leading-tight tracking-[-0.02em] sm:text-[24px]">
            {st.value}
          </div>
          {st.hint && (
            <div className={`mt-0.5 truncate text-[13px] ${st.warn ? 'text-[#a4540a]' : 'text-[#5d6b63]'}`}>{st.hint}</div>
          )}
        </div>
      ))}
    </div>
  )
}

export function SubTabBar({
  items,
  active,
  onChange,
}: {
  items: Array<{ id: string; label: string }>
  active: string
  onChange: (id: string) => void
}) {
  const bar = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = bar.current
    const on = el?.querySelector<HTMLElement>('[aria-pressed=true]')
    if (el && on) el.scrollLeft = on.offsetLeft - (el.clientWidth - on.offsetWidth) / 2
  }, [active])
  return (
    <div
      ref={bar}
      className="no-scrollbar relative flex w-full max-w-full gap-0.5 overflow-x-auto rounded-[14px] bg-[#eaf0ec] p-1 sm:w-fit sm:flex-wrap"
    >
      {items.map((item) => {
        const isActive = active === item.id
        return (
          <button
            key={item.id}
            type="button"
            aria-pressed={isActive}
            onClick={() => onChange(item.id)}
            className={`min-h-[40px] flex-1 shrink-0 cursor-pointer whitespace-nowrap rounded-[10px] px-3.5 text-[14px] font-semibold transition-colors sm:flex-none ${
              isActive
                ? 'bg-white text-[#141c18] shadow-[0_1px_3px_rgba(16,33,25,0.12),0_0_0_1px_rgba(16,33,25,0.04)]'
                : 'text-[#56645c] hover:text-[#141c18]'
            }`}
          >
            {item.label}
          </button>
        )
      })}
    </div>
  )
}

export const WIB_TZ = 'Asia/Jakarta'

/** Tanggal hari ini (YYYY-MM-DD) menurut Asia/Jakarta, opsional digeser N hari. */
export function wibTodayYMD(offsetDays = 0): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: WIB_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date())
  const get = (t: string) => Number(parts.find((x) => x.type === t)?.value || 0)
  const d = new Date(Date.UTC(get('year'), get('month') - 1, get('day') + offsetDays))
  return d.toISOString().slice(0, 10)
}

/** Kunci tanggal YYYY-MM-DD sebuah timestamp menurut Asia/Jakarta. */
export function wibDateKey(iso: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: WIB_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(iso))
}
