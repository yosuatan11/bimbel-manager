import { useMemo, type ReactNode } from 'react'
import {
  ArrowRight,
  Banknote,
  CalendarCheck,
  CalendarClock,
  CalendarDays,
  GraduationCap,
  Users,
  Check,
  ChevronRight,
  ClipboardCheck,
  Clock,
  FileText,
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
import { Button, fmtNum, RowAction, WIB_TZ, wibDateKey, wibTodayYMD } from './ui'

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
  onRenew: (cycle: Cycle) => void
  onRemind: (invoice: Invoice) => void
}

const rp = (n: number) => 'Rp ' + fmtNum(n)
/** Uang ringkas untuk kartu: Rp 5,6 jt; di bawah sejuta tetap penuh. */
const rpShort = (n: number) =>
  n >= 1_000_000 ? `Rp ${(n / 1_000_000).toLocaleString('id-ID', { maximumFractionDigits: 1 })} jt` : rp(n)

interface Stat {
  label: string
  value: string
  hint?: string
  warn?: boolean
  icon: LucideIcon
  /** Warna lembut ikon: latar + garis. */
  tone: string
}

const TONE = {
  green: 'bg-[#e2f1e8] text-[#1f5d40]',
  blue: 'bg-[#e8ecfa] text-[#3b4aa0]',
  amber: 'bg-[#fdf0dc] text-[#8a4b06]',
  teal: 'bg-[#dff1ef] text-[#1d6b62]',
}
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

