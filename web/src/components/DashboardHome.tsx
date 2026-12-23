import { useMemo, useState } from 'react'
import {
  Bell,
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  DollarSign,
  Download,
  GraduationCap,
  Plus,
  Receipt,
  Users,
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
  Report,
  Settings,
  Student,
  User,
} from '../api'
import { Badge, Button, fmtNum, Panel, WIB_TZ, wibDateKey, wibTodayYMD } from './ui'

interface DashboardHomeProps {
  firstName: string
  isOwner: boolean
  summary: DashboardSummary
  lessons: Lesson[]
  invoices: Invoice[]
  reports: Report[]
  students: Student[]
  cycles: Cycle[]
  auditEvents: AuditEvent[]
  settings?: Settings | null
  teachers?: User[]
  classes?: ClassGroup[]
  fees?: Fee[]
  examScores?: ExamScore[]
  onNavigate: (tab: 'lessons' | 'invoices' | 'reports' | 'students' | 'fees' | 'packages', create?: boolean) => void
  onNavigateSettings?: () => void
  onOpenLesson: (id: string) => void
  onRegisterStudent?: () => void
}

const rp = (n: number) => 'Rp ' + fmtNum(n)
const fmtCompactRp = (n: number) => {
  const abs = Math.abs(n)
  if (abs >= 1_000_000) return `Rp ${(n / 1_000_000).toFixed(1).replace('.', ',')}jt`
  if (abs >= 1_000) return `Rp ${Math.round(n / 1_000)}rb`
  return rp(n)
}
const fmtTime = (iso: string) =>
  new Date(iso).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', timeZone: WIB_TZ })
const fmtDateShort = (iso: string) =>
  new Date(iso).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', timeZone: WIB_TZ })
const reportStatusLabel = (st: Report['status']) =>
  st === 'APPROVED' ? 'Disetujui' : st === 'SUBMITTED' ? 'Menunggu Review' : st === 'REVISION' ? 'Perlu Revisi' : 'Draft'
const lessonStatusLabel = (st: Lesson['status']) =>
  st === 'COMPLETED' ? 'Selesai' : st === 'CANCELLED' ? 'Dibatalkan' : 'Terjadwal'

