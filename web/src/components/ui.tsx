import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from 'react'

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
    'inline-flex items-center justify-center gap-1.5 font-semibold rounded-xl transition-all disabled:opacity-50 cursor-pointer'
  const sizes = {
    sm: 'h-8 px-3 text-xs',
    md: 'min-h-[40px] px-4 text-[13px]',
  }
  const variants = {
    primary:
      'bg-gradient-to-br from-[#316e4d] to-[#1f5137] hover:from-[#2a6043] hover:to-[#19422d] text-white shadow-[0_3px_10px_rgba(49,110,77,0.24)]',
    secondary:
      'bg-white hover:bg-[#f4f8f5] text-[#141c18] border border-[#dce3df] hover:border-[#316e4d]/50 shadow-[0_1px_2px_rgba(17,24,39,0.03)]',
    ghost: 'text-[#316e4d] hover:bg-[#eaf3ee]',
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
      <span className="block text-xs font-medium text-[#59665f]">{label}</span>
      {el}
    </label>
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
      <span className="block text-xs font-medium text-[#59665f]">{label}</span>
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
  const el = (
    <select
      className={`w-full h-[40px] px-3 bg-white border border-[#cbd5cf] rounded-xl text-[13px] text-[#141c18] ${className}`}
      {...props}
    >
      {children}
    </select>
  )
  if (!label) return el
  return (
    <label className="block space-y-1.5">
      <span className="block text-xs font-medium text-[#59665f]">{label}</span>
      {el}
    </label>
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
    neutral: 'bg-[#F1F5F3] text-[#4C5751]',
  }
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold ${tones[tone]}`}>
      {children}
    </span>
  )
}

export function PageHeader({
  eyebrow,
  title,
  subtitle,
  action,
}: {
  eyebrow?: string
  title: string
  subtitle?: string
  action?: ReactNode
}) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
      <div>
        {eyebrow && (
          <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-[#316e4d] mb-0.5">{eyebrow}</p>
        )}
        <h1 className="text-[22px] font-bold tracking-tight text-[#141c18]">{title}</h1>
        {subtitle && <p className="text-[12.5px] text-[#65716c] mt-0.5">{subtitle}</p>}
      </div>
      {action && <div className="shrink-0 flex items-center gap-2">{action}</div>}
    </div>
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
      className={`bg-white border border-[#E3E8E5] rounded-2xl shadow-[0_2px_12px_rgba(17,24,39,0.035)] ${className}`}
    >
      {(title || action) && (
        <div className="px-5 py-3.5 border-b border-[#EEF2EF] flex items-center justify-between gap-3">
          <div>
            {title && <h2 className="text-[14.5px] font-bold tracking-tight text-[#141c18]">{title}</h2>}
            {subtitle && <p className="text-[11.5px] text-[#65716c] mt-0.5">{subtitle}</p>}
          </div>
          {action}
        </div>
      )}
      <div className="p-5">{children}</div>
    </section>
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
