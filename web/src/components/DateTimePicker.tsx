import { useEffect, useMemo, useState } from 'react'
import { wibTodayYMD } from './ui'
import { Calendar, ChevronLeft, ChevronRight, Clock, X } from 'lucide-react'

const MONTHS_ID = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
]

function fmtDisplayDate(ymd: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return 'Pilih tanggal'
  const [y, m, d] = ymd.split('-').map(Number)
  return `${d} ${MONTHS_ID[m - 1]?.slice(0, 3)} ${y}`
}

export function DateTimePicker({
  name,
  label,
  defaultValue,
  withTime = false,
  disablePast = false,
  onChange,
}: {
  name: string
  label: string
  defaultValue: string
  withTime?: boolean
  disablePast?: boolean
  onChange?: (value: string) => void
}) {
  const todayYMD = wibTodayYMD()
  const initialDate = defaultValue.slice(0, 10)
  const initialTime = withTime && defaultValue.includes('T') ? defaultValue.slice(11, 16) : '15:00'

  const [dateVal, setDateVal] = useState(initialDate)
  const [timeVal, setTimeVal] = useState(initialTime)
  const [open, setOpen] = useState(false)

  const [viewMonth, setViewMonth] = useState(() => {
    const [y, m] = initialDate.split('-').map(Number)
    return new Date(y || new Date().getFullYear(), (m || 1) - 1, 1)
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

  const [hh, mm] = timeVal.split(':')
  const hourOptions = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'))
  const minuteOptions = Array.from(new Set(['00', '15', '30', '45', mm || '00'])).sort()

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])
  const combinedValue = withTime ? `${dateVal}T${timeVal}` : dateVal

  return (
    <div className="relative space-y-1.5">
      <span className="block text-xs font-medium text-[#59665f]">{label}</span>
      <input type="hidden" name={name} value={combinedValue} />

      <button
        type="button"
        onClick={() => setOpen(true)}
        className="w-full h-[40px] px-3 bg-white border border-[#cbd5cf] hover:border-[#316e4d] rounded-xl text-[13px] text-[#141c18] flex items-center justify-between gap-2 cursor-pointer transition-colors"
      >
        <span className="tabular font-medium">
          {fmtDisplayDate(dateVal)}
          {withTime ? ` · ${timeVal} WIB` : ''}
        </span>
        <Calendar size={15} className="text-[#316e4d] shrink-0" />
      </button>

      {open && (
        <div
          className="fixed inset-0 z-50 bg-black/30 backdrop-blur-[1px] flex items-center justify-center p-4"
          onClick={() => setOpen(false)}
        >
          <div
            className="w-full max-w-[320px] max-h-[90vh] overflow-y-auto bg-white border border-[#E3E8E5] rounded-2xl p-4 shadow-xl space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <button
                type="button"
                aria-label="Bulan sebelumnya"
                onClick={() => setViewMonth(new Date(viewMonth.getFullYear(), viewMonth.getMonth() - 1, 1))}
                className="p-1.5 rounded-lg hover:bg-[#F4F8F5] text-[#59665f] cursor-pointer"
              >
                <ChevronLeft size={16} />
              </button>
              <span className="text-[13.5px] font-bold text-[#141c18]">
                {MONTHS_ID[viewMonth.getMonth()]} {viewMonth.getFullYear()}
              </span>
              <button
                type="button"
                aria-label="Bulan berikutnya"
                onClick={() => setViewMonth(new Date(viewMonth.getFullYear(), viewMonth.getMonth() + 1, 1))}
                className="p-1.5 rounded-lg hover:bg-[#F4F8F5] text-[#59665f] cursor-pointer"
              >
                <ChevronRight size={16} />
              </button>
            </div>

            <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-bold text-[#65716c]">
              {['MIN', 'SEN', 'SEL', 'RAB', 'KAM', 'JUM', 'SAB'].map((d) => (
                <div key={d} className="py-1">
                  {d}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7 gap-1 text-center text-[12.5px] tabular">
              {cells.map((c) => {
                if (!c.day) return <div key={c.key} />
                const selected = c.key === dateVal
                const disabled = disablePast && c.key < todayYMD
                return (
                  <button
                    key={c.key}
                    type="button"
                    disabled={disabled}
                    onClick={() => {
                      setDateVal(c.key)
                      onChange?.(withTime ? `${c.key}T${timeVal}` : c.key)
                      if (!withTime) setOpen(false)
                    }}
                    className={`h-9 rounded-lg flex items-center justify-center font-medium transition-colors ${
                      disabled
                        ? 'text-slate-300 cursor-not-allowed'
                        : selected
                        ? 'bg-[#316e4d] text-white font-bold cursor-pointer'
                        : 'hover:bg-[#EAF3EE] text-[#141c18] cursor-pointer'
                    }`}
                  >
                    {c.day}
                  </button>
                )
              })}
            </div>

            {withTime && (
              <div className="pt-2 border-t border-[#EEF2EF] flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#59665f]">
                  <Clock size={14} className="text-[#316e4d]" /> Jam (WIB)
                </span>
                <div className="flex items-center gap-1.5">
                  <select
                    value={hh || '15'}
                    onChange={(e) => {
                      const next = `${e.target.value}:${mm || '00'}`
                      setTimeVal(next)
                      onChange?.(`${dateVal}T${next}`)
                    }}
                    className="h-9 px-2 bg-white border border-[#cbd5cf] rounded-lg text-[13px] tabular"
                  >
                    {hourOptions.map((h) => (
                      <option key={h} value={h}>
                        {h}
                      </option>
                    ))}
                  </select>
                  <span className="font-bold">:</span>
                  <select
                    value={mm || '00'}
                    onChange={(e) => {
                      const next = `${hh || '15'}:${e.target.value}`
                      setTimeVal(next)
                      onChange?.(`${dateVal}T${next}`)
                    }}
                    className="h-9 px-2 bg-white border border-[#cbd5cf] rounded-lg text-[13px] tabular"
                  >
                    {minuteOptions.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="inline-flex items-center gap-1 h-9 px-3.5 rounded-xl bg-gradient-to-br from-[#316e4d] to-[#1f5137] text-white text-xs font-semibold cursor-pointer"
              >
                {withTime ? 'Pilih Waktu' : <><X size={13} /> Tutup</>}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
