import { useState } from 'react'
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from 'react'
import { Eye, EyeOff } from 'lucide-react'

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
      <span className="block text-[13.5px] font-medium text-[#59665f]">{label}</span>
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
}: {
  title: ReactNode
  subtitle?: string
  action?: ReactNode
}) {
  return (
    <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-3">
      <div>
        <h1 className="text-[25px] sm:text-[28px] leading-tight font-bold tracking-[-0.02em] text-[#141c18]">{title}</h1>
        {subtitle && <p className="max-w-[75ch] text-[15px] text-[#4a5a51] mt-1">{subtitle}</p>}
      </div>
      {action && <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2 max-sm:w-full max-sm:[&>*]:max-w-full">{action}</div>}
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