const cyclesToRenew = (cycles: Cycle[], showPayment = true) =>
  cycles
    .filter(
      (c) =>
        (c.status || 'ACTIVE') === 'ACTIVE' &&
        // Guru tidak menerima status pembayaran; paket hampir habis tetap
        // ditampilkan dari sisa pertemuannya saja.
        (!showPayment || (c.paidAt && c.paymentMethod !== 'TRIAL')) &&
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
const ROW_LIMIT = 4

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
  onRenew,
  onRemind,
}: DashboardHomeProps) {
  const todayKey = wibTodayYMD()
  const nowMs = Date.now()
  // Masuk dan keluar akun bukan kegiatan bimbel; tetap ada di Audit Log.
  const work = auditEvents.filter((a) => !['LOGIN', 'LOGIN_FAILED', 'LOGOUT'].includes(a.action))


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
  const started = (l: Lesson) => new Date(l.startsAt).getTime() <= nowMs
  const attendanceDue = attendanceDueLessons(lessons)
  const todayRest = sortedLessons.filter((l) => wibDateKey(l.startsAt) === todayKey && !needsAttendance(l))
  const sessionCards = [
    ...attendanceDue,
    ...todayRest.filter((l) => l.status === 'SCHEDULED'),
    ...todayRest.filter((l) => l.status === 'COMPLETED'),
  ]
  // Sesi pertama yang belum diabsen ditonjolkan; sisanya baris ringkas.
  const focusLesson = sessionCards[0] && needsAttendance(sessionCards[0]) ? sessionCards[0] : null
  const rowLessons = focusLesson ? sessionCards.slice(1) : sessionCards
  const hasOlderDue = attendanceDue.some((l) => wibDateKey(l.startsAt) !== todayKey)
  const nextLesson = sortedLessons.find((l) => l.status === 'SCHEDULED' && !started(l))

  const pendingReports = reports.filter((r) => r.status === 'SUBMITTED')
  const draftReports = reports.filter((r) => r.status === 'DRAFT' || r.status === 'REVISION')
  const approvedReports = reports.filter((r) => r.status === 'APPROVED')
  const chase = isOwner ? invoicesToChase(invoices) : []
  const renewals = cyclesToRenew(cycles, isStaff)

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

  const todo = tiles.filter((t) => t.count !== 0)

  // Kartu informasi: minggu Senin–Minggu dan bulan berjalan, menurut WIB.
  const todayUTC = new Date(todayKey + 'T00:00:00Z')
  const dayKey = (offset: number) => new Date(todayUTC.getTime() + offset * 86400000).toISOString().slice(0, 10)
  const weekStart = dayKey(-((todayUTC.getUTCDay() + 6) % 7))
  const weekEnd = dayKey(6 - ((todayUTC.getUTCDay() + 6) % 7))
  const monthKey = todayKey.slice(0, 7)
  const monthName = todayUTC.toLocaleDateString('id-ID', { month: 'short', timeZone: 'UTC' })
  const weekLessons = sortedLessons.filter((l) => {
    const k = wibDateKey(l.startsAt)
    return k >= weekStart && k <= weekEnd
  })
  const weekDone = weekLessons.filter((l) => l.status === 'COMPLETED').length
  const weekStat: Stat = {
    label: 'Sesi minggu ini',
    icon: CalendarDays,
    tone: TONE.amber,
    value: fmtNum(weekLessons.length),
    hint: weekLessons.length ? `${fmtNum(weekDone)} selesai` : undefined,
  }
  const paidThisMonth = invoices.filter((i) => i.status === 'PAID' && i.paidAt && wibDateKey(i.paidAt).slice(0, 7) === monthKey)
  const activeClasses = classes.filter((c) => c.active && !c.archived).length
  const trials = students.filter((st) => st.active && st.isTrial).length
  const feesThisMonth = fees.filter((f) => wibDateKey(f.earnedAt).slice(0, 7) === monthKey)
  const monthDone = sortedLessons.filter((l) => l.status === 'COMPLETED' && wibDateKey(l.startsAt).slice(0, 7) === monthKey)
  const taughtClasses = new Set(sortedLessons.map((l) => l.classId).filter(Boolean)).size
  const stats: Stat[] = isStaff
    ? [
        { label: 'Siswa aktif', icon: GraduationCap, tone: TONE.green, value: fmtNum(summary.activeStudents), hint: trials ? `${fmtNum(trials)} masih trial` : undefined },
        { label: 'Kelas aktif', icon: Users, tone: TONE.blue, value: fmtNum(activeClasses), hint: `${fmtNum(summary.activeTeachers)} guru aktif` },
        weekStat,
        isOwner
          ? {
              label: `Pemasukan ${monthName}`,
              icon: Banknote,
              tone: TONE.teal,
              value: rpShort(paidThisMonth.reduce((a, i) => a + i.amount, 0)),
              hint: `${fmtNum(paidThisMonth.length)} tagihan lunas`,
            }
          : {
              label: 'Laporan disetujui',
              icon: FileText,
              tone: TONE.teal,
              value: fmtNum(approvedReports.length),
              hint: pendingReports.length ? `${fmtNum(pendingReports.length)} menunggu review` : undefined,
            },
      ]
    : [
        weekStat,
        { label: `Sesi selesai ${monthName}`, icon: CalendarCheck, tone: TONE.green, value: fmtNum(monthDone.length) },
        {
          label: `Honor ${monthName}`,
          icon: Wallet,
          tone: TONE.teal,
          value: rpShort(feesThisMonth.reduce((a, f) => a + f.amount, 0)),
          hint: feesThisMonth.length ? `${fmtNum(feesThisMonth.length)} sesi` : undefined,
        },
        { label: 'Kelas diajar', icon: Users, tone: TONE.blue, value: fmtNum(taughtClasses) },
      ]

  const upcoming = sortedLessons
    .filter((l) => l.status === 'SCHEDULED' && !started(l) && wibDateKey(l.startsAt) !== todayKey)
    .slice(0, 3)

  const setupDone = setupSteps.filter((st) => st.done).length

  return (
    <div className="space-y-7 text-[14.5px] text-[#17231d]">
      <div>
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
          </p>
        </div>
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

      {/* Gambaran umum bimbel: angka untuk dibaca, bukan tugas. */}
      <div className="grid grid-cols-2 gap-2.5 sm:gap-4 lg:grid-cols-4">
        {stats.map((st) => (
          <div
            key={st.label}
            className="min-w-0 rounded-[18px] border border-white bg-white/80 px-3.5 py-3 shadow-[0_0_0_1px_rgba(23,64,44,0.05),0_8px_24px_rgba(23,64,44,0.06)] sm:px-4 sm:py-3.5"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="min-w-0 truncate text-[13.5px] text-[#5d6b63]">{st.label}</span>
              <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-[10px] ${st.tone}`}>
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

      {/* Hanya yang angkanya bukan nol; di layar lebar dua kolom. */}
      <Card title="Perlu ditindak">
        {todo.length === 0 && <Empty>Semua beres, tidak ada yang perlu ditindak.</Empty>}
        <div className="lg:grid lg:grid-cols-2 lg:[&>*:nth-child(2n)]:border-l">
        {todo.map((t) => {
          const Icon = t.icon
          return (
            <button
              key={t.label}
              type="button"
              onClick={t.onClick}
              className="group flex min-h-[56px] w-full cursor-pointer items-center gap-3 border-t border-[#e9eeea] px-5 py-2.5 text-left hover:bg-[#f7faf8]"
            >
              <span
                className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${
                  t.urgent ? 'bg-[#fbe3c4] text-[#8a470a]' : 'bg-[#dbeae1] text-[#17513a]'
                }`}
              >
                <Icon size={18} aria-hidden />
              </span>
              <span className="min-w-0 flex-1 leading-snug">{capitalize(t.label)}</span>
              <span className="tabular shrink-0 text-[18px] font-bold">
                {typeof t.count === 'number' ? fmtNum(t.count) : t.count}
              </span>
              <RowAction>Lihat</RowAction>
            </button>
          )
        })}
        </div>
      </Card>

      <Card
        title={hasOlderDue ? 'Absen & sesi hari ini' : 'Sesi hari ini'}
        aside={<TextLink onClick={() => onNavigate('lessons')}>Buka jadwal</TextLink>}
        more={rowLessons.length - ROW_LIMIT}
        onMore={() => onNavigate('lessons')}
      >
        {sessionCards.length === 0 && (
          <Empty>
            Tidak ada sesi hari ini.
            {nextLesson && (
              <>
                {' '}
                Berikutnya <b className="font-semibold text-[#17231d]">{nextLesson.title}</b>,{' '}
                {fmtDayDate(nextLesson.startsAt)} pukul {fmtTime(nextLesson.startsAt)}.
              </>
            )}
          </Empty>
        )}
        {focusLesson && (
          <div className="border-t border-[#e9eeea] p-3 sm:p-4">
            <SessionCard
              lesson={focusLesson}
              nowMs={nowMs}
              isToday={wibDateKey(focusLesson.startsAt) === todayKey}
              highlight
              due
              showTeacher={isStaff}
              onOpen={() => openLesson(focusLesson.id)}
            />
          </div>
        )}
        {rowLessons.slice(0, ROW_LIMIT).map((l) => (
          <SessionRow
            key={l.id}
            lesson={l}
            nowMs={nowMs}
            isToday={wibDateKey(l.startsAt) === todayKey}
            due={needsAttendance(l)}
            showTeacher={isStaff}
            onOpen={() => openLesson(l.id)}
          />
        ))}
      </Card>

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
                    <Button size="sm" variant="secondary" onClick={() => onRenew(c)}>Perpanjang</Button>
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
              {work.length === 0 && <Empty>Belum ada aktivitas tercatat.</Empty>}
              {work.slice(0, 5).map((a) => (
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
                    <Button size="sm" variant="secondary" onClick={() => onRemind(i)}>Ingatkan Wali</Button>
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
                  <Button size="sm" variant="secondary" onClick={() => onNavigate('lessons')}>Jadwalkan</Button>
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
                  <Button size="sm" variant="secondary" onClick={() => onNavigate('reports')}>Kerjakan</Button>
                }
              />
            ))}
          </Card>
        )}
        <Card title="Sesi berikutnya">
          {upcoming.length === 0 && <Empty>Belum ada sesi setelah hari ini.</Empty>}
          {upcoming.map((l) => (
            <button
              key={l.id}
              type="button"
              onClick={() => openLesson(l.id)}
              className="group flex w-full cursor-pointer items-center gap-3 border-t border-[#e9eeea] px-5 py-3 text-left hover:bg-[#f7faf8]"
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">{l.title}</span>
                <span className="tabular block truncate text-[13.5px] text-[#5d6b63]">
                  {fmtDayDate(l.startsAt)}, {fmtTime(l.startsAt)} · {l.location}
                </span>
              </span>
              {l.status !== 'SCHEDULED' && <span className="text-[13.5px] text-[#5d6b63]">{lessonStatusLabel(l.status)}</span>}
              <RowAction>Detail</RowAction>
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
  const state = sessionState(l, nowMs, due)
  const body = (
    <>
      <span className="flex w-full items-baseline justify-between gap-3">
        <span className="text-[22px] font-bold tracking-tight">{fmtTime(l.startsAt)}</span>
        <span className={`text-right text-[14px] ${highlight ? 'text-[#dcefe4]' : due ? 'font-semibold text-[#a4540a]' : 'text-[#5d6b63]'}`}>
          {state}
        </span>
      </span>
      <span className="mt-1 line-clamp-2 text-[16px] font-semibold">{l.title}</span>
      <span className={highlight ? 'text-[#dcefe4]' : 'text-[#5d6b63]'}>{sessionMeta(l, isToday, showTeacher)}</span>
    </>
  )
  if (!highlight) {
    return (
      <button
        type="button"
        onClick={onOpen}
        className="flex cursor-pointer flex-col items-start p-5 text-left rounded-[20px] border border-white bg-white/80"
      >
        {body}
      </button>
    )
  }
  return (
    <div className="flex flex-col items-start rounded-[16px] border border-[#2b7a54] bg-linear-to-br from-[#2b7a54] to-[#19503a] p-4 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.2),0_8px_20px_rgba(31,93,64,0.22)] md:flex-row md:items-center md:gap-6">
      <div className="flex w-full min-w-0 flex-1 flex-col items-start">{body}</div>
      <button
        type="button"
        onClick={onOpen}
        className="mt-3 inline-flex h-11 shrink-0 cursor-pointer items-center gap-2 rounded-xl bg-[#ffd9a0] px-5 text-[14.5px] font-semibold text-[#4d2a03] transition-colors hover:bg-[#ffe4ba] max-md:w-full max-md:justify-center md:mt-0"
      >
        <ClipboardCheck size={18} aria-hidden />
        {l.heldCount ? 'Lengkapi Absen' : 'Isi Absen & Laporan'}
      </button>
    </div>
  )
}

/** Satu sesi sebagai baris ringkas: jam, nama dan keterangan, status. */
function SessionRow({
  lesson: l,
  nowMs,
  isToday,
  due,
  showTeacher,
  onOpen,
}: {
  lesson: Lesson
  nowMs: number
  isToday: boolean
  due: boolean
  showTeacher: boolean
  onOpen: () => void
}) {
  const state = sessionState(l, nowMs, due)
  return (
    <button
      type="button"
      onClick={onOpen}
      className="group flex min-h-[64px] w-full cursor-pointer items-center gap-3 border-t border-[#e9eeea] px-5 py-2.5 text-left hover:bg-[#f7faf8]"
    >
      <span className="tabular w-12 shrink-0 text-[16px] font-bold tracking-tight">{fmtTime(l.startsAt)}</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold">{l.title}</span>
        <span className="block truncate text-[13.5px] text-[#5d6b63]">
          {/* HP: status ikut di baris keterangan supaya nama sesi tidak terpotong. */}
          {state && <span className={`sm:hidden ${due ? 'font-semibold text-[#a4540a]' : ''}`}>{state} · </span>}
          {sessionMeta(l, isToday, showTeacher)}
        </span>
      </span>
      {state && (
        <span className={`shrink-0 text-right text-[13px] max-sm:hidden ${due ? 'font-semibold text-[#a4540a]' : 'text-[#5d6b63]'}`}>{state}</span>
      )}
      <RowAction>{due ? 'Isi Absen' : 'Detail'}</RowAction>
    </button>
  )
}

function sessionMeta(l: Lesson, isToday: boolean, showTeacher: boolean) {
  return [
    isToday ? '' : fmtDayDate(l.startsAt),
    showTeacher ? l.teacherName : '',
    l.location,
    l.participantCount ? `${fmtNum(l.participantCount)}\u00a0siswa` : '',
  ]
    .filter(Boolean)
    .join(' · ')
}

function capitalize(t: string) {
  return t.charAt(0).toUpperCase() + t.slice(1)
}

function sessionState(l: Lesson, nowMs: number, due: boolean) {
  const startMs = new Date(l.startsAt).getTime()
  const minutes = Math.ceil((startMs - nowMs) / 60000)
  // Sesi dengan absen ditahan sudah berstatus selesai, tapi absennya belum lengkap: tanpa keterangan.
  if (l.heldCount) return ''
  return l.status === 'COMPLETED'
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
}

function TextLink({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="-mr-2 shrink-0 cursor-pointer whitespace-nowrap rounded-lg px-2 py-2 text-[14px] font-semibold text-[#1f5d40] hover:underline"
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
  className = '',
  children,
}: {
  title: string
  aside?: ReactNode
  more?: number
  onMore?: () => void
  className?: string
  children: ReactNode
}) {
  return (
    <section className={`${className} overflow-hidden rounded-[20px] border border-white bg-white/80 shadow-[0_0_0_1px_rgba(23,64,44,0.05),0_8px_24px_rgba(23,64,44,0.06)]`}>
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

