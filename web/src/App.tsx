import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import {
  ArrowLeft,
  BookOpen,
  Calendar,
  CheckCircle2,
  ClipboardList,
  DollarSign,
  Download,
  GraduationCap,
  KeyRound,
  LayoutDashboard,
  Link2,
  LogOut,
  Package,
  Plus,
  Receipt,
  Search,
  Settings as SettingsIcon,
  ShieldCheck,
  UserCog,
  Users,
  Wallet,
  Banknote,
  CircleDollarSign,
  UserMinus,
} from 'lucide-react'
import {
  api,
  AuditEvent,
  type AppNotification,
  type NotificationList,
  Announcement,
  AvailabilitySlot,
  ClassGroup,
  ClassSchedule,
  Cycle,
  DashboardSummary,
  ExamScore,
  Fee,
  Invoice,
  Lesson,
  PackageTemplate,
  OpenMakeup,
  ParentLink,
  Participation,
  Payout,
  Report,
  Settings,
  Student,
  User,
} from './api'
import { Badge, Button, fmtNum, FormSection, Input, ListRow, NumberInput, PageHeader, PageTabs, Paged, PasswordInput, RowAction, SectionAdd, Panel, Select, StatCards, SubTabBar, WIB_TZ, wibDateKey, wibTodayYMD } from './components/ui'
import { attendanceDueLessons, DashboardHome, invoicesToChase } from './components/DashboardHome'
import { PhoneNav, Sidebar, TopBar, type NavGroup } from './components/Shell'
import { ScheduleCalendar } from './components/ScheduleCalendar'
import { StudentDetail, StudentList, type CycleHandlers, type StudentFilter } from './components/StudentPages'
import { BackLink, FormModal, FormPage, HeaderActions, MoreMenu, useIsPhone, type MenuAction } from './components/FormLayer'
import { LoginPage } from './components/LoginPage'
import { DateTimePicker, TimePicker } from './components/DateTimePicker'

type Tab = 'dashboard' | 'students' | 'classes' | 'lessons' | 'finance' | 'settings'
type SubTab = 'lessons' | 'reports' | 'scores' | 'availability' | 'students' | 'links' | 'invoices' | 'fees' | 'settings' | 'teachers' | 'audit'

const VALID_TABS: Tab[] = ['dashboard', 'students', 'classes', 'lessons', 'finance', 'settings']

function defaultSubForTab(tab: Tab): SubTab {
  if (tab === 'finance') return 'invoices'
  if (tab === 'students') return 'students'
  if (tab === 'settings') return 'settings'
  return 'lessons'
}

/** Halaman form: /classes/baru, /lessons/baru, /students/daftar, /students/<id>/ubah, /students/<id>/paket, /classes/<id>/siswa. */
type FormAction = 'baru' | 'daftar' | 'ubah' | 'paket' | 'siswa'
const LIST_FORMS: Partial<Record<Tab, FormAction>> = { classes: 'baru', lessons: 'baru', students: 'daftar' }
const DETAIL_FORMS: Partial<Record<Tab, FormAction[]>> = { students: ['ubah', 'paket'], classes: ['siswa'] }

/** `detail` berisi id untuk halaman detail: /lessons/<id>, /classes/<id>, dan /students/<id>. */
function resolveRouteFromPath(): { tab: Tab; sub: SubTab; detail: string | null; action: FormAction | null } {
  const [seg, id, form] = (window.location.pathname.replace(/^\/+|\/+$/g, '') || window.location.hash.replace('#', '')).split('/')
  const at = (tab: Tab, sub: SubTab) => ({ tab, sub, detail: null, action: null })
  if (seg === 'reports') return at('lessons', 'reports')
  if (seg === 'packages') return at('classes', 'lessons')
  if (seg === 'invoices') return at('finance', 'invoices')
  if (seg === 'fees') return at('finance', 'fees')
  if (seg === 'teachers') return at('settings', 'teachers')
  if (VALID_TABS.includes(seg as Tab)) {
    const tab = seg as Tab
    const sub = defaultSubForTab(tab)
    if (!id || !['lessons', 'classes', 'students'].includes(tab)) return { tab, sub, detail: null, action: null }
    if (id === LIST_FORMS[tab]) return { tab, sub, detail: null, action: id as FormAction }
    return { tab, sub, detail: id, action: DETAIL_FORMS[tab]?.find((f) => f === form) ?? null }
  }
  return at('dashboard', 'lessons')
}

// Remembers only that someone was signed in here, never who or with what token.
const SESSION_FLAG = 'bimbel:had-session'
const hadSession = () => {
  try {
    return localStorage.getItem(SESSION_FLAG) === '1'
  } catch {
    return false
  }
}
const markSession = (on: boolean) => {
  try {
    if (on) localStorage.setItem(SESSION_FLAG, '1')
    else localStorage.removeItem(SESSION_FLAG)
  } catch {
    // Storage can be blocked; the notice is optional.
  }
}

const rp = (n: number) => 'Rp ' + fmtNum(n)
const num = (fd: FormData, name: string, fallback = 0) => {
  const digits = String(fd.get(name) || '').replace(/\D/g, '')
  return digits === '' ? fallback : Number(digits)
}
const fmtDate = (iso: string) =>
  new Date(iso).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short', timeZone: WIB_TZ })
const serviceLabel = (v: string) => (v === 'GROUP' ? 'Kelompok' : v === 'PRIVATE' ? 'Privat' : v)
// Honor guru nominal tetap per siswa per sesi: default dari pengaturan.
const defaultFee = (settings: Settings | null, service: string) =>
  service === 'PRIVATE' ? settings?.privateFee ?? 0 : settings?.groupFee ?? 0
// Baca input nominal opsional: kosong = undefined (backend pakai default),
// terisi (termasuk 0) = nilai eksplisit pilihan owner.
const optNum = (fd: FormData, name: string) => {
  const raw = String(fd.get(name) ?? '').trim()
  return raw === '' ? undefined : num(fd, name)
}
const feeValid = (fee: number | undefined) => fee === undefined || (fee >= 0 && fee <= 10000000)
const roleLabel = (v: string) => (v === 'OWNER' ? 'Pemilik' : v === 'ADMIN' ? 'Admin / Staf' : v === 'TEACHER' ? 'Guru' : v)
const reportStatusLabel = (v: Report['status']) =>
  v === 'APPROVED' ? 'Disetujui' : v === 'SUBMITTED' ? 'Menunggu Review' : v === 'REVISION' ? 'Perlu Revisi' : 'Draft'
const cycleStateLabel = (v: string) => {
  const map: Record<string, string> = {
    ACTIVE: 'Aktif',
    PAID: 'Lunas',
    UNPAID: 'Belum Lunas',
    WAITING_PAYMENT: 'Menunggu Pembayaran',
    COMPLETED: 'Selesai',
    FINISHED: 'Habis',
    EXPIRED: 'Kedaluwarsa',
    CANCELLED: 'Dibatalkan',
  }
  return map[v] || v
}
const errMsg = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback)
const EXAM_TYPE_LABEL: Record<string, string> = { ULANGAN: 'Ulangan', UTS: 'UTS', UAS: 'UAS', TRY_OUT: 'Try Out' }
const fmtShortDate = (ymd: string) => {
  const d = new Date(ymd + 'T00:00:00')
  return Number.isNaN(d.getTime()) ? ymd : d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })
}
const waUrl = (phone: string, text: string) => {
  const digits = phone.replace(/\D/g, '')
  const intl = digits.startsWith('0') ? '62' + digits.slice(1) : digits
  return `https://wa.me/${intl}?text=${encodeURIComponent(text)}`
}
// Urutan tampil Senin..Minggu; nilai mengikuti konvensi backend (0=Minggu..6=Sabtu).
// Jenjang siswa dari paling awal; TK sebelum SD.
const STUDENT_LEVELS = ['TK', 'SD 1', 'SD 2', 'SD 3', 'SD 4', 'SD 5', 'SD 6', 'SMP 7', 'SMP 8', 'SMP 9', 'SMA 10', 'SMA 11', 'SMA 12', 'Umum']
const DAY_CHIPS: Array<{ value: number; label: string; short: string }> = [
  { value: 1, label: 'Senin', short: 'Sen' },
  { value: 2, label: 'Selasa', short: 'Sel' },
  { value: 3, label: 'Rabu', short: 'Rab' },
  { value: 4, label: 'Kamis', short: 'Kam' },
  { value: 5, label: 'Jumat', short: 'Jum' },
  { value: 6, label: 'Sabtu', short: 'Sab' },
  { value: 0, label: 'Minggu', short: 'Min' },
]
/** Pilihan hari rutin, sama di semua form: nama pendek di HP, lengkap di layar lebar. */
function DayPicker({
  label,
  value,
  onToggle,
  children,
}: {
  label: string
  value: number[]
  onToggle: (day: number) => void
  children?: ReactNode
}) {
  return (
    <div className="space-y-1.5 sm:col-span-full">
      <span className="block text-[14px] font-medium text-[#59665f]">{label}</span>
      <div className="flex flex-wrap gap-1.5">
        {DAY_CHIPS.map((d) => {
          const active = value.includes(d.value)
          return (
            <button
              key={d.value}
              type="button"
              aria-pressed={active}
              title={d.label}
              onClick={() => onToggle(d.value)}
              className={`h-10 min-w-[52px] cursor-pointer rounded-xl border px-3 text-[14px] font-semibold transition-colors ${
                active
                  ? 'border-[#1f5d40] bg-[#1f5d40] text-white'
                  : 'border-[#cbd5cf] bg-white text-[#4C5751] hover:border-[#1f5d40]/60'
              }`}
            >
              <span className="sm:hidden">{d.short}</span>
              <span className="max-sm:hidden">{d.label}</span>
            </button>
          )
        })}
      </div>
      {children}
    </div>
  )
}
const toggleIn = (list: number[], v: number) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v])

/** Hari (0=Minggu..6=Sabtu) dari tanggal YYYY-MM-DD, dihitung sebagai tanggal kalender murni. */
const dowOfYMD = (ymd: string) => {
  const [y, m, d] = ymd.split('-').map(Number)
  return new Date(Date.UTC(y, (m || 1) - 1, d || 1)).getUTCDay()
}
/** Format instant ke "YYYY-MM-DDTHH:mm" menurut Asia/Jakarta (untuk nilai DateTimePicker). */
const wibLocalInput = (iso: string) =>
  new Date(iso).toLocaleString('sv-SE', { timeZone: WIB_TZ }).replace(' ', 'T').slice(0, 16)