export function DashboardHome({
  firstName,
  isOwner,
  summary,
  lessons,
  invoices,
  reports,
  students,
  cycles,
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
}: DashboardHomeProps) {
  const todayKey = wibTodayYMD()
  const [calMonth, setCalMonth] = useState(() => {
    const [y, m] = todayKey.split('-').map(Number)
    return new Date(y, m - 1, 1)
  })
  const [selectedDay, setSelectedDay] = useState<string | null>(null)

  const unpaidInvoices = useMemo(() => invoices.filter((i) => i.status === 'UNPAID'), [invoices])
  const paidInvoices = useMemo(() => invoices.filter((i) => i.status === 'PAID'), [invoices])
  const unpaidTotal = useMemo(() => unpaidInvoices.reduce((a, b) => a + b.amount, 0), [unpaidInvoices])
  const paidIncomeTotal = useMemo(() => paidInvoices.reduce((a, b) => a + b.amount, 0), [paidInvoices])
  const paidFeesTotal = useMemo(() => fees.filter((f) => f.payoutId).reduce((a, b) => a + b.amount, 0), [fees])
  const unpaidFeesTotal = useMemo(() => fees.filter((f) => !f.payoutId).reduce((a, b) => a + b.amount, 0), [fees])

  const setupSteps = useMemo(() => {
    if (!isOwner) return []
    return [
      {
        label: 'Atur honor nominal & No. WhatsApp Admin',
        done: Boolean(settings && (settings.groupFee > 0 || settings.privateFee > 0) && settings.adminWhatsapp),
        action: () => onNavigateSettings?.(),
      },
      {
        label: 'Tambahkan minimal 1 guru aktif',
        done: teachers.some((t) => t.role === 'TEACHER' && t.active),
        action: () => onNavigateSettings?.(),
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
  const pendingReports = useMemo(() => reports.filter((r) => r.status === 'SUBMITTED'), [reports])
  const upcomingLessons = useMemo(
    () =>
      lessons
        .filter((l) => l.status === 'SCHEDULED')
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

  const filteredSchedule = useMemo(() => {
    if (!selectedDay) return upcomingLessons.slice(0, 4)
    return lessons.filter((l) => wibDateKey(l.startsAt) === selectedDay)
  }, [selectedDay, upcomingLessons, lessons])

  const totalInvCount = unpaidInvoices.length + paidInvoices.length
  const paidPct = totalInvCount > 0 ? Math.round((paidInvoices.length / totalInvCount) * 100) : 0
  const approvedReportsCount = useMemo(() => reports.filter((r) => r.status === 'APPROVED').length, [reports])
  const reportPct = reports.length > 0 ? Math.round((approvedReportsCount / reports.length) * 100) : 0
  const activePct = isOwner ? paidPct : reportPct
  const ringCircumference = 2 * Math.PI * 34
  const ringOffset = ringCircumference * (1 - activePct / 100)

  const draftReports = useMemo(
    () => reports.filter((r) => r.status === 'DRAFT' || r.status === 'REVISION'),
    [reports],
  )
  const nowMs = Date.now()
  const dueLessons = useMemo(
    () => upcomingLessons.filter((l) => wibDateKey(l.startsAt) <= todayKey).slice(0, 5),
    [upcomingLessons, todayKey],
  )
  const overdueLessonCount = upcomingLessons.filter((l) => new Date(l.startsAt).getTime() <= nowMs).length
  const dueInvoices = useMemo(
    () =>
      isOwner
        ? unpaidInvoices
            .filter((i) => new Date(i.dueDate).getTime() <= Date.now() + 7 * 86400000)
            .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
            .slice(0, 3)
        : [],
    [isOwner, unpaidInvoices],
  )
  const lowCycles = useMemo(
    () =>
      cycles
        .filter((c) => c.paidAt && c.state !== 'COMPLETED' && c.total - c.usedSlots >= 1 && c.total - c.usedSlots <= 2)
        .sort((a, b) => a.total - a.usedSlots - (b.total - b.usedSlots))
        .slice(0, 5),
    [cycles],
  )
  const actionCount =
    overdueLessonCount +
    draftReports.length +
    lowCycles.length +
    (isOwner ? pendingReports.length + dueInvoices.length : 0)

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
      {/* LEFT / MAIN COLUMN (8 cols on xl) */}
      <div className="xl:col-span-8 space-y-5">
        {/* Hero Welcome Banner */}
        <div className="rounded-2xl border border-[#CFE0D5] bg-gradient-to-br from-[#EAF3EE] via-[#F4F8F5] to-white p-5 sm:p-6 shadow-[0_2px_12px_rgba(49,110,77,0.06)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white/80 border border-[#D4E4DA] text-[11px] font-semibold text-[#316e4d]">
              Operasional Bimbel Agape
            </span>
            <h1 className="text-[22px] sm:text-[25px] font-bold tracking-tight text-[#141c18]">
              Selamat datang, {firstName}!
            </h1>
            <p className="text-[13px] text-[#4C5751] leading-relaxed">
              Ada <b className="text-[#141c18]">{fmtNum(summary.scheduledLessons)} sesi terjadwal</b> dan{' '}
              <b className="text-[#316e4d]">{fmtNum(actionCount)} item perlu tindakan</b> hari ini.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {isOwner ? (
              <>
                {onRegisterStudent && (
                  <Button onClick={onRegisterStudent}>
                    <GraduationCap size={15} /> Daftar Siswa
                  </Button>
                )}
                <Button variant="secondary" onClick={() => onNavigate('lessons', true)}>
                  <Plus size={15} /> Jadwal Baru
                </Button>
                <Button variant="secondary" onClick={() => onNavigate('invoices', true)}>
                  <Receipt size={14} /> Buat Tagihan
                </Button>
              </>
            ) : (
              <Button onClick={() => onNavigate('lessons')}>
                <CalendarIcon size={15} /> Lihat Jadwal
              </Button>
            )}
          </div>
        </div>

        {/* Checklist Setup Awal (hilang otomatis bila lengkap) */}
        {isOwner && setupSteps.some((st) => !st.done) && (
          <Panel title="Setup Awal Bimbel">
            <div className="grid sm:grid-cols-2 gap-2">
              {setupSteps.map((st, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={st.action}
                  className={`flex items-center justify-between gap-2 p-2.5 rounded-xl border text-left text-xs cursor-pointer ${
                    st.done
                      ? 'bg-[#eaf3ee] border-[#c4decb] text-[#1f5136]'
                      : 'bg-[#F8FAF9] border-[#E3E8E5] text-[#141c18] hover:border-[#316e4d]'
                  }`}
                >
                  <span className={st.done ? 'line-through opacity-80' : 'font-semibold'}>
                    {idx + 1}. {st.label}
                  </span>
                  <Badge tone={st.done ? 'brand' : 'warn'}>{st.done ? 'Selesai' : 'Atur'}</Badge>
                </button>
              ))}
            </div>
          </Panel>
        )}

        {/* Ringkasan Keuangan Owner */}
        {isOwner && (
          <div className="grid sm:grid-cols-3 gap-3">
            <div className="bg-white rounded-2xl border border-[#E3E8E5] p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#65716c]">Pemasukan Lunas</p>
              <p className="text-lg font-bold text-[#316e4d] tabular mt-1">{rp(paidIncomeTotal)}</p>
            </div>
            <div className="bg-white rounded-2xl border border-[#E3E8E5] p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#65716c]">Honor Sudah Dibayar</p>
              <p className="text-lg font-bold text-[#141c18] tabular mt-1">{rp(paidFeesTotal)}</p>
            </div>
            <div className="bg-white rounded-2xl border border-[#E3E8E5] p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#65716c]">Honor Siap Dibayar</p>
              <p className="text-lg font-bold text-[#B45309] tabular mt-1">{rp(unpaidFeesTotal)}</p>
            </div>
          </div>
        )}

        {/* Perhatian Nilai Ujian Turun Berturut-turut */}
        {isOwner && droppingScores.length > 0 && (
          <Panel title="Perhatian: Nilai Ujian Turun Berturut-turut">
            <div className="divide-y divide-[#EEF2EF]">
              {droppingScores.map((d, i) => (
                <div key={i} className="py-2 first:pt-0 last:pb-0 flex items-center justify-between text-xs">
                  <span>
                    <b>{d.studentName}</b> · {d.subject}
                  </span>
                  <span className="text-[#B91C1C] font-semibold tabular">{d.scores.join(' → ')}</span>
                </div>
              ))}
            </div>
          </Panel>
        )}

        {/* Perlu Tindakan: tugas hari ini dengan aksi langsung */}
        <Panel title="Perlu Tindakan">
          {dueLessons.length === 0 &&
          draftReports.length === 0 &&
          lowCycles.length === 0 &&
          (!isOwner || (pendingReports.length === 0 && dueInvoices.length === 0)) &&
          (isOwner || pendingReports.length === 0) ? (
            <p className="text-[13px] text-[#65716c]">
              Semua beres — tidak ada sesi yang menunggu absen, laporan yang perlu dikerjakan, atau tagihan yang
              segera jatuh tempo.
            </p>
          ) : (
            <div className="divide-y divide-[#EEF2EF]">
              {dueLessons.map((l) => {
                const started = new Date(l.startsAt).getTime() <= nowMs
                return (
                  <div key={l.id} className="py-2.5 first:pt-0 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-[13.5px] font-semibold truncate">{l.title}</p>
                      <p className="text-xs text-[#65716c] tabular">
                        {fmtDateShort(l.startsAt)} · {fmtTime(l.startsAt)} WIB · {l.teacherName || ''} ·{' '}
                        {started ? 'menunggu absen & laporan' : 'terjadwal hari ini'}
                      </p>
                    </div>
                    <Button
                      size="sm"
                      variant={started ? 'primary' : 'secondary'}
                      onClick={() => {
                        onNavigate('lessons')
                        onOpenLesson(l.id)
                      }}
                    >
                      {started ? 'Absen & Laporan' : 'Lihat Sesi'}
                    </Button>
                  </div>
                )
              })}
              {draftReports.length > 0 && (
                <div className="py-2.5 flex items-center justify-between gap-3">
                  <p className="text-[13.5px]">
                    <b>{fmtNum(draftReports.length)} laporan</b> draft/perlu revisi menunggu dikerjakan
                  </p>
                  <Button size="sm" variant="secondary" onClick={() => onNavigate('reports')}>
                    Kerjakan
                  </Button>
                </div>
              )}
              {pendingReports.length > 0 && (
                <div className="py-2.5 flex items-center justify-between gap-3">
                  <p className="text-[13.5px]">
                    <b>{fmtNum(pendingReports.length)} laporan</b>{' '}
                    {isOwner ? 'menunggu review Anda' : 'menunggu review pemilik'}
                  </p>
                  <Button size="sm" variant="secondary" onClick={() => onNavigate('reports')}>
                    {isOwner ? 'Review' : 'Lihat Laporan'}
                  </Button>
                </div>
              )}
              {lowCycles.map((c) => (
                <div key={c.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[13.5px] font-semibold truncate">
                      Paket {c.studentName} hampir habis
                    </p>
                    <p className="text-xs text-[#65716c]">
                      {c.name} · sisa {fmtNum(c.total - c.usedSlots)} pertemuan
                    </p>
                  </div>
                  <Button size="sm" variant="secondary" onClick={() => onNavigate('students')}>
                    Lihat Paket
                  </Button>
                </div>
              ))}
              {dueInvoices.map((i) => (
                <div key={i.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[13.5px] font-semibold truncate">
                      Tagihan {i.studentName} · {rp(i.amount)}
                    </p>
                    <p className="text-xs text-[#65716c] tabular">Jatuh tempo {fmtDateShort(i.dueDate)}</p>
                  </div>
                  <Button size="sm" variant="secondary" onClick={() => onNavigate('invoices')}>
                    Lihat Tagihan
                  </Button>
                </div>
              ))}
            </div>
          )}
        </Panel>

        {/* 4 KPI Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
          <Kpi
            label="Jadwal Terbuka"
            value={fmtNum(summary.scheduledLessons)}
            sub={`${fmtNum(summary.openMakeups)} hak pengganti`}
            icon={<CalendarIcon size={15} />}
            iconBg="bg-[#EAF3EE] text-[#316e4d]"
            onClick={() => onNavigate('lessons')}
          />
          <Kpi
            label="Siswa Aktif"
            value={fmtNum(summary.activeStudents)}
            sub={isOwner ? `${cycles.filter((c) => c.paidAt).length} siklus aktif` : 'Siswa bimbingan Anda'}
            icon={<Users size={15} />}
            iconBg="bg-[#DCFCE7] text-[#15803D]"
            onClick={() => onNavigate('students')}
          />
          <Kpi
            label={isOwner ? 'Tagihan Terbuka' : 'Perlu Review'}
            value={isOwner ? fmtCompactRp(unpaidTotal) : fmtNum(pendingReports.length)}
            sub={isOwner ? `${unpaidInvoices.length} belum lunas` : 'Laporan diajukan'}
            icon={<Receipt size={15} />}
            iconBg="bg-[#FEF3C7] text-[#B45309]"
            onClick={() => onNavigate(isOwner ? 'invoices' : 'reports')}
          />
          <Kpi
            label="Honor Terbuka"
            value={fmtCompactRp(summary.unpaidFees)}
            sub={`${fmtNum(summary.pendingReports)} lap. menunggu`}
            icon={<DollarSign size={15} />}
            iconBg="bg-[#E0F2FE] text-[#0369A1]"
            onClick={() => onNavigate('fees')}
          />
        </div>

        {/* Quick Links Strip */}
        <div className="bg-white border border-[#E3E8E5] rounded-2xl p-4 shadow-[0_2px_12px_rgba(17,24,39,0.035)]">
          <div className="text-[12px] font-bold uppercase tracking-wider text-[#65716c] mb-3">Pintasan Cepat</div>
          <div className="grid grid-cols-3 sm:grid-cols-6 gap-2.5">
            <QuickTile icon={<CalendarIcon size={17} />} label="Jadwal" onClick={() => onNavigate('lessons')} />
            <QuickTile icon={<ClipboardList size={17} />} label="Laporan" onClick={() => onNavigate('reports')} />
            <QuickTile icon={<GraduationCap size={17} />} label="Siswa" onClick={() => onNavigate('students')} />
            {isOwner && (
              <QuickTile icon={<Receipt size={17} />} label="Tagihan" onClick={() => onNavigate('invoices')} />
            )}
            <QuickTile icon={<DollarSign size={17} />} label="Honor Guru" onClick={() => onNavigate('fees')} />
            {isOwner ? (
              <a
                href="/api/backup"
                className="flex flex-col items-center justify-center gap-1.5 py-3 px-2 rounded-xl border border-[#E3E8E5] bg-[#F8FAF9] hover:border-[#316e4d] hover:bg-[#EAF3EE]/60 text-[#141c18] text-[12px] font-semibold transition-colors no-underline"
              >
                <span className="text-[#316e4d]">
                  <Download size={17} />
                </span>
                <span>Backup DB</span>
              </a>
            ) : (
              <QuickTile icon={<Users size={17} />} label="Kelas" onClick={() => onNavigate('packages')} />
            )}
          </div>
        </div>

        {/* Bottom 2-Column Data Widgets */}
        <div className="grid md:grid-cols-2 gap-4">
          {/* Ringkasan Tagihan (Owner) / Status Laporan (Guru) */}
          <Panel
            title={isOwner ? 'Status Pembayaran Paket' : 'Status Laporan Saya'}
            subtitle={isOwner ? 'Proporsi tagihan lunas vs belum lunas' : 'Proporsi laporan disetujui vs proses'}
            action={
              <Button size="sm" variant="ghost" onClick={() => onNavigate(isOwner ? 'invoices' : 'reports')}>
                {isOwner ? 'Kelola' : 'Lihat'}
              </Button>
            }
          >
            <div className="flex items-center gap-5">
              <div className="relative w-24 h-24 shrink-0">
                <svg viewBox="0 0 84 84" className="w-24 h-24 -rotate-90">
                  <circle cx="42" cy="42" r="34" fill="none" stroke="#E8ECEA" strokeWidth="8" />
                  <circle
                    cx="42"
                    cy="42"
                    r="34"
                    fill="none"
                    strokeWidth="8"
                    strokeLinecap="round"
                    strokeDasharray={ringCircumference}
                    strokeDashoffset={ringOffset}
                  />
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center">
                  <span className="text-[17px] font-bold tabular text-[#141c18]">
                    {(isOwner ? totalInvCount : reports.length) > 0 ? `${activePct}%` : '—'}
                  </span>
                  <span className="text-[10px] text-[#65716c]">{isOwner ? 'Lunas' : 'Disetujui'}</span>
                </div>
              </div>
              {isOwner ? (
                <div className="flex-1 space-y-2 text-[12.5px]">
                  <div className="flex justify-between">
                    <span className="text-[#65716c]">Tagihan Lunas</span>
                    <span className="font-semibold tabular text-[#141c18]">{fmtNum(paidInvoices.length)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#65716c]">Belum Lunas</span>
                    <span className="font-semibold tabular text-[#B45309]">{fmtNum(unpaidInvoices.length)}</span>
                  </div>
                  <div className="flex justify-between border-t border-[#EEF2EF] pt-1.5">
                    <span className="text-[#65716c]">Total Siklus</span>
                    <span className="font-semibold tabular text-[#316e4d]">{fmtNum(cycles.length)}</span>
                  </div>
                </div>
              ) : (
                <div className="flex-1 space-y-2 text-[12.5px]">
                  <div className="flex justify-between">
                    <span className="text-[#65716c]">Disetujui</span>
                    <span className="font-semibold tabular text-[#316e4d]">{approvedReportsCount}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#65716c]">Menunggu Review</span>
                    <span className="font-semibold tabular text-[#B45309]">{fmtNum(pendingReports.length)}</span>
                  </div>
                  <div className="flex justify-between border-t border-[#EEF2EF] pt-1.5">
                    <span className="text-[#65716c]">Total Laporan</span>
                    <span className="font-semibold tabular text-[#141c18]">{fmtNum(reports.length)}</span>
                  </div>
                </div>
              )}
            </div>
          </Panel>

          {/* Aktivitas Terbaru (Owner) / Laporan Terbaru (Guru) */}
          <Panel
            title={isOwner ? 'Aktivitas Terbaru' : 'Laporan Terbaru'}
            subtitle={isOwner ? 'Perubahan terakhir pada sistem' : 'Riwayat laporan sesi Anda'}
            action={
              <Button size="sm" variant="ghost" onClick={() => onNavigate('reports')}>
                Laporan
              </Button>
            }
          >
            {isOwner ? (
              auditEvents.length === 0 ? (
                <p className="text-[13px] text-[#65716c]">Belum ada aktivitas tercatat.</p>
              ) : (
                <div className="divide-y divide-[#EEF2EF]">
                  {auditEvents.slice(0, 4).map((a) => (
                    <div key={a.id} className="py-2 first:pt-0 last:pb-0 flex items-start justify-between gap-2 text-[12px]">
                      <span className="text-[#334139]">
                        <b className="text-[#141c18]">{a.actorName}</b> · {a.detail}
                      </span>
                      <span className="text-[#65716c] tabular shrink-0">{fmtDateShort(a.createdAt)}</span>
                    </div>
                  ))}
                </div>
              )
            ) : reports.length === 0 ? (
              <p className="text-[13px] text-[#65716c]">Belum ada laporan yang dibuat.</p>
            ) : (
              <div className="divide-y divide-[#EEF2EF]">
                {reports.slice(0, 4).map((r) => (
                  <div key={r.id} className="py-2 first:pt-0 last:pb-0 flex items-center justify-between gap-2 text-[12px]">
                    <span className="text-[#334139] truncate">
                      <b className="text-[#141c18]">{r.studentName}</b> · {r.lessonTitle}
                    </span>
                    <Badge tone={r.status === 'APPROVED' ? 'brand' : 'warn'}>{reportStatusLabel(r.status)}</Badge>
                  </div>
                ))}
              </div>
            )}
          </Panel>
        </div>
      </div>

      {/* RIGHT RAIL (4 cols on xl): Mini Calendar + Schedule + Smart Reminders */}
      <div className="xl:col-span-4 space-y-4">
        {/* Mini Calendar + Schedule */}
        <Panel
          title={calMonth.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' })}
          action={
            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-label="Bulan sebelumnya"
                onClick={() => setCalMonth(new Date(calMonth.getFullYear(), calMonth.getMonth() - 1, 1))}
                className="p-1.5 rounded-lg hover:bg-[#F4F8F5] text-[#59665f] cursor-pointer"
              >
                <ChevronLeft size={15} />
              </button>
              <button
                type="button"
                aria-label="Bulan berikutnya"
                onClick={() => setCalMonth(new Date(calMonth.getFullYear(), calMonth.getMonth() + 1, 1))}
                className="p-1.5 rounded-lg hover:bg-[#F4F8F5] text-[#59665f] cursor-pointer"
              >
                <ChevronRight size={15} />
              </button>
            </div>
          }
        >
          <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-bold text-[#65716c] mb-1.5">
            {['MIN', 'SEN', 'SEL', 'RAB', 'KAM', 'JUM', 'SAB'].map((d) => (
              <div key={d} className="py-1">
                {d}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-1 text-center text-[12px] tabular">
            {calendarCells.map((c) => {
              if (!c.day) return <div key={c.key} />
              const isToday = c.key === todayKey
              const isSelected = c.key === selectedDay
              const hasLesson = lessonDaysSet.has(c.key)
              return (
                <button
                  key={c.key}
                  type="button"
                  onClick={() => setSelectedDay(isSelected ? null : c.key)}
                  className={`relative h-8 rounded-lg flex flex-col items-center justify-center font-medium transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-[#316e4d] text-white font-bold'
                      : isToday
                      ? 'bg-[#EAF3EE] text-[#316e4d] font-bold'
                      : 'hover:bg-[#F4F8F5] text-[#141c18]'
                  }`}
                >
                  <span>{c.day}</span>
                  {hasLesson && (
                    <span
                      className={`w-1 h-1 rounded-full mt-0.5 ${isSelected ? 'bg-white' : 'bg-[#316e4d]'}`}
                    />
                  )}
                </button>
              )
            })}
          </div>

          <div className="mt-4 pt-4 border-t border-[#EEF2EF]">
            <div className="flex items-center justify-between mb-2.5">
              <span className="text-[12.5px] font-bold text-[#141c18]">
                {selectedDay ? `Jadwal ${selectedDay}` : 'Jadwal Mendatang'}
              </span>
              {selectedDay && (
                <button
                  type="button"
                  onClick={() => setSelectedDay(null)}
                  className="text-[11px] font-semibold text-[#316e4d] hover:underline cursor-pointer"
                >
                  Reset
                </button>
              )}
            </div>
            {filteredSchedule.length === 0 ? (
              <p className="text-xs text-[#65716c]">Tidak ada sesi pada tanggal ini.</p>
            ) : (
              <div className="space-y-2">
                {filteredSchedule.map((l) => (
                  <button
                    key={l.id}
                    type="button"
                    onClick={() => {
                      onNavigate('lessons')
                      onOpenLesson(l.id)
                    }}
                    className="w-full text-left p-2.5 rounded-xl bg-[#F8FAF9] border border-[#E3E8E5] hover:border-[#316e4d] transition-colors flex items-center justify-between gap-2 cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="text-[12.5px] font-semibold text-[#141c18] truncate">{l.title}</p>
                      <p className="text-[11px] text-[#65716c] tabular">
                        {fmtDateShort(l.startsAt)} · {fmtTime(l.startsAt)} · {l.location}
                      </p>
                    </div>
                    <Badge tone={l.status === 'COMPLETED' ? 'brand' : 'neutral'}>{lessonStatusLabel(l.status)}</Badge>
                  </button>
                ))}
              </div>
            )}
          </div>
        </Panel>

        {/* Smart Reminders */}
        <Panel title="Pengingat" action={<Bell size={15} className="text-[#316e4d]" />}>
          <div className="space-y-2.5">
            {isOwner && unpaidInvoices.length > 0 && (
              <button
                type="button"
                onClick={() => onNavigate('invoices')}
                className="w-full text-left p-3 rounded-xl bg-[#FEF3C7]/45 border border-[#FDE68A] hover:border-[#D97706] transition-colors cursor-pointer"
              >
                <p className="text-[12.5px] font-semibold text-[#92400E]">
                  {fmtNum(unpaidInvoices.length)} Tagihan Belum Lunas
                </p>
                <p className="text-[11.5px] text-[#B45309] tabular">Total {rp(unpaidTotal)} menunggu pembayaran</p>
              </button>
            )}
            {pendingReports.length > 0 && (
              <button
                type="button"
                onClick={() => onNavigate('reports')}
                className="w-full text-left p-3 rounded-xl bg-[#EAF3EE] border border-[#CFE0D5] hover:border-[#316e4d] transition-colors cursor-pointer"
              >
                <p className="text-[12.5px] font-semibold text-[#1f5137]">
                  {fmtNum(pendingReports.length)} Laporan Menunggu Review
                </p>
                <p className="text-[11.5px] text-[#316e4d]">
                  {isOwner ? 'Setujui agar tampil di portal orang tua' : 'Menunggu review pemilik'}
                </p>
              </button>
            )}
            {draftReports.length > 0 && (
              <button
                type="button"
                onClick={() => onNavigate('reports')}
                className="w-full text-left p-3 rounded-xl bg-[#FEF2F2] border border-[#FECACA] hover:border-[#DC2626] transition-colors cursor-pointer"
              >
                <p className="text-[12.5px] font-semibold text-[#B91C1C]">
                  {fmtNum(draftReports.length)} Laporan Draft/Perlu Revisi
                </p>
                <p className="text-[11.5px] text-[#DC2626]">Lengkapi lalu ajukan untuk review</p>
              </button>
            )}
            {summary.openMakeups > 0 && (
              <button
                type="button"
                onClick={() => onNavigate('students')}
                className="w-full text-left p-3 rounded-xl bg-[#F8FAF9] border border-[#E3E8E5] hover:border-[#316e4d] transition-colors cursor-pointer"
              >
                <p className="text-[12.5px] font-semibold text-[#141c18]">
                  {fmtNum(summary.openMakeups)} Hak Pengganti Terbuka
                </p>
                <p className="text-[11.5px] text-[#65716c]">Jadwalkan sesi pengganti untuk siswa</p>
              </button>
            )}
            {(!isOwner || unpaidInvoices.length === 0) && pendingReports.length === 0 && draftReports.length === 0 && summary.openMakeups === 0 && (
              <p className="text-xs text-[#65716c]">Semua tugas penting sudah selesai.</p>
            )}
          </div>
        </Panel>
      </div>
    </div>
  )
}

function Kpi({
  label,
  value,
  sub,
  icon,
  iconBg,
  onClick,
}: {
  label: string
  value: string | number
  sub: string
  icon: React.ReactNode
  iconBg: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="text-left bg-white border border-[#E3E8E5] hover:border-[#316e4d] transition-colors rounded-2xl p-4 shadow-[0_2px_12px_rgba(17,24,39,0.035)] cursor-pointer flex flex-col justify-between min-w-0"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12px] font-medium text-[#65716c]">{label}</span>
        <span className={`w-7 h-7 rounded-full grid place-items-center shrink-0 ${iconBg}`}>{icon}</span>
      </div>
      <div className="mt-2 text-[18px] sm:text-[20px] font-bold text-[#141c18] tabular tracking-tight break-words">
        {value}
      </div>
      <div className="text-[11px] text-[#65716c] mt-1.5 tabular truncate">{sub}</div>
    </button>
  )
}

function QuickTile({ icon, label, onClick }: { icon: React.ReactNode; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex flex-col items-center justify-center gap-1.5 py-3 px-2 rounded-xl border border-[#E3E8E5] bg-[#F8FAF9] hover:border-[#316e4d] hover:bg-[#EAF3EE]/60 text-[#141c18] text-[12px] font-semibold transition-colors cursor-pointer"
    >
      <span className="text-[#316e4d]">{icon}</span>
      <span>{label}</span>
    </button>
  )
}
