import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import type { Lesson } from '../api'
import { fmtNum, wibDateKey, wibTodayYMD } from './ui'

const DAY_NAMES = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min']
const DAY = 86400000

/** Tanggal 'YYYY-MM-DD' digeser n hari (tanpa zona waktu: semua tanggal sudah WIB). */
const shift = (ymd: string, n: number) => new Date(Date.parse(ymd + 'T00:00:00Z') + n * DAY).toISOString().slice(0, 10)
/** Senin pada minggu tanggal itu. */
const mondayOf = (ymd: string) => shift(ymd, -((new Date(ymd + 'T00:00:00Z').getUTCDay() + 6) % 7))
const monthTitle = (ymd: string) =>
  new Date(ymd + 'T00:00:00Z').toLocaleDateString('id-ID', { month: 'long', year: 'numeric', timeZone: 'UTC' })

/**
 * Kalender di atas daftar sesi Jadwal. Biasanya hanya satu minggu (hemat tempat, terutama di HP);
 * "Lihat sebulan" membukanya penuh. Titik = ada sesi; memilih tanggal menyaring daftar di bawahnya.
 */
export function ScheduleCalendar({
  lessons,
  selected,
  onSelect,
}: {
  lessons: Lesson[]
  selected: string | null
  onSelect: (ymd: string | null) => void
}) {
  const today = wibTodayYMD()
  const [expanded, setExpanded] = useState(false)
  // Acuan tampilan: Senin minggu yang tampil, atau tanggal 1 bulan yang tampil.
  const [anchor, setAnchor] = useState(() => mondayOf(selected ?? today))

  const counts = useMemo(() => {
    const m = new Map<string, number>()
    for (const l of lessons) {
      if (l.status === 'CANCELLED') continue
      const k = wibDateKey(l.startsAt)
      m.set(k, (m.get(k) ?? 0) + 1)
    }
    return m
  }, [lessons])

  const monthStart = anchor.slice(0, 8) + '01'
  const monthOf = (ymd: string) => ymd.slice(0, 8) + '01'
  const nextMonth = (ymd: string, dir: number) => {
    const [y, m] = ymd.split('-').map(Number)
    return new Date(Date.UTC(y, m - 1 + dir, 1)).toISOString().slice(0, 10)
  }
  const cells: Array<string | null> = []
  if (expanded) {
    // Senin–Minggu penuh; tanggal di luar bulan dibiarkan kosong.
    const last = shift(nextMonth(monthStart, 1), -1)
    for (let d = mondayOf(monthStart); cells.length % 7 !== 0 || d <= last; d = shift(d, 1)) {
      cells.push(d.slice(0, 7) === monthStart.slice(0, 7) ? d : null)
    }
  } else {
    for (let i = 0; i < 7; i++) cells.push(shift(anchor, i))
  }

  const move = (dir: 1 | -1) => setAnchor(expanded ? nextMonth(monthStart, dir) : shift(anchor, dir * 7))
  const toggle = () => {
    if (expanded) {
      const inMonth = today.slice(0, 7) === monthStart.slice(0, 7)
      setAnchor(mondayOf(selected ?? (inMonth ? today : monthStart)))
    } else {
      const inWeek = today >= anchor && today < shift(anchor, 7)
      setAnchor(monthOf(selected ?? (inWeek ? today : shift(anchor, 3))))
    }
    setExpanded(!expanded)
  }
  // Minggu yang melintasi dua bulan dinamai menurut hari Kamisnya.
  const title = monthTitle(expanded ? monthStart : shift(anchor, 3))

  return (
    <div className="-mx-1 pb-3">
      <div className="flex items-center justify-between gap-2 pb-1.5">
        <div className="flex items-center gap-1">
          <span className="pl-1 text-[15px] font-semibold capitalize">{title}</span>
          <button
            type="button"
            aria-label={expanded ? 'Bulan sebelumnya' : 'Minggu sebelumnya'}
            onClick={() => move(-1)}
            className="ml-1 grid h-9 w-9 cursor-pointer place-items-center rounded-lg text-[#46544c] hover:bg-[#f1f5f2]"
          >
            <ChevronLeft size={18} aria-hidden />
          </button>
          <button
            type="button"
            aria-label={expanded ? 'Bulan berikutnya' : 'Minggu berikutnya'}
            onClick={() => move(1)}
            className="grid h-9 w-9 cursor-pointer place-items-center rounded-lg text-[#46544c] hover:bg-[#f1f5f2]"
          >
            <ChevronRight size={18} aria-hidden />
          </button>
        </div>
        <button
          type="button"
          onClick={toggle}
          aria-expanded={expanded}
          className="min-h-[40px] cursor-pointer whitespace-nowrap rounded-xl px-2.5 text-[14px] font-semibold text-[#1f5d40] hover:bg-[#eaf3ee]"
        >
          {expanded ? 'Lihat seminggu' : 'Lihat sebulan'}
        </button>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center text-[12.5px] text-[#6b7a71] sm:gap-1.5">
        {DAY_NAMES.map((d) => (
          <div key={d} className="pb-1 sm:pl-2.5 sm:text-left">
            {d}
          </div>
        ))}
      </div>
      {/* HP: angka + titik, ringkas. Layar lebar: kotak bergaris berisi angka dan jumlah sesi. */}
      <div className="tabular grid grid-cols-7 gap-1 text-center sm:gap-1.5">
        {cells.map((d, i) => {
          if (!d) return <div key={'e' + i} />
          const n = counts.get(d) ?? 0
          const isSel = d === selected
          const isToday = d === today
          const weekend = i % 7 >= 5
          return (
            <button
              key={d}
              type="button"
              aria-pressed={isSel}
              aria-label={`${Number(d.slice(8))}${n ? `, ${fmtNum(n)} sesi` : ', tidak ada sesi'}`}
              onClick={() => onSelect(isSel ? null : d)}
              className={`flex h-12 cursor-pointer flex-col items-center justify-center gap-1 rounded-xl text-[15px] transition-colors sm:items-start sm:justify-between sm:gap-0 sm:border sm:px-2.5 sm:py-1.5 sm:text-left ${
                expanded ? 'sm:h-[52px]' : 'sm:h-[60px]'
              } ${
                isSel
                  ? 'bg-[#1f5d40] font-bold text-white sm:border-[#1f5d40]'
                  : `hover:bg-[#f1f5f2] sm:border-[#e3e9e5] sm:hover:border-[#1f5d40]/50 ${weekend ? 'sm:bg-[#f5f8f6]' : 'sm:bg-white'} ${
                      isToday ? 'font-bold text-[#17513a] max-sm:bg-[#e4f0e9]' : n ? '' : 'sm:text-[#8a988f]'
                    }`
              }`}
            >
              <span
                className={
                  isToday && !isSel
                    ? 'sm:-ml-1 sm:grid sm:h-6 sm:min-w-6 sm:place-items-center sm:rounded-full sm:bg-[#dcefe4] sm:px-1'
                    : ''
                }
              >
                {Number(d.slice(8))}
              </span>
              <span className={`h-1.5 w-1.5 rounded-full sm:hidden ${!n ? '' : isSel ? 'bg-white' : 'bg-[#2f7d57]'}`} />
              {n > 0 && (
                <span className={`hidden text-[12.5px] font-semibold sm:block ${isSel ? 'text-white/90' : 'text-[#1f5d40]'}`}>
                  {fmtNum(n)} sesi
                </span>
              )}
            </button>
          )
        })}
      </div>
    </div>
  )
}