export default function App() {
  const [user, setUser] = useState<User | null>(null)
  const [authChecked, setAuthChecked] = useState(false)
  const [loginNotice, setLoginNotice] = useState('')
  const [err, setErr] = useState('')
  const [loadingData, setLoadingData] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [toast, setToast] = useState<string | null>(null)
  const [tab, setTab] = useState<Tab>(() => resolveRouteFromPath().tab)
  const [subTab, setSubTab] = useState<SubTab>(() => resolveRouteFromPath().sub)
  // Detail yang diminta lewat URL (muat ulang, tautan, tombol Back) dan datanya belum dimuat.
  const [routeDetail, setRouteDetail] = useState<string | null>(() => resolveRouteFromPath().detail)
  const [routeAction, setRouteAction] = useState<FormAction | null>(() => resolveRouteFromPath().action)
  const routePending = !!(routeDetail || routeAction)
  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(null)
  const [studentFilter, setStudentFilter] = useState<StudentFilter>('ALL')
  const detailOriginRef = useRef<{ tab: Tab; sub: SubTab; scrollY: number } | null>(null)
  const [showCreate, setShowCreate] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [pwOpen, setPwOpen] = useState(false)
  const [oldPw, setOldPw] = useState('')
  const [newPw, setNewPw] = useState('')

  const [summary, setSummary] = useState<DashboardSummary | null>(null)
  const [notifications, setNotifications] = useState<NotificationList>({ items: [], unread: 0 })
  const [settings, setSettings] = useState<Settings | null>(null)
  const [students, setStudents] = useState<Student[]>([])
  const [cycles, setCycles] = useState<Cycle[]>([])
  const [invoices, setInvoices] = useState<Invoice[]>([])
  const [teachers, setTeachers] = useState<User[]>([])
  const [classes, setClasses] = useState<ClassGroup[]>([])
  const [packages, setPackages] = useState<PackageTemplate[]>([])
  const [lessons, setLessons] = useState<Lesson[]>([])
  const [reports, setReports] = useState<Report[]>([])
  const [fees, setFees] = useState<Fee[]>([])
  const [payouts, setPayouts] = useState<Payout[]>([])
  const [parentLinks, setParentLinks] = useState<ParentLink[]>([])
  const [auditEvents, setAuditEvents] = useState<AuditEvent[]>([])
  const [announcements, setAnnouncements] = useState<Announcement[]>([])
  const [examScores, setExamScores] = useState<ExamScore[]>([])
  const [announceWaStudentId, setAnnounceWaStudentId] = useState('')
  const [classTabFilter, setClassTabFilter] = useState<'ACTIVE' | 'ARCHIVED'>('ACTIVE')
  const [newClassDays, setNewClassDays] = useState<number[]>([1, 4])
  const [addScheduleOpen, setAddScheduleOpen] = useState(false)
  const [newScheduleDays, setNewScheduleDays] = useState<number[]>([1, 4])
  const [editingSchedule, setEditingSchedule] = useState<ClassSchedule | null>(null)
  const [editScheduleDays, setEditScheduleDays] = useState<number[]>([])
  const [enrollModal, setEnrollModal] = useState<{ student?: Student; classGroup?: ClassGroup; mode: 'GROUP' | 'PRIVATE' } | null>(null)
  const [enrollDays, setEnrollDays] = useState<number[]>([1, 4])
  const [enrollClassId, setEnrollClassId] = useState('')
  const [stopModal, setStopModal] = useState<{ cycle: Cycle; studentName: string } | null>(null)
  const [trialOpen, setTrialOpen] = useState(false)
  const [transferCycleModal, setTransferCycleModal] = useState<{ cycle: Cycle; studentName: string } | null>(null)
  const [transferToClassId, setTransferToClassId] = useState('')
  const [bulkWaInvoicesOpen, setBulkWaInvoicesOpen] = useState(false)
  const [bulkWaLessonsOpen, setBulkWaLessonsOpen] = useState(false)
  const [sentWaKeys, setSentWaKeys] = useState<string[]>([])
  const [editingStudent, setEditingStudent] = useState<Student | null>(null)
  const [editingTeacher, setEditingTeacher] = useState<User | null>(null)
  const [holidayOpen, setHolidayOpen] = useState(false)
  // Pop-up form yang tidak membawa data; hanya satu yang bisa terbuka.
  const [popup, setPopup] = useState<'participant' | 'remind' | 'score' | 'announcement' | 'payout' | null>(null)
  const [transferTeacher, setTransferTeacher] = useState<User | null>(null)
  const [resetPwUser, setResetPwUser] = useState<User | null>(null)

  const [selectedLesson, setSelectedLesson] = useState<{
    lesson: Lesson
    participants: Participation[]
    reports: Report[]
  } | null>(null)
  const [reportTarget, setReportTarget] = useState<{ participationId: string; studentName: string; report?: Report } | null>(null)
  const [finishTopic, setFinishTopic] = useState('')
  const [finishTeacherId, setFinishTeacherId] = useState('')
  const [finishSubmit, setFinishSubmit] = useState(true)
  const [finishing, setFinishing] = useState(false)
  const [finishErr, setFinishErr] = useState('')
  const [lessonCycleIds, setLessonCycleIds] = useState<string[]>([])
  const [editLessonOpen, setEditLessonOpen] = useState(false)
  const [finishState, setFinishState] = useState<
    Record<string, { attendance: 'PRESENT' | 'IZIN' | 'ABSENT'; progress: string; understanding: string; notifiedAt: string }>
  >({})
  const [reviseTarget, setReviseTarget] = useState<Report | null>(null)
  const [makeups, setMakeups] = useState<OpenMakeup[]>([])
  const [makeupTarget, setMakeupTarget] = useState<OpenMakeup | null>(null)
  const [confirmPayInv, setConfirmPayInv] = useState<Invoice | null>(null)
  const [reportFilter, setReportFilter] = useState<'ALL' | 'SUBMITTED' | 'APPROVED' | 'DRAFT'>('ALL')
  const [lessonFilter, setLessonFilter] = useState<'ALL' | 'SCHEDULED' | 'COMPLETED'>('ALL')
  const [invoiceFilter, setInvoiceFilter] = useState<'UNPAID' | 'PAID' | 'ALL'>('UNPAID')
  const [feeView, setFeeView] = useState<'CYCLE' | 'FEES' | 'PAYOUTS'>('CYCLE')
  const [lessonQuery, setLessonQuery] = useState('')
  const [lessonDate, setLessonDate] = useState<string | null>(null)
  const [lessonTeacherFilter, setLessonTeacherFilter] = useState('')
  const [lessonSort, setLessonSort] = useState<'DATE_ASC' | 'DATE_DESC' | 'TITLE_ASC' | 'TEACHER_ASC'>('DATE_ASC')
  const [studentQuery, setStudentQuery] = useState('')
  const [invoiceFormErr, setInvoiceFormErr] = useState('')
  const [lessonFormErr, setLessonFormErr] = useState('')
  const [payoutTeacherId, setPayoutTeacherId] = useState('')
  const [selectedFeeIds, setSelectedFeeIds] = useState<string[]>([])
  const [wizardOpen, setWizardOpen] = useState(false)
  const [wizardMode, setWizardMode] = useState<'GROUP' | 'PRIVATE'>('GROUP')
  const [cycleTemplateId, setCycleTemplateId] = useState('')
  const [cycleService, setCycleService] = useState('')
  const [pkgService, setPkgService] = useState<'GROUP' | 'PRIVATE'>('GROUP')
  const [wizardErr, setWizardErr] = useState('')
  const [wizardDone, setWizardDone] = useState<{ studentName: string; phone: string; guardian: string; token: string; lessonsCreated: number; hasInvoice: boolean; warnings: string[] } | null>(null)
  const [selectedClass, setSelectedClass] = useState<{
    cls: ClassGroup
    members: Array<{ id: string; studentId: string; studentName: string; level: string; active: boolean }>
  } | null>(null)
  const [generatedLink, setGeneratedLink] = useState('')
  const [pendingWaUrl, setPendingWaUrl] = useState('')
  const [busy, setBusy] = useState<Record<string, boolean>>({})
  const busyRef = useRef<Set<string>>(new Set())
  const dirtyFormsRef = useRef<Set<string>>(new Set())
  const markDirty = (key: string) => dirtyFormsRef.current.add(key)
  const clearDirty = (key?: string) => {
    if (key) dirtyFormsRef.current.delete(key)
    else dirtyFormsRef.current.clear()
  }
  const refreshSeqRef = useRef(0)
  const openLessonSeqRef = useRef(0)
  const [confirmAction, setConfirmAction] = useState<{
    title: string
    body: string
    confirmLabel: string
    danger?: boolean
    run: () => Promise<void>
  } | null>(null)
  const [confirmErr, setConfirmErr] = useState('')
  const [modalErr, setModalErr] = useState('')
  const [confirmPayCycle, setConfirmPayCycle] = useState<Cycle | null>(null)
  const [renewTarget, setRenewTarget] = useState<{ cycle: Cycle; studentName: string } | null>(null)
  const [duplicateTarget, setDuplicateTarget] = useState<Lesson | null>(null)
  const [editingPackage, setEditingPackage] = useState<PackageTemplate | null>(null)
  const [selectedMemberIds, setSelectedMemberIds] = useState<string[]>([])
  const [lessonStartAt, setLessonStartAt] = useState(() => `${wibTodayYMD(1)}T15:00`)
  const [lessonDays, setLessonDays] = useState<number[]>(() => [dowOfYMD(wibTodayYMD(1))])
  const [lessonDaysTouched, setLessonDaysTouched] = useState(false)
  const [lessonWeeks, setLessonWeeks] = useState('1')
  const [lessonTeacherId, setLessonTeacherId] = useState('')
  const [lessonWarnings, setLessonWarnings] = useState<string[]>([])
  const [availability, setAvailability] = useState<AvailabilitySlot[]>([])
  const [availDraft, setAvailDraft] = useState<
    Array<{ dayOfWeek: number; startTime: string; endTime: string; note: string }>
  >([])
  const [availDirty, setAvailDirty] = useState(false)
  const [availErr, setAvailErr] = useState('')

  const withBusy = async (key: string, fn: () => Promise<void>): Promise<boolean> => {
    if (busyRef.current.has(key)) return false
    busyRef.current.add(key)
    setBusy((prev) => ({ ...prev, [key]: true }))
    try {
      await fn()
      return true
    } finally {
      busyRef.current.delete(key)
      setBusy((prev) => ({ ...prev, [key]: false }))
    }
  }

  const notify = useCallback((m: string) => setToast(m), [])

  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(null), 4000)
    return () => clearTimeout(timer)
  }, [toast])

  type RefreshKey =
    | 'summary' | 'settings' | 'students' | 'cycles' | 'teachers' | 'classes' | 'packages'
    | 'lessons' | 'availability' | 'reports' | 'fees' | 'payouts' | 'invoices' | 'parentLinks' | 'audit'
    | 'announcements' | 'examScores' | 'makeups'
  // Refresh parsial: hanya kelompok data terkait aksi yang dimuat ulang.
  // refreshAll (semua) tetap dipakai untuk aksi kompleks: wizard, finish sesi, tandai lunas.
  const runRefresh = useCallback(async (only: RefreshKey[] | null) => {
    const seq = ++refreshSeqRef.current
    if (!only) setLoadingData(true)
    try {
      type Task<T> = { key: RefreshKey; label: string; run: () => Promise<T>; apply: (v: T) => void }
      const tasks: Array<Task<unknown>> = [
        { key: 'summary', label: 'ringkasan', run: () => api.dashboard(), apply: (v) => setSummary(v as DashboardSummary) },
        { key: 'settings', label: 'pengaturan', run: () => api.settings(), apply: (v) => setSettings(v as Settings) },
        { key: 'students', label: 'siswa', run: () => api.students(), apply: (v) => setStudents((v as Student[]) || []) },
        { key: 'cycles', label: 'paket', run: () => api.cycles(), apply: (v) => setCycles((v as Cycle[]) || []) },
        { key: 'teachers', label: 'guru', run: () => api.users(), apply: (v) => setTeachers((v as User[]) || []) },
        { key: 'classes', label: 'kelas', run: () => api.classes(), apply: (v) => setClasses((v as ClassGroup[]) || []) },
        { key: 'packages', label: 'pilihan paket', run: () => api.packages(), apply: (v) => setPackages((v as PackageTemplate[]) || []) },
        { key: 'lessons', label: 'jadwal', run: () => api.lessons(), apply: (v) => setLessons((v as Lesson[]) || []) },
        {
          key: 'availability',
          label: 'jadwal kosong',
          run: () => api.availability(),
          apply: (v) => setAvailability((v as AvailabilitySlot[]) || []),
        },
        { key: 'reports', label: 'laporan', run: () => api.reports(), apply: (v) => setReports((v as Report[]) || []) },
        { key: 'announcements', label: 'pengumuman', run: () => api.announcements(), apply: (v) => setAnnouncements((v as Announcement[]) || []) },
        { key: 'examScores', label: 'nilai ujian', run: () => api.examScores(), apply: (v) => setExamScores((v as ExamScore[]) || []) },
      ]
      if (user?.role === 'OWNER' || user?.role === 'TEACHER') {
        tasks.push(
          { key: 'fees', label: 'honor', run: () => api.fees(), apply: (v) => setFees((v as Fee[]) || []) },
          { key: 'payouts', label: 'pembayaran honor', run: () => api.payouts(), apply: (v) => setPayouts((v as Payout[]) || []) },
        )
      }
      if (user?.role === 'OWNER' || user?.role === 'ADMIN') {
        tasks.push({ key: 'makeups', label: 'sesi pengganti', run: () => api.makeups(), apply: (v) => setMakeups((v as OpenMakeup[]) || []) })
        tasks.push({ key: 'parentLinks', label: 'tautan wali', run: () => api.parentLinks(), apply: (v) => setParentLinks((v as ParentLink[]) || []) })
      }
      if (user?.role === 'OWNER') {
        tasks.push(
          { key: 'invoices', label: 'tagihan', run: () => api.invoices(), apply: (v) => setInvoices((v as Invoice[]) || []) },
          { key: 'audit', label: 'audit', run: () => api.audit(), apply: (v) => setAuditEvents((v as AuditEvent[]) || []) },
        )
      } else if (!only) {
        setInvoices([])
        if (user?.role !== 'ADMIN') setParentLinks([])
        setAuditEvents([])
      }
      const activeTasks = only ? tasks.filter((t) => only.includes(t.key)) : tasks
      const results = await Promise.allSettled(activeTasks.map((t) => t.run()))
      if (seq !== refreshSeqRef.current) return
      const failed: string[] = []
      results.forEach((r, i) => {
        if (r.status === 'fulfilled') activeTasks[i].apply(r.value)
        else failed.push(activeTasks[i].label)
      })
      if (failed.length > 0) {
        setLoadError(`Sebagian data gagal dimuat (${failed.join(', ')}). Data lain tetap diperbarui.`)
      } else {
        setLoadError('')
      }
    } finally {
      if (seq === refreshSeqRef.current) setLoadingData(false)
    }
  }, [user?.role])
  const refreshAll = useCallback(() => runRefresh(null), [runRefresh])
  const refreshSome = useCallback((keys: RefreshKey[]) => runRefresh(keys), [runRefresh])

  useEffect(() => {
    api
      .me()
      .then((res) => setUser(res.user))
      .catch(() => setUser(null))
      .finally(() => setAuthChecked(true))
  }, [])

  useEffect(() => {
    if (user) refreshAll()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user])

  // Notifikasi dimuat ulang tiap menit dan saat aplikasi dibuka kembali.
  const loadNotifications = useCallback(() => {
    api
      .notifications()
      .then(setNotifications)
      .catch(() => {})
  }, [])
  useEffect(() => {
    if (!user) return
    loadNotifications()
    const timer = window.setInterval(loadNotifications, 60_000)
    const onVisible = () => document.visibilityState === 'visible' && loadNotifications()
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [user, loadNotifications])

  useEffect(() => {
    const onUnauthorized = () => {
      resetSessionState()
      setUser(null)
      // A first visit also gets a 401; only mention an expired session if there was one.
      setErr('')
      setLoginNotice(hadSession() ? 'Sesi kamu sudah berakhir. Silakan masuk lagi.' : '')
    }
    window.addEventListener('bimbel:unauthorized', onUnauthorized)
    return () => window.removeEventListener('bimbel:unauthorized', onUnauthorized)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const openDetailId =
    routeDetail ??
    (tab === 'lessons'
      ? selectedLesson?.lesson.id
      : tab === 'classes'
        ? selectedClass?.cls.id
        : tab === 'students'
          ? selectedStudentId
          : undefined)
  // Form panjang punya halaman dan alamat sendiri; form pendek memakai pop-up.
  const canManage = user?.role !== 'TEACHER'
  const phone = useIsPhone()
  const openForm: FormAction | null =
    routeAction ??
    (!canManage
      ? null
      : tab === 'students'
        ? wizardOpen
          ? 'daftar'
          : !selectedStudentId
            ? null
            : editingStudent
              ? 'ubah'
              : enrollModal
                ? 'paket'
                : null
        : tab === 'classes'
          ? selectedClass
            ? enrollModal && 'siswa'
            : showCreate
              ? 'baru'
              : null
          : tab === 'lessons' && subTab === 'lessons' && !selectedLesson && showCreate
            ? 'baru'
            : null)
  const currentPath = '/' + [tab, openDetailId, openForm].filter(Boolean).join('/')
  useEffect(() => {
    // Di HP form panjang muncul sebagai lembar di atas halaman, jadi posisi gulir dibiarkan.
    if (openForm && !phone) window.scrollTo(0, 0)
  }, [openForm, phone])
  useEffect(() => {
    if (window.location.pathname !== currentPath || window.location.hash) {
      window.history.pushState(null, '', currentPath)
    }
  }, [currentPath])

  // Diisi ulang tiap render di bawah, supaya penanganan tombol Back memakai state terbaru.
  const onPopRef = useRef<() => void>(() => {})
  useEffect(() => {
    const onPop = () => onPopRef.current()
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  useEffect(() => {
    if (!user || !routePending) return
    // summary terisi bersamaan dengan daftar kelas dan siswa.
    if (!summary && !(tab === 'lessons' && routeDetail)) return
    const action = canManage ? routeAction : null
    if (!routeDetail) {
      setRouteAction(null)
      if (action === 'daftar') openWizard()
      else if (action && tab === 'lessons') openLessonCreate()
      else if (action) openClassCreate()
    } else if (tab === 'lessons') {
      openLesson(routeDetail)
    } else if (tab === 'students') {
      setRouteDetail(null)
      setRouteAction(null)
      const student = students.find((x) => x.id === routeDetail)
      if (!student) {
        setErr('Siswa tidak ditemukan.')
        return
      }
      setSelectedStudentId(student.id)
      if (action === 'ubah') setEditingStudent(student)
      else if (action === 'paket') openEnroll(student)
    } else {
      const cls = classes.find((c) => c.id === routeDetail)
      if (cls) {
        openClassMembers(cls).then(() => {
          if (action) openEnrollToClass(cls)
          setRouteAction(null)
        })
      } else {
        setRouteDetail(null)
        setRouteAction(null)
        setErr('Kelas tidak ditemukan.')
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, routeDetail, routeAction, tab, summary])

  // Anggota kelas yang sedang dibuka ikut segar setelah daftar kelas dimuat ulang.
  useEffect(() => {
    const cls = selectedClass && classes.find((c) => c.id === selectedClass.cls.id)
    if (cls && cls !== selectedClass.cls) openClassMembers(cls)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [classes])

  // Draft jadwal kosong guru mengikuti data server selama belum diubah manual.
  useEffect(() => {
    if (user?.role === 'TEACHER' && !availDirty) {
      setAvailDraft(
        availability
          .filter((a) => a.teacherId === user.id)
          .map((a) => ({ dayOfWeek: a.dayOfWeek, startTime: a.startTime, endTime: a.endTime, note: a.note || '' })),
      )
    }
  }, [availability, user, availDirty])

  useEffect(() => {
    if (user?.role === 'TEACHER' && tab === 'settings') {
      setTab('dashboard')
    }
  }, [user, tab])

  const handleLogin = async (email: string, password: string, remember: boolean) => {
    setErr('')
    setLoginNotice('')
    await withBusy('login', async () => {
      try {
        resetSessionState()
        const res = await api.login(email, password, remember)
        markSession(true)
        setUser(res.user)
      } catch (e: unknown) {
        setErr(errMsg(e, 'Login gagal'))
      }
    })
  }

  const resetSessionState = () => {
    refreshSeqRef.current++
    openLessonSeqRef.current++
    setSelectedLesson(null)
    setSelectedClass(null)
    setSelectedStudentId(null)
    setStudentFilter('ALL')
    setRouteDetail(null)
    setRouteAction(null)
    setPopup(null)
    setEnrollModal(null)
    clearDirty()
    setReportTarget(null)
    setGeneratedLink('')
    setPendingWaUrl('')
    setSummary(null)
    setSettings(null)
    setStudents([])
    setCycles([])
    setInvoices([])
    setTeachers([])
    setClasses([])
    setPackages([])
    setLessons([])
    setReports([])
    setFees([])
    setPayouts([])
    setParentLinks([])
    setAuditEvents([])
    setEditingStudent(null)
    setEditingTeacher(null)
    setTab('dashboard')
    setSubTab('lessons')
    setShowCreate(false)
    setSearchQuery('')
    setStudentQuery('')
    setLessonQuery('')
    setLessonFilter('ALL')
    setReportFilter('ALL')
    setFinishTopic('')
    setFinishState({})
    setFinishErr('')
    setFinishSubmit(true)
    setLessonCycleIds([])
    setEditLessonOpen(false)
    setReviseTarget(null)
    setMakeups([])
    setMakeupTarget(null)
    setConfirmPayInv(null)
    setConfirmPayCycle(null)
    setRenewTarget(null)
    setDuplicateTarget(null)
    setEditingPackage(null)
    setSelectedMemberIds([])
    setLessonStartAt(`${wibTodayYMD(1)}T15:00`)
    setLessonDays([dowOfYMD(wibTodayYMD(1))])
    setLessonDaysTouched(false)
    setLessonWeeks('1')
    setLessonTeacherId('')
    setLessonWarnings([])
    setAvailability([])
    setAvailDraft([])
    setAvailDirty(false)
    setAvailErr('')
    setConfirmAction(null)
    setConfirmErr('')
    setModalErr('')
    setInvoiceFormErr('')
    setLessonFormErr('')
    setPayoutTeacherId('')
    setSelectedFeeIds([])
    setWizardOpen(false)
    setWizardErr('')
    setWizardDone(null)
    setResetPwUser(null)
    setPwOpen(false)
    setOldPw('')
    setNewPw('')
    setLoadError('')
    setBusy({})
    busyRef.current.clear()
  }

  const handleLogout = async () => {
    await withBusy('logout', async () => {
      try {
        await api.logout()
      } catch {
        // Tetap keluar secara lokal walau server tidak terjangkau.
      } finally {
        markSession(false)
        resetSessionState()
        setUser(null)
        setErr('')
        setLoginNotice('')
      }
    })
  }

  const handleChangePw = async (e: React.FormEvent) => {
    e.preventDefault()
    if (newPw.length < 12) {
      setModalErr('Kata sandi baru minimal 12 karakter.')
      return
    }
    setModalErr('')
    await withBusy('changePw', async () => {
    try {
      const res = await fetch('/api/auth/password', {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword: oldPw, newPassword: newPw }),
      })
      const data = await res.json().catch(() => ({}))
      if (res.status === 401) window.dispatchEvent(new CustomEvent('bimbel:unauthorized'))
      if (!res.ok) throw new Error(data.error || 'Gagal mengganti kata sandi')
      setPwOpen(false)
      setOldPw('')
      setNewPw('')
      notify('Kata sandi berhasil diperbarui')
    } catch (ex: unknown) {
      setModalErr(errMsg(ex, 'Gagal mengganti kata sandi'))
    }
    })
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (confirmAction) setConfirmAction(null)
      else if (confirmPayInv) setConfirmPayInv(null)
      else if (confirmPayCycle) setConfirmPayCycle(null)
      else if (renewTarget) setRenewTarget(null)
      else if (transferCycleModal) setTransferCycleModal(null)
      else if (stopModal) setStopModal(null)
      else if (duplicateTarget) setDuplicateTarget(null)
      else if (editingPackage) setEditingPackage(null)
      else if (reviseTarget) setReviseTarget(null)
      else if (reportTarget) setReportTarget(null)
      else if (pwOpen) setPwOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [confirmAction, confirmPayInv, confirmPayCycle, renewTarget, transferCycleModal, stopModal, duplicateTarget, editingPackage, reviseTarget, reportTarget, pwOpen])

  if (!authChecked) {
    return <div className="min-h-screen flex items-center justify-center text-sm text-[#5d6b63]">Memuat ruang kerja...</div>
  }

  if (!user) {
    return (
      <LoginPage busy={!!busy.login} error={err} notice={loginNotice} onLogin={handleLogin} />
    )
  }

  const isOwner = user.role === 'OWNER'
  const isStaff = user.role === 'OWNER' || user.role === 'ADMIN'
  // Tab halaman tiap menu yang punya beberapa bagian.
  const goSub = (id: string) => {
    setSubTab(id as SubTab)
    setShowCreate(false)
  }
  const studentTabs = (
    <PageTabs
      items={[{ id: 'students', label: 'Siswa' }, ...(isStaff ? [{ id: 'links', label: 'Wali' }] : [])]}
      active={subTab}
      onChange={goSub}
    />
  )
  const lessonTabs = (
    <PageTabs
      items={[
        { id: 'lessons', label: 'Jadwal' },
        { id: 'scores', label: 'Nilai', count: isStaff ? examScores.filter((x) => x.status === 'PENDING').length : 0 },
        { id: 'availability', label: 'Jam Kosong' },
      ]}
      active={subTab}
      onChange={goSub}
    />
  )
  const settingsTabs = (
    <PageTabs
      items={[
        { id: 'settings', label: 'Aturan' },
        { id: 'audit', label: 'Audit Log' },
      ]}
      active={subTab}
      onChange={goSub}
    />
  )
  const firstName = user.name || 'Admin'

  const chaseCount = isOwner ? invoicesToChase(invoices).length : 0
  // Guru melihat laporan yang harus ia kerjakan; Pemilik/Admin yang harus ditinjau.
  const reportCount = reports.filter((r) =>
    isStaff ? r.status === 'SUBMITTED' : r.status === 'DRAFT' || r.status === 'REVISION',
  ).length
  const sideNav: NavGroup[] = [
    {
      title: 'Operasional',
      items: [
        { label: 'Beranda', onClick: () => switchTab('dashboard'), icon: LayoutDashboard, active: tab === 'dashboard' },
        { label: 'Siswa', onClick: () => switchTab('students', 'students'), icon: GraduationCap, active: tab === 'students' },
        { label: 'Kelas', onClick: () => switchTab('classes'), icon: Users, active: tab === 'classes' },
        { label: 'Jadwal', onClick: () => switchTab('lessons', 'lessons'), icon: Calendar, active: tab === 'lessons' && subTab !== 'reports' },
        {
          label: 'Laporan',
          onClick: () => switchTab('lessons', 'reports'),
          icon: ClipboardList,
          active: tab === 'lessons' && subTab === 'reports',
          badge: reportCount,
        },
      ],
    },
    ...(isOwner
      ? [
          {
            title: 'Keuangan',
            items: [
              { label: 'Tagihan', onClick: () => switchTab('finance', 'invoices'), icon: Receipt, active: tab === 'finance' && subTab !== 'fees', badge: chaseCount },
              { label: 'Honor Guru', onClick: () => switchTab('finance', 'fees'), icon: Wallet, active: tab === 'finance' && subTab === 'fees' },
            ],
          },
          {
            title: 'Pengaturan',
            items: [
              { label: 'Guru & Admin', onClick: () => switchTab('settings', 'teachers'), icon: UserCog, active: tab === 'settings' && subTab === 'teachers' },
              { label: 'Aturan Bimbel', onClick: () => switchTab('settings', 'settings'), icon: SettingsIcon, active: tab === 'settings' && subTab !== 'teachers' },
            ],
          },
        ]
      : user.role === 'TEACHER'
        ? [
            {
              title: 'Keuangan',
              items: [{ label: 'Honor Saya', onClick: () => switchTab('finance', 'fees'), icon: Wallet, active: tab === 'finance' }],
            },
          ]
        : []),
  ]

  const attendanceDue = attendanceDueLessons(lessons)
  const bimbelName = settings?.name || 'Bimbel Agape'
  const account = {
    name: user.name,
    role: user.role === 'ADMIN' ? 'Admin' : roleLabel(user.role),
    loggingOut: !!busy.logout,
    onPassword: () => {
      setModalErr('')
      setPwOpen(true)
    },
    onLogout: handleLogout,
  }

  const confirmDiscard = (action: () => void) => {
    setConfirmErr('')
    setConfirmAction({
      title: 'Perubahan Belum Tersimpan',
      body: 'Ada perubahan form yang belum tersimpan. Buang perubahan dan lanjut?',
      confirmLabel: 'Buang Perubahan',
      danger: true,
      run: async () => action(),
    })
  }

  const guardLeave = (action: () => void) => {
    if (dirtyFormsRef.current.size === 0) {
      action()
      return
    }
    confirmDiscard(() => {
      clearDirty()
      action()
    })
  }

  /** Menutup pop-up hanya membuang isian pop-up itu; absen yang sedang diisi di belakangnya tetap ada. */
  const invoiceMenu = (inv: Invoice): MenuAction[] => [
                                  ...(inv.status === 'UNPAID'
                                    ? [
                                        ...(inv.proofUploadedAt
                                          ? [
                                              {
                                                label: 'Tandai Lunas',
                                                onSelect: () => {
                                                  setModalErr('')
                                                  setConfirmPayInv(inv)
                                                },
                                              },
                                              ...(inv.guardianPhone
                                                ? [{ label: 'Ingatkan via WA', onSelect: () => remindInvoiceWA(inv) }]
                                                : []),
                                            ]
                                          : []),
                                        { label: 'Kirim Tagihan', onSelect: () => sendInvoiceWA(inv) },
                                      ]
                                    : []),
                                  { label: 'Tautan Wali', onSelect: () => requestParentLink(inv.studentId, inv.studentName || 'Siswa') },
                                  ...(inv.status === 'UNPAID'
                                    ? [
                                        {
                                          label: 'Batalkan Tagihan',
                                          danger: true,
                                          onSelect: () => {
                                            setConfirmErr('')
                                            setConfirmAction({
                                              title: 'Batalkan Tagihan?',
                                              body: `Tagihan ${inv.invoiceNo} untuk ${inv.studentName} sebesar ${rp(inv.amount)} akan dibatalkan.`,
                                              confirmLabel: 'Ya, Batalkan',
                                              danger: true,
                                              run: async () => {
                                                await api.cancelInvoice(inv.id)
                                                notify(`Tagihan ${inv.invoiceNo} dibatalkan`)
                                                refreshSome(['invoices', 'summary', 'audit'])
                                              },
                                            })
                                          },
                                        },
                                      ]
                                    : []),
                                ]
  const shownInvoices = invoices.filter((i) => invoiceFilter === 'ALL' || i.status === invoiceFilter)
  const closeModal = (close: () => void) => {
    if (dirtyFormsRef.current.has('modal')) confirmDiscard(close)
    else close()
  }
  const modalProps = (close: () => void) => ({
    onClose: () => closeModal(close),
    onDirty: (dirty: boolean) => {
      if (dirty) markDirty('modal')
      else clearDirty('modal')
    },
  })

  const closeDetailState = () => {
    // Permintaan detail yang masih berjalan tidak boleh menarik pengguna kembali.
    openLessonSeqRef.current++
    setSelectedLesson(null)
    setSelectedClass(null)
    setSelectedStudentId(null)
    setEditingStudent(null)
    setEnrollModal(null)
    setWizardOpen(false)
    setRouteDetail(null)
    setRouteAction(null)
    setEditLessonOpen(false)
    setAddScheduleOpen(false)
    setMakeupTarget(null)
    setPopup(null)
  }

  /** Dipanggil sebelum halaman detail dibuka dari halaman lain. */
  const rememberOrigin = () => {
    if (!selectedLesson && !selectedClass && !selectedStudentId && !routePending && !wizardOpen) {
      detailOriginRef.current = { tab, sub: subTab, scrollY: window.scrollY }
    }
  }

  const switchTab = (next: Tab, nextSub?: SubTab) => {
    const leaving = next !== tab || (nextSub && nextSub !== subTab) || selectedLesson || selectedClass || selectedStudentId || openForm
    if (leaving && dirtyFormsRef.current.size > 0) {
      guardLeave(() => switchTab(next, nextSub))
      return
    }
    closeDetailState()
    setTab(next)
    setSubTab(nextSub ?? (next === 'finance' && !isOwner ? 'fees' : defaultSubForTab(next)))
    setShowCreate(false)
    setLessonCycleIds([])
    setErr('')
  }

  const backTarget = detailOriginRef.current ?? { tab, sub: defaultSubForTab(tab), scrollY: 0 }
  const backLabel =
    backTarget.tab === 'dashboard'
      ? 'Kembali ke Beranda'
      : backTarget.tab === 'classes'
        ? 'Kembali ke Kelas'
        : backTarget.tab === 'students'
          ? 'Kembali ke Siswa'
        : backTarget.tab === 'lessons' && backTarget.sub === 'lessons'
          ? 'Kembali ke Jadwal'
          : 'Kembali'
  const leaveDetail = () => {
    if (dirtyFormsRef.current.size > 0) {
      guardLeave(leaveDetail)
      return
    }
    switchTab(backTarget.tab, backTarget.sub)
    // Tunggu daftar tergambar lagi sebelum memulihkan posisi gulir.
    setTimeout(() => window.scrollTo(0, backTarget.scrollY), 0)
  }

  onPopRef.current = () => {
    const route = resolveRouteFromPath()
    const go = () => {
      closeDetailState()
      setShowCreate(false)
      setTab(route.tab)
      setSubTab(route.sub)
      setRouteDetail(route.detail)
      setRouteAction(route.action)
    }
    if (dirtyFormsRef.current.size > 0) {
      window.history.pushState(null, '', currentPath)
      guardLeave(go)
    } else {
      go()
    }
  }

  /** Siapkan form Buat Jadwal dari awal: besok 15.00 WIB, hari terpilih mengikuti tanggal mulai. */
  const resetLessonForm = (cycleIds: string[] = []) => {
    const startYMD = wibTodayYMD(1)
    setLessonStartAt(`${startYMD}T15:00`)
    setLessonDays([dowOfYMD(startYMD)])
    setLessonDaysTouched(false)
    setLessonWeeks('1')
    setLessonTeacherId(user?.id || '')
    setLessonCycleIds(cycleIds)
    setLessonFormErr('')
  }

  const openLessonCreate = (cycleIds: string[] = []) => {
    resetLessonForm(cycleIds)
    setShowCreate(true)
  }

  const openClassCreate = () => {
    setNewClassDays([1, 4])
    setShowCreate(true)
  }

  /** Pendaftaran siswa sekaligus paketnya, di halaman sendiri. */
  const openWizard = () => {
    rememberOrigin()
    closeDetailState()
    setWizardDone(null)
    setWizardErr('')
    setWizardMode(classes.some((c) => c.active && (c.schedules || []).length > 0) ? 'GROUP' : 'PRIVATE')
    setEnrollDays([1, 4])
    setTab('students')
    setSubTab('students')
    setShowCreate(false)
    setWizardOpen(true)
  }

  const navigateFromLegacy = (target: 'lessons' | 'invoices' | 'reports' | 'students' | 'fees' | 'packages', create = false) => {
    if (target === 'reports') switchTab('lessons', 'reports')
    else if (target === 'packages') switchTab('classes', 'lessons')
    else if (target === 'invoices') switchTab('finance', 'invoices')
    else if (target === 'fees') switchTab('finance', 'fees')
    else switchTab(target)
    if (create) {
      if (target === 'lessons') openLessonCreate()
      else if (target === 'packages') openClassCreate()
      else setShowCreate(true)
    }
  }

  const confirmDeleteLesson = (l: Lesson) => {
    setConfirmErr('')
    setConfirmAction({
      title: 'Hapus Sesi Permanen?',
      body: `Sesi "${l.title}" (${fmtDate(l.startsAt)}) beserta daftar peserta yang belum diabsen akan dihapus permanen. Jatah siklus siswa tidak berkurang.`,
      confirmLabel: 'Ya, Hapus Sesi',
      danger: true,
      run: async () => {
        await api.deleteLesson(l.id)
        notify('Sesi dihapus')
        if (selectedLesson?.lesson.id === l.id) {
          clearDirty()
          leaveDetail()
        }
        refreshSome(['lessons', 'summary', 'audit'])
      },
    })
  }

  /** Aksi sesi yang jarang dipakai. */
  const lessonActions = (l: Lesson): MenuAction[] => [
    {
      label: 'Duplikat',
      onSelect: () => {
        setModalErr('')
        setDuplicateTarget(l)
      },
    },
    ...(l.status === 'SCHEDULED'
      ? [
          {
            label: 'Batalkan Sesi',
            danger: true,
            onSelect: () => {
              setConfirmErr('')
              setConfirmAction({
                title: 'Batalkan Sesi?',
                body: `Sesi "${l.title}" akan dibatalkan.`,
                confirmLabel: 'Ya, Batalkan Sesi',
                danger: true,
                run: async () => {
                  await api.cancelLesson(l.id, 'Dibatalkan oleh pemilik')
                  notify('Sesi dibatalkan')
                  openLesson(l.id)
                  refreshSome(['lessons', 'makeups', 'summary', 'audit'])
                },
              })
            },
          },
        ]
      : []),
    ...(l.status !== 'COMPLETED' ? [{ label: 'Hapus Sesi', danger: true, onSelect: () => confirmDeleteLesson(l) }] : []),
  ]

  /** Buka halaman detail sesi, atau segarkan bila sesi itu sedang terbuka. `keepDraft` mempertahankan absen yang sedang diisi. */
  const openLesson = async (id: string, keepDraft = false) => {
    const refresh = selectedLesson?.lesson.id === id
    if (!refresh && dirtyFormsRef.current.size > 0) {
      guardLeave(() => openLesson(id))
      return
    }
    const seq = ++openLessonSeqRef.current
    try {
      const detail = await api.lessonDetail(id)
      if (seq !== openLessonSeqRef.current) return
      const blank = Object.fromEntries(
        (detail.participants || []).map((p) => [
          p.id,
          { attendance: 'PRESENT' as const, progress: '', understanding: 'Baik', notifiedAt: '' },
        ]),
      )
      if (!refresh) rememberOrigin()
      setTab('lessons')
      setSubTab('lessons')
      setSelectedClass(null)
      setSelectedStudentId(null)
      setSelectedLesson(detail)
      setRouteDetail(null)
      setShowCreate(false)
      if (keepDraft) {
        setFinishState((prev) => ({ ...blank, ...prev }))
      } else {
        clearDirty('finish')
        setEditLessonOpen(false)
        setFinishTopic('')
        setFinishTeacherId(detail.lesson.teacherId)
        setFinishErr('')
        setFinishSubmit(true)
        setFinishState(blank)
      }
      if (!refresh) window.scrollTo(0, 0)
    } catch (e: unknown) {
      if (seq !== openLessonSeqRef.current) return
      setRouteDetail(null)
      setErr(errMsg(e, 'Gagal membuka sesi'))
    }
  }

  const openNotification = (n: AppNotification) => {
    if (!n.readAt) {
      const readAt = new Date().toISOString()
      setNotifications((d) => ({
        items: d.items.map((x) => (x.id === n.id ? { ...x, readAt } : x)),
        unread: Math.max(0, d.unread - 1),
      }))
      api.readNotifications([n.id]).catch(() => {})
    }
    if (n.link === 'lesson' && n.linkId) openLesson(n.linkId)
    else if (n.link === 'student' && n.linkId) openStudent(n.linkId)
    else if (n.link === 'invoice') switchTab('finance', 'invoices')
    else if (n.link === 'honor') switchTab('finance', 'fees')
    else if (n.link === 'scores') switchTab('lessons', 'scores')
    else if (n.link === 'lessons') switchTab('lessons', 'lessons')
  }
  const readAllNotifications = () => {
    const readAt = new Date().toISOString()
    setNotifications((d) => ({ items: d.items.map((x) => (x.readAt ? x : { ...x, readAt })), unread: 0 }))
    api.readNotifications().catch(() => {})
  }

  const openStudent = (id: string) => {
    if (dirtyFormsRef.current.size > 0) {
      guardLeave(() => openStudent(id))
      return
    }
    rememberOrigin()
    closeDetailState()
    setTab('students')
    setSubTab('students')
    setShowCreate(false)
    setTrialOpen(false)
    setSelectedStudentId(id)
    window.scrollTo(0, 0)
  }

  const openClassMembers = async (cls: ClassGroup) => {
    const refresh = selectedClass?.cls.id === cls.id
    if (!refresh && dirtyFormsRef.current.size > 0) {
      guardLeave(() => openClassMembers(cls))
      return
    }
    const seq = ++openLessonSeqRef.current
    try {
      const members = await api.classMembers(cls.id)
      if (seq !== openLessonSeqRef.current) return
      if (!refresh) {
        rememberOrigin()
        setShowCreate(false)
        window.scrollTo(0, 0)
      }
      setSelectedMemberIds([])
      setSelectedClass({ cls, members: members || [] })
      setRouteDetail(null)
    } catch (e: unknown) {
      if (seq !== openLessonSeqRef.current) return
      setRouteDetail(null)
      setErr(errMsg(e, 'Gagal memuat anggota kelas'))
    }
  }

  const copyText = async (text: string, successMsg: string) => {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('clipboard tidak tersedia')
      await navigator.clipboard.writeText(text)
      notify(successMsg)
    } catch {
      setErr('Gagal menyalin otomatis. Salin manual tautan yang tampil di layar.')
    }
  }

  const createParentLinkAndShow = async (studentId: string) => {
    const res = await api.createParentLink(studentId)
    setGeneratedLink(`/p/${res.token}`)
    setPendingWaUrl('')
    refreshSome(['parentLinks','audit'])
    return res.token
  }

  /** Tautan wali permanen: get-or-create, token yang sama ditampilkan lagi tanpa mencabut yang lama. */
  const requestParentLink = (studentId: string, studentName: string) => {
    withBusy(`link-${studentId}`, async () => {
      try {
        await createParentLinkAndShow(studentId)
        notify(`Tautan wali ${studentName} siap disalin/dikirim`)
      } catch (e: unknown) {
        setErr(errMsg(e, 'Gagal membuat tautan wali'))
      }
    })
  }

  /** Ganti tautan: versi baru, tautan lama langsung tidak bisa dibuka. */
  const requestRotateParentLink = (studentId: string, studentName: string) => {
    setConfirmErr('')
    setConfirmAction({
      title: 'Ganti Tautan Wali?',
      body: `Tautan portal ${studentName} yang sekarang akan langsung tidak bisa dibuka lagi. Wali harus memakai tautan baru yang akan ditampilkan. Lanjutkan?`,
      confirmLabel: 'Ya, Ganti Tautan',
      danger: true,
      run: async () => {
        const res = await api.rotateParentLink(studentId)
        setGeneratedLink(`/p/${res.token}`)
        setPendingWaUrl('')
        notify(`Tautan wali ${studentName} diganti; kirim tautan baru ke wali`)
        refreshSome(['parentLinks', 'audit'])
      },
    })
  }

  const remindInvoiceWA = (inv: Invoice) => {
    if (!inv.guardianPhone) return
    const text = `Halo ${inv.guardianName || 'Bapak/Ibu'}, kami dari Bimbel Agape ingin mengingatkan tagihan ${inv.invoiceNo} untuk ${inv.studentName || 'siswa'} sebesar ${rp(inv.amount)} dengan jatuh tempo ${fmtShortDate(inv.dueDate)}. Mohon konfirmasinya bila sudah melakukan pembayaran. Terima kasih.`
    window.open(waUrl(inv.guardianPhone, text), '_blank', 'noopener,noreferrer')
  }

  const sendInvoiceWA = (inv: Invoice) => {
    // Tautan permanen get-or-create: tidak mencabut tautan yang sudah dipegang wali.
    const doSend = async () => {
      // Buka tab kosong selagi masih dalam konteks klik agar tidak diblokir popup blocker.
      const waTab = inv.guardianPhone ? window.open('about:blank', '_blank') : null
      try {
        const res = await api.createParentLink(inv.studentId)
        const link = `${window.location.origin}/p/${res.token}`
        const text = `Halo ${inv.guardianName || 'Bapak/Ibu'}, berikut rincian tagihan ${inv.invoiceNo} untuk ${inv.studentName} (${inv.cycleName}) sebesar ${rp(inv.amount)} jatuh tempo ${inv.dueDate}.\n\nDetail & instruksi transfer: ${link}`
        setGeneratedLink(`/p/${res.token}`)
        if (!inv.guardianPhone) {
          notify('Nomor HP wali kosong; salin tautan di kartu kanan bawah')
        } else if (waTab) {
          waTab.location.href = waUrl(inv.guardianPhone, text)
          setPendingWaUrl('')
        } else {
          setPendingWaUrl(waUrl(inv.guardianPhone, text))
          notify('Popup diblokir browser; klik tombol Kirim via WhatsApp di kartu tautan')
        }
        refreshSome(['parentLinks', 'audit'])
      } catch (e: unknown) {
        waTab?.close()
        setErr(errMsg(e, 'Gagal menyiapkan tautan tagihan'))
        throw e
      }
    }
    withBusy(`wa-${inv.id}`, async () => {
      try {
        await doSend()
      } catch {
        // error sudah ditampilkan
      }
    })
  }

  const q = searchQuery.trim().toLowerCase()
  const searchResults = q
    ? [
        ...students
          .filter((s) => s.name.toLowerCase().includes(q) || s.guardianName.toLowerCase().includes(q))
          .slice(0, 3)
          .map((s) => ({
            key: `stu-${s.id}`,
            label: s.name,
            sub: `Siswa · ${s.level} · Wali ${s.guardianName}`,
            onPick: () => {
              openStudent(s.id)
              setSearchQuery('')
            },
          })),
        ...lessons
          .filter((l) => l.title.toLowerCase().includes(q) || (l.teacherName || '').toLowerCase().includes(q))
          .slice(0, 3)
          .map((l) => ({
            key: `les-${l.id}`,
            label: l.title,
            sub: `Jadwal · ${fmtDate(l.startsAt)}`,
            onPick: () => {
              openLesson(l.id)
              setSearchQuery('')
            },
          })),
        ...(isOwner
          ? invoices
              .filter((i) => i.invoiceNo.toLowerCase().includes(q) || (i.studentName || '').toLowerCase().includes(q))
              .slice(0, 3)
              .map((i) => ({
                key: `inv-${i.id}`,
                label: `${i.invoiceNo} — ${i.studentName}`,
                sub: `Tagihan · ${rp(i.amount)} (${i.status === 'PAID' ? 'Lunas' : i.status === 'CANCELLED' ? 'Dibatalkan' : 'Belum Lunas'})`,
                onPick: () => {
                  switchTab('finance', 'invoices')
                  setSearchQuery('')
                },
              }))
          : []),
      ]
    : []

  // Ringkasan pola berulang form Buat Jadwal: minggu pertama hari sebelum tanggal mulai tidak dibuat.
  const lessonWeeksNum = Math.min(24, Math.max(0, Number(lessonWeeks.replace(/\D/g, '')) || 0))
  const lessonStartDow = dowOfYMD(lessonStartAt.slice(0, 10))
  const lessonSessionCount =
    lessonDays.length === 0 || lessonWeeksNum === 0
      ? 0
      : lessonWeeksNum * lessonDays.length - lessonDays.filter((d) => d < lessonStartDow).length
  const lessonTeacherName = teachers.find((t) => t.id === lessonTeacherId)?.name || 'guru terpilih'
  const availForDay = (teacherId: string, day: number) =>
    availability
      .filter((a) => a.teacherId === teacherId && a.dayOfWeek === day)
      .sort((a, b) => a.startTime.localeCompare(b.startTime))

  // Peserta yang absennya bisa diisi sekarang; yang ditahan (attendanceLocked)
  // dilengkapi nanti. Guru tidak melihat alasan penahanannya.
  const finishable = (selectedLesson?.participants || []).filter((p) => !p.attendanceLocked && !p.attendance)
  const heldLocked = (selectedLesson?.participants || []).filter((p) => p.attendanceLocked && !p.attendance)

  const openEnroll = (s: Student) => {
    const firstCls = classes.find((c) => c.active && !c.archived)
    setEnrollClassId(firstCls?.id || '')
    setEnrollDays([1, 4])
    setEnrollModal({ student: s, mode: 'GROUP' })
  }

  const openEnrollToClass = (cls: ClassGroup) => {
    setEnrollClassId(cls.id)
    setEnrollDays([1, 4])
    setEnrollModal({ classGroup: cls, mode: 'GROUP' })
  }

  const selectedStudent = students.find((x) => x.id === selectedStudentId)
  const studentNameOf = (c: Cycle) => students.find((x) => x.id === c.studentId)?.name || c.studentName || 'Siswa'
  const cycleHandlers: CycleHandlers = {
    onPay: (c) => {
      setModalErr('')
      setConfirmPayCycle(c)
    },
    onRenew: (c) => {
      setModalErr('')
      setRenewTarget({ cycle: c, studentName: studentNameOf(c) })
    },
    onTransfer: (c) => {
      const alt = classes.find((x) => x.active && !x.archived && x.id !== c.classId)
      setTransferToClassId(alt?.id || '')
      setTransferCycleModal({ cycle: c, studentName: studentNameOf(c) })
    },
    onStop: (c) => {
      setModalErr('')
      setStopModal({ cycle: c, studentName: studentNameOf(c) })
    },
    onPause: async (c) => {
      try {
        await api.updateCycleStatus(c.id, { status: 'PAUSED' })
        notify(`${studentNameOf(c)} ditandai Cuti (kuota tidak berkurang)`)
        refreshAll()
      } catch (ex: unknown) {
        setErr(errMsg(ex, 'Gagal mengubah status cuti'))
      }
    },
    onResume: async (c) => {
      try {
        const res = await api.updateCycleStatus(c.id, { status: 'ACTIVE' })
        notify(`${studentNameOf(c)} aktif kembali, ${fmtNum(res.lessonsRestored)} sesi dijadwalkan ulang${res.invoiceCreated ? ' · Tagihan diterbitkan lagi' : ''}`)
        if (res.warnings?.length) setErr(res.warnings.join(' '))
        refreshAll()
      } catch (ex: unknown) {
        setErr(errMsg(ex, 'Gagal mengaktifkan kembali'))
      }
    },
  }

  const lessonWarningBox = lessonWarnings.length > 0 && (
                <div className="bg-[#FEF3C7] border border-[#F59E0B] text-[#92400E] px-4 py-3 rounded-2xl text-[13px] space-y-1">
                  <div className="flex items-start justify-between gap-3">
                    <p className="font-bold">Jadwal tetap tersimpan, tetapi ada peringatan:</p>
                    <button
                      type="button"
                      onClick={() => setLessonWarnings([])}
                      className="font-semibold hover:underline cursor-pointer shrink-0"
                    >
                      Tutup
                    </button>
                  </div>
                  <ul className="list-disc pl-5 space-y-0.5">
                    {lessonWarnings.map((w, i) => (
                      <li key={i}>{w}</li>
                    ))}
                  </ul>
                </div>
              )

  // Honor terbuka dikelompokkan per siklus siswa + guru; siklus selesai di atas.
  const feeCycles = (() => {
    const map = new Map<string, { cycleId: string; cycleName: string; studentName: string; teacherId: string; teacherName: string; completed: boolean; total: number; feeIds: string[] }>()
    for (const f of fees) {
      if (f.payoutId || !f.cycleId) continue
      const k = `${f.cycleId}::${f.teacherId}`
      const cur = map.get(k) || {
        cycleId: f.cycleId,
        cycleName: f.cycleName || 'Siklus',
        studentName: f.studentName || '',
        teacherId: f.teacherId,
        teacherName: f.teacherName || '',
        completed: !!f.cycleCompleted,
        total: 0,
        feeIds: [] as string[],
      }
      cur.total += f.amount
      cur.feeIds.push(f.id)
      map.set(k, cur)
    }
    return Array.from(map.values()).sort((a, b) => Number(b.completed) - Number(a.completed))
  })()
  const honorSummary = (() => {
    const open = fees.filter((f) => !f.payoutId)
    const ready = feeCycles.filter((g) => g.completed)
    const month = wibTodayYMD().slice(0, 7)
    const paidMonth = payouts.filter((p) => wibDateKey(p.paidAt).slice(0, 7) === month)
    const monthName = new Date().toLocaleDateString('id-ID', { month: 'long', timeZone: WIB_TZ })
    return (
      <StatCards
        items={[
          {
            label: 'Belum dibayar',
            value: rp(open.reduce((a, f) => a + f.amount, 0)),
            hint: `${fmtNum(open.length)} sesi · ${fmtNum(new Set(open.map((f) => f.teacherId)).size)} guru`,
            icon: Wallet,
            tone: 'amber',
          },
          {
            label: 'Siap ditransfer',
            value: rp(ready.reduce((a, g) => a + g.total, 0)),
            hint: `${fmtNum(ready.length)} siklus selesai`,
            icon: CircleDollarSign,
            tone: 'green',
          },
          {
            label: `Dibayar ${monthName}`,
            value: rp(paidMonth.reduce((a, p) => a + p.amount, 0)),
            hint: `${fmtNum(paidMonth.length)} transfer`,
            icon: Banknote,
            tone: 'teal',
          },
        ]}
      />
    )
  })()

  const financeSummary = (
    <div className={`grid gap-3 sm:gap-4 ${isOwner ? 'grid-cols-2 max-sm:[&>*:last-child]:col-span-2 sm:grid-cols-3' : ''}`}>
      {[
        ...(isOwner
          ? [
              { label: 'Tagihan belum lunas', tone: 'text-[#a4540a]', rows: invoices.filter((i) => i.status === 'UNPAID') },
              { label: 'Tagihan lunas', tone: 'text-[#1f5d40]', rows: invoices.filter((i) => i.status === 'PAID') },
            ]
          : []),
        { label: 'Honor belum dibayar', tone: '', rows: fees.filter((f) => !f.payoutId) },
      ].map((t) => (
        <div key={t.label} className="rounded-[20px] border border-white bg-white/80 px-4 py-3.5 shadow-[0_0_0_1px_rgba(23,64,44,0.05),0_8px_24px_rgba(23,64,44,0.06)] sm:px-5 sm:py-4">
          <div className="text-[14px] text-[#5d6b63]">{t.label}</div>
          <div className={`tabular mt-0.5 break-words text-[19px] font-bold tracking-tight sm:text-[24px] ${t.tone}`}>
            {rp(t.rows.reduce((a: number, x) => a + x.amount, 0))}
          </div>
        </div>
      ))}
    </div>
  )

  return (
    <div className="relative isolate min-h-screen text-[#141c18]">
      <div aria-hidden className="app-bg pointer-events-none fixed inset-0 -z-10" />
      <div className="md:flex">
        <Sidebar title={bimbelName} groups={sideNav} />
        <div className="min-w-0 flex-1">
          <TopBar
            title={bimbelName}
            query={searchQuery}
            onQuery={setSearchQuery}
            results={searchResults}
            notifications={notifications}
            onOpenNotification={openNotification}
            onReadAllNotifications={readAllNotifications}
            account={account}
            searchHint={isOwner ? undefined : 'Cari siswa atau jadwal…'}
          />
          <div className="px-4 pb-28 pt-5 md:px-6 md:pb-10 md:pt-4">
        <main className="min-w-0 space-y-5">
          {loadError && (
            <div className="bg-[#FEF2F2] border border-[#FECACA] text-[#B91C1C] text-[13px] px-4 py-3 rounded-2xl flex items-center justify-between gap-3">
              <span>{loadError}</span>
              <Button size="sm" variant="secondary" onClick={() => refreshAll()}>
                Coba Lagi
              </Button>
            </div>
          )}
          {loadingData && !summary && (
            <div className="space-y-4 animate-pulse">
              <div className="h-28 rounded-2xl bg-white border border-[#E3E8E5]" />
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
                <div className="h-24 rounded-2xl bg-white border border-[#E3E8E5]" />
                <div className="h-24 rounded-2xl bg-white border border-[#E3E8E5]" />
                <div className="h-24 rounded-2xl bg-white border border-[#E3E8E5]" />
                <div className="h-24 rounded-2xl bg-white border border-[#E3E8E5]" />
              </div>
            </div>
          )}

          {/* DASHBOARD */}
          {tab === 'dashboard' && summary && (
            <DashboardHome
              firstName={firstName}
              isOwner={isOwner}
              isStaff={isStaff}
              summary={summary}
              lessons={lessons}
              invoices={invoices}
              reports={reports}
              students={students}
              cycles={cycles}
              makeups={makeups}
              auditEvents={auditEvents}
              settings={settings}
              teachers={teachers}
              classes={classes}
              fees={fees}
              examScores={examScores}
              onNavigate={navigateFromLegacy}
              onNavigateSettings={(sub) => switchTab('settings', sub)}
              onRenew={(c) => {
                setModalErr('')
                setRenewTarget({ cycle: c, studentName: c.studentName || 'Siswa' })
              }}
              onRemind={remindInvoiceWA}
              onOpenLesson={openLesson}
            />
          )}

          {/* KEUANGAN: TAGIHAN WALI & FEE GURU */}
          {tab === 'finance' && (
            <div className="space-y-4">
              {isOwner && subTab === 'invoices' && (
                <div className="space-y-4">
              <PageHeader
                title="Tagihan & Pembayaran"
                subtitle="Tagihan otomatis tampil di tautan wali."
                action={
                    <HeaderActions
                      more={[
                        ...(invoices.some((i) => i.status === 'UNPAID' && i.guardianPhone)
                          ? [
                              {
                                label: `Ingatkan Semua (${fmtNum(invoices.filter((i) => i.status === 'UNPAID' && i.guardianPhone).length)})`,
                                onSelect: () => setBulkWaInvoicesOpen(true),
                              },
                            ]
                          : []),
                        { label: 'Ekspor CSV', icon: <Download size={14} />, href: '/api/export/invoices' },
                      ]}
                      placement="fab"
                    >
                      <Button onClick={() => setShowCreate(true)}>
                        <Plus size={15} /> Buat Tagihan
                      </Button>
                    </HeaderActions>
                }
              />
              {financeSummary}

              {showCreate && (
                <FormModal title="Buat Tagihan" subtitle="Tagihan untuk paket yang belum lunas" {...modalProps(() => setShowCreate(false))}>
                  <form
                    noValidate
                    onSubmit={async (e) => {
                      e.preventDefault()
                      setInvoiceFormErr('')
                      const fd = new FormData(e.currentTarget)
                      const cycleId = String(fd.get('cycleId') || '').trim()
                      if (!cycleId) {
                        setInvoiceFormErr('Pilih siklus belajar siswa yang belum lunas terlebih dahulu.')
                        return
                      }
                      const chosenCycle = cycles.find((c) => c.id === cycleId)
                      if (chosenCycle && chosenCycle.price <= 0) {
                        setInvoiceFormErr('Harga paket harus lebih dari Rp 0 untuk diterbitkan tagihannya.')
                        return
                      }
                      if (String(fd.get('dueDate') || '') < wibTodayYMD()) {
                        setInvoiceFormErr('Jatuh tempo tidak boleh tanggal yang sudah lewat.')
                        return
                      }
                      await withBusy('createInvoice', async () => {
                      try {
                        await api.createInvoice({
                          cycleId: String(fd.get('cycleId')),
                          dueDate: String(fd.get('dueDate')),
                          paymentInfo: String(fd.get('paymentInfo')),
                          notes: String(fd.get('notes')),
                        })
                        notify('Tagihan berhasil diterbitkan')
                        setShowCreate(false)
                        refreshSome(['invoices','summary','audit'])
                      } catch (ex: unknown) {
                        setInvoiceFormErr(errMsg(ex, 'Gagal membuat tagihan'))
                      }
                      })
                    }}
                    className="grid sm:grid-cols-2 gap-4"
                  >
                    {invoiceFormErr && (
                      <div className="sm:col-span-2 text-[14px] bg-rose-50 border border-rose-200 text-rose-700 p-2.5 rounded-lg">
                        {invoiceFormErr}
                      </div>
                    )}
                    <Select name="cycleId" label="Paket Belum Lunas *" required>
                      <option value="">Pilih siswa &amp; paket...</option>
                      {cycles
                        .filter((c) => !c.paidAt && c.status !== 'STOPPED')
                        .map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.studentName} — {c.name} ({rp(c.price)})
                          </option>
                        ))}
                    </Select>
                    <DateTimePicker
                      name="dueDate"
                      label="Jatuh Tempo *"
                      defaultValue={wibTodayYMD(7)}
                      disablePast
                    />
                    <label className="block space-y-1.5">
                      <span className="block text-[14px] font-medium text-[#59665f]">Info Transfer / Rekening</span>
                      <textarea
                        name="paymentInfo"
                        rows={2}
                        defaultValue={settings?.bankInfo || ''}
                        placeholder="BCA 1234567890 a.n. Bimbel Agape"
                        className="w-full p-2.5 bg-white border border-[#cbd5cf] rounded-xl text-[13px] text-[#141c18]"
                      />
                    </label>
                    <Input name="notes" label="Catatan (opsional)" placeholder="Pembayaran paket bulan ini" />
                    <div className="sm:col-span-2 flex justify-end gap-2">
                      <Button type="button" variant="secondary" onClick={() => closeModal(() => setShowCreate(false))}>
                        Batal
                      </Button>
                      <Button type="submit" disabled={!!busy.createInvoice} loading={!!busy.createInvoice}>
                        {busy.createInvoice ? 'Memproses…' : 'Terbitkan Tagihan'}
                      </Button>
                    </div>
                  </form>
                </FormModal>
              )}

              {cycles.some((c) => c.refundAmount > 0) && (
                <Panel title="Refund Siswa Berhenti">
                  <div className="divide-y divide-[#EEF2EF]">
                    {cycles
                      .filter((c) => c.refundAmount > 0)
                      .map((c) => (
                        <div key={c.id} className="py-2.5 first:pt-0 last:pb-0 flex flex-wrap items-center justify-between gap-3 text-[13px]">
                          <div>
                            <p>
                              <b>{c.studentName}</b> · {c.name}
                            </p>
                            <p className="text-[14px] text-[#5d6b63] tabular">
                              {c.stoppedAt ? `Berhenti ${fmtDate(c.stoppedAt)}` : 'Berhenti'} · sisa {fmtNum(c.total - c.usedSlots)} pertemuan
                            </p>
                          </div>
                          <div className="flex items-center gap-2.5">
                            <b className="tabular">{rp(c.refundAmount)}</b>
                            {c.refundPaidAt ? (
                              <Badge tone="brand">Dibayar {fmtDate(c.refundPaidAt)}</Badge>
                            ) : (
                              <Button
                                size="sm"
                                variant="secondary"
                                onClick={() => {
                                  setConfirmErr('')
                                  setConfirmAction({
                                    title: 'Tandai Refund Dibayar?',
                                    body: `Catat bahwa refund ${rp(c.refundAmount)} untuk ${c.studentName} sudah kamu transfer ke wali. Aplikasi ini tidak mengirim uang.`,
                                    confirmLabel: 'Ya, Sudah Dibayar',
                                    run: async () => {
                                      await api.markRefundPaid(c.id)
                                      notify('Refund ditandai sudah dibayar')
                                      refreshSome(['cycles', 'audit'])
                                    },
                                  })
                                }}
                              >
                                Tandai Dibayar
                              </Button>
                            )}
                          </div>
                        </div>
                      ))}
                  </div>
                </Panel>
              )}

              <Panel
                title="Daftar Tagihan"
                action={
                  <SubTabBar
                    items={[
                      { id: 'UNPAID', label: `Belum Lunas (${fmtNum(invoices.filter((i) => i.status === 'UNPAID').length)})` },
                      { id: 'PAID', label: 'Lunas' },
                      { id: 'ALL', label: 'Semua' },
                    ]}
                    active={invoiceFilter}
                    onChange={(id) => setInvoiceFilter(id as typeof invoiceFilter)}
                  />
                }
              >
                {shownInvoices.length === 0 ? (
                  <p className="text-[14px] text-[#5d6b63]">
                    {invoices.length === 0 ? 'Belum ada tagihan yang diterbitkan.' : 'Tidak ada tagihan pada saringan ini.'}
                  </p>
                ) : (
                  <>
                    <div className="hidden md:block overflow-x-auto rounded-t-[20px] -mx-5 -mt-5">
                      <table className="w-full text-[14px] text-left">
                        <thead className="bg-[#F8FAF9] border-b border-[#E3E8E5] text-[13px] text-[#59665f] whitespace-nowrap">
                          <tr>
                            <th className="py-3 px-5">No. Tagihan</th>
                            <th className="py-3 px-4">Siswa &amp; Paket</th>
                            <th className="py-3 px-4">Nominal</th>
                            <th className="py-3 px-4">Jatuh Tempo</th>
                            <th className="py-3 px-4">Status</th>
                            <th className="py-3 px-5 text-right">Aksi</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#EEF2EF]">
                          <Paged
                            items={shownInvoices}
                            resetKey={invoiceFilter}
                            wrapMore={(more) => (
                              <tr>
                                <td colSpan={6} className="px-5 pb-4">
                                  {more}
                                </td>
                              </tr>
                            )}
                          >
                          {(inv) => (
                            <tr key={inv.id} className="hover:bg-[#F4F8F5]">
                              <td className="py-3.5 px-5 font-semibold tabular whitespace-nowrap">{inv.invoiceNo}</td>
                              <td className="py-3.5 px-4">
                                <div className="font-semibold">{inv.studentName}</div>
                                <div className="text-[14px] text-[#5d6b63]">
                                  {inv.cycleName} · Wali: {inv.guardianName}
                                </div>
                              </td>
                              <td className="py-3.5 px-4 font-bold tabular whitespace-nowrap">{rp(inv.amount)}</td>
                              <td className="py-3.5 px-4 text-[#5d6b63] tabular whitespace-nowrap">{fmtShortDate(inv.dueDate)}</td>
                              <td className="py-3.5 px-4 whitespace-nowrap">
                                {inv.status === 'UNPAID' && <Badge tone="warn">Belum Lunas</Badge>}
                                {inv.status === 'PAID' && <Badge tone="brand">Lunas</Badge>}
                                {inv.status === 'CANCELLED' && <Badge tone="neutral">Dibatalkan</Badge>}
                              </td>
                              <td className="px-5 py-3.5">
                                <div className="flex items-center justify-end gap-2 whitespace-nowrap">
                                  {inv.status === 'UNPAID' && inv.proofUploadedAt && (
                                    <>
                                      <a
                                        href={`/api/invoices/${inv.id}/proof`}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="inline-flex h-9 items-center rounded-xl border border-[#dce3df] bg-white px-3 text-[13px] font-semibold text-[#141c18] hover:bg-[#F4F8F5]"
                                      >
                                        Lihat Bukti
                                      </a>
                                      <Button
                                        size="sm"
                                        onClick={async () => {
                                          try {
                                            await api.markInvoicePaid(inv.id, 'Transfer', 'Bukti transfer diverifikasi')
                                            notify(`Tagihan ${inv.invoiceNo} disetujui & lunas`)
                                            refreshAll()
                                          } catch (ex: unknown) {
                                            setErr(errMsg(ex, 'Gagal menyetujui pembayaran'))
                                          }
                                        }}
                                      >
                                        Setujui &amp; Lunas
                                      </Button>
                                    </>
                                  )}
                                  {inv.status === 'UNPAID' && !inv.proofUploadedAt && (
                                    <Button size="sm" onClick={() => { setModalErr(''); setConfirmPayInv(inv) }}>
                                      Tandai Lunas
                                    </Button>
                                  )}
                                  {inv.status === 'UNPAID' && !inv.proofUploadedAt && inv.guardianPhone && (
                                    <Button size="sm" variant="secondary" onClick={() => remindInvoiceWA(inv)}>
                                      Ingatkan
                                    </Button>
                                  )}
                                  <MoreMenu compact size="sm" name={`Aksi lain ${inv.invoiceNo}`} actions={invoiceMenu(inv)} />
                                </div>
                              </td>
                            </tr>
                          )}
                          </Paged>
                        </tbody>
                      </table>
                    </div>

                    <div className="md:hidden divide-y divide-[#EEF2EF]">
                      <Paged items={shownInvoices} resetKey={invoiceFilter}>
                      {(inv) => (
                        <div key={inv.id} className="space-y-2.5 py-3.5 first:pt-0 last:pb-0">
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <div className="text-[14px] font-semibold text-[#141c18]">{inv.studentName}</div>
                              <div className="text-[14px] text-[#5d6b63]">{inv.cycleName}</div>
                              <div className="tabular text-[13px] text-[#5d6b63]">{inv.invoiceNo}</div>
                            </div>
                            <div className="flex shrink-0 items-center gap-1">
                              {inv.status === 'UNPAID' && <Badge tone="warn">Belum Lunas</Badge>}
                              {inv.status === 'PAID' && <Badge tone="brand">Lunas</Badge>}
                              {inv.status === 'CANCELLED' && <Badge tone="neutral">Dibatalkan</Badge>}
                              <MoreMenu
                                compact
                                name={`Aksi lain ${inv.invoiceNo}`}
                                actions={invoiceMenu(inv)}
                              />
                            </div>
                          </div>
                          <div className="flex items-center justify-between text-[14px]">
                            <span className="tabular text-[15px] font-bold">{rp(inv.amount)}</span>
                            <span className="tabular text-[#5d6b63]">Jatuh tempo {fmtShortDate(inv.dueDate)}</span>
                          </div>
                          {inv.status === 'UNPAID' && (
                            <div className="flex gap-2 [&>*]:flex-1">
                                {inv.status === 'UNPAID' && inv.proofUploadedAt && (
                                  <>
                                    <a
                                      href={`/api/invoices/${inv.id}/proof`}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-[#dce3df] bg-white px-4 text-[14.5px] font-semibold text-[#141c18] hover:bg-[#F4F8F5]"
                                    >
                                      Lihat Bukti
                                    </a>
                                    <Button
                                      size="sm"
                                      onClick={async () => {
                                        try {
                                          await api.markInvoicePaid(inv.id, 'Transfer', 'Bukti transfer diverifikasi')
                                          notify(`Tagihan ${inv.invoiceNo} disetujui & lunas`)
                                          refreshAll()
                                        } catch (ex: unknown) {
                                          setErr(errMsg(ex, 'Gagal menyetujui pembayaran'))
                                        }
                                      }}
                                    >
                                      Setujui &amp; Lunas
                                    </Button>
                                  </>
                                )}
                                {inv.status === 'UNPAID' && !inv.proofUploadedAt && (
                                  <Button
                                    onClick={() => {
                                      setModalErr('')
                                      setConfirmPayInv(inv)
                                    }}
                                  >
                                    Tandai Lunas
                                  </Button>
                                )}
                                {inv.status === 'UNPAID' && !inv.proofUploadedAt && inv.guardianPhone && (
                                  <Button variant="secondary" onClick={() => remindInvoiceWA(inv)}>
                                    Ingatkan
                                  </Button>
                                )}
                            </div>
                          )}
                        </div>
                      )}
                      </Paged>
                    </div>
                  </>
                )}
              </Panel>
                </div>
              )}
              {(!isOwner || subTab === 'fees') && (
                <div className="space-y-4">
                  <PageHeader
                    title="Honor Guru"
                    action={
                      isOwner && (
                        <HeaderActions
                          placement="fab"
                          more={[{ label: 'Ekspor CSV', icon: <Download size={15} />, href: '/api/export/fees' }]}
                        >
                          <Button
                            onClick={() => {
                              setPayoutTeacherId('')
                              setSelectedFeeIds([])
                              setPopup('payout')
                            }}
                          >
                            <Plus size={15} /> Bayar Honor
                          </Button>
                        </HeaderActions>
                      )
                    }
                  />
                  {honorSummary}
                  {isOwner && popup === 'payout' && (
                    <FormModal title="Bayar Honor Guru" subtitle="Pilih guru, lalu catat transfer honornya" wide {...modalProps(() => setPopup(null))}>
                      <form
                        onSubmit={async (e) => {
                          e.preventDefault()
                          const fd = new FormData(e.currentTarget)
                          if (!String(fd.get('teacherId') || '')) {
                            setErr('Pilih guru dulu untuk pembayaran honor.')
                            return
                          }
                          if (selectedFeeIds.length === 0) {
                            setErr('Pilih minimal satu fee yang akan dibayarkan.')
                            return
                          }
                          await withBusy('payout', async () => {
                          try {
                            const po = await api.createPayout(
                              String(fd.get('teacherId')),
                              String(fd.get('reference')),
                              selectedFeeIds,
                            )
                            notify(`Pembayaran honor dicatat: ${rp(po.amount)}`)
                            setSelectedFeeIds([])
                            setPayoutTeacherId('')
                            setPopup(null)
                            refreshSome(['fees','payouts','summary','audit'])
                          } catch (ex: unknown) {
                            setErr(errMsg(ex, 'Gagal membuat pembayaran honor'))
                          }
                          })
                        }}
                        className="space-y-3"
                      >
                        <div className="grid items-end gap-3 sm:grid-cols-2">
                          <Select
                            name="teacherId"
                            label="Guru *"
                            required
                            value={payoutTeacherId}
                            onChange={(e) => {
                              const tid = e.target.value
                              setPayoutTeacherId(tid)
                              setSelectedFeeIds(fees.filter((f) => f.teacherId === tid && !f.payoutId).map((f) => f.id))
                            }}
                          >
                            <option value="">Pilih guru...</option>
                            {teachers
                              .filter((t) => t.role === 'TEACHER')
                              .map((t) => {
                                const open = fees.filter((f) => f.teacherId === t.id && !f.payoutId)
                                const sum = open.reduce((a, b) => a + b.amount, 0)
                                return (
                                  <option key={t.id} value={t.id}>
                                    {t.name} ({fmtNum(open.length)} sesi · {rp(sum)})
                                  </option>
                                )
                              })}
                          </Select>
                          <Input name="reference" label="Referensi Transfer" placeholder="TRF-DES-01" />
                        </div>

                        {payoutTeacherId && (
                          <div className="border-t border-[#EEF2EF] pt-3 space-y-1.5">
                            <div className="flex items-center justify-between">
                              <p className="text-[14px] font-semibold text-[#59665f]">Pilih Fee yang Dibayarkan:</p>
                              <span className="flex gap-2 text-[14px] font-semibold text-[#1f5d40]">
                                <button type="button" className="cursor-pointer" onClick={() => setSelectedFeeIds(fees.filter((f) => f.teacherId === payoutTeacherId && !f.payoutId).map((f) => f.id))}>Pilih Semua</button>
                                <button type="button" className="cursor-pointer" onClick={() => setSelectedFeeIds([])}>Kosongkan</button>
                              </span>
                            </div>
                            {fees.filter((f) => f.teacherId === payoutTeacherId && !f.payoutId).length === 0 ? (
                              <p className="text-[14px] text-[#5d6b63]">Tidak ada fee terbuka untuk guru ini.</p>
                            ) : (
                              fees
                                .filter((f) => f.teacherId === payoutTeacherId && !f.payoutId)
                                .map((f) => (
                                  <label key={f.id} className="flex cursor-pointer items-start justify-between gap-3 py-1.5 text-[14px]">
                                    <span className="flex min-w-0 items-start gap-2.5">
                                      <input
                                        type="checkbox"
                                        checked={selectedFeeIds.includes(f.id)}
                                        onChange={(e) =>
                                          setSelectedFeeIds((prev) =>
                                            e.target.checked ? [...prev, f.id] : prev.filter((id) => id !== f.id),
                                          )
                                        }
                                        className="mt-0.5 h-[18px] w-[18px] shrink-0 accent-[#1f5d40]"
                                      />
                                      <span className="min-w-0">
                                        <span className="block font-semibold text-[#141c18]">{f.studentName}</span>
                                        <span className="block text-[13px] text-[#5d6b63]">
                                          {f.lessonTitle} · {fmtDate(f.earnedAt)}
                                        </span>
                                      </span>
                                    </span>
                                    <span className="shrink-0 whitespace-nowrap font-semibold tabular">{rp(f.amount)}</span>
                                  </label>
                                ))
                            )}
                          </div>
                        )}
                        <div className="flex justify-end gap-2 pt-1">
                          <Button type="button" variant="secondary" onClick={() => closeModal(() => setPopup(null))}>
                            Batal
                          </Button>
                          <Button type="submit" disabled={!!busy.payout || payoutTeacherId === '' || selectedFeeIds.length === 0}>
                            {payoutTeacherId && selectedFeeIds.length > 0
                              ? `Bayar ${rp(fees.filter((f) => selectedFeeIds.includes(f.id)).reduce((a, b) => a + b.amount, 0))}`
                              : 'Bayar Honor'}
                          </Button>
                        </div>
                      </form>
                    </FormModal>
                  )}
                  <Panel
                    title={feeView === 'CYCLE' ? 'Honor per Siklus' : feeView === 'FEES' ? 'Riwayat Honor' : 'Riwayat Pembayaran'}
                    subtitle={feeView === 'CYCLE' ? 'Honor terkumpul per siswa. Siklus selesai siap ditransfer.' : undefined}
                    action={
                      <SubTabBar
                        items={[
                          ...(isOwner ? [{ id: 'CYCLE', label: `Siklus (${fmtNum(feeCycles.length)})` }] : []),
                          { id: 'FEES', label: 'Riwayat' },
                          { id: 'PAYOUTS', label: `Dibayar (${fmtNum(payouts.length)})` },
                        ]}
                        active={!isOwner && feeView === 'CYCLE' ? 'FEES' : feeView}
                        onChange={(id) => setFeeView(id as typeof feeView)}
                      />
                    }
                  >
                    {isOwner && feeView === 'CYCLE' ? (
                      feeCycles.length === 0 ? (
                        <p className="text-[14px] text-[#5d6b63]">Semua honor sudah dibayar.</p>
                      ) : (
                        <div className="divide-y divide-[#EEF2EF]">
                          <Paged items={feeCycles} resetKey="cycle">
                            {(g) => (
                              <div key={`${g.cycleId}-${g.teacherId}`} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 py-3 first:pt-0 last:pb-0">
                                <div className="min-w-0">
                                  <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[14px] font-semibold text-[#141c18]">
                                    <span>{g.teacherName} · {g.studentName}</span>
                                    <Badge tone={g.completed ? 'brand' : 'warn'}>{g.completed ? 'Siklus Selesai' : 'Berjalan'}</Badge>
                                  </p>
                                  <p className="tabular text-[14px] text-[#5d6b63]">
                                    {g.cycleName} · {fmtNum(g.feeIds.length)} sesi · <b className="whitespace-nowrap font-semibold text-[#141c18]">{rp(g.total)}</b>
                                  </p>
                                </div>
                                <Button
                                  size="sm"
                                  variant={g.completed ? 'primary' : 'secondary'}
                                  onClick={() => {
                                    setConfirmErr('')
                                    setConfirmAction({
                                      title: 'Bayar honor 1 siklus?',
                                      body: `${rp(g.total)} untuk ${g.teacherName}: ${fmtNum(g.feeIds.length)} sesi ${g.cycleName} (${g.studentName}).${g.completed ? '' : ' Siklus ini masih berjalan, jadi sesi berikutnya akan dibayar terpisah.'} Pastikan uangnya sudah ditransfer. Pembayaran yang sudah dicatat tidak bisa dibatalkan.`,
                                      confirmLabel: `Catat ${rp(g.total)}`,
                                      run: async () => {
                                        const po = await api.createPayout(g.teacherId, `Siklus ${g.cycleName}`, g.feeIds)
                                        notify(`Honor 1 siklus dibayar: ${rp(po.amount)}`)
                                        refreshSome(['fees', 'payouts', 'summary', 'audit'])
                                      },
                                    })
                                  }}
                                >
                                  Bayar 1 Siklus
                                </Button>
                              </div>
                            )}
                          </Paged>
                        </div>
                      )
                    ) : feeView === 'PAYOUTS' ? (
                      payouts.length === 0 ? (
                        <p className="text-[14px] text-[#5d6b63]">Belum ada pembayaran honor.</p>
                      ) : (
                        <div className="divide-y divide-[#EEF2EF]">
                          <Paged items={payouts} resetKey="payouts">
                            {(p) => (
                              <div key={p.id} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                                <div className="min-w-0">
                                  <p className="text-[14px] font-semibold">{p.teacherName}</p>
                                  <p className="tabular text-[14px] text-[#5d6b63]">
                                    {fmtDate(p.paidAt)}{p.reference ? ` · ${p.reference}` : ''}
                                  </p>
                                </div>
                                <p className="tabular shrink-0 text-[14px] font-bold text-[#1f5d40]">{rp(p.amount)}</p>
                              </div>
                            )}
                          </Paged>
                        </div>
                      )
                    ) : fees.length === 0 ? (
                      <p className="text-[14px] text-[#5d6b63]">Belum ada honor.</p>
                    ) : (
                      <div className="divide-y divide-[#EEF2EF]">
                        <Paged items={fees} resetKey="fees">
                          {(f) => (
                            <div key={f.id} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                              <div className="min-w-0">
                                <p className="text-[14px] font-semibold">
                                  {f.teacherName} · {f.studentName}
                                </p>
                                <p className="text-[14px] text-[#5d6b63]">
                                  {f.lessonTitle} · {fmtDate(f.earnedAt)}
                                </p>
                              </div>
                              <div className="flex shrink-0 flex-col items-end gap-1">
                                <p className="tabular text-[14px] font-bold">{rp(f.amount)}</p>
                                <Badge tone={f.payoutId ? 'brand' : 'warn'}>{f.payoutId ? 'Dibayar' : 'Terbuka'}</Badge>
                              </div>
                            </div>
                          )}
                        </Paged>
                      </div>
                    )}
                  </Panel>
                </div>
              )}
            </div>
          )}

          {/* SISWA, KELAS & PAKET, TAUTAN WALI */}
          {tab === 'students' && !selectedStudent && (!openForm || phone) && !routePending && (
            <div className="space-y-4">
              {subTab === 'students' && (
                <div className="space-y-4">
              <PageHeader
                title="Siswa"
                subtitle={isStaff ? `${fmtNum(students.filter((x) => x.active).length)} siswa aktif` : 'Siswa yang Anda ajar.'}
                tabs={studentTabs}
                action={
                  isStaff && (
                    <HeaderActions
                      more={[
                        ...(isOwner ? [{ label: 'Ekspor CSV', icon: <Download size={14} />, href: '/api/export/students' }] : []),
                        { label: 'Siswa Trial', icon: <Plus size={15} />, onSelect: () => setTrialOpen(true) },
                      ]}
                      placement="fab"
                    >
                      <Button onClick={() => setShowCreate(true)}>
                        <Plus size={15} /> Tambah Siswa
                      </Button>
                    </HeaderActions>
                  )
                }
              />

              {isStaff && trialOpen && (
                <FormModal title="Tambah Siswa Trial" subtitle="Siswa baru untuk satu sesi coba" {...modalProps(() => setTrialOpen(false))}>
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault()
                      const form = e.currentTarget
                      const fd = new FormData(form)
                      await withBusy('createTrial', async () => {
                        try {
                          await api.createTrialStudent({
                            name: String(fd.get('name')),
                            level: String(fd.get('level')),
                            curriculum: String(fd.get('curriculum') || 'NASIONAL'),
                            guardianName: String(fd.get('guardianName')),
                            guardianPhone: String(fd.get('guardianPhone')),
                            teacherId: String(fd.get('teacherId') || ''),
                            startsAt: String(fd.get('startsAt') || ''),
                          })
                          notify('Siswa trial ditambahkan (tanpa tagihan & tanpa kuota)')
                          form.reset()
                          setTrialOpen(false)
                          refreshAll()
                        } catch (ex: unknown) {
                          setErr(errMsg(ex, 'Gagal menambah siswa trial'))
                        }
                      })
                    }}
                    className="grid sm:grid-cols-2 gap-3"
                  >
                    <Input name="name" label="Nama Siswa *" required />
                    <Select name="level" label="Jenjang *" required defaultValue="SD 5">
                      {STUDENT_LEVELS.map((lv) => (
                        <option key={lv} value={lv}>{lv}</option>
                      ))}
                    </Select>
                    <Input name="guardianName" label="Nama Wali *" required />
                    <Input name="guardianPhone" label="No. HP Wali *" type="tel" inputMode="tel" required />
                    <Select name="teacherId" label="Guru Sesi Coba (opsional)" defaultValue="">
                      <option value="">Belum dijadwalkan</option>
                      {teachers
                        .filter((t) => t.active)
                        .map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.name}
                          </option>
                        ))}
                    </Select>
                    <DateTimePicker name="startsAt" label="Waktu Sesi Coba (WIB, opsional)" defaultValue="" withTime clearable />
                    <div className="sm:col-span-2 flex justify-end gap-2">
                      <Button type="button" variant="secondary" onClick={() => closeModal(() => setTrialOpen(false))}>
                        Batal
                      </Button>
                      <Button type="submit" disabled={!!busy.createTrial} loading={!!busy.createTrial}>
                        Simpan Siswa Trial
                      </Button>
                    </div>
                  </form>
                </FormModal>
              )}

              {isStaff && showCreate && (
                <FormModal title="Tambah Siswa" subtitle="Data siswa dan nomor HP walinya" {...modalProps(() => setShowCreate(false))}>
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault()
                        const fd = new FormData(e.currentTarget)
                        await withBusy('createStudent', async () => {
                        try {
                          await api.createStudent({
                            name: String(fd.get('name')),
                            level: String(fd.get('level')),
                            school: String(fd.get('school')),
                            curriculum: String(fd.get('curriculum') || 'NASIONAL') as 'NASIONAL' | 'INTERNASIONAL',
                            guardianName: String(fd.get('guardianName')),
                            guardianPhone: String(fd.get('guardianPhone')),
                          })
                          notify('Siswa berhasil ditambahkan')
                          setShowCreate(false)
                          refreshSome(['students','summary','audit'])
                        } catch (ex: unknown) {
                          setErr(errMsg(ex, 'Gagal menambah siswa'))
                        }
                        })
                      }}
                      className="space-y-3"
                    >
                      <Input name="name" label="Nama Siswa *" required />
                      <div className="grid grid-cols-2 gap-3">
                        <Select name="level" label="Jenjang *" required defaultValue="SD 5">
                          {STUDENT_LEVELS.map((lv) => (
                            <option key={lv} value={lv}>{lv}</option>
                          ))}
                        </Select>
                        <Input name="school" label="Sekolah (opsional)" />
                      </div>
                      <Select name="curriculum" label="Kurikulum Sekolah" defaultValue="NASIONAL">
                        <option value="NASIONAL">Nasional</option>
                        <option value="INTERNASIONAL">Internasional</option>
                      </Select>
                      <div className="grid grid-cols-2 gap-3">
                        <Input name="guardianName" label="Nama Wali *" required />
                        <Input name="guardianPhone" label="No. HP Wali *" type="tel" inputMode="tel" required />
                      </div>
                      <div className="flex justify-end gap-2 pt-1">
                        <Button type="button" variant="secondary" onClick={() => closeModal(() => setShowCreate(false))}>
                          Batal
                        </Button>
                        <Button type="submit" disabled={!!busy.createStudent} loading={!!busy.createStudent}>
                          {busy.createStudent ? 'Menyimpan…' : 'Simpan Siswa'}
                        </Button>
                      </div>
                    </form>
                  </FormModal>

              )}

              <StudentList
                isStaff={isStaff}
                students={students}
                cycles={cycles}
                classes={classes}
                query={studentQuery}
                onQuery={setStudentQuery}
                filter={studentFilter}
                onFilter={setStudentFilter}
                onOpen={openStudent}
              />
                </div>
              )}

              {isStaff && subTab === 'links' && (
                <div className="space-y-4">
                <PageHeader title="Siswa" subtitle="Tautan portal untuk wali tiap siswa." tabs={studentTabs} />
                <Panel
                  title="Tautan Portal Orang Tua"
                  subtitle="Satu tautan per siswa. Masa berlaku diatur di Aturan Bimbel."
                >
                  {parentLinks.length === 0 ? (
                    <p className="text-[13px] text-[#5d6b63]">Belum ada tautan wali yang dibuat.</p>
                  ) : (
                    <div className="divide-y divide-[#EEF2EF]">
                      {parentLinks.map((pl) => {
                        const expired = new Date(pl.expiresAt).getTime() < Date.now()
                        const active = !pl.revokedAt && !expired
                        return (
                          <ListRow
                            key={pl.id}
                            title={
                              <>
                                {pl.studentName}
                                <span className="font-normal text-[#5d6b63]">· {pl.guardianName}</span>
                              </>
                            }
                            meta={
                              pl.expiresAt.startsWith('9999')
                                ? 'Tidak kedaluwarsa'
                                : `${expired ? 'Berakhir' : 'Berlaku sampai'} ${fmtShortDate(wibDateKey(pl.expiresAt))}`
                            }
                            aside={
                              active ? (
                                <>
                                  <Button
                                    size="sm"
                                    variant="secondary"
                                    disabled={!!busy[`link-${pl.studentId}`]}
                                    loading={!!busy[`link-${pl.studentId}`]}
                                    onClick={() => requestParentLink(pl.studentId, pl.studentName || 'Siswa')}
                                  >
                                    <Link2 size={14} /> Tampilkan
                                  </Button>
                                  <MoreMenu
                                    compact
                                    size="sm"
                                    name={`Aksi tautan ${pl.studentName}`}
                                    actions={[
                                      {
                                        label: 'Ganti Tautan',
                                        onSelect: () => requestRotateParentLink(pl.studentId, pl.studentName || 'Siswa'),
                                      },
                                      {
                                        label: 'Cabut Akses',
                                        danger: true,
                                        onSelect: () => {
                                          setConfirmErr('')
                                          setConfirmAction({
                                            title: 'Cabut Tautan Wali?',
                                            body: `Tautan portal untuk ${pl.studentName} akan dicabut dan wali tidak bisa membukanya lagi.`,
                                            confirmLabel: 'Ya, Cabut',
                                            danger: true,
                                            run: async () => {
                                              await api.revokeParentLink(pl.id)
                                              notify(`Tautan wali ${pl.studentName} dicabut`)
                                              refreshSome(['parentLinks', 'audit'])
                                            },
                                          })
                                        },
                                      },
                                    ]}
                                  />
                                </>
                              ) : (
                                <Badge tone="neutral">{pl.revokedAt ? 'Dicabut' : 'Kedaluwarsa'}</Badge>
                              )
                            }
                          />
                        )
                      })}
                    </div>
                  )}
                </Panel>

                <Panel
                  title="Pengumuman ke Wali"
                  subtitle="Tampil di portal wali dan bisa dikirim lewat WhatsApp."
                  action={
                    <Button size="sm" onClick={() => setPopup('announcement')}>
                      <Plus size={15} /> Buat Pengumuman
                    </Button>
                  }
                >
                  {popup === 'announcement' && (
                  <FormModal title="Buat Pengumuman" subtitle="Kabar untuk wali siswa" {...modalProps(() => setPopup(null))}>
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault()
                      const fd = new FormData(e.currentTarget)
                      const title = String(fd.get('title') || '').trim()
                      const body = String(fd.get('body') || '').trim()
                      if (!title || !body) {
                        setErr('Judul dan isi pengumuman wajib diisi.')
                        return
                      }
                      await withBusy('createAnnouncement', async () => {
                        try {
                          await api.createAnnouncement({ title, body })
                          notify('Pengumuman diterbitkan ke Portal Wali')
                          setPopup(null)
                          refreshSome(['announcements', 'audit'])
                        } catch (ex: unknown) {
                          setErr(errMsg(ex, 'Gagal menerbitkan pengumuman'))
                        }
                      })
                    }}
                    className="space-y-3"
                  >
                    <Input name="title" label="Judul Pengumuman *" required placeholder="Mis. Libur Akhir Tahun" />
                    <label className="block space-y-1 text-[14px]">
                      <span className="font-semibold text-[#2f3b35]">Isi Pengumuman *</span>
                      <textarea
                        name="body"
                        rows={4}
                        required
                        placeholder="Bimbel libur mulai tanggal..."
                        className="w-full p-2.5 bg-white border border-[#cbd5cf] rounded-xl text-[13px] text-[#141c18]"
                      />
                    </label>
                    <div className="flex justify-end gap-2">
                      <Button type="button" variant="secondary" onClick={() => closeModal(() => setPopup(null))}>
                        Batal
                      </Button>
                      <Button type="submit" disabled={!!busy.createAnnouncement} loading={!!busy.createAnnouncement}>
                        Terbitkan Pengumuman
                      </Button>
                    </div>
                  </form>
                  </FormModal>
                  )}

                  {announcements.length === 0 ? (
                    <p className="text-[13px] text-[#5d6b63]">Belum ada pengumuman yang diterbitkan.</p>
                  ) : (
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center gap-2 text-[14px]">
                        <span className="font-semibold text-[#2f3b35]">Target kirim WA:</span>
                        <Select
                          aria-label="Target kirim WA"
                          value={announceWaStudentId}
                          onChange={(e) => setAnnounceWaStudentId(e.target.value)}
                          className="h-10 w-full sm:w-[280px]"
                        >
                          <option value="">Pilih siswa/wali...</option>
                          {students
                            .filter((s) => s.active && s.guardianPhone)
                            .map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.name} — {s.guardianName} ({s.guardianPhone})
                              </option>
                            ))}
                        </Select>
                      </div>
                      <div className="divide-y divide-[#EEF2EF]">
                        {announcements.map((ann) => {
                          const targetStu = students.find((s) => s.id === announceWaStudentId)
                          const waHref = targetStu
                            ? waUrl(
                                targetStu.guardianPhone,
                                `Halo ${targetStu.guardianName}, info dari ${settings?.name || 'Bimbel'}:\n*${ann.title}*\n${ann.body}`,
                              )
                            : ''
                          return (
                            <div key={ann.id} className="py-3 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                              <div className="space-y-1">
                                <p className="text-[14px] font-semibold">{ann.title}</p>
                                <p className="text-[14px] text-[#4c5751] whitespace-pre-line">{ann.body}</p>
                                <p className="text-[13px] text-[#5d6b63] tabular">{fmtDate(ann.createdAt)}</p>
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                {waHref && (
                                  <a
                                    href={waHref}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex h-9 items-center gap-1 rounded-xl border border-[#dce3df] bg-white px-3 text-[13px] font-semibold text-[#141c18] hover:bg-[#f4f8f5] max-md:text-[14px]"
                                  >
                                    Kirim WA
                                  </a>
                                )}
                                <MoreMenu
                                  compact
                                  size="sm"
                                  name={`Aksi pengumuman ${ann.title}`}
                                  actions={[
                                    {
                                      label: 'Hapus Pengumuman',
                                      danger: true,
                                      onSelect: () => {
                                        setConfirmErr('')
                                        setConfirmAction({
                                          title: 'Hapus Pengumuman?',
                                          body: `Pengumuman "${ann.title}" akan dihapus dari portal wali.`,
                                          confirmLabel: 'Ya, Hapus',
                                          danger: true,
                                          run: async () => {
                                            await api.deleteAnnouncement(ann.id)
                                            notify('Pengumuman dihapus')
                                            refreshSome(['announcements', 'audit'])
                                          },
                                        })
                                      },
                                    },
                                  ]}
                                />
                              </div>
                            </div>
                          )
                        })}
                      </div>
                    </div>
                  )}
                </Panel>
                </div>
              )}

            </div>
          )}

          {/* KELAS KELOMPOK (SATU NAMA, BANYAK PILIHAN JAM) */}
          {tab === 'classes' && !selectedClass && (!openForm || phone) && !routePending && (
            <div className="space-y-4">
              <PageHeader
                title="Kelas Kelompok"
                subtitle={isStaff ? 'Jadwal dan tagihan terbentuk otomatis saat siswa masuk.' : 'Kelas yang Anda ajar.'}
                action={
                  isStaff && (
                    <HeaderActions more={[]} placement="fab">
                      <Button onClick={openClassCreate}>
                        <Plus size={15} /> Tambah Kelas
                      </Button>
                    </HeaderActions>
                  )
                }
              />

                <Panel
                  title={classTabFilter === 'ARCHIVED' ? 'Kelas Terarsip' : 'Daftar Kelas'}
                  action={
                    <SubTabBar
                      items={[
                        { id: 'ACTIVE', label: 'Aktif' },
                        { id: 'ARCHIVED', label: 'Arsip' },
                      ]}
                      active={classTabFilter}
                      onChange={(id) => setClassTabFilter(id as typeof classTabFilter)}
                    />
                  }
                >
                  {classes.filter((c) => (classTabFilter === 'ARCHIVED' ? c.archived : !c.archived)).length === 0 ? (
                    <p className="text-[13px] text-[#5d6b63]">
                      {classTabFilter === 'ARCHIVED'
                        ? 'Belum ada kelas terarsip.'
                        : isStaff
                          ? 'Belum ada kelas kelompok.'
                          : 'Belum ada kelas yang Anda ajar.'}
                    </p>
                  ) : (
                    <div className="divide-y divide-[#EEF2EF]">
                      {classes
                        .filter((c) => (classTabFilter === 'ARCHIVED' ? c.archived : !c.archived))
                        .map((c) => (
                          <ListRow
                            key={c.id}
                            title={
                              <>
                                <span>{c.name}</span>
                                {c.isIntensive && <Badge tone="brand">Intensif</Badge>}
                                <Badge tone={c.curriculum === 'INTERNASIONAL' ? 'warn' : 'neutral'}>
                                  {c.curriculum === 'INTERNASIONAL' ? 'Internasional' : 'Nasional'}
                                </Badge>
                              </>
                            }
                            meta={`${c.subject} · ${isStaff ? `${rp(c.price)} (${fmtNum(c.totalSessions)}x)` : `${fmtNum(c.totalSessions)}x pertemuan`} · ${(c.schedules || []).length} jam · ${fmtNum(c.memberCount)} siswa${isOwner ? ` · Honor ${rp(c.feePerSession)}` : ''}`}
                            onOpen={() => {
                              setAddScheduleOpen(false)
                              openClassMembers(c)
                            }}
                          />
                        ))}
                    </div>
                  )}
                </Panel>

            </div>
          )}


          {tab === 'students' && wizardOpen && isStaff && !routePending && (
            <FormPage
              title="Pendaftaran Siswa"
              subtitle="Data siswa, wali, dan paket pertamanya sekaligus."
              back={backLabel}
              onBack={leaveDetail}
            >
            {wizardDone ? (
              <div className="space-y-3 text-sm">
                <div className="p-3.5 rounded-xl bg-[#EAF3EE] border border-[#CFE0D5] text-[#1f5137]">
                  <p className="font-semibold">Pendaftaran {wizardDone.studentName} selesai!</p>
                  <p className="text-[14px] mt-1">
                    {fmtNum(wizardDone.lessonsCreated)} sesi baru dijadwalkan{wizardDone.hasInvoice ? ', tagihan terbit' : ''}, dan tautan wali siap dikirim.
                  </p>
                  {wizardDone.warnings.map((w) => (
                    <p key={w} className="text-[14px] mt-1 text-[#92400E]">{w}</p>
                  ))}
                </div>
                {wizardDone.token ? (
                  <div className="p-3 rounded-xl bg-[#F8FAF9] border border-[#E3E8E5] text-[14px] break-all">
                    {window.location.origin}/p/{wizardDone.token}
                  </div>
                ) : (
                  <p className="text-[14px] text-[#B45309]">Tautan wali belum dibuat; buat dari menu Siswa &amp; Paket.</p>
                )}
                <div className="flex flex-wrap justify-end gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={!wizardDone.token}
                    onClick={() =>
                      copyText(`${window.location.origin}/p/${wizardDone.token}`, 'Tautan wali disalin')
                    }
                  >
                    Salin Tautan
                  </Button>
                  <button
                    type="button"
                    disabled={!wizardDone.token}
                    onClick={() => {
                      const text = `Halo ${wizardDone.guardian}, berikut tautan portal belajar & tagihan untuk ${wizardDone.studentName}: ${window.location.origin}/p/${wizardDone.token}`
                      window.open(waUrl(wizardDone.phone, text), '_blank', 'noopener,noreferrer')
                    }}
                    className="inline-flex items-center h-9 px-3 rounded-xl text-[14px] font-semibold bg-[#EAF3EE] text-[#1f5d40] cursor-pointer"
                  >
                    Kirim WA
                  </button>
                  <Button
                    size="sm"
                    onClick={() => {
                      switchTab('lessons', 'lessons')
                    }}
                  >
                    Lihat Jadwal
                  </Button>
                  <Button size="sm" variant="secondary" onClick={leaveDetail}>
                    Selesai
                  </Button>
                </div>
              </div>
            ) : (
              <form
                noValidate
                onChange={() => markDirty('wizard')}
                onSubmit={async (e) => {
                  e.preventDefault()
                  setWizardErr('')
                  const fd = new FormData(e.currentTarget)
                  const name = String(fd.get('name') || '').trim()
                  const level = String(fd.get('level') || '').trim()
                  const guardianName = String(fd.get('guardianName') || '').trim()
                  const guardianPhone = String(fd.get('guardianPhone') || '').trim()
                  const feePerSession = optNum(fd, 'feePerSession')
                  if (!name || !guardianName || !guardianPhone) {
                    setWizardErr('Lengkapi Nama Siswa, Nama Wali, dan No. HP Wali.')
                    return
                  }
                  const scheduleId = String(fd.get('scheduleId') || '')
                  const classId = classes.find((c) => (c.schedules || []).some((sch) => sch.id === scheduleId))?.id
                  const teacherId = String(fd.get('teacherId') || '')
                  const subject = String(fd.get('subject') || '').trim()
                  if (wizardMode === 'GROUP' && !classId) {
                    setWizardErr('Pilih kelas dan jamnya.')
                    return
                  }
                  if (
                    wizardMode === 'PRIVATE' &&
                    (!subject || !teacherId || num(fd, 'price') <= 0 || num(fd, 'total') < 1 || enrollDays.length === 0 || !fd.get('startTime'))
                  ) {
                    setWizardErr('Lengkapi mata pelajaran, guru, harga, jumlah pertemuan, jam, dan hari les privat.')
                    return
                  }
                  if (!feeValid(feePerSession)) {
                    setWizardErr('Honor guru per siswa per sesi harus antara Rp 0 sampai Rp 10.000.000.')
                    return
                  }
                  await withBusy('wizard', async () => {
                    try {
                      const res = await api.wizardRegister({
                        student: { name, level, guardianName, guardianPhone },
                        enrollment:
                          wizardMode === 'GROUP'
                            ? { classId, scheduleId }
                            : {
                                teacherId,
                                name: subject,
                                price: num(fd, 'price'),
                                total: num(fd, 'total'),
                                feePerSession: feePerSession ?? defaultFee(settings, 'PRIVATE'),
                                daysOfWeek: enrollDays,
                                startTime: String(fd.get('startTime')),
                                durationMinutes: settings?.durationMinutes ?? 60,
                              },
                        createInvoice: fd.get('autoInvoice') === 'on',
                        invoiceDueDate: wibTodayYMD(7),
                        createParentLink: true,
                      })
                      setWizardDone({
                        studentName: res.student?.name || name,
                        guardian: guardianName,
                        phone: guardianPhone,
                        token: res.parentLink?.token || '',
                        lessonsCreated: res.lessonsCreated,
                        hasInvoice: !!res.invoice,
                        warnings: res.warnings || [],
                      })
                      clearDirty('wizard')
                      refreshAll()
                    } catch (ex: unknown) {
                      setWizardErr(errMsg(ex, 'Gagal mendaftarkan siswa'))
                    }
                  })
                }}
                className="space-y-5"
              >
                {wizardErr && (
                  <div className="text-[14px] bg-rose-50 border border-rose-200 text-rose-700 p-2.5 rounded-lg">
                    {wizardErr}
                  </div>
                )}
                <FormSection title="Siswa & wali" desc="Data anak dan kontak wali untuk tagihan dan tautan portal.">
                <Input name="name" label="Nama Siswa *" required />
                <Select name="level" label="Jenjang *" defaultValue="SD 5">
                  {STUDENT_LEVELS.map((lv) => (
                    <option key={lv} value={lv}>{lv}</option>
                  ))}
                </Select>
                  <Input name="guardianName" label="Nama Wali *" required />
                  <Input name="guardianPhone" label="No. HP Wali *" type="tel" inputMode="tel" required />
                </FormSection>
                <FormSection title="Paket pertama" desc="Kelas kelompok yang sudah ada, atau les privat baru.">
                <div className="flex gap-2 sm:col-span-full">
                  {(['GROUP', 'PRIVATE'] as const).map((mode) => (
                    <Button
                      key={mode}
                      size="sm"
                      type="button"
                      aria-pressed={wizardMode === mode}
                      variant={wizardMode === mode ? 'primary' : 'secondary'}
                      onClick={() => {
                        setWizardErr('')
                        setWizardMode(mode)
                      }}
                    >
                      {mode === 'GROUP' ? 'Kelas Kelompok' : 'Les Privat'}
                    </Button>
                  ))}
                </div>
                {wizardMode === 'GROUP' ? (
                  classes.some((c) => c.active && (c.schedules || []).length > 0) ? (
                    <div className="sm:col-span-full">
                    <Select name="scheduleId" label="Kelas & Jam *" required defaultValue="">
                      <option value="">Pilih kelas dan jam...</option>
                      {classes
                        .filter((c) => c.active && (c.schedules || []).length > 0)
                        .map((c) => (
                          <optgroup key={c.id} label={`${c.name} — ${rp(c.price)} (${fmtNum(c.totalSessions)}x)`}>
                            {(c.schedules || []).map((sch) => (
                              <option key={sch.id} value={sch.id}>
                                {c.name} · {sch.label}, {DAY_CHIPS.filter((d) => sch.daysOfWeek.includes(d.value)).map((d) => d.short).join('+')} {sch.startTime} · {fmtNum(sch.memberCount)}/{fmtNum(sch.capacity)}
                              </option>
                            ))}
                          </optgroup>
                        ))}
                    </Select>
                    </div>
                  ) : (
                    <p className="text-[14px] text-[#92400E] bg-[#FEF3C7] p-2.5 rounded-lg sm:col-span-full">
                      Belum ada kelas dengan pilihan jam. Buat dulu di menu Kelas, atau pilih Les Privat.
                    </p>
                  )
                ) : (
                  <>
                    <Input name="subject" label="Mata Pelajaran / Nama Privat *" required placeholder="Mis. Privat Matematika" />
                    <Select name="teacherId" label="Guru Pengampu *" required defaultValue="">
                      <option value="">Pilih guru...</option>
                      {teachers
                        .filter((t) => t.active && t.role !== 'ADMIN')
                        .map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.name}
                          </option>
                        ))}
                    </Select>
                      <NumberInput name="price" label="Harga Paket (Rp) *" required placeholder="800.000" />
                      <NumberInput name="total" label="Jumlah Pertemuan *" required defaultValue={4} />
                      {isOwner && <NumberInput name="feePerSession" label="Honor Guru / Sesi (Rp)" defaultValue={defaultFee(settings, 'PRIVATE')} />}
                      <TimePicker name="startTime" label="Jam Mulai *" defaultValue="16:00" />
                      <DayPicker label="Hari Rutin *" value={enrollDays} onToggle={(v) => setEnrollDays((prev) => toggleIn(prev, v))} />
                  </>
                )}
                <label className="flex cursor-pointer items-center gap-2 text-[14px] text-[#4c5751] sm:col-span-full">
                  <input type="checkbox" name="autoInvoice" defaultChecked className="accent-[#1f5d40]" />
                  <span>Sekaligus terbitkan tagihan wali</span>
                </label>
                </FormSection>
                <div className="flex justify-end gap-2 pt-1">
                  <Button type="button" variant="secondary" onClick={leaveDetail}>
                    Batal
                  </Button>
                  <Button type="submit" disabled={!!busy.wizard} loading={!!busy.wizard}>
                    {busy.wizard ? 'Memproses…' : 'Daftarkan & Buat Tautan'}
                  </Button>
                </div>
              </form>
            )}
            </FormPage>
          )}

          {tab === 'classes' && openForm === 'baru' && !routePending && (
            <FormPage
              title="Tambah Kelas"
              subtitle="Paket kelas beserta pilihan jam pertamanya. Jam lain bisa ditambahkan nanti."
              back="Kembali ke Kelas"
              onBack={() => guardLeave(() => setShowCreate(false))}
            >
                  <form
                    onChange={() => markDirty('createClass')}
                    onSubmit={async (e) => {
                      e.preventDefault()
                                            const fd = new FormData(e.currentTarget)
                      if (newClassDays.length === 0) {
                        setErr('Pilih minimal satu hari rutin untuk pilihan jam pertama.')
                        return
                      }
                      const teacherId = String(fd.get('teacherId') || '')
                      if (!teacherId) {
                        setErr('Pilih guru pengampu untuk pilihan jam pertama.')
                        return
                      }
                      await withBusy('createClass', async () => {
                        try {
                          await api.createClass({
                            name: String(fd.get('name')),
                            subject: String(fd.get('subject')),
                            service: 'GROUP',
                            location: String(fd.get('location') || '').trim() || 'Bimbel Agape',
                            curriculum: String(fd.get('curriculum') || 'NASIONAL'),
                            price: num(fd, 'price'),
                            totalSessions: num(fd, 'totalSessions', 4),
                            feePerSession: optNum(fd, 'feePerSession') ?? defaultFee(settings, 'GROUP'),
                            isIntensive: fd.get('isIntensive') === 'on',
                            schedules: [
                              {
                                label: String(fd.get('schLabel') || '').trim() || 'Reguler',
                                teacherId,
                                daysOfWeek: newClassDays,
                                startTime: String(fd.get('startTime') || '15:00'),
                                durationMinutes: num(fd, 'durationMinutes', settings?.durationMinutes ?? 60),
                                capacity: num(fd, 'capacity', 10),
                              },
                            ],
                          })
                          notify('Kelas & pilihan jam berhasil dibuat')
                          clearDirty('createClass')
                          setShowCreate(false)
                          refreshSome(['classes', 'audit'])
                        } catch (ex: unknown) {
                          setErr(errMsg(ex, 'Gagal menambah kelas'))
                        }
                      })
                    }}
                    className="space-y-5"
                  >
                    <FormSection title="Info kelas" desc="Nama dan mata pelajaran yang tampil di daftar kelas dan tagihan wali.">
                      <Input name="name" label="Nama Kelas *" required placeholder="Mis. English Grade 5" />
                      <Input name="subject" label="Mata Pelajaran *" required placeholder="Mis. Bahasa Inggris" />
                      <Select name="curriculum" label="Kurikulum *" defaultValue="NASIONAL">
                        <option value="NASIONAL">Nasional</option>
                        <option value="INTERNASIONAL">Internasional</option>
                      </Select>
                      <Input name="location" label="Lokasi / Ruang *" required defaultValue="Bimbel Agape" />
                    </FormSection>
                    <FormSection title="Harga & honor" desc="Harga satu paket dan honor guru untuk setiap siswa per sesi.">
                      <NumberInput name="price" label="Harga Paket (Rp) *" placeholder="600.000" required />
                      <NumberInput name="totalSessions" label="Jumlah Pertemuan *" defaultValue={4} required />
                      {isOwner && (
                        <NumberInput
                          name="feePerSession"
                          label="Honor Guru / Siswa / Sesi (Rp)"
                          defaultValue={defaultFee(settings, 'GROUP')}
                        />
                      )}
                      <label className="flex items-center gap-2 pt-1 text-[14px] text-[#2f3b35] sm:col-span-full">
                        <input type="checkbox" name="isIntensive" className="accent-[#1f5d40]" />
                        Kelas intensif sementara (otomatis terarsip saat semua kuota pertemuan habis)
                      </label>
                    </FormSection>
                    <FormSection title="Jam pertama" desc="Pilihan jam pertama kelas ini. Jam lain bisa ditambahkan di detail kelas.">
                      <Input name="schLabel" label="Label Pilihan Jam *" defaultValue="Sore" required />
                      <Select name="teacherId" label="Guru Pengampu *" required defaultValue="">
                        <option value="">Pilih guru...</option>
                        {teachers
                          .filter((t) => t.active)
                          .map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.name}
                            </option>
                          ))}
                      </Select>
                      <DayPicker
                        label="Hari Rutin *"
                        value={newClassDays}
                        onToggle={(v) => setNewClassDays((prev) => toggleIn(prev, v))}
                      />
                      <TimePicker name="startTime" label="Jam Mulai *" defaultValue="15:00" />
                      <NumberInput name="durationMinutes" label="Durasi (Menit)" defaultValue={settings?.durationMinutes ?? 60} />
                      <NumberInput name="capacity" label="Kapasitas Siswa" defaultValue={10} />
                    </FormSection>
                    <div className="flex justify-end gap-2">
                      <Button type="button" variant="secondary" onClick={() => guardLeave(() => setShowCreate(false))}>
                        Batal
                      </Button>
                      <Button type="submit" disabled={!!busy.createClass} loading={!!busy.createClass}>
                        Simpan Kelas
                      </Button>
                    </div>
                  </form>
            </FormPage>
          )}

          {tab === 'lessons' && openForm === 'baru' && !routePending && (
            <FormPage
              title="Buat Jadwal"
              subtitle="Satu sesi atau pola mingguan untuk kelas dan siswa."
              back="Kembali ke Jadwal"
              onBack={() =>
                guardLeave(() => {
                  setShowCreate(false)
                  setLessonCycleIds([])
                })
              }
            >
                  <form
                    noValidate
                    onChange={() => markDirty('createLesson')}
                    onSubmit={async (e) => {
                      e.preventDefault()
                      setLessonFormErr('')
                      const fd = new FormData(e.currentTarget)
                      if (!String(fd.get('teacherId') || '').trim()) {
                        setLessonFormErr('Pilih guru dulu ya.')
                        return
                      }
                      const classIdVal = String(fd.get('classId') || '')
                      if (!classIdVal && lessonCycleIds.length === 0) {
                        setLessonFormErr('Pilih kelas atau minimal satu peserta dulu ya.')
                        return
                      }
                      const weeksVal = num(fd, 'weeks', 1)
                      const durationVal = num(fd, 'durationMinutes', 60)
                      if (weeksVal < 1 || weeksVal > 24) {
                        setLessonFormErr('Ulang mingguan harus 1–24.')
                        return
                      }
                      if (lessonDays.length === 0) {
                        setLessonFormErr('Pilih minimal satu hari untuk pola jadwal.')
                        return
                      }
                      if (weeksVal === 1 && lessonDays.length === 1 && lessonDays[0] !== lessonStartDow) {
                        setLessonFormErr(
                          'Hari terpilih tidak sama dengan hari tanggal mulai. Sesuaikan tanggal mulai atau pilih hari lain/tambah minggu.',
                        )
                        return
                      }
                      if (durationVal < 15 || durationVal > 480) {
                        setLessonFormErr('Durasi sesi harus 15–480 menit.')
                        return
                      }
                      await withBusy('createLesson', async () => {
                      try {
                        const classId = String(fd.get('classId') || '')
                        const className = classes.find((c) => c.id === classId)?.name
                        const firstStudent = cycles.find((c) => c.id === lessonCycleIds[0])?.studentName
                        const autoTitle = className
                          ? `Sesi ${className}`
                          : firstStudent
                            ? `Sesi ${firstStudent}`
                            : 'Sesi Belajar'
                        const res = await api.createLesson({
                          title: String(fd.get('title') || '').trim() || autoTitle,
                          teacherId: fd.get('teacherId'),
                          startsAt: fd.get('startsAt'),
                          durationMinutes: durationVal,
                          location: String(fd.get('location') || '').trim() || 'Bimbel Agape',
                          weeks: weeksVal,
                          ...(weeksVal > 1 || lessonDays.length > 1
                            ? { daysOfWeek: [...lessonDays].sort((a, b) => a - b) }
                            : {}),
                          classId,
                          cycleIds: lessonCycleIds,
                        })
                        const created = res.lessons?.length ?? lessonSessionCount
                        clearDirty('createLesson')
                        notify(`${fmtNum(created)} jadwal sesi dibuat`)
                        setLessonWarnings(res.warnings || [])
                        setLessonCycleIds([])
                        setShowCreate(false)
                        refreshSome(['lessons','summary','audit'])
                      } catch (ex: unknown) {
                        setLessonFormErr(errMsg(ex, 'Gagal membuat jadwal'))
                      }
                      })
                    }}
                    className="space-y-5"
                  >
                    {lessonFormErr && (
                      <div className="text-[14px] bg-rose-50 border border-rose-200 text-rose-700 p-2.5 rounded-lg">
                        {lessonFormErr}
                      </div>
                    )}
                    <FormSection title="Sesi" desc="Kapan, di mana, dan siapa gurunya. Pilih kelas agar anggotanya ikut otomatis.">
                    <Input name="title" label="Judul Sesi (kosong = otomatis)" placeholder="Otomatis dari kelas/siswa" />
                    <Select
                      name="teacherId"
                      label="Guru *"
                      required
                      value={lessonTeacherId}
                      onChange={(e) => setLessonTeacherId(e.target.value)}
                    >
                      <option value="">Pilih guru...</option>
                      {teachers
                        .filter((t) => t.active)
                        .map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.name}
                          </option>
                        ))}
                    </Select>
                    <DateTimePicker
                      name="startsAt"
                      label="Waktu Mulai (WIB) *"
                      defaultValue={lessonStartAt}
                      withTime
                      disablePast
                      onChange={(v) => {
                        setLessonStartAt(v)
                        if (!lessonDaysTouched) setLessonDays([dowOfYMD(v.slice(0, 10))])
                      }}
                    />
                    <Input name="location" label="Lokasi / Ruang" defaultValue="Bimbel Agape" />
                    <Select name="classId" label="Kelas (opsional)">
                      <option value="">Pilih kelas (otomatis ikutkan anggota)...</option>
                      {classes
                        .filter((c) => c.active)
                        .map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                    </Select>
                    </FormSection>
                    <FormSection title="Peserta" cols={1} desc="Boleh pilih banyak. Jika kelas dipilih, peserta ini menambah anggota kelas.">
                    <div className="space-y-1.5">
                      <p className="text-[14px] text-[#5d6b63] lg:hidden">
                        Boleh pilih banyak. Jika kelas dipilih, peserta ini menambah anggota kelas.
                      </p>
                      <div className="max-h-64 overflow-y-auto border border-[#cbd5cf] rounded-xl p-2 grid sm:grid-cols-2 gap-1">
                        {cycles
                          .filter(
                            (c) =>
                              c.usedSlots < c.total &&
                              students.find((st) => st.id === c.studentId)?.active !== false,
                          )
                          .map((c) => (
                          <label
                            key={c.id}
                            className="flex items-center gap-2 text-[13px] px-2 py-1.5 rounded-lg hover:bg-[#F4F8F5] cursor-pointer"
                          >
                            <input
                              type="checkbox"
                              checked={lessonCycleIds.includes(c.id)}
                              onChange={(e) =>
                                setLessonCycleIds((prev) =>
                                  e.target.checked ? [...prev, c.id] : prev.filter((id) => id !== c.id),
                                )
                              }
                              className="accent-[#1f5d40]"
                            />
                            <span>
                              {c.studentName} — {c.name}
                              {!c.paidAt && <span className="text-[#B45309] font-semibold"> (belum lunas)</span>}
                            </span>
                          </label>
                          ))}
                        {cycles.filter((c) => c.usedSlots < c.total).length === 0 && (
                          <p className="text-[14px] text-[#5d6b63] px-2 py-1">Belum ada paket siswa yang masih aktif.</p>
                        )}
                      </div>
                    </div>
                    </FormSection>
                    <FormSection title="Pengulangan" desc="Buat satu sesi, atau pola mingguan sampai 24 minggu.">
                    <NumberInput
                      name="weeks"
                      label="Ulang Mingguan (1-24)"
                      value={lessonWeeks}
                      onInput={(e) => setLessonWeeks(e.currentTarget.value.replace(/\D/g, ''))}
                    />
                    <NumberInput
                      name="durationMinutes"
                      label="Durasi (Menit)"
                      defaultValue={settings?.durationMinutes ?? 60}
                    />
                    <DayPicker
                      label="Hari dalam Seminggu (untuk pola berulang, mis. Senin + Kamis)"
                      value={lessonDays}
                      onToggle={(v) => {
                        setLessonDaysTouched(true)
                        setLessonDays((prev) => toggleIn(prev, v))
                      }}
                    >
                      <p className="text-[14px] text-[#4C5751]">
                        {lessonDays.length === 0 ? (
                          <span className="text-[#B91C1C] font-semibold">Pilih minimal satu hari.</span>
                        ) : (
                          <>
                            <b className="text-[#1f5d40]">{fmtNum(lessonSessionCount)} sesi akan dibuat</b>{' '}
                            ({fmtNum(lessonWeeksNum)} minggu ×{' '}
                            {DAY_CHIPS.filter((d) => lessonDays.includes(d.value))
                              .map((d) => d.label)
                              .join(' + ')}
                            {lessonDays.some((d) => d < lessonStartDow) &&
                              ', hari sebelum tanggal mulai di minggu pertama dilewati'}
                            ).
                          </>
                        )}
                      </p>
                      {lessonTeacherId &&
                        teachers.find((t) => t.id === lessonTeacherId)?.role === 'TEACHER' &&
                        lessonDays.length > 0 && (
                        <div className="text-[14px] bg-[#F8FAF9] border border-[#E3E8E5] rounded-xl px-3 py-2 space-y-0.5">
                          <p className="font-semibold text-[#141c18]">
                            Jadwal kosong {lessonTeacherName} pada hari terpilih:
                          </p>
                          {DAY_CHIPS.filter((d) => lessonDays.includes(d.value)).map((d) => {
                            const slots = availForDay(lessonTeacherId, d.value)
                            return (
                              <p key={d.value} className="text-[#4C5751]">
                                {d.label}:{' '}
                                {slots.length === 0 ? (
                                  <span className="text-[#B45309] font-semibold">
                                    tidak ada jadwal kosong disetor
                                  </span>
                                ) : (
                                  <span className="tabular">
                                    {slots
                                      .map((a) => `${a.startTime}–${a.endTime}${a.note ? ` (${a.note})` : ''}`)
                                      .join(', ')}
                                  </span>
                                )}
                              </p>
                            )
                          })}
                        </div>
                      )}
                    </DayPicker>
                    </FormSection>
                    <div className="flex justify-end gap-2">
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={() =>
                          guardLeave(() => {
                            setShowCreate(false)
                            setLessonCycleIds([])
                          })
                        }
                      >
                        Batal
                      </Button>
                      <Button type="submit" disabled={!!busy.createLesson} loading={!!busy.createLesson}>
                        {busy.createLesson ? 'Menyimpan…' : 'Simpan Jadwal'}
                      </Button>
                    </div>
                  </form>
            </FormPage>
          )}

          {selectedStudent && editingStudent && openForm === 'ubah' && !routePending && (
            <FormPage
              title="Edit Data Siswa"
              subtitle="Data siswa dan kontak walinya."
              back={`Kembali ke ${selectedStudent.name}`}
              onBack={() => guardLeave(() => setEditingStudent(null))}
            >
                  <form
                    key={editingStudent.id}
                    onChange={() => markDirty('editStudent')}
                    onSubmit={async (e) => {
                      e.preventDefault()
                      const fd = new FormData(e.currentTarget)
                      await withBusy('editStudent', async () => {
                      try {
                        await api.updateStudent(editingStudent.id, {
                          name: String(fd.get('name')),
                          level: String(fd.get('level')),
                          school: String(fd.get('school')),
                          guardianName: String(fd.get('guardianName')),
                          guardianPhone: String(fd.get('guardianPhone')),
                          address: String(fd.get('address')),
                          notes: String(fd.get('notes')),
                          curriculum: String(fd.get('curriculum') || 'NASIONAL') as 'NASIONAL' | 'INTERNASIONAL',
                          active: fd.get('active') === 'on',
                        })
                        clearDirty('editStudent')
                        notify('Data siswa diperbarui')
                        setEditingStudent(null)
                        refreshSome(['students','cycles','invoices'])
                      } catch (ex: unknown) {
                        setErr(errMsg(ex, 'Gagal memperbarui siswa'))
                      }
                      })
                    }}
                    className="space-y-5"
                  >
                    <FormSection title="Data siswa" desc="Nama, jenjang, dan sekolah siswa.">
                    <Input name="name" label="Nama Siswa *" required defaultValue={editingStudent.name} />
                    <Select name="level" label="Jenjang *" required defaultValue={editingStudent.level}>
                      {STUDENT_LEVELS.map((lv) => (
                        <option key={lv} value={lv}>{lv}</option>
                      ))}
                    </Select>
                    <Input name="school" label="Sekolah (opsional)" defaultValue={editingStudent.school} />
                    <Select name="curriculum" label="Kurikulum Sekolah" defaultValue={editingStudent.curriculum || 'NASIONAL'}>
                      <option value="NASIONAL">Nasional</option>
                      <option value="INTERNASIONAL">Internasional</option>
                    </Select>
                    </FormSection>
                    <FormSection title="Wali & catatan" desc="Kontak wali untuk tagihan dan pengingat.">
                    <Input name="guardianName" label="Nama Wali *" required defaultValue={editingStudent.guardianName} />
                    <Input name="guardianPhone" label="No. HP Wali *" type="tel" inputMode="tel" required defaultValue={editingStudent.guardianPhone} />
                    <Input name="address" label="Alamat (opsional)" defaultValue={editingStudent.address} />
                    <Input name="notes" label="Catatan (opsional)" defaultValue={editingStudent.notes} />
                    <label className="flex items-center gap-2 text-[14px] text-[#2f3b35] sm:col-span-full pt-1">
                      <input type="checkbox" name="active" defaultChecked={editingStudent.active} className="accent-[#1f5d40]" />
                      Siswa aktif
                    </label>
                    </FormSection>
                    <div className="flex justify-end gap-2">
                      <Button type="button" variant="secondary" onClick={() => guardLeave(() => setEditingStudent(null))}>
                        Batal
                      </Button>
                      <Button type="submit" disabled={!!busy.editStudent || !!busy.editTeacher}>Simpan Perubahan</Button>
                    </div>
                  </form>
            </FormPage>
          )}

          {enrollModal && (openForm === 'paket' || openForm === 'siswa') && !routePending && (
            <FormPage
              title={openForm === 'siswa' ? 'Masukkan Siswa ke Kelas' : 'Tambah Paket'}
              subtitle={openForm === 'siswa' ? 'Pilih siswa dan jam kelasnya.' : 'Kelas kelompok atau les privat berikutnya.'}
              back={`Kembali ke ${enrollModal.student?.name || enrollModal.classGroup?.name || 'Siswa'}`}
              onBack={() => guardLeave(() => setEnrollModal(null))}
            >

          <form
            onChange={() => markDirty('enroll')}
            onSubmit={async (e) => {
              e.preventDefault()
              const fd = new FormData(e.currentTarget)
              const studentId = String(fd.get('studentId') || enrollModal.student?.id || '')
              if (!studentId) {
                setErr('Pilih siswa terlebih dahulu.')
                return
              }
              await withBusy('enrollStudent', async () => {
                try {
                  if (enrollModal.mode === 'GROUP') {
                    const clsId = String(fd.get('classId') || enrollClassId)
                    const schId = String(fd.get('scheduleId') || '')
                    const res = await api.enrollStudent({
                      studentId,
                      classId: clsId,
                      scheduleId: schId,
                      startDate: String(fd.get('startDate') || ''),
                      discount: num(fd, 'discount'),
                      discountNote: String(fd.get('discountNote') || '').trim(),
                    })
                    notify(
                      `${res.lessonsCreated > 0 ? `${fmtNum(res.lessonsCreated)} jadwal dibuat & ` : ''}siswa terdaftar${res.warnings?.length ? ` (${res.warnings.join(' ')})` : ''}`,
                    )
                  } else {
                    const teacherId = String(fd.get('teacherId') || '')
                    if (!teacherId || enrollDays.length === 0) {
                      setErr('Pilih guru dan minimal satu hari rutin.')
                      return
                    }
                    const res = await api.enrollStudent({
                      studentId,
                      teacherId,
                      name: String(fd.get('name') || '').trim(),
                      price: num(fd, 'price'),
                      total: num(fd, 'total', 4),
                      feePerSession: optNum(fd, 'feePerSession') ?? defaultFee(settings, 'PRIVATE'),
                      daysOfWeek: enrollDays,
                      startTime: String(fd.get('startTime') || '15:00'),
                      durationMinutes: num(fd, 'durationMinutes', settings?.durationMinutes ?? 60),
                      startDate: String(fd.get('startDate') || ''),
                      discount: num(fd, 'discount'),
                      discountNote: String(fd.get('discountNote') || '').trim(),
                    })
                    notify(`Privat terdaftar & ${fmtNum(res.lessonsCreated)} jadwal dibuat`)
                    if (res.warnings?.length) setErr(res.warnings.join(' '))
                  }
                  clearDirty('enroll')
                  setEnrollModal(null)
                  refreshAll()
                } catch (ex: unknown) {
                  setErr(errMsg(ex, 'Gagal mendaftarkan keikutsertaan'))
                }
              })
            }}
            className="space-y-5"
          >
            <FormSection title="Paket" desc="Kelas kelompok yang sudah ada, atau les privat baru.">
          <div className="flex gap-2 sm:col-span-full">
            <Button
              size="sm"
              type="button"
              variant={enrollModal.mode === 'GROUP' ? 'primary' : 'secondary'}
              onClick={() => setEnrollModal((m) => (m ? { ...m, mode: 'GROUP' } : null))}
            >
              Kelas Kelompok
            </Button>
            <Button
              size="sm"
              type="button"
              variant={enrollModal.mode === 'PRIVATE' ? 'primary' : 'secondary'}
              onClick={() => setEnrollModal((m) => (m ? { ...m, mode: 'PRIVATE' } : null))}
            >
              Les Privat
            </Button>
          </div>
            <div className="sm:col-span-full">
            <Select name="studentId" label="Siswa *" required defaultValue={enrollModal.student?.id || ''}>
              <option value="">Pilih siswa...</option>
              {students
                .filter((s) => s.active)
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.level})
                  </option>
                ))}
            </Select>
            </div>

            {enrollModal.mode === 'GROUP' ? (
              <>
                <Select
                  name="classId"
                  label="Kelas Kelompok *"
                  required
                  value={enrollClassId}
                  onChange={(e) => setEnrollClassId(e.target.value)}
                >
                  <option value="">Pilih kelas...</option>
                  {classes
                    .filter((c) => c.active)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} — {rp(c.price)} ({fmtNum(c.totalSessions)}x)
                      </option>
                    ))}
                </Select>
                <Select name="scheduleId" label="Pilihan Jam *" required>
                  <option value="">Pilih jam...</option>
                  {((classes.find((c) => c.id === enrollClassId)?.schedules) || []).map((sch) => (
                    <option key={sch.id} value={sch.id}>
                      {sch.label} · {sch.teacherName} ({DAY_CHIPS.filter((d) => sch.daysOfWeek.includes(d.value)).map((d) => d.short).join('+')} {sch.startTime}) · {fmtNum(sch.memberCount)}/{fmtNum(sch.capacity)}
                    </option>
                  ))}
                </Select>
              </>
            ) : (
              <>
                <Input name="name" label="Mata Pelajaran / Nama Privat *" required placeholder="Mis. Privat Matematika" />
                <Select name="teacherId" label="Guru Pengampu *" required defaultValue="">
                  <option value="">Pilih guru...</option>
                  {teachers
                    .filter((t) => t.active)
                    .map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                </Select>
                <NumberInput name="price" label="Harga Paket (Rp) *" required placeholder="800.000" />
                <NumberInput name="total" label="Jumlah Pertemuan *" required defaultValue={4} />
                {isOwner && <NumberInput name="feePerSession" label="Honor Guru / Sesi (Rp)" defaultValue={defaultFee(settings, 'PRIVATE')} />}
                <TimePicker name="startTime" label="Jam Mulai *" defaultValue="16:00" />
                <DayPicker label="Hari Rutin *" value={enrollDays} onToggle={(v) => setEnrollDays((prev) => toggleIn(prev, v))} />
              </>
            )}
            </FormSection>
            <FormSection title="Diskon & mulai" desc="Potongan harga bila ada, dan tanggal sesi pertama.">
              <NumberInput name="discount" label="Diskon (Rp, opsional)" placeholder="0" />
              <Input name="discountNote" label="Catatan Diskon" placeholder="Kakak-beradik" />
              <DateTimePicker name="startDate" label="Mulai Tanggal (WIB)" defaultValue={wibTodayYMD(1)} />
            </FormSection>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="secondary" onClick={() => guardLeave(() => setEnrollModal(null))}>
                Batal
              </Button>
              <Button type="submit" disabled={!!busy.enrollStudent} loading={!!busy.enrollStudent}>
                Daftarkan &amp; Buat Jadwal
              </Button>
            </div>
          </form>
            </FormPage>
          )}

          {routePending && (
            <div role="status" className="rounded-[20px] border border-white bg-white/80 px-5 py-8 text-[15px] text-[#4a5a51]">
              Memuat detail…
            </div>
          )}

          {tab === 'students' && selectedStudent && (!openForm || phone) && !routePending && (
            <div className="space-y-4">
              <BackLink onClick={leaveDetail}>{backLabel}</BackLink>
              <PageHeader
                title={
                  <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    {selectedStudent.name}
                    {selectedStudent.isTrial && <Badge tone="warn">Trial</Badge>}
                    {!selectedStudent.active && <Badge tone="neutral">Nonaktif</Badge>}
                  </span>
                }
                subtitle={[selectedStudent.level, selectedStudent.school].filter(Boolean).join(' · ')}
                action={
                  isStaff && (
                    <HeaderActions
                      more={[
                        {
                          label: 'Tautan Wali',
                          icon: <Link2 size={16} />,
                          onSelect: () => requestParentLink(selectedStudent.id, selectedStudent.name),
                        },
                        { label: 'Edit Data', onSelect: () => setEditingStudent(selectedStudent) },
                      ]}
                      placement="compact"
                    />
                  )
                }
              />
              <StudentDetail
                student={selectedStudent}
                cycles={cycles}
                classes={classes}
                isOwner={isOwner}
                isStaff={isStaff}
                handlers={cycleHandlers}
                onAdd={isStaff ? () => openEnroll(selectedStudent) : undefined}
              />
            </div>
          )}

          {tab === 'classes' && selectedClass && (!openForm || phone) && (
            <div className="space-y-4">
              <BackLink onClick={leaveDetail}>{backLabel}</BackLink>
              <PageHeader
                title={selectedClass.cls.name}
                subtitle={isStaff ? `${selectedClass.cls.subject} · ${rp(selectedClass.cls.price)} untuk ${fmtNum(selectedClass.cls.totalSessions)} pertemuan` : `${selectedClass.cls.subject} · ${fmtNum(selectedClass.cls.totalSessions)} pertemuan`}
                action={
                  isStaff && (
                    <HeaderActions
                      placement="compact"
                      more={[
                        {
                          label: 'Perpanjang Semua',
                          onSelect: () => {
                                setConfirmErr('')
                                setConfirmAction({
                                  title: 'Perpanjang Semua Anggota?',
                                  body: `Semua anggota aktif di kelas "${selectedClass.cls.name}" yang kuotanya sudah habis akan dibuatkan siklus baru, tagihan, dan jadwal otomatis. Anggota yang masih punya sisa pertemuan dilewati.`,
                                  confirmLabel: 'Ya, Perpanjang Semua',
                                  run: async () => {
                                    const res = await api.renewClassCycles(selectedClass.cls.id)
                                    notify(
                                      res.unscheduled > 0
                                        ? `${fmtNum(res.renewed)} anggota diperpanjang. ${fmtNum(res.unscheduled)} dilewati karena jamnya sudah dihapus; pindahkan ke jam lain dulu`
                                        : res.renewed === 0
                                        ? 'Tidak ada yang diperpanjang: semua anggota masih punya sisa pertemuan'
                                        : `${fmtNum(res.renewed)} anggota diperpanjang${res.skipped > 0 ? `, ${fmtNum(res.skipped)} dilewati (masih ada sisa pertemuan)` : ''}`,
                                    )
                                    refreshAll()
                                  },
                                })
},
                        },
                      ]}
                    />
                  )
                }
              />
              <div className="space-y-4">
                <Panel
                  title="Pilihan Jam"
                  action={
                    isStaff && (
                            <SectionAdd name="Tambah pilihan jam" onClick={() => setAddScheduleOpen(true)} />
                          )
                  }
                >
                  <div className="space-y-3">
                        {isStaff && addScheduleOpen && (
                          <FormModal title="Tambah Jam" subtitle="Pilihan jam baru untuk kelas ini" {...modalProps(() => setAddScheduleOpen(false))}>
                          <form
                            onSubmit={async (e) => {
                              e.preventDefault()
                              const fd = new FormData(e.currentTarget)
                              const teacherId = String(fd.get('teacherId') || '')
                              if (!teacherId || newScheduleDays.length === 0) {
                                setErr('Pilih guru dan minimal satu hari rutin.')
                                return
                              }
                              try {
                                const res = await api.addClassSchedule(selectedClass.cls.id, {
                                  label: String(fd.get('label') || '').trim() || 'Reguler',
                                  teacherId,
                                  daysOfWeek: newScheduleDays,
                                  startTime: String(fd.get('startTime') || '15:00'),
                                  durationMinutes: num(fd, 'durationMinutes', 60),
                                  capacity: num(fd, 'capacity', 10),
                                })
                                if (res.warnings?.length) {
                                  notify(res.warnings[0])
                                } else {
                                  notify('Pilihan jam ditambahkan')
                                }
                                setAddScheduleOpen(false)
                                refreshSome(['classes', 'audit'])
                              } catch (ex: unknown) {
                                setErr(errMsg(ex, 'Gagal menambah pilihan jam'))
                              }
                            }}
                            className="grid gap-3 sm:grid-cols-2"
                          >
                            <Input name="label" label="Label Jam *" required placeholder="Mis. Pagi / Sore" />
                            <Select name="teacherId" label="Guru *" required defaultValue="">
                              <option value="">Pilih guru...</option>
                              {teachers
                                .filter((t) => t.active)
                                .map((t) => (
                                  <option key={t.id} value={t.id}>
                                    {t.name}
                                  </option>
                                ))}
                            </Select>
                            <TimePicker name="startTime" label="Jam Mulai *" defaultValue="16:00" />
                            <NumberInput name="capacity" label="Kapasitas" defaultValue={10} />
                            <div className="sm:col-span-2 flex flex-wrap gap-1">
                              {DAY_CHIPS.map((d) => {
                                const active = newScheduleDays.includes(d.value)
                                return (
                                  <button
                                    key={d.value}
                                    type="button"
                                    onClick={() =>
                                      setNewScheduleDays((prev) =>
                                        prev.includes(d.value) ? prev.filter((x) => x !== d.value) : [...prev, d.value],
                                      )
                                    }
                                    className={`h-10 px-3 rounded-lg text-[14px] font-semibold border cursor-pointer ${
                                      active ? 'bg-[#1f5d40] text-white border-[#1f5d40]' : 'bg-white border-[#cbd5cf] text-[#4C5751]'
                                    }`}
                                  >
                                    {d.short}
                                  </button>
                                )
                              })}
                            </div>
                            <div className="sm:col-span-2 flex justify-end gap-2">
                              <Button type="button" variant="secondary" onClick={() => closeModal(() => setAddScheduleOpen(false))}>
                                Batal
                              </Button>
                              <Button type="submit">Simpan Jam</Button>
                            </div>
                          </form>
                          </FormModal>
                        )}

                        {isStaff && editingSchedule && (
                          <FormModal title="Edit Jam" subtitle={`Pilihan jam ${editingSchedule.label} di kelas ${selectedClass.cls.name}`} {...modalProps(() => setEditingSchedule(null))}>
                          <form
                            onSubmit={async (e) => {
                              e.preventDefault()
                              const fd = new FormData(e.currentTarget)
                              const teacherId = String(fd.get('teacherId') || '')
                              if (!teacherId || editScheduleDays.length === 0) {
                                setErr('Pilih guru dan minimal satu hari rutin.')
                                return
                              }
                              const optOrNull = (name: string) =>
                                String(fd.get(name) ?? '').trim() === '' ? null : num(fd, name)
                              try {
                                const res = await api.updateClassSchedule(selectedClass.cls.id, editingSchedule.id, {
                                  label: String(fd.get('label') || '').trim() || 'Reguler',
                                  teacherId,
                                  daysOfWeek: editScheduleDays,
                                  startTime: String(fd.get('startTime') || '15:00'),
                                  durationMinutes: num(fd, 'durationMinutes', 60),
                                  capacity: num(fd, 'capacity', 10),
                                  priceOverride: optOrNull('priceOverride'),
                                  ...(isOwner ? { feeOverride: optOrNull('feeOverride') } : {}),
                                })
                                notify(
                                  res.lessonsMoved > 0
                                    ? `Pilihan jam diubah, ${fmtNum(res.lessonsMoved)} sesi mendatang mengikuti jadwal baru`
                                    : 'Pilihan jam diubah',
                                )
                                if (res.warnings?.length) setErr(res.warnings.join(' '))
                                setEditingSchedule(null)
                                refreshSome(['classes', 'lessons', 'cycles', 'audit'])
                              } catch (ex: unknown) {
                                setErr(errMsg(ex, 'Gagal mengubah pilihan jam'))
                              }
                            }}
                            className="grid gap-3 sm:grid-cols-2"
                          >
                            <Input name="label" label="Label Jam *" required placeholder="Mis. Pagi / Sore" defaultValue={editingSchedule.label} />
                            <Select name="teacherId" label="Guru *" required defaultValue={editingSchedule.teacherId}>
                              <option value="">Pilih guru...</option>
                              {teachers
                                .filter((t) => t.active || t.id === editingSchedule.teacherId)
                                .map((t) => (
                                  <option key={t.id} value={t.id}>
                                    {t.name}
                                  </option>
                                ))}
                            </Select>
                            <TimePicker name="startTime" label="Jam Mulai *" defaultValue={editingSchedule.startTime} />
                            <NumberInput name="durationMinutes" label="Durasi (menit)" defaultValue={editingSchedule.durationMinutes} />
                            <NumberInput name="capacity" label="Kapasitas" defaultValue={editingSchedule.capacity} />
                            <NumberInput
                              name="priceOverride"
                              label="Harga khusus (opsional)"
                              placeholder="Ikut harga kelas"
                              defaultValue={editingSchedule.priceOverride ?? ''}
                            />
                            {isOwner && (
                              <NumberInput
                                name="feeOverride"
                                label="Honor khusus per sesi (opsional)"
                                placeholder="Ikut honor kelas"
                                defaultValue={editingSchedule.feeOverride ?? ''}
                              />
                            )}
                            <div className="sm:col-span-2 flex flex-wrap gap-1">
                              {DAY_CHIPS.map((d) => {
                                const active = editScheduleDays.includes(d.value)
                                return (
                                  <button
                                    key={d.value}
                                    type="button"
                                    onClick={() =>
                                      setEditScheduleDays((prev) =>
                                        prev.includes(d.value) ? prev.filter((x) => x !== d.value) : [...prev, d.value],
                                      )
                                    }
                                    className={`h-10 px-3 rounded-lg text-[14px] font-semibold border cursor-pointer ${
                                      active ? 'bg-[#1f5d40] text-white border-[#1f5d40]' : 'bg-white border-[#cbd5cf] text-[#4C5751]'
                                    }`}
                                  >
                                    {d.short}
                                  </button>
                                )
                              })}
                            </div>
                            <p className="sm:col-span-2 text-[13px] text-[#5d6b63]">
                              Sesi mendatang yang belum mulai mengikuti hari, jam, dan guru baru; jumlah sisa pertemuan tetap.
                              Sesi yang sudah selesai tidak berubah. Harga dan honor khusus berlaku untuk pendaftaran baru.
                            </p>
                            <div className="sm:col-span-2 flex justify-end gap-2">
                              <Button type="button" variant="secondary" onClick={() => closeModal(() => setEditingSchedule(null))}>
                                Batal
                              </Button>
                              <Button type="submit">Simpan Perubahan</Button>
                            </div>
                          </form>
                          </FormModal>
                        )}

                        {((classes.find((x) => x.id === selectedClass.cls.id)?.schedules) || []).length === 0 ? (
                          <p className="text-[14px] text-[#5d6b63]">Belum ada pilihan jam. Tambahkan pilihan jam dulu.</p>
                        ) : (
                          <div className="divide-y divide-[#EEF2EF]">
                            {((classes.find((x) => x.id === selectedClass.cls.id)?.schedules) || []).map((sch: ClassSchedule) => (
                              <div key={sch.id} className="flex items-center justify-between gap-2 py-2.5 text-[14px] first:pt-0 last:pb-0">
                                <div>
                                  <p className="font-semibold text-[#141c18]">
                                    {sch.label} · {sch.teacherName}
                                  </p>
                                  <p className="text-[#5d6b63] tabular">
                                    {DAY_CHIPS.filter((d) => sch.daysOfWeek.includes(d.value)).map((d) => d.short).join('+')} {sch.startTime} ({sch.durationMinutes}m) · {fmtNum(sch.memberCount)}/{fmtNum(sch.capacity)} siswa
                                  </p>
                                </div>
                                {isStaff && (
                                  <div className="flex items-center gap-1">
                                    <Button
                                      type="button"
                                      variant="secondary"
                                      size="sm"
                                      onClick={() => {
                                        setEditScheduleDays([...sch.daysOfWeek])
                                        setEditingSchedule(sch)
                                      }}
                                    >
                                      Edit
                                    </Button>
                                  <MoreMenu
                                    compact
                                    size="sm"
                                    name={`Aksi jam ${sch.label}`}
                                    actions={[
                                      {
                                        label: 'Hapus Jam',
                                        danger: true,
                                        onSelect: () => {
                                          setConfirmErr('')
                                          setConfirmAction({
                                            title: 'Hapus Pilihan Jam?',
                                            body: `Pilihan jam ${sch.label} (${sch.teacherName}) akan dihapus dari kelas ini.`,
                                            confirmLabel: 'Ya, Hapus',
                                            danger: true,
                                            run: async () => {
                                              await api.deleteClassSchedule(selectedClass.cls.id, sch.id)
                                              notify('Pilihan jam dihapus')
                                              refreshSome(['classes', 'audit'])
                                            },
                                          })
                                        },
                                      },
                                    ]}
                                  />
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                  </div>
                </Panel>
                <Panel
                  title={`Anggota Aktif (${fmtNum(selectedClass.members.filter((m) => m.active).length)})`}
                  action={isStaff && <SectionAdd name="Masukkan siswa ke kelas" onClick={() => openEnrollToClass(selectedClass.cls)} />}
                >
                        {selectedClass.members.filter((m) => m.active).length === 0 ? (
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[14px] text-[#5d6b63]">
                            Belum ada anggota aktif di kelas ini.
                            {isStaff && <SectionAdd label="Masukkan Siswa" onClick={() => openEnrollToClass(selectedClass.cls)} />}
                          </div>
                        ) : (
                          <div className="divide-y divide-[#EEF2EF]">
                            {selectedClass.members
                              .filter((m) => m.active)
                              .map((m) => (
                                <div key={m.id} className="flex items-center justify-between py-2.5 text-[14px] first:pt-0 last:pb-0">
                                  <span className="font-semibold">
                                    {m.studentName} <span className="font-normal text-[#5d6b63]">({m.level})</span>
                                  </span>
                                  {isStaff && (
                                    <MoreMenu
                                      compact
                                      size="sm"
                                      name={`Aksi anggota ${m.studentName}`}
                                      actions={[
                                        {
                                          label: 'Keluarkan dari Kelas',
                                          icon: <UserMinus size={18} aria-hidden />,
                                          danger: true,
                                          onSelect: () => {
                                        const cls = selectedClass.cls
                                        const running = cycles.filter(
                                          (c) =>
                                            c.classId === cls.id &&
                                            c.studentId === m.studentId &&
                                            c.status !== 'STOPPED' &&
                                            c.status !== 'COMPLETED',
                                        )
                                        if (running.length === 1) {
                                          setModalErr('')
                                          setStopModal({ cycle: running[0], studentName: m.studentName })
                                          return
                                        }
                                        setConfirmErr('')
                                        setConfirmAction({
                                          title: 'Keluarkan dari Kelas?',
                                          body: `${m.studentName} dikeluarkan dari kelas "${cls.name}" dan semua sesi mendatangnya. Tagihan yang belum lunas dibatalkan, sisa pertemuan dibekukan.`,
                                          confirmLabel: 'Ya, Keluarkan',
                                          danger: true,
                                          run: async () => {
                                            await api.removeClassMember(cls.id, m.studentId)
                                            notify('Anggota dikeluarkan dari kelas')
                                            openClassMembers(cls)
                                            refreshAll()
                                          },
                                        })
},
                                        },
                                      ]}
                                    />
                                  )}
                                </div>
                              ))}
                          </div>
                        )}
                </Panel>
              </div>
            </div>
          )}

          {tab === 'lessons' && selectedLesson && (
            <div className="space-y-4">
              <BackLink onClick={leaveDetail}>{backLabel}</BackLink>
              {lessonWarningBox}
              <PageHeader
                title={
                  <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    {selectedLesson.lesson.title}
                  <Badge tone={selectedLesson.lesson.status === 'COMPLETED' ? 'brand' : selectedLesson.lesson.status === 'CANCELLED' ? 'danger' : 'neutral'}>
                    {selectedLesson.lesson.status === 'COMPLETED' ? 'Selesai' : selectedLesson.lesson.status === 'CANCELLED' ? 'Dibatalkan' : 'Terjadwal'}
                  </Badge>
                  </span>
                }
                subtitle={`${fmtDate(selectedLesson.lesson.startsAt)} · ${selectedLesson.lesson.teacherName || 'Guru'} · ${selectedLesson.lesson.location}`}
                action={
                  isStaff && (
                    <div className="header-compact flex items-center gap-2">
                      {selectedLesson.lesson.status === 'SCHEDULED' &&
                        wibDateKey(selectedLesson.lesson.startsAt) === wibTodayYMD(1) &&
                        (selectedLesson.participants || []).some((p) => p.guardianPhone) && (
                          <Button variant="secondary" className="max-sm:hidden" onClick={() => setPopup('remind')}>
                            Ingatkan Wali
                          </Button>
                        )}
                      {selectedLesson.lesson.status === 'SCHEDULED' && (
                        <Button variant="secondary" className="max-sm:hidden" onClick={() => setEditLessonOpen(true)}>
                          Ubah Jadwal
                        </Button>
                      )}
                      <div className="max-sm:hidden">
                        <MoreMenu actions={lessonActions(selectedLesson.lesson)} />
                      </div>
                      {/* HP: semua aksi sesi di satu tombol; aksi utamanya (Simpan Absen) ada di dasar layar. */}
                      <div className="sm:hidden">
                        <MoreMenu
                          compact
                          name="Aksi sesi"
                          actions={[
                            ...(selectedLesson.lesson.status === 'SCHEDULED' &&
                            wibDateKey(selectedLesson.lesson.startsAt) === wibTodayYMD(1) &&
                            (selectedLesson.participants || []).some((p) => p.guardianPhone)
                              ? [{ label: 'Ingatkan Wali', onSelect: () => setPopup('remind') }]
                              : []),
                            ...(selectedLesson.lesson.status === 'SCHEDULED'
                              ? [{ label: 'Ubah Jadwal', onSelect: () => setEditLessonOpen(true) }]
                              : []),
                            ...lessonActions(selectedLesson.lesson),
                          ]}
                        />
                      </div>
                    </div>
                  )
                }
              />
              <div className="space-y-4">
                  {(selectedLesson.lesson.status === 'SCHEDULED' ||
                    (selectedLesson.lesson.status === 'COMPLETED' && finishable.length > 0)) && (
                    <Panel
                      title={selectedLesson.lesson.status === 'COMPLETED' ? 'Lengkapi Absen yang Ditahan' : 'Absen & Laporan'}
                      action={
                        <div className="flex flex-wrap gap-2">
                        {isStaff && selectedLesson.lesson.status === 'SCHEDULED' && (
                          <Button size="sm" variant="secondary" onClick={() => setPopup('participant')}>
                            <Plus size={15} /> Tambah Peserta
                          </Button>
                        )}
                        {finishable.length > 1 && (
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => {
                              markDirty('finish')
                              setFinishState((prev) =>
                                Object.fromEntries(
                                  Object.entries(prev).map(([id, v]) => [id, { ...v, attendance: 'PRESENT' as const }]),
                                ),
                              )
                            }}
                          >
                            Semua Hadir
                          </Button>
                        )}
                        </div>
                      }
                    >
                      <form
                        className="space-y-4"
                        onChange={() => markDirty('finish')}
                        onSubmit={async (e) => {
                          e.preventDefault()
                          const participants = finishable
                          if (participants.length === 0) {
                            setFinishErr(
                              heldLocked.length > 0
                                ? isStaff
                                  ? 'Semua peserta sesi ini belum lunas. Catat pelunasannya dulu.'
                                  : 'Absen peserta sesi ini belum dapat diisi. Hubungi pemilik atau admin bimbel.'
                                : 'Belum ada peserta. Tambahkan peserta dulu.',
                            )
                            return
                          }
                          const present = participants.filter(
                            (p) => (finishState[p.id]?.attendance || 'PRESENT') === 'PRESENT',
                          )
                          if (present.length > 0 && !finishTopic.trim()) {
                            setFinishErr('Isi materi yang dibahas dulu ya.')
                            return
                          }
                          setFinishing(true)
                          setFinishErr('')
                          try {
                            await api.finishLesson(selectedLesson.lesson.id, {
                              entries: participants.map((p) => {
                                const a = finishState[p.id]?.attendance || 'PRESENT'
                                return {
                                  participationId: p.id,
                                  attendance: a === 'PRESENT' ? ('PRESENT' as const) : ('ABSENT' as const),
                                  absenceReason: a === 'IZIN' ? 'Izin' : a === 'ABSENT' ? 'Absen' : '',
                                  notifiedAt: a === 'IZIN' ? finishState[p.id]?.notifiedAt || null : null,
                                }
                              }),
                              reports: present.map((p) => ({
                                participationId: p.id,
                                topic: finishTopic.trim(),
                                understanding: finishState[p.id]?.understanding || 'Baik',
                                progress: finishState[p.id]?.progress.trim() || 'Mengikuti sesi dengan baik.',
                                difficulty: '',
                                nextSteps: '',
                              })),
                              submit: finishSubmit,
                              actualTeacherId: finishTeacherId || selectedLesson.lesson.teacherId,
                            })
                            notify(
                              present.length > 0
                                ? `Sesi selesai: absen & ${fmtNum(present.length)} laporan tersimpan`
                                : 'Sesi selesai: absen tersimpan',
                            )
                            clearDirty('finish')
                            await openLesson(selectedLesson.lesson.id)
                            refreshAll()
                          } catch (ex: unknown) {
                            // Atomik: tidak ada yang tersimpan sebagian. Error tetap tampil, tidak dihapus refresh.
                            setFinishErr(errMsg(ex, 'Gagal menyelesaikan sesi. Tidak ada data yang tersimpan, coba lagi.'))
                          } finally {
                            setFinishing(false)
                          }
                        }}
                      >
                        <Input
                          label="Materi yang Dibahas *"
                          placeholder="Mis. Perkalian Pecahan"
                          value={finishTopic}
                          onChange={(e) => setFinishTopic(e.target.value)}
                        />
                        {isStaff && selectedLesson.lesson.status === 'SCHEDULED' && (
                          <div className="space-y-1">
                            <Select
                              label="Diajar oleh"
                              value={finishTeacherId}
                              onChange={(e) => setFinishTeacherId(e.target.value)}
                            >
                              {teachers
                                .filter((t) => t.active || t.id === selectedLesson.lesson.teacherId)
                                .map((t) => (
                                  <option key={t.id} value={t.id}>
                                    {t.name}{t.id === selectedLesson.lesson.teacherId ? ' (Terjadwal)' : ''}
                                  </option>
                                ))}
                            </Select>
                            {finishTeacherId && finishTeacherId !== selectedLesson.lesson.teacherId && (
                              <p className="text-[13px] text-[#B45309]">
                                Guru pengganti dipilih — honor sesi ini akan masuk ke guru yang mengajar.
                              </p>
                            )}
                          </div>
                        )}
                        {finishErr && (
                          <div className="text-[14px] bg-rose-50 border border-rose-200 text-rose-700 p-2.5 rounded-lg">
                            {finishErr}
                          </div>
                        )}
                        <div className="space-y-3">
                          {finishable.map((p) => {
                            const st = finishState[p.id] || {
                              attendance: 'PRESENT' as const,
                              progress: '',
                              understanding: 'Baik',
                              notifiedAt: '',
                            }
                            const setSt = (patch: Partial<typeof st>) => {
                              markDirty('finish')
                              setFinishState((prev) => ({ ...prev, [p.id]: { ...st, ...patch } }))
                            }
                            return (
                              <div key={p.id} className="border border-[#E3E8E5] rounded-2xl bg-white p-4 space-y-3">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div>
                                    <p className="text-[14px] font-semibold">{p.studentName}</p>
                                    <p className="text-[14px] text-[#5d6b63]">{p.cycleName}</p>
                                  </div>
                                  <div className="flex rounded-xl border border-[#cbd5cf] overflow-hidden max-sm:w-full max-sm:divide-x max-sm:divide-[#cbd5cf]">
                                    {(
                                      [
                                        ['PRESENT', 'Hadir'],
                                        ['IZIN', 'Izin'],
                                        ['ABSENT', 'Absen'],
                                      ] as const
                                    ).map(([value, label]) => (
                                      <button
                                        key={value}
                                        type="button"
                                        aria-pressed={st.attendance === value}
                                        onClick={() => setSt({ attendance: value })}
                                        className={`min-h-[40px] px-4 text-[14px] font-semibold cursor-pointer max-md:min-h-[46px] max-sm:flex-1 max-sm:text-[15px] ${
                                          st.attendance === value
                                            ? value === 'PRESENT'
                                              ? 'bg-[#1f5d40] text-white'
                                              : value === 'IZIN'
                                                ? 'bg-[#B45309] text-white'
                                                : 'bg-[#B91C1C] text-white'
                                            : 'bg-white text-[#4C5751] hover:bg-[#F4F8F5]'
                                        }`}
                                      >
                                        {label}
                                      </button>
                                    ))}
                                  </div>
                                </div>
                                {st.attendance === 'IZIN' && p.service === 'PRIVATE' && !p.makeupId && (
                                  <div className="space-y-1">
                                    <DateTimePicker
                                      label="Dikabari Pada (WIB)"
                                      defaultValue={st.notifiedAt}
                                      defaultTime={wibLocalInput(new Date().toISOString()).slice(11, 16)}
                                      withTime
                                      clearable
                                      onChange={(notifiedAt) => setSt({ notifiedAt })}
                                    />
                                    <p className="text-[13px] text-[#5d6b63]">
                                      Kabar minimal {fmtNum(p.minNoticeHours)} jam sebelum sesi memberi hak sesi pengganti. Kosongkan bila tidak ada kabar.
                                    </p>
                                  </div>
                                )}
                                {st.attendance === 'PRESENT' && (
                                  <div className="space-y-1.5">
                                    <div className="grid sm:grid-cols-[1fr_160px] gap-2">
                                      <textarea
                                        rows={2}
                                        value={st.progress}
                                        onChange={(e) => setSt({ progress: e.target.value })}
                                        placeholder="Perkembangan anak (boleh singkat, kosong = mengikuti dengan baik)"
                                        className="w-full p-2.5 bg-white border border-[#cbd5cf] rounded-xl text-[13px] text-[#141c18]"
                                      />
                                      <Select
                                        value={st.understanding}
                                        onChange={(e) => setSt({ understanding: e.target.value })}
                                        className="h-11 w-44 self-start"
                                        aria-label="Tingkat pemahaman"
                                      >
                                        <option value="Sangat Baik">Sangat Baik</option>
                                        <option value="Baik">Baik</option>
                                        <option value="Cukup">Cukup</option>
                                        <option value="Perlu Latihan">Perlu Latihan</option>
                                      </Select>
                                    </div>
                                    {finishable.filter(
                                      (other) => (finishState[other.id]?.attendance || 'PRESENT') === 'PRESENT',
                                    ).length > 1 &&
                                      st.progress.trim() && (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setFinishState((prev) =>
                                              Object.fromEntries(
                                                Object.entries(prev).map(([id, v]) =>
                                                  v.attendance === 'PRESENT'
                                                    ? [id, { ...v, progress: st.progress, understanding: st.understanding }]
                                                    : [id, v],
                                                ),
                                              ),
                                            )
                                          }
                                          className="text-[13px] text-[#1f5d40] font-semibold hover:underline cursor-pointer"
                                        >
                                          Salin progres &amp; pemahaman ke semua hadir
                                        </button>
                                      )}
                                  </div>
                                )}
                              </div>
                            )
                          })}
                          {(selectedLesson.participants || []).length === 0 && (
                            <p className="text-[13px] text-[#5d6b63]">Belum ada peserta pada sesi ini.</p>
                          )}
                          {heldLocked.length > 0 && (
                            <p className="text-[14px] text-[#92400E] bg-[#FEF3C7] p-2.5 rounded-lg">
                              {isStaff ? (
                                <>
                                  Belum lunas: <b>{heldLocked.map((p) => p.studentName).join(', ')}</b>. Absennya ditahan dan bisa dilengkapi di sesi ini setelah lunas.
                                </>
                              ) : (
                                <>
                                  Absen belum dapat diisi: <b>{heldLocked.map((p) => p.studentName).join(', ')}</b>. Hubungi pemilik atau admin bimbel; absennya bisa dilengkapi di sesi ini nanti.
                                </>
                              )}
                            </p>
                          )}
                        </div>
                        <label className="flex items-center gap-2 text-[14px] text-[#4c5751] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={finishSubmit}
                            onChange={(e) => setFinishSubmit(e.target.checked)}
                            className="accent-[#1f5d40]"
                          />
                          <span>Langsung ajukan laporan untuk review pemilik</span>
                        </label>
                        <div className="sticky-save save-dock">
                          <Button type="submit" disabled={finishing}>
                            {finishing ? 'Menyimpan…' : 'Simpan Absen & Laporan'}
                          </Button>
                        </div>
                      </form>
                    </Panel>
                  )}
                  {selectedLesson.lesson.status !== 'SCHEDULED' && (
                    <Panel title={`Peserta (${fmtNum((selectedLesson.participants || []).length)})`}>
                      <div className="divide-y divide-[#EEF2EF]">
                        {(selectedLesson.participants || []).map((p) => {
                          const rep = (selectedLesson.reports || []).find((r) => r.participationId === p.id)
                          return (
                            <div key={p.id} className="py-3 first:pt-0 last:pb-0 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
                              <div>
                                <p className="text-[14px] font-semibold">{p.studentName}</p>
                                <p className="text-[14px] text-[#5d6b63]">{p.cycleName}</p>
                              </div>
                              <div className="flex flex-wrap items-center gap-2">
                                <Badge tone={p.attendance === 'PRESENT' ? 'brand' : 'warn'}>
                                  {p.attendance === 'PRESENT'
                                    ? 'Hadir'
                                    : p.absenceReason === 'Izin'
                                      ? 'Izin'
                                      : p.attendance === 'ABSENT'
                                        ? 'Absen'
                                        : selectedLesson.lesson.status !== 'COMPLETED'
                                          ? '-'
                                          : p.attendanceLocked
                                            ? isStaff
                                              ? 'Ditahan, belum lunas'
                                              : 'Absen ditahan'
                                            : 'Absen belum diisi'}
                                </Badge>
                                {p.attendance === 'PRESENT' &&
                                  (rep ? (
                                    <>
                                      <Badge tone={rep.status === 'APPROVED' ? 'brand' : 'neutral'}>
                                        {rep.status === 'APPROVED'
                                          ? 'Laporan Disetujui'
                                          : rep.status === 'SUBMITTED'
                                            ? 'Menunggu Review'
                                            : rep.status === 'REVISION'
                                              ? 'Perlu Revisi'
                                              : 'Draft Laporan'}
                                      </Badge>
                                      {(rep.status === 'DRAFT' || rep.status === 'REVISION') && (
                                        <Button
                                          size="sm"
                                          variant="secondary"
                                          onClick={() => {
                                            setModalErr('')
                                            setReportTarget({
                                              participationId: p.id,
                                              studentName: p.studentName || 'Siswa',
                                              report: rep,
                                            })
                                          }}
                                        >
                                          Edit Laporan
                                        </Button>
                                      )}
                                    </>
                                  ) : (
                                    <Button
                                      size="sm"
                                      variant="secondary"
                                      onClick={() => {
                                        setModalErr('')
                                        setReportTarget({
                                          participationId: p.id,
                                          studentName: p.studentName || 'Siswa',
                                        })
                                      }}
                                    >
                                      Tulis Laporan
                                    </Button>
                                  ))}
                              </div>
                            </div>
                          )
                        })}
                      </div>
                    </Panel>
                  )}
              </div>
              {isStaff && editLessonOpen && selectedLesson.lesson.status === 'SCHEDULED' && (
                <FormModal title="Ubah Jadwal" subtitle="Perubahan hanya untuk sesi ini" {...modalProps(() => setEditLessonOpen(false))}>
                      <form
                        className="grid gap-3"
                        onSubmit={async (e) => {
                          e.preventDefault()
                          const fd = new FormData(e.currentTarget)
                          const durationVal = num(fd, 'durationMinutes', 60)
                          if (durationVal < 15 || durationVal > 480) {
                            setErr('Durasi sesi harus 15–480 menit.')
                            return
                          }
                          await withBusy('editLesson', async () => {
                          try {
                            const res = await api.updateLesson(selectedLesson.lesson.id, {
                              title: fd.get('title'),
                              teacherId: fd.get('teacherId'),
                              startsAt: fd.get('startsAt'),
                              durationMinutes: durationVal,
                              location: fd.get('location'),
                            })
                            notify('Jadwal diubah')
                            setLessonWarnings(res.warnings || [])
                            setEditLessonOpen(false)
                            // Absen yang sudah diketik tetap ada; guru pengajar ikut berubah bila belum diganti manual.
                            const oldTeacher = selectedLesson.lesson.teacherId
                            await openLesson(selectedLesson.lesson.id, dirtyFormsRef.current.has('finish'))
                            setFinishTeacherId((prev) => (prev === oldTeacher ? String(fd.get('teacherId')) : prev))
                            refreshSome(['lessons','audit'])
                          } catch (ex: unknown) {
                            setErr(errMsg(ex, 'Gagal mengubah jadwal'))
                          }
                          })
                        }}
                      >
                        <Input name="title" label="Judul Sesi" defaultValue={selectedLesson.lesson.title} />
                        <Select name="teacherId" label="Guru *" required defaultValue={selectedLesson.lesson.teacherId}>
                          {teachers
                            .filter((t) => t.active)
                            .map((t) => (
                              <option key={t.id} value={t.id}>
                                {t.name}
                              </option>
                            ))}
                        </Select>
                        <DateTimePicker
                          name="startsAt"
                          label="Waktu Mulai (WIB) *"
                          defaultValue={new Date(selectedLesson.lesson.startsAt)
                            .toLocaleString('sv-SE', { timeZone: 'Asia/Jakarta' })
                            .replace(' ', 'T')
                            .slice(0, 16)}
                          withTime
                        />
                        <div className="grid grid-cols-2 gap-3">
                          <NumberInput
                            name="durationMinutes"
                            label="Durasi (Menit)"
                            defaultValue={Math.max(
                              15,
                              Math.round(
                                (new Date(selectedLesson.lesson.endsAt).getTime() -
                                  new Date(selectedLesson.lesson.startsAt).getTime()) /
                                  60000,
                              ),
                            )}
                          />
                          <Input name="location" label="Lokasi / Ruang" defaultValue={selectedLesson.lesson.location} />
                        </div>
                        <div className="flex justify-end gap-2">
                          <Button type="button" variant="secondary" onClick={() => closeModal(() => setEditLessonOpen(false))}>
                            Batal
                          </Button>
                          <Button type="submit" disabled={!!busy.editLesson} loading={!!busy.editLesson}>
                            {busy.editLesson ? 'Menyimpan…' : 'Simpan Perubahan'}
                          </Button>
                        </div>
                      </form>
                </FormModal>
              )}
              {isStaff && popup === 'participant' && (
                <FormModal title="Tambah Peserta" subtitle="Siswa yang paketnya masih punya sisa sesi" {...modalProps(() => setPopup(null))}>
                      <form
                        onSubmit={async (e) => {
                          e.preventDefault()
                          const fd = new FormData(e.currentTarget)
                          const cid = String(fd.get('cycleId') || '')
                          if (!cid) return
                          await withBusy('addParticipant', async () => {
                          try {
                            await api.addParticipant(selectedLesson.lesson.id, cid)
                            notify('Peserta ditambahkan ke sesi')
                            setPopup(null)
                            openLesson(selectedLesson.lesson.id, true)
                            refreshSome(['lessons'])
                          } catch (ex: unknown) {
                            setErr(errMsg(ex, 'Gagal menambah peserta'))
                          }
                          })
                        }}
                        className="space-y-4"
                      >
                        <Select
                          name="cycleId"
                          required
                          aria-label="Pilih peserta"
                          className="h-11 w-full"
                        >
                          <option value="">Pilih siswa...</option>
                          {cycles
                            .filter(
                              (c) =>
                                c.usedSlots < c.total &&
                                students.find((st) => st.id === c.studentId)?.active !== false &&
                                !(selectedLesson.participants || []).some((pp) => pp.cycleId === c.id),
                            )
                            .map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.studentName} — {c.name}
                                {c.paidAt ? '' : ' (belum lunas)'}
                              </option>
                            ))}
                        </Select>
                        <div className="flex justify-end gap-2">
                        <Button type="button" variant="secondary" onClick={() => closeModal(() => setPopup(null))}>
                          Batal
                        </Button>
                        <Button type="submit" disabled={!!busy.addParticipant} loading={!!busy.addParticipant}>
                          {busy.addParticipant ? '…' : 'Tambah'}
                        </Button>
                        </div>
                      </form>
                </FormModal>
              )}
              {isStaff && popup === 'remind' && (
                <FormModal title="Ingatkan Wali" subtitle="Kirim pengingat sesi lewat WhatsApp" {...modalProps(() => setPopup(null))}>
                          <div className="grid gap-2">
                            {(selectedLesson.participants || [])
                              .filter((p) => p.guardianPhone)
                              .map((p) => (
                                <Button
                                  key={p.id}
                                  variant="secondary"
                                  onClick={() => {
                                    const text = `Halo Bapak/Ibu, mengingatkan sesi ${selectedLesson.lesson.title} besok ${fmtDate(selectedLesson.lesson.startsAt)} dengan ${selectedLesson.lesson.teacherName || 'guru'} untuk ${p.studentName}. Sampai jumpa!`
                                    window.open(waUrl(p.guardianPhone || '', text), '_blank', 'noopener,noreferrer')
                                  }}
                                >
                                  <span className="truncate">WA wali {p.studentName}</span>
                                </Button>
                              ))}
                          </div>
                </FormModal>
              )}
            </div>
          )}

          {/* JADWAL & LAPORAN */}
          {tab === 'lessons' && !selectedLesson && (!openForm || phone) && !routePending && (
            <div className="space-y-4">
              {subTab === 'lessons' && (
                <div className="space-y-4">
              {lessonWarningBox}
              <PageHeader
                title="Jadwal"
                subtitle="Sesi belajar dan kehadiran siswa."
                tabs={lessonTabs}
                action={
                  isStaff && (
                    <HeaderActions
                      more={[
                        ...(lessons.some((l) => l.status === 'SCHEDULED' && wibDateKey(l.startsAt) === wibTodayYMD(1))
                          ? [{ label: 'Ingatkan Sesi Besok', onSelect: () => setBulkWaLessonsOpen(true) }]
                          : []),
                        { label: 'Liburkan Tanggal', onSelect: () => setHolidayOpen(true) },
                      ]}
                      placement="fab"
                    >
                      <Button onClick={() => openLessonCreate()}>
                        <Plus size={15} /> Buat Jadwal
                      </Button>
                    </HeaderActions>
                  )
                }
              />

              {isStaff && makeups.length > 0 && (
                <Panel title={`Perlu Sesi Pengganti (${fmtNum(makeups.length)})`}>
                  <div className="divide-y divide-[#EEF2EF]">
                    {makeups.map((m) => (
                      <div key={m.id} className="py-2.5 first:pt-0 last:pb-0 space-y-3">
                        <div className="flex items-center justify-between gap-3 text-[13px]">
                          <span>
                            <b>{m.studentName}</b> · {m.cycleName}
                          </span>
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => setMakeupTarget(m)}
                          >
                            Jadwalkan Pengganti
                          </Button>
                        </div>
                        {makeupTarget?.id === m.id && (
                          <FormModal title={`Sesi Pengganti: ${m.studentName}`} subtitle="Jadwalkan ganti sesi yang terlewat" {...modalProps(() => setMakeupTarget(null))}>
                          <form
                            className="grid sm:grid-cols-2 gap-3"
                            onSubmit={async (e) => {
                              e.preventDefault()
                              const fd = new FormData(e.currentTarget)
                              await withBusy('scheduleMakeup', async () => {
                                try {
                                  const res = await api.scheduleMakeup(m.id, {
                                    teacherId: String(fd.get('teacherId') || ''),
                                    startsAt: String(fd.get('startsAt') || ''),
                                    durationMinutes: num(fd, 'durationMinutes', 60),
                                    location: String(fd.get('location') || ''),
                                  })
                                  notify(`Sesi pengganti ${m.studentName} dijadwalkan`)
                                  setLessonWarnings(res.warnings || [])
                                  setMakeupTarget(null)
                                  refreshSome(['lessons', 'makeups', 'summary', 'audit'])
                                } catch (ex: unknown) {
                                  setErr(errMsg(ex, 'Gagal menjadwalkan sesi pengganti'))
                                }
                              })
                            }}
                          >
                            <Select name="teacherId" label="Guru *" required defaultValue={m.teacherId || ''}>
                              <option value="">Pilih guru...</option>
                              {teachers
                                .filter((t) => t.active && t.role !== 'ADMIN')
                                .map((t) => (
                                  <option key={t.id} value={t.id}>
                                    {t.name}
                                  </option>
                                ))}
                            </Select>
                            <DateTimePicker
                              name="startsAt"
                              label="Waktu Mulai (WIB) *"
                              defaultValue={`${wibTodayYMD(1)}T15:00`}
                              withTime
                            />
                            <NumberInput
                              name="durationMinutes"
                              label="Durasi (Menit)"
                              defaultValue={m.durationMinutes || settings?.durationMinutes || 60}
                            />
                            <Input name="location" label="Lokasi / Ruang" defaultValue={m.location || 'Bimbel Agape'} />
                            <div className="sm:col-span-2 flex justify-end gap-2">
                              <Button type="button" variant="secondary" onClick={() => closeModal(() => setMakeupTarget(null))}>
                                Batal
                              </Button>
                              <Button type="submit" disabled={!!busy.scheduleMakeup} loading={!!busy.scheduleMakeup}>
                                Simpan Sesi Pengganti
                              </Button>
                            </div>
                          </form>
                          </FormModal>
                        )}
                      </div>
                    ))}
                  </div>
                </Panel>
              )}

              {isStaff && holidayOpen && (
                <FormModal title="Liburkan Jadwal" subtitle="Sesi di tanggal ini dibatalkan" {...modalProps(() => setHolidayOpen(false))}>
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault()
                      const fd = new FormData(e.currentTarget)
                      await withBusy('holidayCancel', async () => {
                        try {
                          const res = await api.holidayCancel({
                            startDate: String(fd.get('startDate') || ''),
                            endDate: String(fd.get('endDate') || ''),
                            classId: String(fd.get('classId') || ''),
                            reason: String(fd.get('reason') || '').trim() || 'Hari Libur',
                          })
                          notify(`${fmtNum(res.cancelled)} sesi diliburkan, ${fmtNum(res.rescheduled)} sesi susulan dibuat di akhir jadwal`)
                          setLessonWarnings(res.warnings || [])
                          setHolidayOpen(false)
                          refreshSome(['lessons', 'makeups', 'summary', 'audit'])
                        } catch (ex: unknown) {
                          setErr(errMsg(ex, 'Gagal meliburkan jadwal'))
                        }
                      })
                    }}
                    className="grid sm:grid-cols-2 gap-4"
                  >
                    <DateTimePicker name="startDate" label="Dari Tanggal (WIB) *" defaultValue={wibTodayYMD()} />
                    <DateTimePicker name="endDate" label="Sampai Tanggal (WIB) *" defaultValue={wibTodayYMD()} />
                    <Select name="classId" label="Kelas (opsional)">
                      <option value="">Semua Kelas &amp; Privat</option>
                      {classes
                        .filter((c) => c.active)
                        .map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                    </Select>
                    <Input name="reason" label="Alasan Libur" defaultValue="Hari Libur" />
                    <div className="sm:col-span-2 flex justify-end gap-2">
                      <Button type="button" variant="secondary" onClick={() => closeModal(() => setHolidayOpen(false))}>
                        Batal
                      </Button>
                      <Button type="submit" variant="danger" disabled={!!busy.holidayCancel} loading={!!busy.holidayCancel}>
                        Liburkan Sesi Terjadwal
                      </Button>
                    </div>
                  </form>
                </FormModal>
              )}


                <Panel
                  title="Daftar Sesi"
                  action={
                    <div className="grid w-full grid-cols-2 items-center gap-2 sm:flex sm:w-auto sm:flex-wrap">
                      <input
                        type="search"
                        value={lessonQuery}
                        onChange={(e) => setLessonQuery(e.target.value)}
                        placeholder="Cari sesi / guru..."
                        className="h-10 px-3 bg-[#F8FAF9] border border-[#E3E8E5] rounded-xl text-[14px] w-full max-sm:col-span-2 sm:w-44"
                      />
                      <Select
                        value={lessonTeacherFilter}
                        onChange={(e) => setLessonTeacherFilter(e.target.value)}
                        aria-label="Filter guru"
                        className="h-10 w-full sm:w-48"
                      >
                        <option value="">Semua Guru</option>
                        {teachers
                          .filter((t) => t.active)
                          .map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.name}
                            </option>
                          ))}
                      </Select>
                      <Select
                        value={lessonSort}
                        onChange={(e) => setLessonSort(e.target.value as typeof lessonSort)}
                        aria-label="Urutkan sesi"
                        className="h-10 w-full sm:w-40"
                      >
                        <option value="DATE_ASC">Terdekat</option>
                        <option value="DATE_DESC">Terbaru</option>
                        <option value="TITLE_ASC">Judul (A–Z)</option>
                        <option value="TEACHER_ASC">Guru (A–Z)</option>
                      </Select>
                      <div className="min-w-0 max-sm:col-span-2">
                      <SubTabBar
                        items={[
                          { id: 'ALL', label: 'Semua' },
                          { id: 'SCHEDULED', label: 'Terjadwal' },
                          { id: 'COMPLETED', label: 'Selesai' },
                        ]}
                        active={lessonFilter}
                        onChange={(id) => setLessonFilter(id as typeof lessonFilter)}
                      />
                      </div>
                    </div>
                  }
                >
                  <ScheduleCalendar
                    lessons={lessonTeacherFilter ? lessons.filter((l) => l.teacherId === lessonTeacherFilter) : lessons}
                    selected={lessonDate}
                    onSelect={setLessonDate}
                  />
                  {lessonDate && (
                    <div className="mb-3 flex items-center justify-between gap-3 rounded-xl bg-[#f1f6f3] px-3 py-2 text-[14px]">
                      <span>
                        Sesi tanggal{' '}
                        <b className="font-semibold">
                          {new Date(lessonDate + 'T00:00:00Z').toLocaleDateString('id-ID', {
                            weekday: 'long',
                            day: 'numeric',
                            month: 'long',
                            timeZone: 'UTC',
                          })}
                        </b>
                      </span>
                      <Button size="sm" variant="secondary" onClick={() => setLessonDate(null)}>
                        Semua tanggal
                      </Button>
                    </div>
                  )}
                  <div className="divide-y divide-[#EEF2EF] border-t border-[#EEF2EF] pt-3">
                    <Paged
                      resetKey={`${lessonFilter}|${lessonTeacherFilter}|${lessonQuery}|${lessonSort}|${lessonDate}`}
                      items={lessons
                        .filter((l) => {
                          if (lessonDate && wibDateKey(l.startsAt) !== lessonDate) return false
                          if (lessonFilter !== 'ALL' && l.status !== lessonFilter) return false
                          if (lessonTeacherFilter && l.teacherId !== lessonTeacherFilter) return false
                          const lq = lessonQuery.trim().toLowerCase()
                          return !lq || l.title.toLowerCase().includes(lq) || (l.teacherName || '').toLowerCase().includes(lq)
                        })
                        .sort((a, b) => {
                          if (lessonSort === 'DATE_DESC') return b.startsAt.localeCompare(a.startsAt)
                          if (lessonSort === 'TITLE_ASC') return a.title.localeCompare(b.title, 'id')
                          if (lessonSort === 'TEACHER_ASC') return (a.teacherName || '').localeCompare(b.teacherName || '', 'id')
                          // Terdekat: mulai hari ini ke depan, lalu yang sudah lewat dari yang paling baru.
                          const today = wibTodayYMD()
                          const pa = wibDateKey(a.startsAt) < today
                          const pb = wibDateKey(b.startsAt) < today
                          if (pa !== pb) return pa ? 1 : -1
                          return pa ? b.startsAt.localeCompare(a.startsAt) : a.startsAt.localeCompare(b.startsAt)
                        })}
                    >
                      {(l) => (
                        <ListRow
                          key={l.id}
                          title={
                            <>
                              {l.title}
                              {wibDateKey(l.startsAt) === wibTodayYMD() && <Badge tone="warn">Hari ini</Badge>}
                              {l.status === 'SCHEDULED' && wibDateKey(l.startsAt) === wibTodayYMD(1) && <Badge tone="neutral">Besok</Badge>}
                              {!!l.heldCount && <Badge tone="warn">Absen susulan</Badge>}
                            </>
                          }
                          meta={`${fmtDate(l.startsAt)} · ${l.teacherName} · ${l.location}`}
                          aside={
                            // Di HP label "Terjadwal" disembunyikan supaya nama sesi tidak sempit; Selesai/Dibatalkan tetap.
                            <span className={l.status === 'SCHEDULED' ? 'max-sm:hidden' : ''}>
                              <Badge tone={l.status === 'COMPLETED' ? 'brand' : l.status === 'CANCELLED' ? 'danger' : 'neutral'}>
                                {l.status === 'COMPLETED' ? 'Selesai' : l.status === 'CANCELLED' ? 'Dibatalkan' : 'Terjadwal'}
                              </Badge>
                            </span>
                          }
                          onOpen={() => openLesson(l.id)}
                        />
                      )}
                    </Paged>
                  </div>
                </Panel>

                </div>
              )}

              {subTab === 'scores' && (
                <div className="space-y-4">
                  <PageHeader
                    title="Jadwal"
                    subtitle="Nilai ujian tampil di portal wali setelah disetujui."
                    tabs={lessonTabs}
                    action={
                      <HeaderActions more={[]} placement="fab">
                        <Button onClick={() => setPopup('score')}>
                          <Plus size={15} /> Catat Nilai
                        </Button>
                      </HeaderActions>
                    }
                  />
                  {popup === 'score' && (
                  <FormModal title="Catat Nilai Ujian" subtitle="Nilai ulangan atau ujian siswa" {...modalProps(() => setPopup(null))}>
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault()
                        const fd = new FormData(e.currentTarget)
                        const studentId = String(fd.get('studentId') || '')
                        const subject = String(fd.get('subject') || '').trim()
                        const score = Number(fd.get('score') || 0)
                        const examDate = String(fd.get('examDate') || '')
                        if (!studentId || !subject || !examDate) {
                          setErr('Siswa, mata pelajaran, dan tanggal ujian wajib diisi.')
                          return
                        }
                        await withBusy('createExamScore', async () => {
                          try {
                            await api.createExamScore({
                              studentId,
                              examType: String(fd.get('examType') || 'ULANGAN') as ExamScore['examType'],
                              subject,
                              score,
                              examDate,
                              note: String(fd.get('note') || '').trim(),
                            })
                            notify(isStaff ? 'Nilai ujian dicatat & disetujui' : 'Nilai ujian dicatat (menunggu review Owner)')
                            setPopup(null)
                            refreshSome(['examScores', 'audit'])
                          } catch (ex: unknown) {
                            setErr(errMsg(ex, 'Gagal mencatat nilai ujian'))
                          }
                        })
                      }}
                      className="grid sm:grid-cols-2 gap-3"
                    >
                      <Select name="studentId" label="Siswa *" required>
                        <option value="">Pilih siswa...</option>
                        {students
                          .filter((s) => s.active)
                          .map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name} ({s.level})
                            </option>
                          ))}
                      </Select>
                      <Select name="examType" label="Jenis Ujian *" required defaultValue="ULANGAN">
                        <option value="ULANGAN">Ulangan</option>
                        <option value="UTS">UTS</option>
                        <option value="UAS">UAS</option>
                        <option value="TRY_OUT">Try Out</option>
                      </Select>
                      <Input name="subject" label="Mata Pelajaran *" required placeholder="Mis. Matematika" />
                      <Input name="score" label="Nilai (0–100) *" type="number" min={0} max={100} required defaultValue={80} />
                      <DateTimePicker name="examDate" label="Tanggal Ujian *" defaultValue={wibTodayYMD()} />
                      <Input name="note" label="Catatan (opsional)" placeholder="Mis. Materi pecahan" />
                      <div className="sm:col-span-2 flex justify-end gap-2">
                        <Button type="button" variant="secondary" onClick={() => closeModal(() => setPopup(null))}>
                          Batal
                        </Button>
                        <Button type="submit" disabled={!!busy.createExamScore} loading={!!busy.createExamScore}>
                          Simpan Nilai
                        </Button>
                      </div>
                    </form>
                  </FormModal>
                  )}

                  <Panel title="Riwayat Nilai Ujian">
                    {examScores.length === 0 ? (
                      <p className="text-[13px] text-[#5d6b63]">Belum ada nilai ujian yang dicatat.</p>
                    ) : (
                      <div className="divide-y divide-[#EEF2EF]">
                        {examScores.map((sc, idx) => {
                          const prev = examScores.slice(idx + 1).find(
                            (p) => p.studentId === sc.studentId && p.subject.toLowerCase() === sc.subject.toLowerCase(),
                          )
                          const delta = prev ? sc.score - prev.score : null
                          return (
                            <ListRow
                              key={sc.id}
                              title={
                                <>
                                  <span>{sc.studentName}</span>
                                  <span className="font-normal text-[#5d6b63]">· {sc.subject}</span>
                                </>
                              }
                              meta={`${EXAM_TYPE_LABEL[sc.examType] || sc.examType} · ${fmtShortDate(sc.examDate)} · ${sc.authorName}${sc.note ? ` · ${sc.note}` : ''}`}
                              aside={
                                <>
                                  <span className="text-right">
                                    <span className="tabular block text-[17px] font-bold text-[#141c18]">{fmtNum(sc.score)}</span>
                                    {delta !== null && delta !== 0 && (
                                      <span className={`tabular block text-[13px] font-semibold ${delta > 0 ? 'text-[#1f5d40]' : 'text-[#B91C1C]'}`}>
                                        {delta > 0 ? `+${delta}` : delta}
                                      </span>
                                    )}
                                  </span>
                                  {isStaff && (
                                    <MoreMenu
                                      compact
                                      size="sm"
                                      name={`Aksi nilai ${sc.studentName}`}
                                      actions={[
                                        ...(sc.status === 'PENDING'
                                          ? [
                                              {
                                                label: 'Setujui',
                                                onSelect: async () => {
                                                  try {
                                                    await api.approveExamScore(sc.id)
                                                    notify('Nilai disetujui & tampil di Portal Wali')
                                                    refreshSome(['examScores', 'audit'])
                                                  } catch (ex: unknown) {
                                                    setErr(errMsg(ex, 'Gagal menyetujui nilai'))
                                                  }
                                                },
                                              },
                                            ]
                                          : []),
                                        {
                                          label: 'Hapus Nilai',
                                          danger: true,
                                          onSelect: () => {
                                            setConfirmErr('')
                                            setConfirmAction({
                                              title: 'Hapus Nilai?',
                                              body: `Nilai ${sc.subject} ${sc.studentName} (${fmtNum(sc.score)}) akan dihapus.`,
                                              confirmLabel: 'Ya, Hapus',
                                              danger: true,
                                              run: async () => {
                                                await api.deleteExamScore(sc.id)
                                                notify('Catatan nilai dihapus')
                                                refreshSome(['examScores', 'audit'])
                                              },
                                            })
                                          },
                                        },
                                      ]}
                                    />
                                  )}
                                </>
                              }
                            >
                              {sc.status === 'PENDING' && (
                                <div className="mt-1.5">
                                  <Badge tone="warn">Menunggu Review</Badge>
                                </div>
                              )}
                            </ListRow>
                          )
                        })}
                      </div>
                    )}
                  </Panel>
                </div>
              )}

              {subTab === 'availability' && (
                <div className="space-y-4">
                  <PageHeader
                    title="Jadwal"
                    tabs={lessonTabs}
                    subtitle={
                      isStaff
                        ? 'Jam kosong mingguan tiap guru, untuk menyusun jadwal.'
                        : 'Setor jam kosong mingguan agar pemilik mudah menyusun jadwal.'
                    }
                  />
                  {isStaff ? (
                    <div className="grid md:grid-cols-2 gap-4 items-start">
                      {teachers
                        .filter((t) => t.role === 'TEACHER' && t.active)
                        .map((t) => {
                          const slots = availability.filter((a) => a.teacherId === t.id)
                          return (
                            <Panel key={t.id} title={t.name} subtitle={t.subjects || undefined}>
                              {slots.length === 0 ? (
                                <p className="text-[13px] text-[#B45309] font-semibold">
                                  Belum menyetor jadwal kosong.
                                </p>
                              ) : (
                                <div className="divide-y divide-[#EEF2EF]">
                                  {DAY_CHIPS.map((d) => {
                                    const daySlots = availForDay(t.id, d.value)
                                    if (daySlots.length === 0) return null
                                    return (
                                      <div key={d.value} className="py-2 first:pt-0 last:pb-0 flex gap-3 text-[13px]">
                                        <span className="w-16 shrink-0 font-semibold">{d.label}</span>
                                        <span className="text-[#4C5751] tabular">
                                          {daySlots
                                            .map((a) => `${a.startTime}–${a.endTime}${a.note ? ` (${a.note})` : ''}`)
                                            .join(', ')}
                                        </span>
                                      </div>
                                    )
                                  })}
                                </div>
                              )}
                            </Panel>
                          )
                        })}
                      {teachers.filter((t) => t.role === 'TEACHER' && t.active).length === 0 && (
                        <Panel>
                          <p className="text-[13px] text-[#5d6b63]">Belum ada guru aktif.</p>
                        </Panel>
                      )}
                    </div>
                  ) : (
                    <Panel
                      title="Rentang Jam Kosong Mingguan"
                      subtitle="Tambah rentang per hari, lalu simpan. Rentang yang tumpang tindih tidak diperbolehkan."
                    >
                      <div className="space-y-4">
                        {availErr && (
                          <div className="text-[14px] bg-rose-50 border border-rose-200 text-rose-700 p-2.5 rounded-lg">
                            {availErr}
                          </div>
                        )}
                        {DAY_CHIPS.map((d) => {
                          const daySlots = availDraft
                            .map((slot, idx) => ({ slot, idx }))
                            .filter(({ slot }) => slot.dayOfWeek === d.value)
                          return (
                            <div key={d.value} className="border border-[#E3E8E5] rounded-xl p-3 space-y-2">
                              <div className="flex items-center justify-between gap-2">
                                <p className="text-[14px] font-bold">{d.label}</p>
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  type="button"
                                  onClick={() => {
                                    setAvailDirty(true)
                                    setAvailErr('')
                                    setAvailDraft((prev) => [
                                      ...prev,
                                      { dayOfWeek: d.value, startTime: '15:00', endTime: '18:00', note: '' },
                                    ])
                                  }}
                                >
                                  <Plus size={13} /> Tambah Rentang
                                </Button>
                              </div>
                              {daySlots.length === 0 ? (
                                <p className="text-[14px] text-[#5d6b63]">Tidak ada jadwal kosong hari ini.</p>
                              ) : (
                                daySlots.map(({ slot, idx }) => (
                                  <div key={idx} className="flex flex-wrap items-end gap-2">
                                    <div className="w-[118px]">
                                      <TimePicker
                                        label="Mulai"
                                        value={slot.startTime}
                                        onChange={(startTime) => {
                                          setAvailDirty(true)
                                          setAvailDraft((prev) => prev.map((x, i) => (i === idx ? { ...x, startTime } : x)))
                                        }}
                                      />
                                    </div>
                                    <div className="w-[118px]">
                                      <TimePicker
                                        label="Selesai"
                                        value={slot.endTime}
                                        onChange={(endTime) => {
                                          setAvailDirty(true)
                                          setAvailDraft((prev) => prev.map((x, i) => (i === idx ? { ...x, endTime } : x)))
                                        }}
                                      />
                                    </div>
                                    <div className="flex-1 min-w-[160px]">
                                      <Input
                                        label="Catatan (opsional)"
                                        placeholder="Mis. hanya privat"
                                        value={slot.note}
                                        onChange={(e) => {
                                          setAvailDirty(true)
                                          setAvailDraft((prev) =>
                                            prev.map((x, i) => (i === idx ? { ...x, note: e.target.value } : x)),
                                          )
                                        }}
                                      />
                                    </div>
                                    <Button
                                      size="sm"
                                      variant="danger"
                                      type="button"
                                      onClick={() => {
                                        setAvailDirty(true)
                                        setAvailDraft((prev) => prev.filter((_, i) => i !== idx))
                                      }}
                                    >
                                      Hapus
                                    </Button>
                                  </div>
                                ))
                              )}
                            </div>
                          )
                        })}
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[14px] text-[#5d6b63]">
                            {availDirty ? 'Ada perubahan yang belum disimpan.' : 'Jadwal kosong tersimpan.'}
                          </span>
                          <Button
                            type="button"
                            disabled={!!busy.saveAvailability} loading={!!busy.saveAvailability}
                            onClick={() => {
                              setAvailErr('')
                              for (const slot of availDraft) {
                                if (!slot.startTime || !slot.endTime || slot.endTime <= slot.startTime) {
                                  setAvailErr(
                                    `Rentang hari ${DAY_CHIPS.find((d) => d.value === slot.dayOfWeek)?.label || ''} tidak valid: jam selesai harus setelah jam mulai.`,
                                  )
                                  return
                                }
                              }
                              for (const d of DAY_CHIPS) {
                                const daySlots = availDraft
                                  .filter((x) => x.dayOfWeek === d.value)
                                  .sort((a, b) => a.startTime.localeCompare(b.startTime))
                                for (let i = 1; i < daySlots.length; i++) {
                                  if (daySlots[i].startTime < daySlots[i - 1].endTime) {
                                    setAvailErr(`Rentang hari ${d.label} tumpang tindih. Perbaiki dulu ya.`)
                                    return
                                  }
                                }
                              }
                              withBusy('saveAvailability', async () => {
                                try {
                                  const saved = await api.saveAvailability({ slots: availDraft })
                                  if (Array.isArray(saved)) setAvailability(saved)
                                  setAvailDirty(false)
                                  notify('Jadwal kosong tersimpan')
                                  refreshSome(['availability','audit'])
                                } catch (ex: unknown) {
                                  setAvailErr(errMsg(ex, 'Gagal menyimpan jadwal kosong'))
                                }
                              })
                            }}
                          >
                            {busy.saveAvailability ? 'Menyimpan…' : 'Simpan Jadwal Kosong'}
                          </Button>
                        </div>
                      </div>
                    </Panel>
                  )}
                </div>
              )}

              {subTab === 'reports' && (
                <div className="space-y-4">
              <PageHeader
                title="Laporan & Review"
                action={
                  isStaff &&
                  reports.some((r) => r.status === 'SUBMITTED') && (
                    <HeaderActions more={[]}>
                      <Button
                        onClick={() => {
                          const cnt = reports.filter((r) => r.status === 'SUBMITTED').length
                          setConfirmErr('')
                          setConfirmAction({
                            title: 'Setujui Semua Laporan?',
                            body: `${fmtNum(cnt)} laporan yang menunggu review akan disetujui sekaligus dan langsung tampil di portal wali.`,
                            confirmLabel: `Ya, Setujui ${fmtNum(cnt)} Laporan`,
                            run: async () => {
                              const res = await api.approveAllReports()
                              notify(`${fmtNum(res.approved)} laporan disetujui`)
                              refreshSome(['reports', 'summary', 'audit'])
                            },
                          })
                        }}
                      >
                        <CheckCircle2 size={15} /> Setujui Semua ({fmtNum(reports.filter((r) => r.status === 'SUBMITTED').length)})
                      </Button>
                    </HeaderActions>
                  )
                }
              />
              <Panel
                title={isStaff ? 'Daftar Laporan' : 'Laporan Saya'}
                action={
                  <SubTabBar
                    items={[
                      { id: 'ALL', label: 'Semua' },
                      { id: 'SUBMITTED', label: 'Review' },
                      { id: 'APPROVED', label: 'Disetujui' },
                      { id: 'DRAFT', label: 'Draft' },
                    ]}
                    active={reportFilter}
                    onChange={(id) => setReportFilter(id as typeof reportFilter)}
                  />
                }
              >
                {(() => {
                  const shown = reports.filter((r) =>
                    reportFilter === 'ALL'
                      ? true
                      : reportFilter === 'DRAFT'
                        ? r.status === 'DRAFT' || r.status === 'REVISION'
                        : r.status === reportFilter,
                  )
                  if (shown.length === 0)
                    return (
                      <p className="text-[14px] text-[#5d6b63]">
                        {isStaff ? 'Belum ada laporan pada saringan ini.' : 'Belum ada laporan Anda pada saringan ini.'}
                      </p>
                    )
                  return (
                    <div className="divide-y divide-[#EEF2EF]">
                      <Paged items={shown} resetKey={reportFilter}>
                        {(r) => (
                          // Ringkas dulu; isi laporan dan tombolnya muncul saat baris dibuka.
                          <details key={r.id} className="group py-3 first:pt-0 last:pb-0">
                            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 [&::-webkit-details-marker]:hidden">
                              <div className="min-w-0">
                                <p className="text-[14px] font-semibold text-[#141c18]">
                                  {r.studentName} — {r.lessonTitle}
                                  {r.version > 1 && <span className="font-medium text-[#5d6b63]"> · revisi {fmtNum(r.version - 1)}</span>}
                                </p>
                                <p className="tabular text-[14px] text-[#5d6b63]">
                                  {r.lessonStartsAt ? `${fmtDate(r.lessonStartsAt)} · ` : ''}{r.authorName}
                                </p>
                              </div>
                              <div className="flex shrink-0 items-center gap-2">
                                <Badge tone={r.status === 'APPROVED' ? 'brand' : r.status === 'SUBMITTED' ? 'warn' : 'neutral'}>
                                  {reportStatusLabel(r.status)}
                                </Badge>
                                <RowAction>
                                  <span className="group-open:hidden">Lihat</span>
                                  <span className="hidden group-open:inline">Tutup</span>
                                </RowAction>
                              </div>
                            </summary>
                            <div className="mt-3 space-y-3">
                              <dl className="grid sm:grid-cols-2 gap-x-4 gap-y-1.5 text-[13px] bg-[#F8FAF9] border border-[#E3E8E5] rounded-xl p-3">
                                <div>
                                  <dt className="text-[13px] font-semibold text-[#5d6b63]">Materi</dt>
                                  <dd className="text-[#334139]">{r.topic || '—'}</dd>
                                </div>
                                <div>
                                  <dt className="text-[13px] font-semibold text-[#5d6b63]">Pemahaman</dt>
                                  <dd className="text-[#334139]">{r.understanding || '—'}</dd>
                                </div>
                                <div className="sm:col-span-2">
                                  <dt className="text-[13px] font-semibold text-[#5d6b63]">Perkembangan</dt>
                                  <dd className="text-[#334139] whitespace-pre-wrap">{r.progress || '—'}</dd>
                                </div>
                                <div>
                                  <dt className="text-[13px] font-semibold text-[#5d6b63]">Kendala</dt>
                                  <dd className="text-[#334139] whitespace-pre-wrap">{r.difficulty || '—'}</dd>
                                </div>
                                <div>
                                  <dt className="text-[13px] font-semibold text-[#5d6b63]">Tindak Lanjut</dt>
                                  <dd className="text-[#334139] whitespace-pre-wrap">{r.nextSteps || '—'}</dd>
                                </div>
                                {r.reviewNote && (
                                  <div className="sm:col-span-2">
                                    <dt className="text-[13px] font-semibold text-[#B45309]">
                                      Catatan Revisi Pemilik
                                    </dt>
                                    <dd className="text-[#92400E] whitespace-pre-wrap">{r.reviewNote}</dd>
                                  </div>
                                )}
                              </dl>
                              <div className="flex flex-wrap gap-2 empty:hidden max-sm:[&>button]:flex-1">
                                {(r.status === 'DRAFT' || r.status === 'REVISION') && (
                                  <>
                                    <Button
                                      size="sm"
                                      variant="secondary"
                                      onClick={() => {
                                        setModalErr('')
                                        setReportTarget({
                                          participationId: r.participationId,
                                          studentName: r.studentName || 'Siswa',
                                          report: r,
                                        })
                                      }}
                                    >
                                      Edit Laporan
                                    </Button>
                                    <Button
                                      size="sm"
                                      disabled={!!busy[`submitReport-${r.id}`]} loading={!!busy[`submitReport-${r.id}`]}
                                      onClick={() => {
                                        setConfirmErr('')
                                        setConfirmAction({
                                          title: 'Ajukan Laporan?',
                                          body: `Laporan ${r.studentName} (${r.lessonTitle}) akan diajukan untuk review pemilik.`,
                                          confirmLabel: 'Ya, Ajukan',
                                          run: async () => {
                                            await api.submitReport(r.id)
                                            notify('Laporan diajukan untuk review')
                                            refreshSome(['reports','summary'])
                                          },
                                        })
                                      }}
                                    >
                                      Ajukan
                                    </Button>
                                  </>
                                )}
                                {isStaff && r.status === 'SUBMITTED' && (
                                  <>
                                    <Button
                                      size="sm"
                                      disabled={!!busy[`approveReport-${r.id}`]} loading={!!busy[`approveReport-${r.id}`]}
                                      onClick={() => {
                                        setConfirmErr('')
                                        setConfirmAction({
                                          title: 'Setujui Laporan?',
                                          body: `Laporan ${r.studentName} (${r.lessonTitle}) akan disetujui dan tampil di portal orang tua.`,
                                          confirmLabel: 'Ya, Setujui',
                                          run: async () => {
                                            await api.reviewReport(r.id, 'APPROVED', 'Disetujui')
                                            notify('Laporan disetujui & tampil di portal orang tua')
                                            refreshSome(['reports','fees','summary','audit'])
                                          },
                                        })
                                      }}
                                    >
                                      <CheckCircle2 size={14} /> Setujui
                                    </Button>
                                    <Button
                                      size="sm"
                                      variant="danger"
                                      onClick={() => {
                                        setModalErr('')
                                        setReviseTarget(r)
                                      }}
                                    >
                                      Minta Revisi
                                    </Button>
                                  </>
                                )}
                              </div>
                            </div>
                          </details>
                        )}
                      </Paged>
                    </div>
                  )
                })()}
              </Panel>
                </div>
              )}
            </div>
          )}

          {/* SETTINGS, TEACHERS & AUDIT */}
          {tab === 'settings' && isOwner && settings && (
            <div className="space-y-4">
              {subTab === 'settings' && (
                <div className="space-y-4">
              <PageHeader
                title="Aturan Bimbel"
                tabs={settingsTabs}
                action={
                  <a
                    href="/api/backup"
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#dce3df] bg-white px-4 text-[14.5px] font-semibold text-[#141c18] hover:bg-[#f4f8f5]"
                  >
                    <Download size={15} /> Unduh Cadangan Data
                  </a>
                }
              />
              <Panel title="Aturan & Rekening Tagihan">
                <form
                  onSubmit={async (e) => {
                    e.preventDefault()
                    const fd = new FormData(e.currentTarget)
                    const groupFee = num(fd, 'groupFee')
                    const privateFee = num(fd, 'privateFee')
                    const linkDays = num(fd, 'linkDays')
                    const durationMinutes = num(fd, 'durationMinutes')
                    if (!feeValid(groupFee) || !feeValid(privateFee)) {
                      setErr('Honor guru per siswa per sesi harus antara Rp 0 sampai Rp 10.000.000.')
                      return
                    }
                    if (!String(fd.get('linkDays') || '').trim() || linkDays > 365) {
                      setErr('Isi masa berlaku tautan wali 1–365 hari, atau 0 untuk tanpa batas.')
                      return
                    }
                    if (durationMinutes < 15 || durationMinutes > 480) {
                      setErr('Durasi sesi default harus 15–480 menit.')
                      return
                    }
                    await withBusy('settings', async () => {
                    try {
                      await api.updateSettings({
                        name: String(fd.get('name')),
                        groupFee,
                        privateFee,
                        maxMakeups: num(fd, 'maxMakeups'),
                        minNoticeHours: num(fd, 'minNoticeHours'),
                        linkDays,
                        durationMinutes,
                        makeupAbsencePolicy: String(fd.get('makeupAbsencePolicy')) as 'REOPEN' | 'FORFEIT',
                        bankInfo: String(fd.get('bankInfo')),
                        adminWhatsapp: String(fd.get('adminWhatsapp') || ''),
                      })
                      clearDirty('settings')
                      notify('Pengaturan disimpan')
                      refreshSome(['settings','audit'])
                    } catch (ex: unknown) {
                      setErr(errMsg(ex, 'Gagal menyimpan pengaturan'))
                    }
                    })
                  }}
                  onChange={() => markDirty('settings')}
                  className="grid md:grid-cols-2 gap-4"
                >
                  <Input name="name" label="Nama Bimbel" defaultValue={settings.name} />
                  <Select
                    name="makeupAbsencePolicy"
                    label="Kebijakan Absen Pengganti"
                    defaultValue={settings.makeupAbsencePolicy || 'REOPEN'}
                  >
                    <option value="REOPEN">Dapat dijadwalkan ulang</option>
                    <option value="FORFEIT">Hangus</option>
                  </Select>
                  <div className="space-y-1.5">
                    <NumberInput
                      name="groupFee"
                      label="Honor Guru Kelompok per Siswa per Sesi (Rp)"
                      placeholder="25.000"
                      defaultValue={settings.groupFee}
                    />
                    <p className="text-[13px] text-[#5d6b63]">
                      Nominal tetap untuk tiap siswa yang hadir dalam satu sesi kelompok. Isi Rp 0 bila honor
                      belum ingin dibentuk.
                    </p>
                  </div>
                  <div className="space-y-1.5">
                    <NumberInput
                      name="privateFee"
                      label="Honor Guru Privat per Siswa per Sesi (Rp)"
                      placeholder="75.000"
                      defaultValue={settings.privateFee}
                    />
                    <p className="text-[13px] text-[#5d6b63]">
                      Nominal tetap untuk satu sesi privat. Nominal Rp 0 berarti honor guru tidak terbentuk.
                      Paket siswa yang sudah berjalan tidak berubah; nominal baru berlaku untuk paket yang
                      dibuat setelahnya.
                    </p>
                  </div>
                  <NumberInput
                    name="maxMakeups"
                    label="Kuota Pengganti per Paket"
                    defaultValue={settings.maxMakeups ?? 2}
                  />
                  <NumberInput
                    name="minNoticeHours"
                    label="Batas Kabar Absen (Jam)"
                    defaultValue={settings.minNoticeHours ?? 3}
                  />
                  <NumberInput
                    name="linkDays"
                    label="Masa Berlaku Tautan Wali (Hari, 0 = tanpa batas)"
                    defaultValue={settings.linkDays ?? 7}
                  />
                  <NumberInput
                    name="durationMinutes"
                    label="Durasi Sesi Default (Menit)"
                    defaultValue={settings.durationMinutes ?? 60}
                  />
                  <div className="md:col-span-2">
                    <label className="block space-y-1.5">
                      <span className="block text-[14px] font-medium text-[#59665f]">
                        Rekening / Instruksi Pembayaran Default (untuk Tagihan Orang Tua)
                      </span>
                      <textarea
                        name="bankInfo"
                        rows={2}
                        defaultValue={settings.bankInfo || ''}
                        placeholder="BCA 1234567890 a.n. Bimbel Agape"
                        className="w-full p-2.5 bg-white border border-[#cbd5cf] rounded-xl text-[13px] text-[#141c18]"
                      />
                    </label>
                  </div>
                  <Input
                    name="adminWhatsapp"
                    label="No. WhatsApp Admin (untuk konfirmasi pembayaran wali)"
                    type="tel"
                    inputMode="tel"
                    placeholder="081234567890"
                    defaultValue={settings.adminWhatsapp || ''}
                  />
                  {/* Menempel di dasar layar (di atas menu bawah HP), supaya tidak terlewat di form yang panjang. */}
                  <div className="sticky-save md:col-span-2">
                    <Button type="submit" disabled={!!busy.settings} loading={!!busy.settings}>
                      {busy.settings ? 'Menyimpan…' : 'Simpan Pengaturan'}
                    </Button>
                  </div>
                </form>
              </Panel>
                </div>
              )}

              {subTab === 'teachers' && (
                <div className="space-y-4">
                  <PageHeader
                    title="Daftar Guru"
                    action={
                      <HeaderActions more={[]} placement="fab">
                        <Button onClick={() => setShowCreate(true)}>
                          <Plus size={15} /> Tambah Guru
                        </Button>
                      </HeaderActions>
                    }
                  />
                  {showCreate && (
                    <FormModal title="Tambah Guru" subtitle="Buat akun untuk login ke aplikasi" {...modalProps(() => setShowCreate(false))}>
                      <form
                        onSubmit={async (e) => {
                          e.preventDefault()
                          const fd = new FormData(e.currentTarget)
                          if (String(fd.get('password') || '').length < 12) {
                            setErr('Kata sandi guru minimal 12 karakter.')
                            return
                          }
                          await withBusy('createTeacher', async () => {
                          try {
                            await api.createTeacher({
                              name: String(fd.get('name')),
                              email: String(fd.get('email')),
                              password: String(fd.get('password')),
                              subjects: String(fd.get('subjects')),
                              phone: String(fd.get('phone')),
                              role: String(fd.get('role') || 'TEACHER') as 'TEACHER' | 'ADMIN',
                            })
                            notify('Guru berhasil ditambahkan')
                            setShowCreate(false)
                            refreshSome(['teachers','audit'])
                          } catch (ex: unknown) {
                            setErr(errMsg(ex, 'Gagal menambah guru'))
                          }
                          })
                        }}
                        className="grid sm:grid-cols-2 gap-4"
                      >
                        <Input name="name" label="Nama Guru" required />
                        <Input name="email" label="Email" type="email" required />
                        <Input name="password" label="Kata Sandi (min. 12 karakter)" type="password" required minLength={12} />
                        <Input name="subjects" label="Mata Pelajaran" />
                        <Input name="phone" label="No. HP" type="tel" inputMode="tel" />
                        <Select name="role" label="Peran *" defaultValue="TEACHER">
                          <option value="TEACHER">Guru Pengajar</option>
                          <option value="ADMIN">Admin / Staf (Operasional tanpa Keuangan)</option>
                        </Select>
                        <div className="sm:col-span-2 flex justify-end gap-2">
                          <Button type="button" variant="secondary" onClick={() => closeModal(() => setShowCreate(false))}>
                            Batal
                          </Button>
                          <Button type="submit" disabled={!!busy.createTeacher} loading={!!busy.createTeacher}>{busy.createTeacher ? 'Menyimpan…' : 'Simpan Guru'}</Button>
                        </div>
                      </form>
                    </FormModal>
                  )}
                  {editingTeacher && (
                    <FormModal title={`Edit Guru: ${editingTeacher.name}`} subtitle="Data guru, mata pelajaran, dan kontaknya." {...modalProps(() => setEditingTeacher(null))}>
                      <form
                        key={editingTeacher.id}
                        onSubmit={async (e) => {
                          e.preventDefault()
                          const fd = new FormData(e.currentTarget)
                          await withBusy('editTeacher', async () => {
                          try {
                            await api.updateTeacher(editingTeacher.id, {
                              name: String(fd.get('name')),
                              phone: String(fd.get('phone')),
                              subjects: String(fd.get('subjects')),
                              active: fd.get('active') === 'on',
                            })
                            notify('Data guru diperbarui')
                            setEditingTeacher(null)
                            refreshSome(['teachers','lessons','audit'])
                          } catch (ex: unknown) {
                            setErr(errMsg(ex, 'Gagal memperbarui guru'))
                          }
                          })
                        }}
                        className="grid sm:grid-cols-2 gap-4"
                      >
                        <Input name="name" label="Nama Guru *" required defaultValue={editingTeacher.name} />
                        <Input name="subjects" label="Mata Pelajaran" defaultValue={editingTeacher.subjects} />
                        <Input name="phone" label="No. HP" type="tel" inputMode="tel" defaultValue={editingTeacher.phone} />
                        <label className="flex items-center gap-2 text-[14px] text-[#2f3b35] sm:col-span-2 pt-1">
                          <input type="checkbox" name="active" defaultChecked={editingTeacher.active} className="accent-[#1f5d40]" />
                          Guru aktif (menonaktifkan guru akan mengakhiri sesi loginnya)
                        </label>
                        <div className="sm:col-span-2 flex justify-end gap-2">
                          <Button type="button" variant="secondary" onClick={() => closeModal(() => setEditingTeacher(null))}>
                            Batal
                          </Button>
                          <Button type="submit" disabled={!!busy.editStudent || !!busy.editTeacher}>Simpan Perubahan</Button>
                        </div>
                      </form>
                    </FormModal>
                  )}
                  {resetPwUser && (
                    <FormModal title={`Atur Ulang Sandi: ${resetPwUser.name}`} subtitle="Berikan sandi baru ini ke orangnya" {...modalProps(() => setResetPwUser(null))}>
                      <form
                        key={resetPwUser.id}
                        onSubmit={async (e) => {
                          e.preventDefault()
                          const newPassword = String(new FormData(e.currentTarget).get('newPassword') || '')
                          await withBusy('resetPw', async () => {
                            try {
                              await api.resetUserPassword(resetPwUser.id, newPassword)
                              notify(`Kata sandi ${resetPwUser.name} sudah diganti`)
                              setResetPwUser(null)
                              refreshSome(['audit'])
                            } catch (ex: unknown) {
                              setErr(errMsg(ex, 'Gagal mengatur ulang kata sandi'))
                            }
                          })
                        }}
                        className="space-y-4"
                      >
                        <p className="text-[13px] text-[#59665f]">
                          {resetPwUser.name} akan keluar dari semua perangkat. Sampaikan kata sandi baru langsung ke orangnya, lalu minta diganti lewat Ganti Sandi.
                        </p>
                        <div className="max-w-sm">
                          <label htmlFor="reset-password" className="mb-1.5 block text-[14px] font-medium text-[#59665f]">
                            Kata Sandi Baru (min. 12 karakter)
                          </label>
                          <PasswordInput
                            id="reset-password"
                            name="newPassword"
                            required
                            autoFocus
                            minLength={12}
                            maxLength={72}
                            autoComplete="new-password"
                            className="w-full h-11 px-3 bg-white border border-[#cbd5cf] rounded-xl text-[15px] text-[#141c18]"
                          />
                        </div>
                        <div className="flex justify-end gap-2">
                          <Button type="button" variant="secondary" onClick={() => closeModal(() => setResetPwUser(null))}>
                            Batal
                          </Button>
                          <Button type="submit" loading={!!busy.resetPw}>
                            Simpan Kata Sandi
                          </Button>
                        </div>
                      </form>
                    </FormModal>
                  )}
                  {transferTeacher && (
                    <FormModal title={`Pindahkan Sesi: ${transferTeacher.name}`} subtitle="Sesi terjadwal dipindah ke guru lain" {...modalProps(() => setTransferTeacher(null))}>
                      <form
                        key={transferTeacher.id}
                        onSubmit={async (e) => {
                          e.preventDefault()
                          const fd = new FormData(e.currentTarget)
                          const toTeacherId = String(fd.get('toTeacherId') || '')
                          if (!toTeacherId) {
                            setErr('Pilih guru tujuan terlebih dahulu.')
                            return
                          }
                          await withBusy('transferTeacher', async () => {
                            try {
                              const res = await api.transferTeacherLessons(transferTeacher.id, {
                                toTeacherId,
                                deactivate: fd.get('deactivate') === 'on',
                              })
                              notify(`${fmtNum(res.transferred)} sesi terjadwal dipindahkan`)
                              setTransferTeacher(null)
                              refreshAll()
                            } catch (ex: unknown) {
                              setErr(errMsg(ex, 'Gagal memindahkan sesi guru'))
                            }
                          })
                        }}
                        className="space-y-4"
                      >
                        <p className="text-[14px] text-[#5d6b63]">
                          Memindahkan semua sesi berstatus Terjadwal, pilihan jam kelas, dan jadwal rutin privat ke guru pengganti (dicek bentrok). Riwayat sesi selesai dan honor lama tetap milik {transferTeacher.name}.
                        </p>
                        <Select name="toTeacherId" label="Guru Pengganti / Tujuan *" required>
                          <option value="">Pilih guru aktif...</option>
                          {teachers
                            .filter((x) => x.active && x.id !== transferTeacher.id)
                            .map((x) => (
                              <option key={x.id} value={x.id}>
                                {x.name} ({roleLabel(x.role)})
                              </option>
                            ))}
                        </Select>
                        <label className="flex items-center gap-2 text-[14px] text-[#2f3b35]">
                          <input type="checkbox" name="deactivate" defaultChecked className="accent-[#1f5d40]" />
                          Sekaligus nonaktifkan akun {transferTeacher.name}
                        </label>
                        <div className="flex justify-end gap-2">
                          <Button type="button" variant="secondary" onClick={() => closeModal(() => setTransferTeacher(null))}>
                            Batal
                          </Button>
                          <Button type="submit" disabled={!!busy.transferTeacher} loading={!!busy.transferTeacher}>
                            Pindahkan Sesi
                          </Button>
                        </div>
                      </form>
                    </FormModal>
                  )}
                  <Panel>
                    <div className="divide-y divide-[#EEF2EF]">
                      {teachers.map((t) => (
                        <div key={t.id} className="py-3.5 first:pt-0 last:pb-0 flex flex-wrap items-center justify-between gap-3">
                          <div>
                            <p className="text-[14px] font-semibold">
                              {t.name} <span className="text-[14px] font-normal text-[#5d6b63]">({roleLabel(t.role)})</span>
                            </p>
                            <p className="text-[14px] text-[#5d6b63]">
                              {t.email}
                              {t.subjects ? ` · ${t.subjects}` : ''}
                            </p>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge tone={t.active ? 'brand' : 'neutral'}>{t.active ? 'Aktif' : 'Nonaktif'}</Badge>
                            {t.role !== 'OWNER' && (
                              <MoreMenu
                                compact
                                name={`Aksi ${t.name}`}
                                size="sm"
                                actions={[
                                  ...(t.role === 'TEACHER'
                                    ? [
                                        { label: 'Edit', onSelect: () => setEditingTeacher(t) },
                                        { label: 'Pindahkan Sesi', onSelect: () => setTransferTeacher(t) },
                                      ]
                                    : []),
                                  { label: 'Atur Ulang Sandi', onSelect: () => setResetPwUser(t) },
                                ]}
                              />
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </Panel>
                </div>
              )}

              {subTab === 'audit' && (
              <>
              <PageHeader title="Aturan Bimbel" subtitle="Riwayat aktivitas akun di bimbel." tabs={settingsTabs} />
              <Panel title="Riwayat Aktivitas Terbaru" action={<ShieldCheck size={16} className="text-[#1f5d40]" />}>
                <div className="divide-y divide-[#EEF2EF]">
                  {auditEvents.map((a) => (
                    <div key={a.id} className="py-2.5 first:pt-0 last:pb-0 text-[14px] flex justify-between gap-4">
                      <span>
                        <b className="text-[#141c18]">{a.actorName}</b> · {a.detail}
                      </span>
                      <span className="text-[#5d6b63] tabular shrink-0">{fmtDate(a.createdAt)}</span>
                    </div>
                  ))}
                </div>
              </Panel>
              </>
              )}
            </div>
          )}
        </main>
          </div>
        </div>
      </div>

      <PhoneNav
        groups={sideNav}
        primary={isOwner ? ['Beranda', 'Siswa', 'Jadwal', 'Tagihan'] : ['Beranda', 'Jadwal', 'Laporan', 'Siswa']}
      />

      {/* Confirm Invoice Paid Modal */}
      {confirmPayInv && (
        <FormModal title="Konfirmasi Pelunasan" {...modalProps(() => setConfirmPayInv(null))}>
          <form
            onSubmit={async (e) => {
              e.preventDefault()
              const fd = new FormData(e.currentTarget)
              setModalErr('')
              await withBusy('payInvoice', async () => {
              try {
                await api.markInvoicePaid(
                  confirmPayInv.id,
                  String(fd.get('method') || 'Transfer'),
                  String(fd.get('reference') || confirmPayInv.invoiceNo),
                )
                notify(`Tagihan ${confirmPayInv.invoiceNo} ditandai lunas`)
                setConfirmPayInv(null)
                refreshAll()
              } catch (ex: unknown) {
                setModalErr(errMsg(ex, 'Gagal melunasi tagihan'))
              }
              })
            }}
            className="space-y-3"
          >
            <p className="text-[14px] text-[#5d6b63]">
              {confirmPayInv.invoiceNo} · <b>{confirmPayInv.studentName}</b> ({rp(confirmPayInv.amount)})
            </p>
            {modalErr && (
              <div className="text-[14px] bg-rose-50 border border-rose-200 text-rose-700 p-2.5 rounded-lg">{modalErr}</div>
            )}
            <Select name="method" label="Metode Pembayaran" defaultValue="Transfer">
              <option value="Transfer">Transfer Bank</option>
              <option value="QRIS">QRIS</option>
              <option value="Tunai">Tunai</option>
            </Select>
            <Input name="reference" label="Referensi / Catatan Bukti" defaultValue={confirmPayInv.invoiceNo} />
            <div className="flex justify-end gap-2 pt-1">
              <Button type="button" variant="secondary" onClick={() => setConfirmPayInv(null)}>
                Batal
              </Button>
              <Button type="submit" disabled={!!busy.payInvoice} loading={!!busy.payInvoice}>
                {busy.payInvoice ? 'Memproses…' : 'Konfirmasi Lunas'}
              </Button>
            </div>
          </form>
        </FormModal>
      )}

      {/* Revise Report Modal */}
      {reviseTarget && (
        <FormModal title={`Minta Revisi · ${reviseTarget.studentName}`} subtitle="Tulis bagian laporan yang perlu diperbaiki guru." {...modalProps(() => setReviseTarget(null))}>
          <form
            onSubmit={async (e) => {
              e.preventDefault()
              const fd = new FormData(e.currentTarget)
              if (!String(fd.get('note') || '').trim()) {
                setModalErr('Isi catatan revisi dulu ya.')
                return
              }
              setModalErr('')
              await withBusy('reviseReport', async () => {
              try {
                await api.reviewReport(reviseTarget.id, 'REVISION', String(fd.get('note') || '').trim())
                notify('Laporan dikembalikan ke guru untuk revisi')
                setReviseTarget(null)
                refreshSome(['reports','summary','audit'])
              } catch (ex: unknown) {
                setModalErr(errMsg(ex, 'Gagal mengirim revisi'))
              }
              })
            }}
            className="space-y-3"
          >
            <div className="text-[14px] bg-[#F8FAF9] border border-[#E3E8E5] rounded-xl p-3 space-y-1">
              <p><b>Materi:</b> {reviseTarget.topic || '—'} · <b>Pemahaman:</b> {reviseTarget.understanding || '—'}</p>
              <p className="whitespace-pre-wrap">{reviseTarget.progress || '—'}</p>
            </div>
            {modalErr && (
              <div className="text-[14px] bg-rose-50 border border-rose-200 text-rose-700 p-2.5 rounded-lg">{modalErr}</div>
            )}
            <label className="block space-y-1.5">
              <span className="block text-[14px] font-medium text-[#59665f]">Catatan Revisi *</span>
              <textarea
                name="note"
                required
                rows={3}
                placeholder="Bagian yang perlu diperbaiki oleh guru..."
                className="w-full p-3 bg-white border border-[#cbd5cf] rounded-xl text-[13px] text-[#141c18]"
              />
            </label>
            <div className="flex justify-end gap-2 pt-1">
              <Button type="button" variant="secondary" onClick={() => setReviseTarget(null)}>
                Batal
              </Button>
              <Button type="submit" variant="danger" disabled={!!busy.reviseReport} loading={!!busy.reviseReport}>
                {busy.reviseReport ? 'Memproses…' : 'Kembalikan untuk Revisi'}
              </Button>
            </div>
          </form>
        </FormModal>
      )}

      {/* Report Editor Modal (dari Detail Sesi) */}
      {reportTarget && (
        <FormModal title={`${reportTarget.report ? 'Edit Laporan' : 'Laporan Belajar'} · ${reportTarget.studentName}`} subtitle="Perkembangan belajar yang nanti dibaca wali." {...modalProps(() => setReportTarget(null))}>
          <form
            key={reportTarget.report?.id || reportTarget.participationId}
            onSubmit={async (e) => {
              e.preventDefault()
              const fd = new FormData(e.currentTarget)
              const submitAlso = fd.get('submitAlso') === 'on'
              setModalErr('')
              await withBusy('saveReport', async () => {
              try {
                const rep = await api.saveReport({
                  participationId: reportTarget.participationId,
                  topic: String(fd.get('topic')),
                  understanding: String(fd.get('understanding')),
                  progress: String(fd.get('progress')),
                  difficulty: String(fd.get('difficulty')),
                  nextSteps: String(fd.get('nextSteps')),
                })
                if (submitAlso) {
                  await api.submitReport(rep.id)
                  notify(`Laporan ${reportTarget.studentName} disimpan & diajukan`)
                } else {
                  notify(`Draft laporan ${reportTarget.studentName} disimpan`)
                }
                setReportTarget(null)
                refreshSome(['reports','summary'])
                if (selectedLesson) openLesson(selectedLesson.lesson.id)
              } catch (ex: unknown) {
                setModalErr(errMsg(ex, 'Gagal menyimpan laporan'))
              }
              })
            }}
            className="space-y-3"
          >
            {reportTarget.report?.reviewNote && (
              <div className="text-[14px] bg-[#FEF3C7] border border-[#FDE68A] text-[#92400E] p-2.5 rounded-lg">
                <b>Catatan revisi pemilik:</b> {reportTarget.report.reviewNote}
              </div>
            )}
            {modalErr && (
              <div className="text-[14px] bg-rose-50 border border-rose-200 text-rose-700 p-2.5 rounded-lg">{modalErr}</div>
            )}
            <Input
              name="topic"
              label="Materi yang Dibahas *"
              required
              placeholder="Mis. Perkalian Pecahan"
              defaultValue={reportTarget.report?.topic || ''}
            />
            <Select name="understanding" label="Tingkat Pemahaman" defaultValue={reportTarget.report?.understanding || 'Baik'}>
              <option value="Sangat Baik">Sangat Baik</option>
              <option value="Baik">Baik</option>
              <option value="Cukup">Cukup</option>
              <option value="Perlu Latihan">Perlu Latihan</option>
            </Select>
            <label className="block space-y-1.5">
              <span className="block text-[14px] font-medium text-[#59665f]">Perkembangan Anak *</span>
              <textarea
                name="progress"
                required
                rows={3}
                placeholder="Catatan perkembangan selama sesi..."
                defaultValue={reportTarget.report?.progress || ''}
                className="w-full p-3 bg-white border border-[#cbd5cf] rounded-xl text-[13px] text-[#141c18]"
              />
            </label>
            <Input
              name="difficulty"
              label="Kendala (opsional)"
              placeholder="Hal yang masih perlu dilatih"
              defaultValue={reportTarget.report?.difficulty || ''}
            />
            <Input
              name="nextSteps"
              label="Tindak Lanjut (opsional)"
              placeholder="Latihan untuk pertemuan berikutnya"
              defaultValue={reportTarget.report?.nextSteps || ''}
            />
            <label className="flex items-center gap-2 text-[14px] text-[#4c5751] cursor-pointer">
              <input type="checkbox" name="submitAlso" defaultChecked className="accent-[#1f5d40]" />
              <span>Langsung ajukan untuk review pemilik</span>
            </label>
            <div className="flex justify-end gap-2 pt-1">
              <Button type="button" variant="secondary" onClick={() => setReportTarget(null)}>
                Batal
              </Button>
              <Button type="submit" disabled={!!busy.saveReport} loading={!!busy.saveReport}>
                {busy.saveReport ? 'Menyimpan…' : 'Simpan Laporan'}
              </Button>
            </div>
          </form>
        </FormModal>
      )}

      {/* Change Password Modal */}
      {pwOpen && (
        <FormModal title="Ganti Kata Sandi" subtitle="Kata sandi baru untuk masuk ke akunmu." {...modalProps(() => setPwOpen(false))}>
          <form
            onSubmit={handleChangePw}
            className="space-y-4"
          >
            {modalErr && (
              <div className="text-[14px] bg-rose-50 border border-rose-200 text-rose-700 p-2.5 rounded-lg">{modalErr}</div>
            )}
            <Input label="Kata Sandi Lama" type="password" required value={oldPw} onChange={(e) => setOldPw(e.target.value)} />
            <Input
              label="Kata Sandi Baru (min. 12 karakter)"
              type="password"
              required
              minLength={12}
              value={newPw}
              onChange={(e) => setNewPw(e.target.value)}
            />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="secondary" onClick={() => setPwOpen(false)}>
                Batal
              </Button>
              <Button type="submit" disabled={!!busy.changePw} loading={!!busy.changePw}>
                {busy.changePw ? 'Menyimpan…' : 'Simpan'}
              </Button>
            </div>
          </form>
        </FormModal>
      )}

      {stopModal && (
        <FormModal title={`Berhenti: ${stopModal.studentName}`} {...modalProps(() => setStopModal(null))}>
          <div className="space-y-3">
          <form
            onSubmit={async (e) => {
              e.preventDefault()
              const fd = new FormData(e.currentTarget)
              const quotaAction = String(fd.get('quotaAction') || 'FREEZE') as 'FORFEIT' | 'FREEZE' | 'REFUND'
              try {
                const res = await api.updateCycleStatus(stopModal.cycle.id, { status: 'STOPPED', quotaAction })
                const refundMsg = res.refundAmount > 0 ? ` · Refund prorata ${rp(res.refundAmount)}` : ''
                const invMsg = res.invoicesCancelled > 0 ? ' · Tagihan belum lunas dibatalkan' : ''
                const archMsg = res.classArchived ? ' · Kelas diarsipkan otomatis' : ''
                notify(`Keikutsertaan dihentikan${refundMsg}${invMsg}${archMsg}`)
                setStopModal(null)
                if (selectedClass) openClassMembers(selectedClass.cls)
                refreshAll()
              } catch (ex: unknown) {
                setModalErr(errMsg(ex, 'Gagal menghentikan keikutsertaan'))
              }
            }}
            className="space-y-4"
          >
            <p className="text-[14px] text-[#5d6b63]">
              Paket: <b>{stopModal.cycle.name}</b> · Sisa kuota:{' '}
              <b>{fmtNum(Math.max(0, stopModal.cycle.total - stopModal.cycle.usedSlots))} pertemuan</b>. Siswa akan otomatis dikeluarkan dari sesi mendatang.
            </p>
            {modalErr && (
              <div className="text-[14px] bg-rose-50 border border-rose-200 text-rose-700 p-2.5 rounded-lg">{modalErr}</div>
            )}
            {!stopModal.cycle.paidAt && (
              <p className="text-[14px] text-[#92400E] bg-[#FEF3C7] p-2.5 rounded-lg">
                Paket ini belum lunas: tagihannya akan dibatalkan dan tidak ada refund.
              </p>
            )}
            <Select name="quotaAction" label="Perlakuan Sisa Kuota" defaultValue="FREEZE">
              <option value="FREEZE">Bekukan (dapat dipakai lagi bila kembali)</option>
              <option value="FORFEIT">Hanguskan sisa kuota</option>
              {stopModal.cycle.paidAt && <option value="REFUND">Refund prorata</option>}
            </Select>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="secondary" onClick={() => setStopModal(null)}>
                Batal
              </Button>
              <Button type="submit" variant="danger">
                Konfirmasi Berhenti
              </Button>
            </div>
          </form>
          </div>
        </FormModal>
      )}

      {transferCycleModal && (
        <FormModal title={`Pindah Kelas: ${transferCycleModal.studentName}`} {...modalProps(() => setTransferCycleModal(null))}>
          <div className="space-y-3">
            <p className="text-[14px] text-[#5d6b63]">
              Sisa kuota <b>{fmtNum(Math.max(0, transferCycleModal.cycle.total - transferCycleModal.cycle.usedSlots))} pertemuan</b> akan ikut pindah ke kelas &amp; pilihan jam baru dengan riwayat tetap tersambung.
            </p>
            <form
              onSubmit={async (e) => {
                e.preventDefault()
                const fd = new FormData(e.currentTarget)
                const toClassId = String(fd.get('toClassId') || transferToClassId)
                const toScheduleId = String(fd.get('toScheduleId') || '')
                if (!toClassId || !toScheduleId) {
                  setErr('Pilih kelas dan pilihan jam tujuan.')
                  return
                }
                try {
                  const res = await api.transferCycleClass(transferCycleModal.cycle.id, { toClassId, toScheduleId })
                  notify(`Berhasil pindah kelas (${fmtNum(res.remainingSlots)} sisa pertemuan dipindahkan)`)
                  setTransferCycleModal(null)
                  refreshAll()
                } catch (ex: unknown) {
                  setErr(errMsg(ex, 'Gagal memindahkan kelas siswa'))
                }
              }}
              className="space-y-3"
            >
              <Select
                name="toClassId"
                label="Kelas Tujuan *"
                required
                value={transferToClassId}
                onChange={(e) => setTransferToClassId(e.target.value)}
              >
                <option value="">Pilih kelas tujuan...</option>
                {classes
                  .filter((c) => c.active && !c.archived)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.curriculum === 'INTERNASIONAL' ? 'Internasional' : 'Nasional'})
                    </option>
                  ))}
              </Select>
              <Select name="toScheduleId" label="Pilihan Jam Tujuan *" required>
                <option value="">Pilih jam...</option>
                {((classes.find((c) => c.id === transferToClassId)?.schedules) || []).map((sch) => (
                  <option key={sch.id} value={sch.id}>
                    {sch.label} · {sch.teacherName} ({DAY_CHIPS.filter((d) => sch.daysOfWeek.includes(d.value)).map((d) => d.short).join('+')} {sch.startTime})
                  </option>
                ))}
              </Select>
              <div className="flex justify-end gap-2 pt-1">
                <Button type="button" variant="secondary" onClick={() => setTransferCycleModal(null)}>
                  Batal
                </Button>
                <Button type="submit">Pindahkan Sekarang</Button>
              </div>
            </form>
          </div>
        </FormModal>
      )}

      {bulkWaInvoicesOpen && (
        <FormModal title="Ingatkan Tagihan via WhatsApp" subtitle="Kirim pengingat ke tiap wali lewat WhatsApp." wide {...modalProps(() => setBulkWaInvoicesOpen(false))}>
          <div className="space-y-3">
            <div className="divide-y divide-[#EEF2EF]">
              {invoices
                .filter((inv) => inv.status === 'UNPAID' && inv.guardianPhone)
                .map((inv) => {
                  const key = `inv-${inv.id}`
                  const sent = sentWaKeys.includes(key)
                  const href = waUrl(
                    inv.guardianPhone || '',
                    `Halo ${inv.guardianName || 'Wali'}, pengingat tagihan ${inv.invoiceNo} untuk ${inv.studentName} sebesar ${rp(inv.amount)} (jatuh tempo ${fmtShortDate(inv.dueDate)}). Terima kasih.`,
                  )
                  return (
                    <div key={inv.id} className="py-2.5 flex items-center justify-between gap-2 text-[14px]">
                      <div>
                        <p className="font-semibold text-[13px]">{inv.studentName} · {inv.guardianName}</p>
                        <p className="text-[#5d6b63] tabular">{inv.invoiceNo} · {rp(inv.amount)} · Tempo {fmtShortDate(inv.dueDate)}</p>
                      </div>
                      <a
                        href={href}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => setSentWaKeys((prev) => (prev.includes(key) ? prev : [...prev, key]))}
                        className={`inline-flex items-center h-8 px-3 rounded-xl font-semibold ${
                          sent ? 'bg-[#eaf3ee] text-[#1f5d40]' : 'bg-[#1f5d40] text-white'
                        }`}
                      >
                        {sent ? 'Sudah Dibuka ✓' : 'Buka WA'}
                      </a>
                    </div>
                  )
                })}
            </div>
          </div>
        </FormModal>
      )}

      {bulkWaLessonsOpen && (
        <FormModal title="Pengingat Sesi Besok" subtitle="Kirim pengingat jadwal ke tiap wali lewat WhatsApp." wide {...modalProps(() => setBulkWaLessonsOpen(false))}>
          <div className="space-y-3">
            <div className="divide-y divide-[#EEF2EF]">
              {lessons
                .filter((l) => l.status === 'SCHEDULED' && wibDateKey(l.startsAt) === wibTodayYMD(1))
                .map((l) => (
                  <div key={l.id} className="py-2.5 flex items-center justify-between gap-2 text-[14px]">
                    <div>
                      <p className="font-semibold text-[13px]">{l.title}</p>
                      <p className="text-[#5d6b63] tabular">{fmtDate(l.startsAt)} · {l.teacherName} · {l.location}</p>
                    </div>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        setBulkWaLessonsOpen(false)
                        openLesson(l.id)
                      }}
                    >
                      Buka &amp; Kirim WA
                    </Button>
                  </div>
                ))}
            </div>
          </div>
        </FormModal>
      )}

      {confirmAction && (
        <FormModal title={confirmAction.title} onClose={() => !busy.confirmAction && setConfirmAction(null)} onDirty={() => {}}>
          <div className="space-y-3">
            <p className="text-[13px] text-[#4C5751] leading-relaxed">{confirmAction.body}</p>
            {confirmErr && (
              <div className="text-[14px] bg-rose-50 border border-rose-200 text-rose-700 p-2.5 rounded-lg">{confirmErr}</div>
            )}
            <div className="flex justify-end gap-2 pt-1">
              <Button type="button" variant="secondary" disabled={!!busy.confirmAction} loading={!!busy.confirmAction} onClick={() => setConfirmAction(null)}>
                Batal
              </Button>
              <Button
                type="button"
                variant={confirmAction.danger ? 'danger' : 'primary'}
                disabled={!!busy.confirmAction} loading={!!busy.confirmAction}
                onClick={() =>
                  withBusy('confirmAction', async () => {
                    try {
                      await confirmAction.run()
                      setConfirmAction(null)
                    } catch (ex: unknown) {
                      setConfirmErr(errMsg(ex, 'Aksi gagal, coba lagi.'))
                    }
                  })
                }
              >
                {busy.confirmAction ? 'Memproses…' : confirmAction.confirmLabel}
              </Button>
            </div>
          </div>
        </FormModal>
      )}

      {/* Perpanjang paket siswa (owner) */}
      {renewTarget && (
        <FormModal title="Perpanjang Paket" subtitle="Paket baru yang melanjutkan paket ini." {...modalProps(() => setRenewTarget(null))}>
          <form
            onSubmit={async (e) => {
              e.preventDefault()
              const fd = new FormData(e.currentTarget)
              const createInvoice = fd.get('createInvoice') === 'on'
              const dueDate = String(fd.get('dueDate') || '')
              if (createInvoice && dueDate && dueDate < wibTodayYMD()) {
                setModalErr('Tanggal jatuh tempo tidak boleh sudah lewat.')
                return
              }
              setModalErr('')
              await withBusy('renewCycle', async () => {
                try {
                  const res = await api.renewCycle(renewTarget.cycle.id, {
                    createInvoice,
                    dueDate: dueDate || undefined,
                  })
                  notify(
                    res.invoice
                      ? `Paket ${renewTarget.studentName} diperpanjang, ${fmtNum(res.lessonsScheduled)} sesi & tagihan dibuat`
                      : `Paket ${renewTarget.studentName} diperpanjang, ${fmtNum(res.lessonsScheduled)} sesi dibuat`,
                  )
                  if (res.warnings?.length) setErr(res.warnings.join(' '))
                  setRenewTarget(null)
                  refreshAll()
                } catch (ex: unknown) {
                  setModalErr(errMsg(ex, 'Gagal memperpanjang paket'))
                }
              })
            }}
            className="space-y-3"
          >
            <div className="text-[14px] bg-[#F8FAF9] border border-[#E3E8E5] rounded-xl p-3 space-y-1">
              <p>
                <b>{renewTarget.studentName}</b> · {renewTarget.cycle.name}
              </p>
              <p className="text-[#4C5751] tabular">
                Harga {rp(renewTarget.cycle.price)} · {fmtNum(renewTarget.cycle.total)} pertemuan · terpakai{' '}
                {fmtNum(renewTarget.cycle.usedSlots)}/{fmtNum(renewTarget.cycle.total)}
                {renewTarget.cycle.total - renewTarget.cycle.usedSlots <= 0
                  ? ' (habis)'
                  : ` (sisa ${fmtNum(renewTarget.cycle.total - renewTarget.cycle.usedSlots)})`}
              </p>
              {isOwner && (
                <p className="text-[#5d6b63] tabular">
                  {renewTarget.cycle.feePerSession > 0
                    ? `Honor guru ${rp(renewTarget.cycle.feePerSession)}/siswa/sesi ikut disalin ke paket baru.`
                    : 'Paket ini skema honor lama; paket baru memakai nominal honor dari pengaturan.'}
                </p>
              )}
              <p className="text-[#5d6b63]">
                Paket baru dibuat dengan harga dan jumlah pertemuan yang sama. Jadwal rutinnya melanjutkan sesi terakhir.
              </p>
            </div>
            {modalErr && (
              <div className="text-[14px] bg-rose-50 border border-rose-200 text-rose-700 p-2.5 rounded-lg">{modalErr}</div>
            )}
            <label className="flex items-center gap-2 text-[14px] text-[#4c5751] cursor-pointer">
              <input type="checkbox" name="createInvoice" defaultChecked className="accent-[#1f5d40]" />
              <span>Sekaligus terbitkan tagihan wali</span>
            </label>
            <DateTimePicker name="dueDate" label="Jatuh Tempo Tagihan" defaultValue={wibTodayYMD(7)} disablePast />
            <div className="flex justify-end gap-2 pt-1">
              <Button type="button" variant="secondary" onClick={() => setRenewTarget(null)}>
                Batal
              </Button>
              <Button type="submit" disabled={!!busy.renewCycle} loading={!!busy.renewCycle}>
                {busy.renewCycle ? 'Memproses…' : 'Perpanjang Paket'}
              </Button>
            </div>
          </form>
        </FormModal>
      )}

      {/* Duplikat sesi (owner) */}
      {duplicateTarget && (
        <FormModal title="Duplikat Sesi" {...modalProps(() => setDuplicateTarget(null))}>
          <form
            key={duplicateTarget.id}
            onSubmit={async (e) => {
              e.preventDefault()
              const fd = new FormData(e.currentTarget)
              const startsAt = String(fd.get('startsAt') || '')
              if (!startsAt) {
                setModalErr('Pilih tanggal dan jam sesi baru dulu ya.')
                return
              }
              setModalErr('')
              await withBusy('duplicateLesson', async () => {
                try {
                  const res = await api.duplicateLesson(duplicateTarget.id, startsAt)
                  notify('Sesi berhasil diduplikat')
                  setLessonWarnings(res.warnings || [])
                  setDuplicateTarget(null)
                  refreshSome(['lessons','summary','audit'])
                  if (res.lesson?.id) openLesson(res.lesson.id)
                } catch (ex: unknown) {
                  setModalErr(errMsg(ex, 'Gagal menduplikat sesi'))
                }
              })
            }}
            className="space-y-3"
          >
            <p className="text-[14px] text-[#5d6b63]">
              <b>{duplicateTarget.title}</b> · semula {fmtDate(duplicateTarget.startsAt)}. Peserta dan pengaturan sesi
              disalin ke jadwal baru.
            </p>
            {modalErr && (
              <div className="text-[14px] bg-rose-50 border border-rose-200 text-rose-700 p-2.5 rounded-lg">{modalErr}</div>
            )}
            <DateTimePicker
              name="startsAt"
              label="Waktu Sesi Baru (WIB) *"
              defaultValue={wibLocalInput(
                new Date(new Date(duplicateTarget.startsAt).getTime() + 7 * 24 * 60 * 60 * 1000).toISOString(),
              )}
              withTime
            />
            <div className="flex justify-end gap-2 pt-1">
              <Button type="button" variant="secondary" onClick={() => setDuplicateTarget(null)}>
                Batal
              </Button>
              <Button type="submit" disabled={!!busy.duplicateLesson} loading={!!busy.duplicateLesson}>
                {busy.duplicateLesson ? 'Memproses…' : 'Duplikat Sesi'}
              </Button>
            </div>
          </form>
        </FormModal>
      )}

      {/* Edit pilihan paket (owner) */}
      {editingPackage && (
        <FormModal title="Edit Pilihan Paket" subtitle="Harga dan jumlah pertemuan paket." {...modalProps(() => setEditingPackage(null))}>
          <form
            key={editingPackage.id}
            noValidate
            onSubmit={async (e) => {
              e.preventDefault()
              const fd = new FormData(e.currentTarget)
              const name = String(fd.get('name') || '').trim()
              const price = num(fd, 'price')
              const total = num(fd, 'total')
              const feePerSession = optNum(fd, 'feePerSession')
              if (!name) {
                setModalErr('Nama paket wajib diisi.')
                return
              }
              if (price <= 0) {
                setModalErr('Harga pilihan paket harus lebih dari Rp 0.')
                return
              }
              if (total < 1 || total > 100) {
                setModalErr('Jumlah pertemuan harus 1–100.')
                return
              }
              if (!feeValid(feePerSession)) {
                setModalErr('Honor guru per siswa per sesi harus antara Rp 0 sampai Rp 10.000.000.')
                return
              }
              setModalErr('')
              await withBusy('editPackage', async () => {
                try {
                  await api.updatePackage(editingPackage.id, {
                    name,
                    service: String(fd.get('service')) as 'GROUP' | 'PRIVATE',
                    price,
                    total,
                    feePerSession,
                    active: fd.get('active') === 'on',
                  })
                  notify(`Pilihan paket ${name} diperbarui`)
                  setEditingPackage(null)
                  refreshSome(['packages','audit'])
                } catch (ex: unknown) {
                  setModalErr(errMsg(ex, 'Gagal memperbarui pilihan paket'))
                }
              })
            }}
            className="space-y-3"
          >
            {modalErr && (
              <div className="text-[14px] bg-rose-50 border border-rose-200 text-rose-700 p-2.5 rounded-lg">{modalErr}</div>
            )}
            <Input name="name" label="Nama Paket *" required defaultValue={editingPackage.name} />
            <Select name="service" label="Layanan" required defaultValue={editingPackage.service}>
              <option value="GROUP">Kelompok</option>
              <option value="PRIVATE">Privat</option>
            </Select>
            <div className="grid grid-cols-2 gap-3">
              <NumberInput name="price" label="Harga (Rp)" placeholder="600.000" required defaultValue={editingPackage.price} />
              <NumberInput name="total" label="Jumlah Pertemuan" placeholder="4" required defaultValue={editingPackage.total} />
            </div>
            <div className="space-y-1.5">
              <NumberInput
                name="feePerSession"
                label="Honor Guru per Siswa per Sesi (Rp)"
                placeholder="75.000"
                defaultValue={editingPackage.feePerSession}
              />
              <p className="text-[13px] text-[#5d6b63]">
                Berlaku untuk paket siswa baru dari pilihan ini; paket yang sudah berjalan tidak berubah.
              </p>
            </div>
            <label className="flex items-center gap-2 text-[14px] text-[#4c5751] cursor-pointer">
              <input type="checkbox" name="active" defaultChecked={editingPackage.active} className="accent-[#1f5d40]" />
              <span>Aktif (ditawarkan untuk paket baru)</span>
            </label>
            <div className="flex justify-end gap-2 pt-1">
              <Button type="button" variant="secondary" onClick={() => setEditingPackage(null)}>
                Batal
              </Button>
              <Button type="submit" disabled={!!busy.editPackage} loading={!!busy.editPackage}>
                {busy.editPackage ? 'Menyimpan…' : 'Simpan Perubahan'}
              </Button>
            </div>
          </form>
        </FormModal>
      )}

      {/* Konfirmasi pelunasan paket (pilih metode) */}
      {confirmPayCycle && (
        <FormModal title="Konfirmasi Pelunasan Paket" {...modalProps(() => setConfirmPayCycle(null))}>
          <form
            onSubmit={async (e) => {
              e.preventDefault()
              const fd = new FormData(e.currentTarget)
              setModalErr('')
              await withBusy('payCycle', async () => {
                try {
                  await api.markCyclePaid(
                    confirmPayCycle.id,
                    String(fd.get('method') || 'Transfer'),
                    String(fd.get('reference') || ''),
                  )
                  notify(`Paket ${confirmPayCycle.name} dicatat lunas`)
                  setConfirmPayCycle(null)
                  refreshAll()
                } catch (ex: unknown) {
                  setModalErr(errMsg(ex, 'Gagal mencatat pelunasan paket'))
                }
              })
            }}
            className="space-y-3"
          >
            <p className="text-[14px] text-[#5d6b63]">
              {confirmPayCycle.studentName} · <b>{confirmPayCycle.name}</b> ({rp(confirmPayCycle.price)})
            </p>
            {modalErr && (
              <div className="text-[14px] bg-rose-50 border border-rose-200 text-rose-700 p-2.5 rounded-lg">{modalErr}</div>
            )}
            <Select name="method" label="Metode Pembayaran" defaultValue="Transfer">
              <option value="Transfer">Transfer Bank</option>
              <option value="QRIS">QRIS</option>
              <option value="Tunai">Tunai</option>
            </Select>
            <Input name="reference" label="Referensi / Catatan Bukti (opsional)" placeholder="Mis. TRF-123" />
            <div className="flex justify-end gap-2 pt-1">
              <Button type="button" variant="secondary" onClick={() => setConfirmPayCycle(null)}>
                Batal
              </Button>
              <Button type="submit" disabled={!!busy.payCycle} loading={!!busy.payCycle}>
                {busy.payCycle ? 'Memproses…' : 'Konfirmasi Lunas'}
              </Button>
            </div>
          </form>
        </FormModal>
      )}

      {err && !loadError && (
        <div
          role="alert"
          className="fixed bottom-64 md:bottom-52 right-4 md:right-6 z-[80] flex items-start gap-2.5 bg-[#FEF2F2] text-[#B91C1C] text-sm font-medium pl-4 pr-2 py-3 rounded-xl shadow-2xl border border-[#FECACA] max-w-[calc(100vw-2rem)] w-[min(24rem,calc(100vw-2rem))]"
        >
          <span aria-hidden className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#DC2626] text-white text-[13px] font-bold">!</span>
          <span className="pt-0.5 flex-1">{err}</span>
          <button
            type="button"
            aria-label="Tutup pesan error"
            onClick={() => setErr('')}
            className="shrink-0 rounded-lg px-2 py-0.5 text-[#B91C1C]/70 hover:bg-[#FEE2E2] hover:text-[#B91C1C]"
          >
            ✕
          </button>
        </div>
      )}

      {generatedLink && (
        <div className="fixed bottom-36 md:bottom-24 right-4 md:right-6 z-[70] w-[min(24rem,calc(100vw-2rem))] bg-white border border-[#1f5d40]/40 px-4 py-3 rounded-2xl shadow-2xl text-[13px] space-y-2">
          <p className="font-semibold text-[#141c18]">Tautan Portal Orang Tua</p>
          <a
            href={generatedLink}
            target="_blank"
            rel="noreferrer"
            className="block break-all font-semibold text-[#1f5d40] underline"
          >
            {window.location.origin + generatedLink}
          </a>
          <p className="text-[14px] text-[#6b7a70]">Tautan siswa ini; bisa ditampilkan dan dikirim ulang kapan saja.</p>
          <span className="flex flex-wrap gap-2">
            {pendingWaUrl && (
              <a
                href={pendingWaUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center h-9 px-3 rounded-xl text-[14px] font-semibold bg-[#EAF3EE] text-[#1f5d40]"
              >
                Kirim via WhatsApp
              </a>
            )}
            <Button
              size="sm"
              variant="secondary"
              onClick={() => copyText(window.location.origin + generatedLink, 'Tautan wali disalin')}
            >
              Salin
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setGeneratedLink('')
                setPendingWaUrl('')
              }}
            >
              Tutup
            </Button>
          </span>
        </div>
      )}

      {/* Floating Toast */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-20 md:bottom-6 right-4 md:right-6 z-[70] flex items-start gap-2.5 bg-[#141c18] text-white text-sm font-medium pl-4 pr-2 py-3 rounded-xl shadow-2xl border border-emerald-400/40 max-w-[calc(100vw-2rem)]"
        >
          <span aria-hidden className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-500 text-[13px] font-bold">✓</span>
          <span className="pt-0.5">{toast}</span>
          <button
            type="button"
            aria-label="Tutup notifikasi"
            onClick={() => setToast(null)}
            className="shrink-0 rounded-lg px-2 py-0.5 text-white/70 hover:bg-white/10 hover:text-white"
          >
            ✕
          </button>
        </div>
      )}
    </div>
  )
}

