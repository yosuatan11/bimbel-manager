import { Search } from 'lucide-react'
import type { ClassGroup, Cycle, Student } from '../api'
import { MoreMenu } from './FormLayer'
import { Badge, Button, fmtNum, Panel, RowAction, SectionAdd, Select } from './ui'

export type StudentFilter = 'ALL' | 'UNPAID' | 'LOW' | 'PAUSED' | 'NONE'

const DAYS = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab']
const rp = (n: number) => 'Rp ' + fmtNum(n)
const isTrial = (c: Cycle) => c.paymentMethod === 'TRIAL'
const isPast = (c: Cycle) => c.status === 'STOPPED' || c.status === 'COMPLETED'
const slotsLeft = (c: Cycle) => c.total - c.usedSlots
const isLow = (c: Cycle) => !isPast(c) && !isTrial(c) && c.status !== 'PAUSED' && slotsLeft(c) <= 2

const initials = (name: string) =>
  name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join('')

/** Hari dan jam les: privat disimpan di paket, kelompok di pilihan jam kelasnya. */
function scheduleLabel(c: Cycle, classes: ClassGroup[]) {
  const slot = c.classId
    ? classes.find((k) => k.id === c.classId)?.schedules?.find((s) => s.id === c.scheduleId)
    : c
  if (!slot?.daysOfWeek?.length) return ''
  return `${[...slot.daysOfWeek].sort((a, b) => a - b).map((d) => DAYS[d % 7]).join(', ')} ${(slot.startTime || '').replace(':', '.')}`.trim()
}

function StatusBadge({ cycle: c, isStaff = true }: { cycle: Cycle; isStaff?: boolean }) {
  if (c.status === 'STOPPED') return <Badge tone="neutral">Berhenti</Badge>
  if (c.status === 'COMPLETED') return <Badge tone="neutral">Selesai</Badge>
  if (c.status === 'PAUSED') return <Badge tone="neutral">Cuti</Badge>
  if (isTrial(c)) return <Badge tone="neutral">Trial</Badge>
  // Guru tidak melihat status pembayaran; cukup status paketnya berjalan.
  if (!isStaff) return <Badge tone="brand">Aktif</Badge>
  return c.paidAt ? <Badge tone="brand">Lunas</Badge> : <Badge tone="warn">Belum lunas</Badge>
}

