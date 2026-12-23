import { useMemo, useState, type ReactNode } from 'react'
import {
  ArrowRight,
  CalendarClock,
  Check,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Clock,
  FileText,
  Plus,
  Receipt,
  RefreshCw,
  Wallet,
  type LucideIcon,
} from 'lucide-react'
import type {
  AuditEvent,
  ClassGroup,
  Cycle,
  DashboardSummary,
  ExamScore,
  Fee,
  Invoice,
  Lesson,
  OpenMakeup,
  Report,
  Settings,
  Student,
  User,
} from '../api'
import { Button, fmtNum, WIB_TZ, wibDateKey, wibTodayYMD } from './ui'

interface DashboardHomeProps {
  firstName: string
  isOwner: boolean
  isStaff: boolean
  summary: DashboardSummary
  lessons: Lesson[]
  invoices: Invoice[]
  reports: Report[]
  students: Student[]
  cycles: Cycle[]
  makeups: OpenMakeup[]
  auditEvents: AuditEvent[]
  settings?: Settings | null
  teachers?: User[]
  classes?: ClassGroup[]
  fees?: Fee[]
  examScores?: ExamScore[]
  onNavigate: (tab: 'lessons' | 'invoices' | 'reports' | 'students' | 'fees' | 'packages', create?: boolean) => void
  onNavigateSettings?: (sub: 'settings' | 'teachers') => void
  onOpenLesson: (id: string) => void
  onRegisterStudent?: () => void
  onRenew: (cycle: Cycle) => void
  onRemind: (invoice: Invoice) => void
}

const rp = (n: number) => 'Rp ' + fmtNum(n)
const fmtTime = (iso: string) =>
  new Date(iso).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', timeZone: WIB_TZ })
const fmtDateShort = (iso: string) =>
  new Date(iso).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', timeZone: WIB_TZ })
const fmtDayDate = (iso: string) =>
  new Date(iso).toLocaleDateString('id-ID', { weekday: 'short', day: 'numeric', month: 'short', timeZone: WIB_TZ })
const lessonStatusLabel = (st: Lesson['status']) =>
  st === 'COMPLETED' ? 'Selesai' : st === 'CANCELLED' ? 'Dibatalkan' : 'Terjadwal'

const greeting = () => {
  const hour = Number(
    new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: WIB_TZ }).format(new Date()),
  )
  return hour >= 4 && hour < 11 ? 'pagi' : hour >= 11 && hour < 15 ? 'siang' : hour >= 15 && hour < 18 ? 'sore' : 'malam'
}

/** Selisih hari kalender (WIB) dari hari ini; negatif berarti sudah lewat. */
const daysFromToday = (iso: string) =>
  Math.round((Date.parse(wibDateKey(iso)) - Date.parse(wibTodayYMD())) / 86400000)

/** Tagihan belum lunas yang sudah lewat atau jatuh tempo dalam 7 hari, paling mendesak dulu. */
export const invoicesToChase = (invoices: Invoice[]) =>
  invoices
    .filter((i) => i.status === 'UNPAID' && daysFromToday(i.dueDate) <= 7)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate))

/** Sesi yang sudah mulai tapi belum diabsen, atau punya absen tertahan yang kini bisa dilengkapi. */
const needsAttendance = (l: Lesson) =>
  (l.status === 'SCHEDULED' && new Date(l.startsAt).getTime() <= Date.now()) || (l.status !== 'CANCELLED' && !!l.heldCount)