function Progress({ cycle: c }: { cycle: Cycle }) {
  const pct = c.total > 0 ? Math.min(100, (c.usedSlots / c.total) * 100) : 0
  return (
    <span className="block">
      <span className="flex justify-between gap-2">
        <span>
          {fmtNum(c.usedSlots)} dari {fmtNum(c.total)}
          <span className="hidden sm:inline"> pertemuan</span>
        </span>
        {isLow(c) && (
          <span className="font-semibold text-[#a4540a]">
            {slotsLeft(c) <= 0 ? 'habis' : `sisa ${fmtNum(slotsLeft(c))}`}
          </span>
        )}
      </span>
      <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-[#dfe8e3]">
        <span className={`block h-full rounded-full ${isLow(c) ? 'bg-[#d98324]' : 'bg-[#2f7d57]'}`} style={{ width: `${pct}%` }} />
      </span>
    </span>
  )
}

const FILTERS: Array<[StudentFilter, string]> = [
  ['ALL', 'Semua status'],
  ['UNPAID', 'Belum lunas'],
  ['LOW', 'Paket hampir habis'],
  ['PAUSED', 'Sedang cuti'],
  ['NONE', 'Tanpa paket berjalan'],
]

export function StudentList({
  isStaff = true,
  students,
  cycles,
  classes,
  query,
  onQuery,
  filter,
  onFilter,
  onOpen,
}: {
  isStaff?: boolean
  students: Student[]
  cycles: Cycle[]
  classes: ClassGroup[]
  query: string
  onQuery: (v: string) => void
  filter: StudentFilter
  onFilter: (v: StudentFilter) => void
  onOpen: (id: string) => void
}) {
  const q = query.trim().toLowerCase()
  const rows = students
    .map((student) => ({ student, running: cycles.filter((c) => c.studentId === student.id && !isPast(c)) }))
    .filter(({ student: s, running }) => {
      if (q && !s.name.toLowerCase().includes(q) && !s.guardianName.toLowerCase().includes(q)) return false
      if (filter === 'UNPAID') return running.some((c) => !c.paidAt && !isTrial(c))
      if (filter === 'LOW') return running.some(isLow)
      if (filter === 'PAUSED') return running.some((c) => c.status === 'PAUSED')
      if (filter === 'NONE') return running.length === 0
      return true
    })
  const field = 'h-11 rounded-xl border border-[#d5dfd9] bg-white text-[14.5px]'

  return (
    <Panel
      title="Daftar Siswa"
      action={
        <div className="flex w-full flex-wrap gap-2 sm:w-auto">
          <span className="relative w-full sm:w-auto">
            <Search size={17} aria-hidden className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#5d6b63]" />
            <input
              type="search"
              aria-label="Cari nama siswa atau wali"
              value={query}
              onChange={(e) => onQuery(e.target.value)}
              placeholder="Cari nama siswa / wali..."
              className={`${field} w-full pl-10 pr-3 sm:w-64`}
            />
          </span>
          <Select
            aria-label="Saring status"
            value={filter}
            onChange={(e) => onFilter(e.target.value as StudentFilter)}
            className="h-11 w-full sm:w-48"
          >
            {FILTERS.filter(([value]) => isStaff || value !== 'UNPAID').map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
        </div>
      }
    >
      {rows.length === 0 ? (
        <p className="text-[14.5px] text-[#5d6b63]">
          {students.length === 0
            ? isStaff
              ? 'Belum ada siswa. Mulai dari tombol Tambah Siswa.'
              : 'Belum ada siswa yang Anda ajar.'
            : 'Tidak ada siswa yang cocok.'}
        </p>
      ) : (
        <ul className="-mx-5 -my-5 divide-y divide-[#e6ede9]">
          {rows.map(({ student: s, running }) => (
            <li key={s.id}>
              <button
                type="button"
                onClick={() => onOpen(s.id)}
                className="group grid w-full cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-3 px-5 py-4 text-left text-[14.5px] transition-colors hover:bg-[#f1f7f3] lg:grid-cols-[minmax(0,1.1fr)_minmax(0,2.4fr)_auto]"
              >
                <span className="flex min-w-0 items-center gap-3">
                  <span
                    aria-hidden
                    className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[#dbeae1] text-[13.5px] font-semibold text-[#17513a]"
                  >
                    {initials(s.name)}
                  </span>
                  <span className="min-w-0">
                    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="break-words font-semibold">{s.name}</span>
                      {!s.active && <Badge tone="neutral">Nonaktif</Badge>}
                    </span>
                    <span className="block text-[#5d6b63]">
                      {s.level}
                      {s.school ? ` · ${s.school}` : ''}
                    </span>
                  </span>
                </span>
                <span className="lg:order-last">
                  <RowAction>Detail</RowAction>
                </span>
                <span className="col-span-2 space-y-3 lg:col-span-1">
                  {running.length === 0 && <span className="text-[#5d6b63]">Tidak ada paket berjalan</span>}
                  {running.map((c) => (
                    <span
                      key={c.id}
                      className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 gap-y-2 md:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_104px]"
                    >
                      <span className="min-w-0">
                        <span className="block truncate">{c.name}</span>
                        <span className="block truncate text-[#5d6b63]">{scheduleLabel(c, classes) || 'Jadwal belum diatur'}</span>
                      </span>
                      <span className="order-last col-span-2 md:order-none md:col-span-1">
                        <Progress cycle={c} />
                      </span>
                      <span>
                        <StatusBadge cycle={c} isStaff={isStaff} />
                      </span>
                    </span>
                  ))}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  )
}

export interface CycleHandlers {
  onPay: (c: Cycle) => void
  onRenew: (c: Cycle) => void
  onTransfer: (c: Cycle) => void
  onPause: (c: Cycle) => void
  onResume: (c: Cycle) => void
  onStop: (c: Cycle) => void
}

/** Satu paket beserta aksinya; hanya aksi yang paling perlu sekarang yang menonjol. */
function PackageCard({
  cycle: c,
  classes,
  isOwner,
  isStaff,
  handlers: h,
}: {
  cycle: Cycle
  classes: ClassGroup[]
  isOwner: boolean
  isStaff: boolean
  handlers: CycleHandlers
}) {
  const past = isPast(c)
  const canPay = isOwner && !c.paidAt && !past
  const canRenew = isStaff && !isTrial(c) && !past && c.status !== 'PAUSED'
  // Paket berhenti hanya bisa dilanjutkan bila sisa kuotanya dibekukan.
  const canResume =
    isStaff &&
    (c.status === 'PAUSED' ||
      (c.status === 'STOPPED' && c.quotaAction !== 'FORFEIT' && c.quotaAction !== 'REFUND' && slotsLeft(c) > 0))
  const canTransfer = isStaff && !past && c.service === 'GROUP' && slotsLeft(c) > 0
  const canStop = isStaff && !isTrial(c) && !past
  const renewFirst = !canPay && isLow(c)
  const details = [scheduleLabel(c, classes), c.teacherName, isTrial(c) ? 'Sesi coba gratis' : isStaff ? rp(c.price) : ''].filter(Boolean)

  return (
    <div className="border-t border-[#e6ede9] px-5 py-5 first:border-t-0">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
        <div className="min-w-0">
          <h3 className="text-[16px] font-semibold">{c.name}</h3>
          <p className="text-[14.5px] text-[#5d6b63]">{details.join(' · ')}</p>
          {isOwner && !past && !isTrial(c) && (
            <p className="text-[14px] text-[#5d6b63]">
              {c.feePerSession > 0 ? `Honor guru ${rp(c.feePerSession)} per siswa per sesi` : 'Honor guru belum diatur'}
            </p>
          )}
        </div>
        <StatusBadge cycle={c} isStaff={isStaff} />
      </div>
      <div className="mt-3 text-[14.5px]">
        <Progress cycle={c} />
      </div>
      {(canPay || canRenew || canResume || canTransfer || canStop) && (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          {canPay && <Button onClick={() => h.onPay(c)}>Tandai Lunas</Button>}
          {canResume && <Button onClick={() => h.onResume(c)}>Aktifkan</Button>}
          {canRenew && (
            <Button variant={renewFirst ? 'primary' : 'secondary'} onClick={() => h.onRenew(c)}>
              Perpanjang
            </Button>
          )}
          {canTransfer && (
            <Button variant="secondary" className="max-sm:hidden" onClick={() => h.onTransfer(c)}>
              Pindah Kelas
            </Button>
          )}
          {canRenew && (
            <Button variant="secondary" className="max-sm:hidden" onClick={() => h.onPause(c)}>
              Cuti
            </Button>
          )}
          {canStop && (
            <button
              type="button"
              onClick={() => h.onStop(c)}
              className="min-h-[44px] cursor-pointer rounded-xl px-3 text-[14.5px] font-semibold text-[#a32a20] hover:bg-[#fdecea] max-sm:hidden sm:ml-auto"
            >
              Berhenti
            </button>
          )}
          {(canTransfer || canRenew || canStop) && (
            <div className="sm:hidden">
              <MoreMenu
                compact
                name={`Aksi lain ${c.name}`}
                actions={[
                  ...(canTransfer ? [{ label: 'Pindah Kelas', onSelect: () => h.onTransfer(c) }] : []),
                  ...(canRenew ? [{ label: 'Cuti', onSelect: () => h.onPause(c) }] : []),
                  ...(canStop ? [{ label: 'Berhenti', danger: true, onSelect: () => h.onStop(c) }] : []),
                ]}
              />
            </div>
          )}
        </div>
      )}
    </div>
  )
}

export function StudentDetail({
  student: s,
  cycles,
  classes,
  isOwner,
  isStaff,
  handlers,
  onAdd,
}: {
  student: Student
  cycles: Cycle[]
  classes: ClassGroup[]
  isOwner: boolean
  isStaff: boolean
  handlers: CycleHandlers
  /** Tambah paket (atau jadikan siswa tetap, bila masih trial). */
  onAdd?: () => void
}) {
  const own = cycles.filter((c) => c.studentId === s.id)
  const running = own.filter((c) => !isPast(c))
  const past = own.filter(isPast)
  const card = (c: Cycle) => (
    <PackageCard key={c.id} cycle={c} classes={classes} isOwner={isOwner} isStaff={isStaff} handlers={handlers} />
  )
  const facts: Array<[string, string | undefined]> = [
    ['Wali', [s.guardianName, s.guardianPhone].filter(Boolean).join(', ')],
    ['Kurikulum', s.curriculum === 'INTERNASIONAL' ? 'Internasional' : 'Nasional'],
    ['Alamat', s.address],
    ['Catatan', s.notes],
  ]

  return (
    <div className="space-y-5">
      <dl className="flex flex-wrap gap-x-10 gap-y-3 text-[15px]">
        {facts
          .filter(([, value]) => value)
          .map(([label, value]) => (
            <div key={label} className="min-w-0 max-w-[60ch]">
              <dt className="text-[14px] text-[#4a5a51]">{label}</dt>
              <dd className="break-words font-medium">{value}</dd>
            </div>
          ))}
      </dl>
      <Panel
        title="Paket Berjalan"
        action={
          onAdd &&
          (s.isTrial ? (
            <SectionAdd label="Jadikan Siswa" plus={false} onClick={onAdd} />
          ) : (
            <SectionAdd name="Tambah paket" onClick={onAdd} />
          ))
        }
      >
        <div className="-m-5">
          {running.map(card)}
          {running.length === 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 p-5 text-[14.5px] text-[#5d6b63]">
              Tidak ada paket berjalan.
              {onAdd && !s.isTrial && <SectionAdd label="Tambah Paket" onClick={onAdd} />}
            </div>
          )}
        </div>
      </Panel>
      {past.length > 0 && (
        <Panel title="Riwayat Paket">
          <div className="-m-5">{past.map(card)}</div>
        </Panel>
      )}
    </div>
  )
}