export const attendanceDueLessons = (lessons: Lesson[]) =>
  lessons.filter(needsAttendance).sort((a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime())

const dueLabel = (dueDate: string) => {
  const d = daysFromToday(dueDate)
  if (d < 0) return `lewat ${fmtNum(-d)} hari`
  if (d === 0) return 'jatuh tempo hari ini'
  if (d === 1) return 'jatuh tempo besok'
  return `jatuh tempo ${fmtDateShort(dueDate)}`
}

const cyclesToRenew = (cycles: Cycle[]) =>
  cycles
    .filter(
      (c) =>
        (c.status || 'ACTIVE') === 'ACTIVE' &&
        c.paidAt &&
        c.paymentMethod !== 'TRIAL' &&
        c.total > 1 &&
        c.total - c.usedSlots <= 2 &&
        // Sudah diperpanjang: ada paket aktif lain di kelas/les yang sama.
        !cycles.some(
          (o) =>
            o.id !== c.id &&
            o.studentId === c.studentId &&
            (o.status || 'ACTIVE') === 'ACTIVE' &&
            (c.classId ? o.classId === c.classId : !o.classId && o.name === c.name) &&
            o.total - o.usedSlots > c.total - c.usedSlots,
        ),
    )
    .sort((a, b) => a.total - a.usedSlots - (b.total - b.usedSlots))

const LIST_LIMIT = 3
const CARD_LIMIT = 7

export function DashboardHome({
  firstName,
  isOwner,
  isStaff,
  summary,
  lessons,
  invoices,
  reports,
  students,
  cycles,
  makeups,
  auditEvents,
  settings,
  teachers = [],
  classes = [],
  fees = [],
  examScores = [],
  onNavigate,
  onNavigateSettings,
  onOpenLesson,
  onRegisterStudent,
  onRenew,
  onRemind,
}: DashboardHomeProps) {
  const todayKey = wibTodayYMD()
  const nowMs = Date.now()
  const [calMonth, setCalMonth] = useState(() => {
    const [y, m] = todayKey.split('-').map(Number)
    return new Date(y, m - 1, 1)
  })
  const [selectedDay, setSelectedDay] = useState<string | null>(null)

  const setupSteps = useMemo(() => {
    if (!isOwner) return []
    return [
      {
        label: 'Atur honor nominal & No. WhatsApp Admin',
        done: Boolean(settings && (settings.groupFee > 0 || settings.privateFee > 0) && settings.adminWhatsapp),
        action: () => onNavigateSettings?.('settings'),
      },
      {
        label: 'Tambahkan minimal 1 guru aktif',
        done: teachers.some((t) => t.role === 'TEACHER' && t.active),
        action: () => onNavigateSettings?.('teachers'),
      },
      {
        label: 'Buat minimal 1 kelas kelompok aktif',
        done: classes.some((c) => c.active && !c.archived),
        action: () => onNavigate('packages'),
      },
      {
        label: 'Daftarkan minimal 1 siswa aktif',
        done: students.some((s) => s.active),
        action: () => onNavigate('students'),
      },
    ]
  }, [isOwner, settings, teachers, classes, students, onNavigate, onNavigateSettings])

  const droppingScores = useMemo(() => {
    if (!isOwner || examScores.length === 0) return []
    const byKey = new Map<string, ExamScore[]>()
    for (const sc of examScores) {
      const k = `${sc.studentId}::${sc.subject.toLowerCase()}`
      const arr = byKey.get(k) || []
      arr.push(sc)
      byKey.set(k, arr)
    }
    const alerts: Array<{ studentName: string; subject: string; scores: number[] }> = []
    byKey.forEach((arr) => {
      if (arr.length >= 3 && arr[0].score < arr[1].score && arr[1].score < arr[2].score) {
        alerts.push({
          studentName: arr[0].studentName || 'Siswa',
          subject: arr[0].subject,
          scores: [arr[2].score, arr[1].score, arr[0].score],
        })
      }
    })
    return alerts
  }, [isOwner, examScores])
  const sortedLessons = useMemo(
    () =>
      lessons
        .filter((l) => l.status !== 'CANCELLED')
        .sort((a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime()),
    [lessons],
  )
  const lessonDaysSet = useMemo(() => {
    const set = new Set<string>()
    for (const l of lessons) {
      if (l.status === 'CANCELLED') continue
      set.add(wibDateKey(l.startsAt))
    }
    return set
  }, [lessons])

  const calendarCells = useMemo(() => {
    const y = calMonth.getFullYear()
    const m = calMonth.getMonth()
    const firstDow = new Date(y, m, 1).getDay()
    const daysInMonth = new Date(y, m + 1, 0).getDate()
    const cells: Array<{ day: number | null; key: string }> = []
    for (let i = 0; i < firstDow; i++) cells.push({ day: null, key: `e-${i}` })
    for (let d = 1; d <= daysInMonth; d++) {
      const key = `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`
      cells.push({ day: d, key })
    }
    return cells
  }, [calMonth])

  const started = (l: Lesson) => new Date(l.startsAt).getTime() <= nowMs
  const attendanceDue = attendanceDueLessons(lessons)
  const todayRest = sortedLessons.filter((l) => wibDateKey(l.startsAt) === todayKey && !needsAttendance(l))
  const sessionCards = [
    ...attendanceDue,
    ...todayRest.filter((l) => l.status === 'SCHEDULED'),
    ...todayRest.filter((l) => l.status === 'COMPLETED'),
  ]
  const hasOlderDue = attendanceDue.some((l) => wibDateKey(l.startsAt) !== todayKey)
  const nextLesson = sortedLessons.find((l) => l.status === 'SCHEDULED' && !started(l))

  const pendingReports = reports.filter((r) => r.status === 'SUBMITTED')
  const draftReports = reports.filter((r) => r.status === 'DRAFT' || r.status === 'REVISION')
  const approvedReports = reports.filter((r) => r.status === 'APPROVED')
  const chase = isOwner ? invoicesToChase(invoices) : []
  const renewals = cyclesToRenew(cycles)

  const openLesson = onOpenLesson

  const attendanceTile: Tile = {
    count: attendanceDue.length,
    label: 'sesi belum diabsen',
    icon: ClipboardCheck,
    urgent: true,
    onClick: () => (attendanceDue[0] ? openLesson(attendanceDue[0].id) : onNavigate('lessons')),
  }
  const reviewTile: Tile = {
    count: pendingReports.length,
    label: 'laporan menunggu review',
    icon: FileText,
    onClick: () => onNavigate('reports'),
  }
  const makeupTile: Tile = {
    count: makeups.length,
    label: 'siswa perlu sesi pengganti',
    icon: CalendarClock,
    onClick: () => onNavigate('lessons'),
  }
  const tiles: Tile[] = isOwner
    ? [
        attendanceTile,
        reviewTile,
        {
          count: chase.length,
          label: 'tagihan perlu ditagih',
          icon: Receipt,
          urgent: true,
          onClick: () => onNavigate('invoices'),
        },
        makeupTile,
      ]
    : isStaff
      ? [
          attendanceTile,
          reviewTile,
          {
            count: renewals.length,
            label: 'paket perlu diperpanjang',
            icon: RefreshCw,
            urgent: true,
            onClick: () => onNavigate('students'),
          },
          makeupTile,
        ]
      : [
          attendanceTile,
          {
            count: draftReports.length,
            label: 'laporan perlu dikerjakan',
            icon: FileText,
            urgent: true,
            onClick: () => onNavigate('reports'),
          },
          {
            count: pendingReports.length,
            label: 'laporan menunggu pemilik',
            icon: Clock,
            onClick: () => onNavigate('reports'),
          },
          {
            count: rp(summary.unpaidFees),
            label: 'honor belum dibayar',
            icon: Wallet,
            onClick: () => onNavigate('fees'),
          },
        ]

  const daySchedule = selectedDay
    ? sortedLessons.filter((l) => wibDateKey(l.startsAt) === selectedDay)
    : sortedLessons
        .filter((l) => l.status === 'SCHEDULED' && !started(l) && wibDateKey(l.startsAt) !== todayKey)
        .slice(0, 3)

  const setupDone = setupSteps.filter((st) => st.done).length

  return (
    <div className="space-y-7 text-[14.5px] text-[#17231d]">
      <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
        <div>
          <h1 className="text-[25px] font-bold leading-tight tracking-[-0.02em] sm:text-[28px]">
            Selamat {greeting()}, {firstName}
          </h1>
          <p className="mt-1 text-[#4a5a51]">
            {new Date().toLocaleDateString('id-ID', {
              weekday: 'long',
              day: 'numeric',
              month: 'long',
              year: 'numeric',
              timeZone: WIB_TZ,
            })}
            {' · '}
            {fmtNum(summary.activeStudents)} siswa aktif · {fmtNum(summary.scheduledLessons)} sesi terjadwal
          </p>
        </div>
        {isStaff && onRegisterStudent && (
          <Button className="self-start xl:self-auto" onClick={onRegisterStudent}>
            <Plus size={17} /> Daftar Siswa
          </Button>
        )}
      </div>

      {isOwner && setupDone < setupSteps.length && (
        <Card title="Siapkan bimbel" aside={`${setupDone} dari ${setupSteps.length} selesai`}>
          {setupSteps.map((st) => (
            <button
              key={st.label}
              type="button"
              onClick={st.action}
              className="flex min-h-[56px] w-full cursor-pointer items-center gap-3.5 border-t border-[#e9eeea] px-5 py-3 text-left hover:bg-[#f7faf8]"
            >
              <span
                className={`grid h-6 w-6 shrink-0 place-items-center rounded-full ${
                  st.done ? 'bg-[#1f5d40] text-white' : 'border-2 border-[#9aaba1]'
                }`}
              >
                {st.done && <Check size={14} strokeWidth={3} aria-label="Selesai" />}
              </span>
              <span className={st.done ? 'text-[#5d6b63]' : 'font-semibold'}>{st.label}</span>
              {!st.done && <ArrowRight size={17} className="ml-auto shrink-0 text-[#1f5d40]" aria-hidden />}
            </button>
          ))}
        </Card>
      )}

      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        {tiles.map((t) => {
          const active = t.count !== 0
          const Icon = t.icon
          return (
            <button
              key={t.label}
              type="button"
              onClick={t.onClick}
              className="flex cursor-pointer flex-col items-start gap-3 p-4 text-left sm:flex-row sm:items-center sm:gap-4 sm:p-5 rounded-[20px] border border-white bg-white/80 shadow-[0_0_0_1px_rgba(23,64,44,0.05),0_8px_24px_rgba(23,64,44,0.06)] transition-[background-color,box-shadow] hover:bg-white hover:shadow-[0_0_0_1px_rgba(31,93,64,0.22),0_10px_28px_rgba(23,64,44,0.1)]"
            >
              <span
                className={`grid h-12 w-12 shrink-0 place-items-center rounded-2xl ${
                  !active
                    ? 'bg-[#eaf0ec] text-[#5d6b63]'
                    : t.urgent
                      ? 'bg-[#fbe3c4] text-[#8a470a]'
                      : 'bg-[#dbeae1] text-[#17513a]'
                }`}
              >
                <Icon size={22} aria-hidden />
              </span>
              <span className="min-w-0">
                <span
                  className={`block font-bold leading-tight tracking-[-0.03em] ${
                    typeof t.count === 'string' ? 'text-[20px] sm:text-[24px]' : 'text-[28px]'
                  } ${active ? '' : 'text-[#5d6b63]'}`}
                >
                  {typeof t.count === 'number' ? fmtNum(t.count) : t.count}
                </span>
                <span className="block leading-snug text-[#46544c]">{t.label}</span>
              </span>
            </button>
          )
        })}
      </div>

      <section>
        <div className="mb-3.5 flex items-center justify-between gap-3">
          <h2 className="text-[18px] font-bold tracking-tight">
            {hasOlderDue ? 'Belum diabsen dan sesi hari ini' : 'Sesi hari ini'}
          </h2>
          <TextLink onClick={() => onNavigate('lessons')}>Buka jadwal</TextLink>
        </div>
        {sessionCards.length === 0 ? (
          <div className="rounded-[20px] border border-white bg-white/80 shadow-[0_0_0_1px_rgba(23,64,44,0.05),0_8px_24px_rgba(23,64,44,0.06)] px-5 py-6 text-[#5d6b63]">
            Tidak ada sesi hari ini.
            {nextLesson && (
              <>
                {' '}
                Berikutnya <b className="font-semibold text-[#17231d]">{nextLesson.title}</b>,{' '}
                {fmtDayDate(nextLesson.startsAt)} pukul {fmtTime(nextLesson.startsAt)}.
              </>
            )}
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {sessionCards.slice(0, CARD_LIMIT).map((l, i) => (
              <SessionCard
                key={l.id}
                lesson={l}
                nowMs={nowMs}
                isToday={wibDateKey(l.startsAt) === todayKey}
                highlight={i === 0 && needsAttendance(l)}
                due={needsAttendance(l)}
                showTeacher={isStaff}
                onOpen={() => openLesson(l.id)}
              />
            ))}
          </div>
        )}
        {sessionCards.length > CARD_LIMIT && (
          <p className="mt-3 text-[#5d6b63]">{fmtNum(sessionCards.length - CARD_LIMIT)} sesi lain ada di Jadwal.</p>
        )}
      </section>

      <div className="grid items-start gap-5 xl:grid-cols-2">
        <div className="min-w-0 space-y-5">
        <Card title="Paket perlu diperpanjang" more={renewals.length - LIST_LIMIT} onMore={() => onNavigate('students')}>
          {renewals.length === 0 && <Empty>Belum ada paket yang hampir habis.</Empty>}
          {renewals.slice(0, LIST_LIMIT).map((c) => {
            const left = c.total - c.usedSlots
            return (
              <Row
                key={c.id}
                name={c.studentName || 'Siswa'}
                detail={
                  <>
                    {c.name},{' '}
                    <Warn on={left <= 1}>{left <= 0 ? 'paket habis' : `sisa ${fmtNum(left)} pertemuan`}</Warn>
                  </>
                }
                action={
                  isStaff && (
                    <TextLink onClick={() => onRenew(c)}>Perpanjang</TextLink>
                  )
                }
              />
            )
          })}
        </Card>
        {isOwner && droppingScores.length > 0 && (
          <Card title="Nilai turun berturut-turut">
            {droppingScores.map((d) => (
              <Row
                key={`${d.studentName}-${d.subject}`}
                name={d.studentName}
                detail={d.subject}
                action={<span className="tabular font-semibold text-[#a32a20]">{d.scores.join(' → ')}</span>}
              />
            ))}
          </Card>
        )}
        {isOwner && (
          <>
            <MoneyCard invoices={invoices} cycles={cycles} fees={fees} />
            <Card title="Aktivitas terbaru">
              {auditEvents.length === 0 && <Empty>Belum ada aktivitas tercatat.</Empty>}
              {auditEvents.slice(0, 5).map((a) => (
                <div key={a.id} className="flex items-start justify-between gap-4 border-t border-[#e9eeea] px-5 py-2.5 text-[14px]">
                  <span className="min-w-0 break-words">
                    <b className="font-semibold">{a.actorName}</b> <span className="text-[#46544c]">{a.detail}</span>
                  </span>
                  <span className="tabular shrink-0 text-[13.5px] text-[#5d6b63]">{fmtDateShort(a.createdAt)}</span>
                </div>
              ))}
            </Card>
          </>
        )}
        </div>
        <div className="min-w-0 space-y-5">
        {isOwner ? (
          <Card title="Tagihan jatuh tempo" more={chase.length - LIST_LIMIT} onMore={() => onNavigate('invoices')}>
            {chase.length === 0 && <Empty>Tidak ada tagihan yang jatuh tempo minggu ini.</Empty>}
            {chase.slice(0, LIST_LIMIT).map((i) => (
              <Row
                key={i.id}
                name={i.studentName || 'Siswa'}
                detail={
                  <>
                    {rp(i.amount)}, <Warn on={daysFromToday(i.dueDate) < 0}>{dueLabel(i.dueDate)}</Warn>
                  </>
                }
                action={
                  i.guardianPhone ? (
                    <TextLink onClick={() => onRemind(i)}>Ingatkan Wali</TextLink>
                  ) : (
                    <span className="text-[13.5px] text-[#5d6b63]">No. HP wali kosong</span>
                  )
                }
              />
            ))}
          </Card>
        ) : isStaff ? (
          <Card title="Perlu sesi pengganti" more={makeups.length - LIST_LIMIT} onMore={() => onNavigate('lessons')}>
            {makeups.length === 0 && <Empty>Tidak ada sesi pengganti yang harus dijadwalkan.</Empty>}
            {makeups.slice(0, LIST_LIMIT).map((m) => (
              <Row
                key={m.id}
                name={m.studentName}
                detail={m.cycleName}
                action={
                  <TextLink onClick={() => onNavigate('lessons')}>Jadwalkan</TextLink>
                }
              />
            ))}
          </Card>
        ) : (
          <Card
            title="Laporan perlu dikerjakan"
            aside={reports.length > 0 ? `${fmtNum(approvedReports.length)} dari ${fmtNum(reports.length)} disetujui` : ''}
            more={draftReports.length - LIST_LIMIT}
            onMore={() => onNavigate('reports')}
          >
            {draftReports.length === 0 && <Empty>Semua laporan sudah diajukan.</Empty>}
            {draftReports.slice(0, LIST_LIMIT).map((r) => (
              <Row
                key={r.id}
                name={r.studentName || 'Siswa'}
                detail={
                  <>
                    {r.lessonTitle}, <Warn on={r.status === 'REVISION'}>{r.status === 'REVISION' ? 'perlu revisi' : 'draf'}</Warn>
                  </>
                }
                action={
                  <TextLink onClick={() => onNavigate('reports')}>Kerjakan</TextLink>
                }
              />
            ))}
          </Card>
        )}
        <Card
          title={calMonth.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' })}
          aside={
            <span className="-mr-2 flex">
              <MonthButton label="Bulan sebelumnya" onClick={() => setCalMonth(new Date(calMonth.getFullYear(), calMonth.getMonth() - 1, 1))}>
                <ChevronLeft size={19} />
              </MonthButton>
              <MonthButton label="Bulan berikutnya" onClick={() => setCalMonth(new Date(calMonth.getFullYear(), calMonth.getMonth() + 1, 1))}>
                <ChevronRight size={19} />
              </MonthButton>
            </span>
          }
        >
          <div className="px-4 pb-4">
            <div className="grid grid-cols-7 pb-1 text-center text-[13px] text-[#5d6b63]">
              {['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'].map((d) => (
                <div key={d}>{d}</div>
              ))}
            </div>
            <div className="tabular grid grid-cols-7 gap-0.5 text-center">
              {calendarCells.map((c) => {
                if (!c.day) return <div key={c.key} />
                const isSelected = c.key === selectedDay
                const hasLesson = lessonDaysSet.has(c.key)
                return (
                  <button
                    key={c.key}
                    type="button"
                    aria-pressed={isSelected}
                    aria-label={`${c.day}${hasLesson ? ', ada sesi' : ''}`}
                    onClick={() => setSelectedDay(isSelected ? null : c.key)}
                    className={`flex h-10 cursor-pointer flex-col items-center justify-center rounded-lg transition-colors ${
                      isSelected
                        ? 'bg-[#1f5d40] font-bold text-white'
                        : c.key === todayKey
                          ? 'bg-[#e4f0e9] font-bold text-[#17513a]'
                          : 'hover:bg-[#f1f5f2]'
                    }`}
                  >
                    {c.day}
                    <span
                      className={`h-1 w-1 rounded-full ${!hasLesson ? '' : isSelected ? 'bg-white' : 'bg-[#2f7d57]'}`}
                    />
                  </button>
                )
              })}
            </div>
          </div>
          <div className="flex items-center justify-between border-t border-[#e9eeea] px-5 py-3 font-semibold">
            {selectedDay ? fmtDayDate(selectedDay) : 'Sesi berikutnya'}
            {selectedDay && (
              <button
                type="button"
                onClick={() => setSelectedDay(null)}
                className="cursor-pointer rounded text-[14px] text-[#1f5d40] hover:underline"
              >
                Tampilkan berikutnya
              </button>
            )}
          </div>
          {daySchedule.length === 0 && (
            <Empty>{selectedDay ? 'Tidak ada sesi pada tanggal ini.' : 'Belum ada sesi setelah hari ini.'}</Empty>
          )}
          {daySchedule.map((l) => (
            <button
              key={l.id}
              type="button"
              onClick={() => openLesson(l.id)}
              className="flex w-full cursor-pointer items-center gap-3 border-t border-[#e9eeea] px-5 py-3 text-left hover:bg-[#f7faf8]"
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">{l.title}</span>
                <span className="tabular block truncate text-[13.5px] text-[#5d6b63]">
                  {fmtDayDate(l.startsAt)}, {fmtTime(l.startsAt)} · {l.location}
                </span>
              </span>
              {l.status !== 'SCHEDULED' && <span className="text-[13.5px] text-[#5d6b63]">{lessonStatusLabel(l.status)}</span>}
            </button>
          ))}
        </Card>
        </div>
      </div>
    </div>
  )
}

interface Tile {
  count: number | string
  label: string
  icon: LucideIcon
  urgent?: boolean
  onClick: () => void
}

function SessionCard({
  lesson: l,
  nowMs,
  isToday,
  highlight,
  due,
  showTeacher,
  onOpen,
}: {
  lesson: Lesson
  nowMs: number
  isToday: boolean
  highlight: boolean
  due: boolean
  showTeacher: boolean
  onOpen: () => void
}) {
  const startMs = new Date(l.startsAt).getTime()
  const minutes = Math.ceil((startMs - nowMs) / 60000)
  const state = l.heldCount
    ? `${fmtNum(l.heldCount)} absen ditahan, sudah lunas`
    : l.status === 'COMPLETED'
      ? 'Selesai'
      : due
        ? nowMs < new Date(l.endsAt).getTime()
          ? 'Sedang berlangsung'
          : 'Belum diabsen'
        : minutes < 60
          ? `${fmtNum(minutes)} menit lagi`
          : minutes <= 360
            ? `${fmtNum(Math.round(minutes / 60))} jam lagi`
            : ''
  const body = (
    <>
      <span className="flex w-full items-baseline justify-between gap-3">
        <span className="text-[22px] font-bold tracking-tight">{fmtTime(l.startsAt)}</span>
        <span
          className={`text-right text-[14px] ${
            highlight ? 'text-[#dcefe4]' : due ? 'font-semibold text-[#a4540a]' : 'text-[#5d6b63]'
          }`}
        >
          {state}
        </span>
      </span>
      <span className="mt-1.5 line-clamp-2 text-[16px] font-semibold">{l.title}</span>
      <span className={highlight ? 'text-[#dcefe4]' : 'text-[#5d6b63]'}>
        {[
          isToday ? '' : fmtDayDate(l.startsAt),
          showTeacher ? l.teacherName : '',
          l.location,
          l.participantCount ? `${fmtNum(l.participantCount)}\u00a0siswa` : '',
        ]
          .filter(Boolean)
          .join(' · ')}
      </span>
    </>
  )
  if (!highlight) {
    return (
      <button
        type="button"
        onClick={onOpen}
        className="flex cursor-pointer flex-col items-start p-5 text-left rounded-[20px] border border-white bg-white/80 shadow-[0_0_0_1px_rgba(23,64,44,0.05),0_8px_24px_rgba(23,64,44,0.06)] transition-[background-color,box-shadow] hover:bg-white hover:shadow-[0_0_0_1px_rgba(31,93,64,0.22),0_10px_28px_rgba(23,64,44,0.1)]"
      >
        {body}
      </button>
    )
  }
  return (
    <div className="flex flex-col items-start rounded-[20px] border border-[#2b7a54] bg-linear-to-br from-[#2b7a54] to-[#19503a] p-5 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.2),0_12px_28px_rgba(31,93,64,0.25)] md:col-span-2 md:flex-row md:items-center md:gap-6 xl:col-span-3">
      <div className="flex w-full min-w-0 flex-1 flex-col items-start">{body}</div>
      <button
        type="button"
        onClick={onOpen}
        className="mt-4 inline-flex h-11 shrink-0 cursor-pointer items-center gap-2 rounded-xl bg-[#ffd9a0] px-5 text-[14.5px] font-semibold text-[#4d2a03] transition-colors hover:bg-[#ffe4ba] md:mt-0"
      >
        <ClipboardCheck size={18} aria-hidden />
        {l.heldCount ? 'Lengkapi Absen' : 'Isi Absen & Laporan'}
      </button>
    </div>
  )
}

function TextLink({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="-mr-2 shrink-0 cursor-pointer rounded-lg px-2 py-2 text-[14px] font-semibold text-[#1f5d40] hover:underline"
    >
      {children}
    </button>
  )
}

function MoneyCard({
  invoices,
  cycles,
  fees,
}: {
  invoices: Invoice[]
  cycles: Cycle[]
  fees: Fee[]
}) {
  const sum = (xs: Array<{ amount: number }>) => xs.reduce((a, x) => a + x.amount, 0)
  const paid = invoices.filter((i) => i.status === 'PAID')
  const unpaid = invoices.filter((i) => i.status === 'UNPAID')
  const refunded = cycles.filter((c) => c.refundPaidAt).reduce((a, c) => a + c.refundAmount, 0)
  const total = paid.length + unpaid.length
  const rows: Array<[string, string]> = [
    ['Tagihan belum lunas', rp(sum(unpaid))],
    ['Honor siap dibayar', rp(sum(fees.filter((f) => !f.payoutId)))],
    ['Honor sudah dibayar', rp(sum(fees.filter((f) => f.payoutId)))],
  ]
  return (
    <Card title="Keuangan">
      <div className="px-5 pb-4">
        <div className="tabular text-[26px] font-bold tracking-[-0.03em]">{rp(sum(paid) - refunded)}</div>
        <div className="text-[#5d6b63]">
          pemasukan lunas{refunded > 0 && `, setelah refund ${rp(refunded)}`}
        </div>
        {total > 0 && (
          <>
            <div className="mt-3 h-2 overflow-hidden rounded bg-[#fbe3c4]">
              <div className="h-full bg-[#2f7d57]" style={{ width: `${(paid.length / total) * 100}%` }} />
            </div>
            <div className="mt-1.5 text-[13.5px] text-[#5d6b63]">
              {fmtNum(paid.length)} dari {fmtNum(total)} tagihan lunas
            </div>
          </>
        )}
      </div>
      {rows.map(([label, value]) => (
        <div key={label} className="flex justify-between gap-4 border-t border-[#e9eeea] px-5 py-3">
          <span className="text-[#46544c]">{label}</span>
          <span className="tabular font-semibold">{value}</span>
        </div>
      ))}
    </Card>
  )
}

function Card({
  title,
  aside,
  more = 0,
  onMore,
  children,
}: {
  title: string
  aside?: ReactNode
  more?: number
  onMore?: () => void
  children: ReactNode
}) {
  return (
    <section className="overflow-hidden rounded-[20px] border border-white bg-white/80 shadow-[0_0_0_1px_rgba(23,64,44,0.05),0_8px_24px_rgba(23,64,44,0.06)]">
      <div className="flex min-h-[56px] items-center justify-between gap-3 px-5 py-2.5">
        <h2 className="text-[17px] font-bold tracking-tight">{title}</h2>
        {aside && <div className="text-[14px] text-[#5d6b63]">{aside}</div>}
      </div>
      {children}
      {more > 0 && (
        <button
          type="button"
          onClick={onMore}
          className="w-full cursor-pointer border-t border-[#e9eeea] px-5 py-3 text-left font-semibold text-[#1f5d40] hover:bg-[#f7faf8]"
        >
          Lihat {fmtNum(more)} lainnya
        </button>
      )}
    </section>
  )
}

function Row({ name, detail, action }: { name: string; detail: ReactNode; action?: ReactNode }) {
  const initials = name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join('')
  return (
    <div className="flex items-center gap-3 border-t border-[#e9eeea] px-5 py-3">
      <span
        aria-hidden
        className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#dbeae1] text-[13px] font-semibold text-[#17513a]"
      >
        {initials}
      </span>
      <div className="min-w-0 flex-1">
        <div className="truncate font-semibold">{name}</div>
        <div className="tabular text-[13.5px] text-[#5d6b63]">{detail}</div>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  )
}

function Warn({ on, children }: { on: boolean; children: ReactNode }) {
  return <span className={on ? 'font-semibold text-[#a4540a]' : undefined}>{children}</span>
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="border-t border-[#e9eeea] px-5 py-5 text-[#5d6b63]">{children}</p>
}

function MonthButton({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="grid h-11 w-11 md:h-10 md:w-10 cursor-pointer place-items-center rounded-lg text-[#46544c] hover:bg-[#f1f5f2]"
    >
      {children}
    </button>
  )
}
