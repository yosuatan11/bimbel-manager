import { useCallback, useEffect, useRef, useState } from 'react'
import {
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
  Users,
} from 'lucide-react'
import {
  api,
  AuditEvent,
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
  ParentLink,
  Participation,
  Payout,
  Report,
  Settings,
  Student,
  User,
} from './api'
import { Badge, Button, fmtNum, Input, NumberInput, PageHeader, Panel, Select, WIB_TZ, wibDateKey, wibTodayYMD } from './components/ui'
import { DashboardHome } from './components/DashboardHome'
import { DateTimePicker } from './components/DateTimePicker'

type Tab = 'dashboard' | 'students' | 'classes' | 'lessons' | 'finance' | 'settings'
type SubTab = 'lessons' | 'reports' | 'scores' | 'availability' | 'students' | 'links' | 'invoices' | 'fees' | 'settings' | 'teachers' | 'audit'

const VALID_TABS: Tab[] = ['dashboard', 'students', 'classes', 'lessons', 'finance', 'settings']

function defaultSubForTab(tab: Tab): SubTab {
  if (tab === 'finance') return 'invoices'
  if (tab === 'students') return 'students'
  if (tab === 'settings') return 'settings'
  return 'lessons'
}

function resolveRouteFromPath(): { tab: Tab; sub: SubTab } {
  const seg = window.location.pathname.replace(/^\/+|\/+$/g, '') || window.location.hash.replace('#', '')
  if (seg === 'reports') return { tab: 'lessons', sub: 'reports' }
  if (seg === 'packages') return { tab: 'classes', sub: 'lessons' }
  if (seg === 'invoices') return { tab: 'finance', sub: 'invoices' }
  if (seg === 'fees') return { tab: 'finance', sub: 'fees' }
  if (seg === 'teachers') return { tab: 'settings', sub: 'teachers' }
  if (VALID_TABS.includes(seg as Tab)) {
    const t = seg as Tab
    return { tab: t, sub: defaultSubForTab(t) }
  }
  return { tab: 'dashboard', sub: 'lessons' }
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
const DAY_CHIPS: Array<{ value: number; label: string; short: string }> = [
  { value: 1, label: 'Senin', short: 'Sen' },
  { value: 2, label: 'Selasa', short: 'Sel' },
  { value: 3, label: 'Rabu', short: 'Rab' },
  { value: 4, label: 'Kamis', short: 'Kam' },
  { value: 5, label: 'Jumat', short: 'Jum' },
  { value: 6, label: 'Sabtu', short: 'Sab' },
  { value: 0, label: 'Minggu', short: 'Min' },
]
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
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [err, setErr] = useState('')
  const [loadingData, setLoadingData] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [toast, setToast] = useState<string | null>(null)
  const lessonDetailRef = useRef<HTMLDivElement | null>(null)
  const [tab, setTab] = useState<Tab>(() => resolveRouteFromPath().tab)
  const [subTab, setSubTab] = useState<SubTab>(() => resolveRouteFromPath().sub)
  const [showCreate, setShowCreate] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [pwOpen, setPwOpen] = useState(false)
  const [oldPw, setOldPw] = useState('')
  const [newPw, setNewPw] = useState('')

  const [summary, setSummary] = useState<DashboardSummary | null>(null)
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
  const [transferTeacher, setTransferTeacher] = useState<User | null>(null)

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
    Record<string, { attendance: 'PRESENT' | 'IZIN' | 'ABSENT'; progress: string; understanding: string }>
  >({})
  const [reviseTarget, setReviseTarget] = useState<Report | null>(null)
  const [confirmPayInv, setConfirmPayInv] = useState<Invoice | null>(null)
  const [reportFilter, setReportFilter] = useState<'ALL' | 'SUBMITTED' | 'APPROVED' | 'DRAFT'>('ALL')
  const [lessonFilter, setLessonFilter] = useState<'ALL' | 'SCHEDULED' | 'COMPLETED'>('ALL')
  const [lessonQuery, setLessonQuery] = useState('')
  const [lessonTeacherFilter, setLessonTeacherFilter] = useState('')
  const [lessonSort, setLessonSort] = useState<'DATE_ASC' | 'DATE_DESC' | 'TITLE_ASC' | 'TEACHER_ASC'>('DATE_ASC')
  const [studentQuery, setStudentQuery] = useState('')
  const [invoiceFormErr, setInvoiceFormErr] = useState('')
  const [lessonFormErr, setLessonFormErr] = useState('')
  const [payoutTeacherId, setPayoutTeacherId] = useState('')
  const [selectedFeeIds, setSelectedFeeIds] = useState<string[]>([])
  const [wizardOpen, setWizardOpen] = useState(false)
  const [wizardTemplateId, setWizardTemplateId] = useState('')
  const [cycleTemplateId, setCycleTemplateId] = useState('')
  const [cycleService, setCycleService] = useState('')
  const [pkgService, setPkgService] = useState<'GROUP' | 'PRIVATE'>('GROUP')
  const [wizardErr, setWizardErr] = useState('')
  const [wizardDone, setWizardDone] = useState<{ studentName: string; phone: string; guardian: string; token: string; cycleId: string } | null>(null)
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
    | 'announcements' | 'examScores'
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

  useEffect(() => {
    const onUnauthorized = () => {
      resetSessionState()
      setUser(null)
      setErr('Sesi berakhir, silakan masuk lagi.')
    }
    window.addEventListener('bimbel:unauthorized', onUnauthorized)
    return () => window.removeEventListener('bimbel:unauthorized', onUnauthorized)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const targetPath = `/${tab}`
    if (window.location.pathname !== targetPath || window.location.hash) {
      window.history.pushState(null, '', targetPath)
    }
  }, [tab])

  useEffect(() => {
    const onPop = () => {
      const r = resolveRouteFromPath()
      setTab(r.tab)
      if (r.sub) setSubTab(r.sub)
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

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

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault()
    setErr('')
    await withBusy('login', async () => {
      try {
        resetSessionState()
        const res = await api.login(email, password)
        setPassword('')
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
    setPwOpen(false)
    setOldPw('')
    setNewPw('')
    setPassword('')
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
        resetSessionState()
        setUser(null)
        setErr('')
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
      else if (duplicateTarget) setDuplicateTarget(null)
      else if (editingPackage) setEditingPackage(null)
      else if (reviseTarget) setReviseTarget(null)
      else if (reportTarget) setReportTarget(null)
      else if (pwOpen) setPwOpen(false)
      else if (wizardOpen) guardLeave(() => setWizardOpen(false))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [confirmAction, confirmPayInv, confirmPayCycle, renewTarget, duplicateTarget, editingPackage, reviseTarget, reportTarget, pwOpen, wizardOpen])

  if (!authChecked) {
    return <div className="min-h-screen flex items-center justify-center text-sm text-[#65716c]">Memuat ruang kerja...</div>
  }

  if (!user) {
    return (
      <div className="min-h-screen bg-[#F3F5F8] flex items-center justify-center p-4">
        <div className="w-full max-w-[370px] bg-white border border-[#E3E8E5] rounded-2xl p-6 shadow-[0_4px_20px_rgba(17,24,39,0.06)]">
          <div className="flex items-center gap-2.5 mb-5">
            <span className="w-9 h-9 rounded-full bg-gradient-to-br from-[#316e4d] to-[#1f5137] text-white grid place-items-center text-[15px] font-bold shadow-[0_3px_10px_rgba(49,110,77,0.25)]">
              B
            </span>
            <div>
              <div className="text-[16px] font-bold tracking-tight text-[#141c18]">Bimbel Agape</div>
              <div className="text-[11px] text-[#65716c]">Sistem Manajemen Bimbel</div>
            </div>
          </div>

          <h1 className="text-[20px] font-bold tracking-tight text-[#141c18] mb-1">Masuk ke Dasbor</h1>
          <p className="text-[12.5px] text-[#65716c] mb-5">Kelola jadwal, kehadiran, laporan, dan tagihan wali.</p>

          {err && (
            <div className="mb-4 px-3 py-2 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-[#DC2626] text-[12.5px]">
              {err}
            </div>
          )}

          <form onSubmit={handleLogin} className="space-y-3.5">
            <Input
              label="Email"
              type="email"
              required
              autoFocus
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="owner@bimbel.local"
            />
            <Input
              label="Kata Sandi"
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
            />
            <Button type="submit" className="w-full mt-1" disabled={!!busy.login} loading={!!busy.login}>
              {busy.login ? 'Memproses…' : 'Masuk'}
            </Button>
          </form>
        </div>
      </div>
    )
  }

  const isOwner = user.role === 'OWNER'
  const isStaff = user.role === 'OWNER' || user.role === 'ADMIN'
  const firstName = user.name || 'Admin'

  const navItems: Array<{ id: Tab; label: string; shortLabel: string; icon: typeof BookOpen; ownerOnly?: boolean; defaultSub?: SubTab }> = [
    { id: 'dashboard', label: 'Beranda', shortLabel: 'Beranda', icon: LayoutDashboard },
    { id: 'students', label: 'Siswa', shortLabel: 'Siswa', icon: GraduationCap, defaultSub: 'students' },
    { id: 'classes', label: 'Kelas', shortLabel: 'Kelas', icon: BookOpen },
    { id: 'lessons', label: 'Jadwal & Laporan', shortLabel: 'Jadwal', icon: Calendar, defaultSub: 'lessons' },
    ...(user.role !== 'ADMIN'
      ? [
          {
            id: 'finance' as Tab,
            label: isOwner ? 'Keuangan' : 'Honor Saya',
            shortLabel: isOwner ? 'Keuangan' : 'Honor',
            icon: DollarSign,
            defaultSub: (isOwner ? 'invoices' : 'fees') as SubTab,
          },
        ]
      : []),
    { id: 'settings', label: 'Aturan & Guru', shortLabel: 'Aturan', icon: SettingsIcon, ownerOnly: true, defaultSub: 'settings' },
  ]

  const guardLeave = (action: () => void) => {
    if (dirtyFormsRef.current.size === 0) {
      action()
      return
    }
    setConfirmErr('')
    setConfirmAction({
      title: 'Perubahan Belum Tersimpan',
      body: 'Ada perubahan form yang belum tersimpan. Buang perubahan dan lanjut?',
      confirmLabel: 'Buang Perubahan',
      danger: true,
      run: async () => {
        clearDirty()
        action()
      },
    })
  }

  const switchTab = (next: Tab, nextSub?: SubTab) => {
    if (next !== tab && dirtyFormsRef.current.size > 0) {
      guardLeave(() => switchTab(next, nextSub))
      return
    }
    setTab(next)
    if (nextSub) {
      setSubTab(nextSub)
    } else {
      const found = navItems.find((n) => n.id === next)
      if (found?.defaultSub) setSubTab(found.defaultSub)
    }
    setShowCreate(false)
    setLessonCycleIds([])
    setErr('')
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

  const navigateFromLegacy = (target: 'lessons' | 'invoices' | 'reports' | 'students' | 'fees' | 'packages', create = false) => {
    if (target === 'reports') switchTab('lessons', 'reports')
    else if (target === 'packages') switchTab('classes', 'lessons')
    else if (target === 'invoices') switchTab('finance', 'invoices')
    else if (target === 'fees') switchTab('finance', 'fees')
    else switchTab(target)
    if (create) {
      if (target === 'lessons') openLessonCreate()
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
        if (selectedLesson?.lesson.id === l.id) setSelectedLesson(null)
        refreshSome(['lessons', 'summary', 'audit'])
      },
    })
  }

  const openLesson = async (id: string, keepFinishErr = false) => {
    const seq = ++openLessonSeqRef.current
    try {
      const detail = await api.lessonDetail(id)
      if (seq !== openLessonSeqRef.current) return
      setSelectedLesson(detail)
      setEditLessonOpen(false)
      setFinishTopic('')
      setFinishTeacherId(detail.lesson.teacherId)
      if (!keepFinishErr) setFinishErr('')
      setFinishSubmit(true)
      setFinishState(
        Object.fromEntries(
          (detail.participants || []).map((p) => [
            p.id,
            { attendance: 'PRESENT' as const, progress: '', understanding: 'Baik' },
          ]),
        ),
      )
      setTimeout(() => {
        lessonDetailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
      }, 60)
    } catch (e: unknown) {
      if (seq === openLessonSeqRef.current) setErr(errMsg(e, 'Gagal membuka sesi'))
    }
  }

  const openClassMembers = async (cls: ClassGroup) => {
    try {
      const members = await api.classMembers(cls.id)
      setSelectedMemberIds([])
      setSelectedClass({ cls, members: members || [] })
    } catch (e: unknown) {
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
              switchTab('students')
              setStudentQuery(s.name)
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
              switchTab('lessons')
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

  return (
    <div className="min-h-screen bg-[#F3F5F8] text-[#141c18]">
      {/* Top Header Bar (ala FurniStock, palet Hijau Bimbel Agape) */}
      <header className="sticky top-0 z-30 bg-white/90 backdrop-blur border-b border-[#E3E8E5]">
        <div className="max-w-[1560px] mx-auto px-4 md:px-6 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 shrink-0">
            <span className="w-8 h-8 rounded-full bg-gradient-to-br from-[#316e4d] to-[#1f5137] text-white grid place-items-center text-[13px] font-bold shadow-[0_2px_8px_rgba(49,110,77,0.28)]">
              B
            </span>
            <span className="text-[15.5px] font-bold tracking-tight text-[#141c18]">
              {settings?.name || 'Bimbel Agape'}
            </span>
            <span className="hidden sm:inline-flex px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[#EAF3EE] text-[#316e4d]">
              {isOwner ? 'Pemilik' : 'Guru'}
            </span>
          </div>

          {/* Global Search Bar */}
          <div className="relative hidden lg:block flex-1 max-w-md mx-4">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#65716c]" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari siswa, jadwal, atau no. tagihan..."
              className="w-full h-9 pl-9 pr-3 rounded-xl bg-[#F8FAF9] border border-[#E3E8E5] text-[13px] text-[#141c18] placeholder:text-[#8b9690] focus:bg-white focus:border-[#316e4d]"
            />
            {q && (
              <div className="absolute left-0 right-0 top-11 bg-white border border-[#E3E8E5] rounded-xl shadow-lg overflow-hidden z-50">
                {searchResults.length === 0 ? (
                  <div className="px-4 py-3 text-xs text-[#65716c]">Tidak ada hasil untuk &ldquo;{searchQuery}&rdquo;</div>
                ) : (
                  searchResults.map((r) => (
                    <button
                      key={r.key}
                      type="button"
                      onClick={r.onPick}
                      className="w-full text-left px-4 py-2.5 hover:bg-[#F4F8F5] border-b border-[#EEF2EF] last:border-b-0 cursor-pointer"
                    >
                      <div className="text-[13px] font-semibold text-[#141c18]">{r.label}</div>
                      <div className="text-[11px] text-[#65716c]">{r.sub}</div>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>

          <div className="flex items-center gap-2">
            <span className="hidden sm:inline text-xs font-medium text-[#65716c] mr-1">{user.name}</span>
            <button
              type="button"
              onClick={() => { setModalErr(''); setPwOpen(true) }}
              aria-label="Ganti Sandi"
              title="Ganti Sandi"
              className="h-9 px-3 rounded-full border border-[#E3E8E5] bg-white inline-flex items-center gap-1.5 text-xs font-medium text-[#59665f] hover:text-[#316e4d] hover:border-[#316e4d]/40 cursor-pointer transition-colors"
            >
              <KeyRound size={14} />
              <span className="hidden md:inline">Ganti Sandi</span>
            </button>
            <button
              type="button"
              onClick={handleLogout}
              disabled={!!busy.logout}
              aria-label="Keluar"
              title="Keluar"
              className="h-9 px-3 rounded-full border border-[#E3E8E5] bg-white inline-flex items-center gap-1.5 text-xs font-medium text-[#59665f] hover:text-[#DC2626] hover:border-rose-200 cursor-pointer transition-colors"
            >
              <LogOut size={14} />
              <span className="hidden md:inline">Keluar</span>
            </button>
          </div>
        </div>
      </header>

      {/* Pencarian global versi HP */}
      <div className="lg:hidden bg-white border-b border-[#E3E8E5] px-4 py-2.5">
        <div className="relative">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#65716c]" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari siswa, jadwal, atau no. tagihan..."
            className="w-full h-9 pl-9 pr-3 rounded-xl bg-[#F8FAF9] border border-[#E3E8E5] text-[13px] text-[#141c18] placeholder:text-[#8b9690] focus:bg-white focus:border-[#316e4d]"
          />
          {q && (
            <div className="absolute left-0 right-0 top-11 bg-white border border-[#E3E8E5] rounded-xl shadow-lg overflow-hidden z-50">
              {searchResults.length === 0 ? (
                <div className="px-4 py-3 text-xs text-[#65716c]">Tidak ada hasil untuk &ldquo;{searchQuery}&rdquo;</div>
              ) : (
                searchResults.map((r) => (
                  <button
                    key={r.key}
                    type="button"
                    onClick={r.onPick}
                    className="w-full text-left px-4 py-2.5 hover:bg-[#F4F8F5] border-b border-[#EEF2EF] last:border-b-0 cursor-pointer"
                  >
                    <div className="text-[13px] font-semibold text-[#141c18]">{r.label}</div>
                    <div className="text-[11px] text-[#65716c]">{r.sub}</div>
                  </button>
                ))
              )}
            </div>
          )}
        </div>
      </div>

      {/* Shell Body: Floating Sticky Sidebar + Content */}
      <div className="max-w-[1560px] mx-auto px-4 md:px-6 py-5 pb-24 flex gap-5 items-start">
        <aside className="hidden md:flex w-[192px] shrink-0 bg-white border border-[#E3E8E5] rounded-2xl p-2 flex-col gap-1 shadow-[0_2px_12px_rgba(17,24,39,0.035)] sticky top-[82px]">
          {navItems
            .filter((n) => !n.ownerOnly || isOwner)
            .map((item) => {
              const Icon = item.icon
              const active = tab === item.id
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => switchTab(item.id)}
                  className={`w-full px-3 py-2.5 rounded-xl flex items-center gap-2.5 text-[13px] font-semibold cursor-pointer transition-all ${
                    active
                      ? 'bg-gradient-to-br from-[#316e4d] to-[#1f5137] text-white shadow-[0_4px_12px_rgba(49,110,77,0.26)]'
                      : 'text-[#4C5751] hover:bg-[#F4F8F5] hover:text-[#141c18]'
                  }`}
                >
                  <Icon size={16} className="shrink-0" />
                  <span>{item.label}</span>
                </button>
              )
            })}
        </aside>

        <main className="flex-1 min-w-0 space-y-5">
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
              summary={summary}
              lessons={lessons}
              invoices={invoices}
              reports={reports}
              students={students}
              cycles={cycles}
              auditEvents={auditEvents}
              settings={settings}
              teachers={teachers}
              classes={classes}
              fees={fees}
              examScores={examScores}
              onNavigate={navigateFromLegacy}
              onNavigateSettings={() => switchTab('settings', 'settings')}
              onOpenLesson={openLesson}
              onRegisterStudent={() => {
                setWizardDone(null)
                setWizardErr('')
                setWizardOpen(true)
              }}
            />
          )}

          {/* KEUANGAN: TAGIHAN WALI & FEE GURU */}
          {tab === 'finance' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="bg-white border border-[#E3E8E5] rounded-xl p-3">
                  <div className="text-[11px] text-[#65716c]">Tagihan Terbuka</div>
                  <div className="text-[15px] sm:text-[17px] font-bold tabular text-[#B45309] break-words">
                    {rp(invoices.filter((i) => i.status === 'UNPAID').reduce((a, b) => a + b.amount, 0))}
                  </div>
                </div>
                <div className="bg-white border border-[#E3E8E5] rounded-xl p-3">
                  <div className="text-[11px] text-[#65716c]">Tagihan Lunas</div>
                  <div className="text-[15px] sm:text-[17px] font-bold tabular text-[#316e4d] break-words">
                    {rp(invoices.filter((i) => i.status === 'PAID').reduce((a, b) => a + b.amount, 0))}
                  </div>
                </div>
                <div className="bg-white border border-[#E3E8E5] rounded-xl p-3">
                  <div className="text-[11px] text-[#65716c]">Fee Terbuka</div>
                  <div className="text-[15px] sm:text-[17px] font-bold tabular text-[#141c18] break-words">
                    {rp(fees.filter((f) => !f.payoutId).reduce((a, b) => a + b.amount, 0))}
                  </div>
                </div>
              </div>
              {isOwner && (
                <SubTabBar
                  items={[
                    { id: 'invoices', label: 'Tagihan Wali' },
                    { id: 'fees', label: 'Honor Guru' },
                  ]}
                  active={subTab}
                  onChange={(id) => {
                    setSubTab(id as SubTab)
                    setShowCreate(false)
                  }}
                />
              )}
              {isOwner && subTab === 'invoices' && (
                <div className="space-y-4">
              <PageHeader
                eyebrow="Keuangan Orang Tua"
                title="Tagihan & Pembayaran"
                subtitle="Terbitkan tagihan untuk siklus belum lunas; otomatis tampil di tautan orang tua."
                action={
                  <div className="flex flex-wrap gap-2">
                    {invoices.some((i) => i.status === 'UNPAID' && i.guardianPhone) && (
                      <Button variant="secondary" onClick={() => setBulkWaInvoicesOpen(true)}>
                        Ingatkan Semua ({fmtNum(invoices.filter((i) => i.status === 'UNPAID' && i.guardianPhone).length)})
                      </Button>
                    )}
                    <a
                      href="/api/export/invoices"
                      download
                      className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl border border-[#cbd5cf] bg-white text-xs font-semibold text-[#141c18] hover:bg-[#F4F8F5]"
                    >
                      <Download size={14} /> Ekspor CSV
                    </a>
                    <Button onClick={() => setShowCreate((v) => !v)}>
                      <Plus size={15} /> Buat Tagihan
                    </Button>
                  </div>
                }
              />

              {showCreate && (
                <Panel title="Buat Tagihan Baru">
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
                      <div className="sm:col-span-2 text-xs bg-rose-50 border border-rose-200 text-rose-700 p-2.5 rounded-lg">
                        {invoiceFormErr}
                      </div>
                    )}
                    <Select name="cycleId" label="Paket Belum Lunas *" required>
                      <option value="">Pilih siswa &amp; paket...</option>
                      {cycles
                        .filter((c) => !c.paidAt)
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
                      <span className="block text-xs font-medium text-[#59665f]">Info Transfer / Rekening</span>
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
                      <Button type="button" variant="secondary" onClick={() => setShowCreate(false)}>
                        Batal
                      </Button>
                      <Button type="submit" disabled={!!busy.createInvoice} loading={!!busy.createInvoice}>
                        {busy.createInvoice ? 'Memproses…' : 'Terbitkan Tagihan'}
                      </Button>
                    </div>
                  </form>
                </Panel>
              )}

              <Panel>
                {invoices.length === 0 ? (
                  <p className="text-[13px] text-[#65716c]">Belum ada tagihan yang diterbitkan.</p>
                ) : (
                  <>
                    <div className="hidden md:block overflow-x-auto -mx-5">
                      <table className="w-full text-[13px] text-left">
                        <thead className="bg-[#F8FAF9] border-y border-[#E3E8E5] text-[11px] uppercase tracking-wider text-[#59665f] whitespace-nowrap">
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
                          {invoices.map((inv) => (
                            <tr key={inv.id} className="hover:bg-[#F4F8F5]">
                              <td className="py-3.5 px-5 font-semibold tabular whitespace-nowrap">{inv.invoiceNo}</td>
                              <td className="py-3.5 px-4">
                                <div className="font-semibold">{inv.studentName}</div>
                                <div className="text-xs text-[#65716c]">
                                  {inv.cycleName} · Wali: {inv.guardianName}
                                </div>
                              </td>
                              <td className="py-3.5 px-4 font-bold tabular whitespace-nowrap">{rp(inv.amount)}</td>
                              <td className="py-3.5 px-4 text-[#65716c] tabular whitespace-nowrap">{fmtShortDate(inv.dueDate)}</td>
                              <td className="py-3.5 px-4 whitespace-nowrap">
                                {inv.status === 'UNPAID' && <Badge tone="warn">Belum Lunas</Badge>}
                                {inv.status === 'PAID' && <Badge tone="brand">Lunas</Badge>}
                                {inv.status === 'CANCELLED' && <Badge tone="neutral">Dibatalkan</Badge>}
                              </td>
                              <td className="py-3.5 px-5 text-right space-x-2 whitespace-nowrap">
                                {inv.status === 'UNPAID' && (
                                  <>
                                    <Button size="sm" onClick={() => { setModalErr(''); setConfirmPayInv(inv) }}>
                                      Tandai Lunas
                                    </Button>
                                    <Button
                                      size="sm"
                                      variant="danger"
                                      onClick={() => {
                                        setConfirmErr('')
                                        setConfirmAction({
                                          title: 'Batalkan Tagihan?',
                                          body: `Tagihan ${inv.invoiceNo} untuk ${inv.studentName} sebesar ${rp(inv.amount)} akan dibatalkan.`,
                                          confirmLabel: 'Ya, Batalkan',
                                          danger: true,
                                          run: async () => {
                                            await api.cancelInvoice(inv.id)
                                            notify(`Tagihan ${inv.invoiceNo} dibatalkan`)
                                            refreshSome(['invoices','summary','audit'])
                                          },
                                        })
                                      }}
                                    >
                                      Batal
                                    </Button>
                                  </>
                                )}
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  disabled={!!busy[`link-${inv.studentId}`]} loading={!!busy[`link-${inv.studentId}`]}
                                  onClick={() => requestParentLink(inv.studentId, inv.studentName || 'Siswa')}
                                >
                                  <Link2 size={13} /> Tautan Wali
                                </Button>
                                {inv.status === 'UNPAID' && (
                                  <button
                                    type="button"
                                    disabled={!!busy[`wa-${inv.id}`]}
                                                                    onClick={() => sendInvoiceWA(inv)}
                                    className="inline-flex items-center h-8 px-3 rounded-xl text-xs font-semibold bg-[#EAF3EE] text-[#316e4d] hover:bg-[#dcebe3] cursor-pointer"
                                  >
                                    Kirim Tagihan
                                  </button>
                                )}
                                {inv.status === 'UNPAID' && inv.proofUploadedAt && (
                                  <>
                                    <Badge tone="brand">Bukti Terkirim</Badge>
                                    <a
                                      href={`/api/invoices/${inv.id}/proof`}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="inline-flex items-center h-8 px-2.5 rounded-xl text-xs font-semibold border border-[#cbd5cf] bg-white text-[#141c18] hover:bg-[#F4F8F5]"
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
                                {inv.status === 'UNPAID' && inv.guardianPhone && (
                                  <button
                                    type="button"
                                    onClick={() => remindInvoiceWA(inv)}
                                    className="inline-flex items-center h-8 px-3 rounded-xl text-xs font-semibold bg-white border border-[#dce3df] text-[#316e4d] hover:bg-[#EAF3EE] cursor-pointer"
                                  >
                                    Ingatkan via WA
                                  </button>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    <div className="md:hidden space-y-3">
                      {invoices.map((inv) => (
                        <div key={inv.id} className="rounded-xl bg-[#F8FAF9] border border-[#E3E8E5] p-3.5 space-y-2.5">
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <div className="text-xs font-semibold text-[#65716c] tabular">{inv.invoiceNo}</div>
                              <div className="text-[14px] font-bold text-[#141c18]">{inv.studentName}</div>
                              <div className="text-xs text-[#65716c]">{inv.cycleName}</div>
                            </div>
                            {inv.status === 'UNPAID' && <Badge tone="warn">Belum Lunas</Badge>}
                            {inv.status === 'PAID' && <Badge tone="brand">Lunas</Badge>}
                            {inv.status === 'CANCELLED' && <Badge tone="neutral">Dibatalkan</Badge>}
                          </div>
                          <div className="flex items-center justify-between text-xs border-t border-[#E3E8E5] pt-2">
                            <span className="font-bold text-[14px] tabular">{rp(inv.amount)}</span>
                            <span className="text-[#65716c] tabular">Jatuh tempo {fmtShortDate(inv.dueDate)}</span>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            {inv.status === 'UNPAID' && inv.proofUploadedAt && (
                              <>
                                <a
                                  href={`/api/invoices/${inv.id}/proof`}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center h-8 px-2.5 rounded-xl text-xs font-semibold border border-[#cbd5cf] bg-white text-[#141c18] hover:bg-[#F4F8F5]"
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
                            {inv.status === 'UNPAID' && (
                              <>
                                <Button size="sm" onClick={() => { setModalErr(''); setConfirmPayInv(inv) }}>
                                  Tandai Lunas
                                </Button>
                                <Button
                                  size="sm"
                                  variant="danger"
                                  onClick={() => {
                                    setConfirmErr('')
                                    setConfirmAction({
                                      title: 'Batalkan Tagihan?',
                                      body: `Tagihan ${inv.invoiceNo} untuk ${inv.studentName} sebesar ${rp(inv.amount)} akan dibatalkan.`,
                                      confirmLabel: 'Ya, Batalkan',
                                      danger: true,
                                      run: async () => {
                                        await api.cancelInvoice(inv.id)
                                        notify(`Tagihan ${inv.invoiceNo} dibatalkan`)
                                        refreshSome(['invoices','summary','audit'])
                                      },
                                    })
                                  }}
                                >
                                  Batal
                                </Button>
                              </>
                            )}
                            <Button
                              size="sm"
                              variant="secondary"
                              disabled={!!busy[`link-${inv.studentId}`]} loading={!!busy[`link-${inv.studentId}`]}
                              onClick={() => requestParentLink(inv.studentId, inv.studentName || 'Siswa')}
                            >
                              <Link2 size={13} /> Tautan Wali
                            </Button>
                            {inv.status === 'UNPAID' && (
                              <button
                                type="button"
                                disabled={!!busy[`wa-${inv.id}`]}
                                                                    onClick={() => sendInvoiceWA(inv)}
                                className="inline-flex items-center h-8 px-3 rounded-xl text-xs font-semibold bg-[#EAF3EE] text-[#316e4d] hover:bg-[#dcebe3] cursor-pointer"
                              >
                                Kirim Tagihan
                              </button>
                            )}
                            {inv.status === 'UNPAID' && inv.guardianPhone && (
                              <button
                                type="button"
                                onClick={() => remindInvoiceWA(inv)}
                                className="inline-flex items-center h-8 px-3 rounded-xl text-xs font-semibold bg-white border border-[#dce3df] text-[#316e4d] hover:bg-[#EAF3EE] cursor-pointer"
                              >
                                Ingatkan via WA
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </Panel>
                </div>
              )}
              {(!isOwner || subTab === 'fees') && (
                <div className="space-y-4">
                  <PageHeader
                    eyebrow="Honor Pengajar"
                    title="Honor Guru"
                    action={
                      isOwner && (
                        <a
                          href="/api/export/fees"
                          download
                          className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl border border-[#cbd5cf] bg-white text-xs font-semibold text-[#141c18] hover:bg-[#F4F8F5]"
                        >
                          <Download size={14} /> Ekspor CSV
                        </a>
                      )
                    }
                  />
                  {isOwner && (
                    <Panel title="Catat Pembayaran Honor Guru">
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
                            refreshSome(['fees','payouts','summary','audit'])
                          } catch (ex: unknown) {
                            setErr(errMsg(ex, 'Gagal membuat pembayaran honor'))
                          }
                          })
                        }}
                        className="space-y-3"
                      >
                        <div className="grid sm:grid-cols-3 gap-3 items-end">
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
                          <Button type="submit" disabled={!!busy.payout || payoutTeacherId === '' || selectedFeeIds.length === 0}>
                            {payoutTeacherId
                              ? `Bayar ${rp(
                                  fees
                                    .filter((f) => selectedFeeIds.includes(f.id))
                                    .reduce((a, b) => a + b.amount, 0),
                                )} (${fmtNum(selectedFeeIds.length)} sesi)`
                              : 'Bayar Honor Terpilih'}
                          </Button>
                        </div>

                        {payoutTeacherId && (
                          <div className="border-t border-[#EEF2EF] pt-3 space-y-1.5">
                            <div className="flex items-center justify-between">
                              <p className="text-xs font-semibold text-[#59665f]">Pilih Fee yang Dibayarkan:</p>
                              <span className="flex gap-2 text-xs font-semibold text-[#316e4d]">
                                <button type="button" className="cursor-pointer" onClick={() => setSelectedFeeIds(fees.filter((f) => f.teacherId === payoutTeacherId && !f.payoutId).map((f) => f.id))}>Pilih Semua</button>
                                <button type="button" className="cursor-pointer" onClick={() => setSelectedFeeIds([])}>Kosongkan</button>
                              </span>
                            </div>
                            {fees.filter((f) => f.teacherId === payoutTeacherId && !f.payoutId).length === 0 ? (
                              <p className="text-xs text-[#65716c]">Tidak ada fee terbuka untuk guru ini.</p>
                            ) : (
                              fees
                                .filter((f) => f.teacherId === payoutTeacherId && !f.payoutId)
                                .map((f) => (
                                  <label key={f.id} className="flex items-center justify-between text-xs py-1 cursor-pointer">
                                    <span className="flex items-center gap-2">
                                      <input
                                        type="checkbox"
                                        checked={selectedFeeIds.includes(f.id)}
                                        onChange={(e) =>
                                          setSelectedFeeIds((prev) =>
                                            e.target.checked ? [...prev, f.id] : prev.filter((id) => id !== f.id),
                                          )
                                        }
                                        className="accent-[#316e4d]"
                                      />
                                      <span>
                                        {f.studentName} · {f.lessonTitle} · {fmtDate(f.earnedAt)}
                                      </span>
                                    </span>
                                    <span className="font-semibold tabular">{rp(f.amount)}</span>
                                  </label>
                                ))
                            )}
                          </div>
                        )}
                      </form>
                    </Panel>
                  )}
                  {isOwner && (() => {
                    const unpaidByCycle = new Map<string, { cycleId: string; cycleName: string; studentName: string; teacherId: string; teacherName: string; completed: boolean; total: number; feeIds: string[] }>()
                    for (const f of fees) {
                      if (f.payoutId || !f.cycleId) continue
                      const k = `${f.cycleId}::${f.teacherId}`
                      const cur = unpaidByCycle.get(k) || {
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
                      unpaidByCycle.set(k, cur)
                    }
                    const groups = Array.from(unpaidByCycle.values())
                    if (groups.length === 0) return null
                    return (
                      <Panel
                        title="Rekap Honor per Siklus"
                        subtitle="Honor terbentuk setelah mengajar dan siap ditransfer per selesai 1 siklus."
                      >
                        <div className="divide-y divide-[#EEF2EF]">
                          {groups.map((g) => (
                            <div key={`${g.cycleId}-${g.teacherId}`} className="py-2.5 first:pt-0 last:pb-0 flex flex-wrap items-center justify-between gap-2 text-xs">
                              <div>
                                <p className="font-semibold text-[13px] text-[#141c18] flex items-center gap-2">
                                  <span>{g.teacherName} · {g.studentName}</span>
                                  <Badge tone={g.completed ? 'brand' : 'warn'}>
                                    {g.completed ? 'Siklus Selesai' : 'Berjalan'}
                                  </Badge>
                                </p>
                                <p className="text-[#65716c] tabular">
                                  {g.cycleName} · {fmtNum(g.feeIds.length)} sesi · Total {rp(g.total)}
                                </p>
                              </div>
                              <Button
                                size="sm"
                                variant={g.completed ? 'primary' : 'secondary'}
                                onClick={async () => {
                                  try {
                                    const po = await api.createPayout(g.teacherId, `Siklus ${g.cycleName}`, g.feeIds)
                                    notify(`Honor 1 siklus dibayar: ${rp(po.amount)}`)
                                    refreshSome(['fees', 'payouts', 'summary', 'audit'])
                                  } catch (ex: unknown) {
                                    setErr(errMsg(ex, 'Gagal membayar honor siklus'))
                                  }
                                }}
                              >
                                Bayar 1 Siklus
                              </Button>
                            </div>
                          ))}
                        </div>
                      </Panel>
                    )
                  })()}
                  <div className="grid md:grid-cols-2 gap-4">
                    <Panel title="Riwayat Honor">
                      <div className="divide-y divide-[#EEF2EF]">
                        {fees.map((f) => (
                          <div key={f.id} className="py-3 first:pt-0 last:pb-0 flex justify-between items-center text-[13px]">
                            <div>
                              <p className="font-semibold">
                                {f.teacherName} · {f.studentName}
                              </p>
                              <p className="text-xs text-[#65716c]">
                                {f.lessonTitle} · {fmtDate(f.earnedAt)}
                              </p>
                            </div>
                            <div className="text-right">
                              <p className="font-bold tabular">{rp(f.amount)}</p>
                              <Badge tone={f.payoutId ? 'brand' : 'warn'}>{f.payoutId ? 'Dibayar' : 'Terbuka'}</Badge>
                            </div>
                          </div>
                        ))}
                      </div>
                    </Panel>
                    <Panel title="Riwayat Pembayaran Honor">
                      <div className="divide-y divide-[#EEF2EF]">
                        {payouts.map((p) => (
                          <div key={p.id} className="py-3 first:pt-0 last:pb-0 flex justify-between items-center text-[13px]">
                            <div>
                              <p className="font-semibold">{p.teacherName}</p>
                              <p className="text-xs text-[#65716c] tabular">
                                {fmtDate(p.paidAt)} · {p.reference}
                              </p>
                            </div>
                            <p className="font-bold text-[#316e4d] tabular">{rp(p.amount)}</p>
                          </div>
                        ))}
                      </div>
                    </Panel>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* SISWA, KELAS & PAKET, TAUTAN WALI */}
          {tab === 'students' && (
            <div className="space-y-4">
              <SubTabBar
                items={[
                  { id: 'students', label: 'Daftar Siswa' },
                  ...(isOwner ? [{ id: 'links', label: 'Tautan & Pengumuman Wali' }] : []),
                ]}
                active={subTab}
                onChange={(id) => {
                  setSubTab(id as SubTab)
                  setShowCreate(false)
                }}
              />
              {subTab === 'students' && (
                <div className="space-y-4">
              <PageHeader
                eyebrow="Peserta Didik"
                title="Siswa & Paket Belajar"
                subtitle="Kelola profil siswa, progres pertemuan, pelunasan, dan tautan portal wali."
                action={
                  isOwner && (
                    <div className="flex flex-wrap gap-2">
                      <a
                        href="/api/export/students"
                        download
                        className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl border border-[#cbd5cf] bg-white text-xs font-semibold text-[#141c18] hover:bg-[#F4F8F5]"
                      >
                        <Download size={14} /> Ekspor CSV
                      </a>
                      <Button
                        variant="secondary"
                        onClick={() => {
                          setShowCreate(false)
                          setEditingStudent(null)
                          setTrialOpen((v) => !v)
                        }}
                      >
                        + Siswa Trial
                      </Button>
                      <Button
                        onClick={() => {
                          setTrialOpen(false)
                          setEditingStudent(null)
                          setShowCreate((v) => !v)
                        }}
                      >
                        <Plus size={15} /> Tambah Siswa
                      </Button>
                    </div>
                  )
                }
              />

              {isOwner && trialOpen && (
                <Panel title="Daftar Siswa Trial (1x Coba)">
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
                      {['SD 1', 'SD 2', 'SD 3', 'SD 4', 'SD 5', 'SD 6', 'SMP 7', 'SMP 8', 'SMP 9', 'SMA 10', 'SMA 11', 'SMA 12', 'Umum'].map((lv) => (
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
                    <Input name="startsAt" label="Waktu Sesi Coba (WIB, opsional)" type="datetime-local" />
                    <div className="sm:col-span-2 flex justify-end gap-2">
                      <Button type="button" variant="secondary" onClick={() => setTrialOpen(false)}>
                        Batal
                      </Button>
                      <Button type="submit" disabled={!!busy.createTrial} loading={!!busy.createTrial}>
                        Simpan Siswa Trial
                      </Button>
                    </div>
                  </form>
                </Panel>
              )}

              {isOwner && showCreate && (
                <Panel title="Tambah Siswa Baru">
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault()
                        const form = e.currentTarget
                        const fd = new FormData(form)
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
                          form.reset()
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
                          {['SD 1', 'SD 2', 'SD 3', 'SD 4', 'SD 5', 'SD 6', 'SMP 7', 'SMP 8', 'SMP 9', 'SMA 10', 'SMA 11', 'SMA 12', 'Umum'].map((lv) => (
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
                      <Button type="submit" disabled={!!busy.createStudent} loading={!!busy.createStudent}>{busy.createStudent ? 'Menyimpan…' : 'Simpan Siswa'}</Button>
                    </form>
                  </Panel>

              )}

              {isOwner && editingStudent && (
                <Panel title={`Edit Siswa — ${editingStudent.name}`}>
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
                    className="grid sm:grid-cols-2 gap-3"
                  >
                    <Input name="name" label="Nama Siswa *" required defaultValue={editingStudent.name} />
                    <Select name="level" label="Jenjang *" required defaultValue={editingStudent.level}>
                      {['SD 1', 'SD 2', 'SD 3', 'SD 4', 'SD 5', 'SD 6', 'SMP 7', 'SMP 8', 'SMP 9', 'SMA 10', 'SMA 11', 'SMA 12', 'Umum'].map((lv) => (
                        <option key={lv} value={lv}>{lv}</option>
                      ))}
                    </Select>
                    <Input name="school" label="Sekolah (opsional)" defaultValue={editingStudent.school} />
                    <Select name="curriculum" label="Kurikulum Sekolah" defaultValue={editingStudent.curriculum || 'NASIONAL'}>
                      <option value="NASIONAL">Nasional</option>
                      <option value="INTERNASIONAL">Internasional</option>
                    </Select>
                    <Input name="guardianName" label="Nama Wali *" required defaultValue={editingStudent.guardianName} />
                    <Input name="guardianPhone" label="No. HP Wali *" type="tel" inputMode="tel" required defaultValue={editingStudent.guardianPhone} />
                    <Input name="address" label="Alamat (opsional)" defaultValue={editingStudent.address} />
                    <Input name="notes" label="Catatan (opsional)" defaultValue={editingStudent.notes} />
                    <label className="flex items-center gap-2 text-xs text-[#2f3b35] sm:col-span-2 pt-1">
                      <input type="checkbox" name="active" defaultChecked={editingStudent.active} className="accent-[#316e4d]" />
                      Siswa aktif
                    </label>
                    <div className="sm:col-span-2 flex justify-end gap-2">
                      <Button type="button" variant="secondary" onClick={() => guardLeave(() => setEditingStudent(null))}>
                        Batal
                      </Button>
                      <Button type="submit" disabled={!!busy.editStudent || !!busy.editTeacher}>Simpan Perubahan</Button>
                    </div>
                  </form>
                </Panel>
              )}

              <Panel
                title="Daftar Siswa"
                action={
                  <input
                    type="search"
                    value={studentQuery}
                    onChange={(e) => setStudentQuery(e.target.value)}
                    placeholder="Cari nama siswa / wali..."
                    className="h-9 px-3 bg-[#F8FAF9] border border-[#E3E8E5] rounded-xl text-xs w-48 sm:w-60"
                  />
                }
              >
                <div className="hidden md:block overflow-x-auto -mx-5">
                  <table className="w-full text-[13px] text-left">
                    <thead className="bg-[#F8FAF9] border-y border-[#E3E8E5] text-[11px] uppercase tracking-wider text-[#59665f]">
                      <tr>
                        <th className="py-3 px-5">Siswa</th>
                        <th className="py-3 px-4">Wali</th>
                        <th className="py-3 px-4">Progres Siklus</th>
                        {isOwner && <th className="py-3 px-5 text-right">Portal Wali</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EEF2EF]">
                      {students
                        .filter((s) => {
                          const sq = studentQuery.trim().toLowerCase()
                          return !sq || s.name.toLowerCase().includes(sq) || s.guardianName.toLowerCase().includes(sq)
                        })
                        .map((s) => (
                        <tr key={s.id} className="hover:bg-[#F4F8F5]">
                          <td className="py-3.5 px-5">
                            <div className="flex items-center gap-2 font-semibold">
                              <span>{s.name}</span>
                              {s.isTrial && <Badge tone="warn">Trial</Badge>}
                              {!s.active && <Badge tone="neutral">Nonaktif</Badge>}
                            </div>
                            <div className="text-xs text-[#65716c]">
                              {s.level}
                              {s.school ? ` · ${s.school}` : ''}
                            </div>
                          </td>
                          <td className="py-3.5 px-4 text-[#4c5751]">
                            <div>{s.guardianName}</div>
                            <div className="text-xs text-[#65716c] tabular">{s.guardianPhone}</div>
                          </td>
                          <td className="py-3.5 px-4 space-y-2 min-w-[230px]">
                            {cycles.filter((c) => c.studentId === s.id).length === 0 ? (
                              <span className="text-xs text-[#65716c]">Belum ada paket</span>
                            ) : (
                              cycles
                                .filter((c) => c.studentId === s.id)
                                .map((c) => {
                                  const pct = c.total > 0 ? Math.min(100, Math.round((c.usedSlots / c.total) * 100)) : 0
                                  return (
                                    <div key={c.id} className="space-y-1">
                                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                        <span className="font-semibold">
                                          {c.name}
                                          {c.service === 'PRIVATE' && c.teacherName ? (
                                            <span className="font-normal text-[#65716c]">
                                              {' '}— {c.teacherName}
                                              {c.daysOfWeek && c.daysOfWeek.length > 0
                                                ? `, ${DAY_CHIPS.filter((d) => c.daysOfWeek?.includes(d.value)).map((d) => d.short).join('+')} ${c.startTime || ''}`
                                                : ''}
                                            </span>
                                          ) : null}
                                        </span>
                                        <div className="flex items-center gap-1.5">
                                          <span className="text-[#65716c] tabular">
                                            {fmtNum(c.usedSlots)}/{fmtNum(c.total)}
                                          </span>
                                          {c.status === 'PAUSED' && <Badge tone="warn">Cuti</Badge>}
                                          {c.status === 'STOPPED' && <Badge tone="neutral">Berhenti</Badge>}
                                          <Badge tone={c.paidAt ? 'brand' : 'warn'}>{cycleStateLabel(c.state)}</Badge>
                                          {isOwner && !c.paidAt && c.status !== 'STOPPED' && (
                                            <button
                                              type="button"
                                              onClick={() => {
                                                setModalErr('')
                                                setConfirmPayCycle(c)
                                              }}
                                              className="text-[#316e4d] font-semibold hover:underline cursor-pointer"
                                            >
                                              Lunas
                                            </button>
                                          )}
                                          {isStaff && c.status !== 'STOPPED' && c.service === 'GROUP' && c.total - c.usedSlots > 0 && (
                                            <button
                                              type="button"
                                              onClick={() => {
                                                const alt = classes.find((x) => x.active && !x.archived && x.id !== c.classId)
                                                setTransferToClassId(alt?.id || '')
                                                setTransferCycleModal({ cycle: c, studentName: s.name })
                                              }}
                                              className="text-[#316e4d] font-semibold hover:underline cursor-pointer"
                                            >
                                              Pindah Kelas
                                            </button>
                                          )}
                                          {isOwner && c.status !== 'STOPPED' && (
                                            <button
                                              type="button"
                                              title={
                                                c.total - c.usedSlots <= 0
                                                  ? 'Paket habis — perpanjang dengan harga & pertemuan yang sama'
                                                  : c.total - c.usedSlots <= 2
                                                    ? 'Paket mendekati habis — perpanjang sekarang'
                                                    : 'Perpanjang paket dengan harga & pertemuan yang sama'
                                              }
                                              onClick={() => {
                                                setModalErr('')
                                                setRenewTarget({ cycle: c, studentName: s.name })
                                              }}
                                              className={`hover:underline cursor-pointer ${
                                                c.total - c.usedSlots <= 2
                                                  ? 'text-[#316e4d] font-bold'
                                                  : 'text-[#65716c] font-semibold'
                                              }`}
                                            >
                                              Perpanjang
                                            </button>
                                          )}
                                          {isOwner && c.status === 'PAUSED' && (
                                            <button
                                              type="button"
                                              onClick={async () => {
                                                try {
                                                  await api.updateCycleStatus(c.id, { status: 'ACTIVE' })
                                                  notify(`Keikutsertaan ${s.name} diaktifkan kembali`)
                                                  refreshAll()
                                                } catch (ex: unknown) {
                                                  setErr(errMsg(ex, 'Gagal mengaktifkan kembali'))
                                                }
                                              }}
                                              className="text-[#316e4d] font-semibold hover:underline cursor-pointer"
                                            >
                                              Aktifkan
                                            </button>
                                          )}
                                          {isOwner && c.status !== 'PAUSED' && c.status !== 'STOPPED' && (
                                            <button
                                              type="button"
                                              onClick={async () => {
                                                try {
                                                  await api.updateCycleStatus(c.id, { status: 'PAUSED' })
                                                  notify(`${s.name} ditandai Cuti (kuota tidak berkurang)`)
                                                  refreshAll()
                                                } catch (ex: unknown) {
                                                  setErr(errMsg(ex, 'Gagal mengubah status cuti'))
                                                }
                                              }}
                                              className="text-[#B45309] font-semibold hover:underline cursor-pointer"
                                            >
                                              Cuti
                                            </button>
                                          )}
                                          {isStaff && c.status !== 'STOPPED' && c.service === 'GROUP' && c.total - c.usedSlots > 0 && (
                                            <button
                                              type="button"
                                              onClick={() => {
                                                const alt = classes.find((x) => x.active && !x.archived && x.id !== c.classId)
                                                setTransferToClassId(alt?.id || '')
                                                setTransferCycleModal({ cycle: c, studentName: s.name })
                                              }}
                                              className="text-[#316e4d] font-semibold hover:underline cursor-pointer"
                                            >
                                              Pindah Kelas
                                            </button>
                                          )}
                                          {isOwner && c.status !== 'STOPPED' && (
                                            <button
                                              type="button"
                                              onClick={() => setStopModal({ cycle: c, studentName: s.name })}
                                              className="text-[#B91C1C] font-semibold hover:underline cursor-pointer"
                                            >
                                              Berhenti
                                            </button>
                                          )}
                                        </div>
                                      </div>
                                      <div className="h-1.5 w-full bg-[#E8ECEA] rounded-full overflow-hidden">
                                        <div
                                          className="h-full bg-gradient-to-r from-[#316e4d] to-[#439267] rounded-full transition-all"
                                          style={{ width: `${pct}%` }}
                                        />
                                      </div>
                                      {isOwner && (
                                        <p className="text-[11px] text-[#65716c] tabular">
                                          {c.feePerSession > 0
                                            ? `Honor guru ${rp(c.feePerSession)}/siswa/sesi`
                                            : 'Honor guru: skema lama / belum diatur'}
                                        </p>
                                      )}
                                    </div>
                                  )
                                })
                            )}
                          </td>
                          {isOwner && (
                            <td className="py-3.5 px-5 text-right">
                              <div className="inline-flex flex-wrap justify-end items-center gap-1.5">
                                <Button
                                  size="sm"
                                  onClick={() => {
                                    const firstCls = classes.find((c) => c.active && !c.archived)
                                    setEnrollClassId(firstCls?.id || '')
                                    setEnrollDays([1, 4])
                                    setEnrollModal({ student: s, mode: 'GROUP' })
                                  }}
                                >
                                  {s.isTrial ? 'Jadi Siswa' : '+ Kelas/Privat'}
                                </Button>
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  onClick={() => setEditingStudent(s)}
                                >
                                  Edit
                                </Button>
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  disabled={!!busy[`link-${s.id}`]} loading={!!busy[`link-${s.id}`]}
                                  onClick={() => requestParentLink(s.id, s.name)}
                                >
                                  <Link2 size={13} /> Buat Tautan
                                </Button>
                              </div>
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="md:hidden space-y-3">
                  {students
                    .filter((s) => {
                      const sq = studentQuery.trim().toLowerCase()
                      return !sq || s.name.toLowerCase().includes(sq) || s.guardianName.toLowerCase().includes(sq)
                    })
                    .map((s) => (
                    <div key={s.id} className="rounded-xl bg-[#F8FAF9] border border-[#E3E8E5] p-3.5 space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2 text-[14px] font-bold text-[#141c18]">
                            <span>{s.name}</span>
                            {!s.active && <Badge tone="neutral">Nonaktif</Badge>}
                          </div>
                          <div className="text-xs text-[#65716c]">
                            {s.level}
                            {s.school ? ` · ${s.school}` : ''} · Wali: {s.guardianName}
                          </div>
                        </div>
                        {isOwner && (
                          <div className="flex items-center gap-1.5">
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => setEditingStudent(s)}
                            >
                              Edit
                            </Button>
                            <Button
                              size="sm"
                              variant="secondary"
                              disabled={!!busy[`link-${s.id}`]} loading={!!busy[`link-${s.id}`]}
                              onClick={() => requestParentLink(s.id, s.name)}
                            >
                              <Link2 size={13} /> Tautan
                            </Button>
                          </div>
                        )}
                      </div>
                      {cycles.filter((c) => c.studentId === s.id).map((c) => {
                        const pct = c.total > 0 ? Math.min(100, Math.round((c.usedSlots / c.total) * 100)) : 0
                        return (
                          <div key={c.id} className="space-y-1 border-t border-[#E3E8E5] pt-2">
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className="font-semibold">{c.name}</span>
                              <div className="flex items-center gap-1.5">
                                <span className="text-[#65716c] tabular">
                                  {fmtNum(c.usedSlots)}/{fmtNum(c.total)}
                                </span>
                                <Badge tone={c.paidAt ? 'brand' : 'warn'}>{cycleStateLabel(c.state)}</Badge>
                                {isOwner && !c.paidAt && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setModalErr('')
                                      setConfirmPayCycle(c)
                                    }}
                                    className="text-[#316e4d] font-semibold hover:underline cursor-pointer"
                                  >
                                    Lunas
                                  </button>
                                )}
                                {isOwner && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setModalErr('')
                                      setRenewTarget({ cycle: c, studentName: s.name })
                                    }}
                                    className={`hover:underline cursor-pointer ${
                                      c.total - c.usedSlots <= 2
                                        ? 'text-[#316e4d] font-bold'
                                        : 'text-[#65716c] font-semibold'
                                    }`}
                                  >
                                    Perpanjang
                                  </button>
                                )}
                              </div>
                            </div>
                            <div className="h-1.5 w-full bg-[#E8ECEA] rounded-full overflow-hidden">
                              <div
                                className="h-full bg-gradient-to-r from-[#316e4d] to-[#439267] rounded-full"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                            {isOwner && (
                              <p className="text-[11px] text-[#65716c] tabular">
                                {c.feePerSession > 0
                                  ? `Honor guru ${rp(c.feePerSession)}/siswa/sesi`
                                  : 'Honor guru: skema lama / belum diatur'}
                              </p>
                            )}
                          </div>
                        )
                      })}
                    </div>
                  ))}
                </div>
              </Panel>
                </div>
              )}

              {isOwner && subTab === 'links' && (
                <div className="space-y-4">
                <Panel
                  title="Tautan Portal Orang Tua"
                  subtitle="Satu tautan permanen per siswa; tampilkan/salin kapan saja, ganti tautan bila bocor, cabut akses bila tidak diperlukan"
                >
                  {parentLinks.length === 0 ? (
                    <p className="text-[13px] text-[#65716c]">Belum ada tautan wali yang dibuat.</p>
                  ) : (
                    <div className="divide-y divide-[#EEF2EF]">
                      {parentLinks.map((pl) => {
                        const expired = new Date(pl.expiresAt).getTime() < Date.now()
                        const active = !pl.revokedAt && !expired
                        return (
                          <div
                            key={pl.id}
                            className="py-3 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[13px]"
                          >
                            <div>
                              <div className="font-semibold text-[#141c18]">
                                {pl.studentName} <span className="text-xs font-normal text-[#65716c]">· Wali: {pl.guardianName}</span>
                              </div>
                              <div className="text-xs text-[#65716c] tabular">
                                Dibuat: {fmtDate(pl.createdAt)} · Kedaluwarsa: {fmtDate(pl.expiresAt)}
                              </div>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              {active ? (
                                <>
                                  <Badge tone="brand">Aktif</Badge>
                                  <span className="text-[11px] text-[#65716c]">Tautan permanen v{pl.version}</span>
                                  <Button
                                    size="sm"
                                    variant="secondary"
                                    disabled={!!busy[`link-${pl.studentId}`]} loading={!!busy[`link-${pl.studentId}`]}
                                    onClick={() => requestParentLink(pl.studentId, pl.studentName || 'Siswa')}
                                  >
                                    Tampilkan Tautan
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="secondary"
                                    onClick={() => requestRotateParentLink(pl.studentId, pl.studentName || 'Siswa')}
                                  >
                                    Ganti Tautan
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="danger"
                                    onClick={() => {
                                      setConfirmErr('')
                                      setConfirmAction({
                                        title: 'Cabut Tautan Wali?',
                                        body: `Tautan portal untuk ${pl.studentName} akan dicabut dan wali tidak bisa membukanya lagi.`,
                                        confirmLabel: 'Ya, Cabut',
                                        danger: true,
                                        run: async () => {
                                          await api.revokeParentLink(pl.id)
                                          notify(`Tautan wali ${pl.studentName} dicabut`)
                                          refreshSome(['parentLinks','audit'])
                                        },
                                      })
                                    }}
                                  >
                                    Cabut Akses
                                  </Button>
                                </>
                              ) : (
                                <Badge tone="neutral">{pl.revokedAt ? 'Dicabut' : 'Kedaluwarsa'}</Badge>
                              )}
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  )}
                </Panel>

                <Panel
                  title="Pengumuman ke Wali"
                  subtitle="Pengumuman aktif langsung tampil di Portal Wali; dapat juga dikirim langsung ke WhatsApp wali."
                >
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault()
                      const form = e.currentTarget
                      const fd = new FormData(form)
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
                          form.reset()
                          refreshSome(['announcements', 'audit'])
                        } catch (ex: unknown) {
                          setErr(errMsg(ex, 'Gagal menerbitkan pengumuman'))
                        }
                      })
                    }}
                    className="space-y-3 mb-5 pb-5 border-b border-[#EEF2EF]"
                  >
                    <Input name="title" label="Judul Pengumuman *" required placeholder="Mis. Libur Akhir Tahun" />
                    <label className="block space-y-1 text-xs">
                      <span className="font-semibold text-[#2f3b35]">Isi Pengumuman *</span>
                      <textarea
                        name="body"
                        rows={2}
                        required
                        placeholder="Bimbel libur mulai tanggal..."
                        className="w-full p-2.5 bg-white border border-[#cbd5cf] rounded-xl text-[13px] text-[#141c18]"
                      />
                    </label>
                    <div className="flex justify-end">
                      <Button type="submit" disabled={!!busy.createAnnouncement} loading={!!busy.createAnnouncement}>
                        Terbitkan Pengumuman
                      </Button>
                    </div>
                  </form>

                  {announcements.length === 0 ? (
                    <p className="text-[13px] text-[#65716c]">Belum ada pengumuman yang diterbitkan.</p>
                  ) : (
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-semibold text-[#2f3b35]">Target kirim WA:</span>
                        <select
                          value={announceWaStudentId}
                          onChange={(e) => setAnnounceWaStudentId(e.target.value)}
                          className="h-8 px-2.5 bg-[#F8FAF9] border border-[#E3E8E5] rounded-lg text-xs"
                        >
                          <option value="">Pilih siswa/wali...</option>
                          {students
                            .filter((s) => s.active && s.guardianPhone)
                            .map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.name} — {s.guardianName} ({s.guardianPhone})
                              </option>
                            ))}
                        </select>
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
                                <p className="text-[13.5px] font-semibold">{ann.title}</p>
                                <p className="text-xs text-[#4c5751] whitespace-pre-line">{ann.body}</p>
                                <p className="text-[11px] text-[#65716c] tabular">{fmtDate(ann.createdAt)}</p>
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                {waHref && (
                                  <a
                                    href={waHref}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-[#316e4d]/40 text-[#316e4d] text-xs font-semibold hover:bg-[#eaf3ee]"
                                  >
                                    Kirim WA
                                  </a>
                                )}
                                <Button
                                  size="sm"
                                  variant="danger"
                                  onClick={async () => {
                                    try {
                                      await api.deleteAnnouncement(ann.id)
                                      notify('Pengumuman dihapus')
                                      refreshSome(['announcements', 'audit'])
                                    } catch (ex: unknown) {
                                      setErr(errMsg(ex, 'Gagal menghapus pengumuman'))
                                    }
                                  }}
                                >
                                  Hapus
                                </Button>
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
          {tab === 'classes' && (
            <div className="space-y-4">
              <PageHeader
                eyebrow="Kelompok Belajar"
                title="Kelas Kelompok"
                subtitle="Satu kelas menyimpan paket, kurikulum, dan pilihan jam (Pagi/Siang/Sore). Jadwal & tagihan terbentuk otomatis saat siswa masuk."
                action={
                  <div className="flex flex-wrap items-center gap-2">
                    <SubTabBar
                      items={[
                        { id: 'ACTIVE', label: 'Aktif' },
                        { id: 'ARCHIVED', label: 'Arsip' },
                      ]}
                      active={classTabFilter}
                      onChange={(id) => setClassTabFilter(id as typeof classTabFilter)}
                    />
                    {isOwner && (
                      <Button onClick={() => setShowCreate((v) => !v)}>
                        <Plus size={15} /> Tambah Kelas
                      </Button>
                    )}
                  </div>
                }
              />

              {isOwner && showCreate && (
                <Panel title="Tambah Kelas & Pilihan Jam Pertama">
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault()
                      const form = e.currentTarget
                      const fd = new FormData(form)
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
                          form.reset()
                          setShowCreate(false)
                          refreshSome(['classes', 'audit'])
                        } catch (ex: unknown) {
                          setErr(errMsg(ex, 'Gagal menambah kelas'))
                        }
                      })
                    }}
                    className="grid sm:grid-cols-3 gap-3"
                  >
                    <Input name="name" label="Nama Kelas *" required placeholder="Mis. English Grade 5" />
                    <Input name="subject" label="Mata Pelajaran *" required placeholder="Mis. Bahasa Inggris" />
                    <Select name="curriculum" label="Kurikulum *" defaultValue="NASIONAL">
                      <option value="NASIONAL">Nasional</option>
                      <option value="INTERNASIONAL">Internasional</option>
                    </Select>
                    <Input name="location" label="Lokasi / Ruang *" required defaultValue="Bimbel Agape" />
                    <NumberInput name="price" label="Harga Paket (Rp) *" placeholder="600.000" required />
                    <NumberInput name="totalSessions" label="Jumlah Pertemuan *" defaultValue={4} required />
                    <NumberInput
                      name="feePerSession"
                      label="Honor Guru / Siswa / Sesi (Rp)"
                      defaultValue={defaultFee(settings, 'GROUP')}
                    />
                    <Input name="schLabel" label="Label Pilihan Jam Pertama *" defaultValue="Sore" required />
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
                    <Input name="startTime" label="Jam Mulai *" type="time" defaultValue="15:00" required />
                    <NumberInput name="durationMinutes" label="Durasi (Menit)" defaultValue={settings?.durationMinutes ?? 60} />
                    <NumberInput name="capacity" label="Kapasitas Siswa" defaultValue={10} />
                    <label className="sm:col-span-3 flex items-center gap-2 text-xs text-[#2f3b35] pt-1">
                      <input type="checkbox" name="isIntensive" className="accent-[#316e4d]" />
                      Kelas intensif sementara (otomatis terarsip saat semua kuota pertemuan habis)
                    </label>
                    <div className="sm:col-span-3 space-y-1.5">
                      <span className="block text-xs font-medium text-[#59665f]">Hari Rutin *</span>
                      <div className="flex flex-wrap gap-1.5">
                        {DAY_CHIPS.map((d) => {
                          const active = newClassDays.includes(d.value)
                          return (
                            <button
                              key={d.value}
                              type="button"
                              onClick={() =>
                                setNewClassDays((prev) =>
                                  prev.includes(d.value) ? prev.filter((x) => x !== d.value) : [...prev, d.value],
                                )
                              }
                              className={`h-8 px-2.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                                active
                                  ? 'bg-[#316e4d] text-white border-[#316e4d]'
                                  : 'bg-white border-[#cbd5cf] text-[#4C5751]'
                              }`}
                            >
                              {d.label}
                            </button>
                          )
                        })}
                      </div>
                    </div>
                    <div className="sm:col-span-3 flex justify-end gap-2">
                      <Button type="button" variant="secondary" onClick={() => setShowCreate(false)}>
                        Batal
                      </Button>
                      <Button type="submit" disabled={!!busy.createClass} loading={!!busy.createClass}>
                        Simpan Kelas
                      </Button>
                    </div>
                  </form>
                </Panel>
              )}

              <div className="grid lg:grid-cols-12 gap-4 items-start">
                <Panel
                  className={selectedClass ? 'lg:col-span-6' : 'lg:col-span-12'}
                  title={classTabFilter === 'ARCHIVED' ? 'Kelas Terarsip' : 'Daftar Kelas Kelompok'}
                >
                  {classes.filter((c) => (classTabFilter === 'ARCHIVED' ? c.archived : !c.archived)).length === 0 ? (
                    <p className="text-[13px] text-[#65716c]">
                      {classTabFilter === 'ARCHIVED' ? 'Belum ada kelas terarsip.' : 'Belum ada kelas kelompok.'}
                    </p>
                  ) : (
                    <div className="divide-y divide-[#EEF2EF]">
                      {classes
                        .filter((c) => (classTabFilter === 'ARCHIVED' ? c.archived : !c.archived))
                        .map((c) => (
                          <div key={c.id} className="py-3 first:pt-0 last:pb-0 flex justify-between items-center gap-3">
                            <div>
                              <p className="text-[13.5px] font-semibold flex flex-wrap items-center gap-2">
                                <span>{c.name}</span>
                                {c.isIntensive && <Badge tone="brand">Intensif</Badge>}
                                <Badge tone={c.curriculum === 'INTERNASIONAL' ? 'warn' : 'neutral'}>
                                  {c.curriculum === 'INTERNASIONAL' ? 'Internasional' : 'Nasional'}
                                </Badge>
                              </p>
                              <p className="text-xs text-[#65716c] tabular">
                                {c.subject} · {rp(c.price)} ({fmtNum(c.totalSessions)}x) · Honor {rp(c.feePerSession)} · {(c.schedules || []).length} jam · {fmtNum(c.memberCount)} siswa
                              </p>
                            </div>
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => {
                                setAddScheduleOpen(false)
                                openClassMembers(c)
                              }}
                            >
                              Detail
                            </Button>
                          </div>
                        ))}
                    </div>
                  )}
                </Panel>

                {selectedClass && (
                  <Panel
                    className="lg:col-span-6"
                    title={selectedClass.cls.name}
                    subtitle={`${selectedClass.cls.subject} · ${rp(selectedClass.cls.price)} (${fmtNum(selectedClass.cls.totalSessions)}x)`}
                    action={
                      <div className="flex flex-wrap gap-1.5">
                        {isOwner && (
                          <>
                            <Button
                              size="sm"
                              onClick={() => {
                                setEnrollClassId(selectedClass.cls.id)
                                setEnrollModal({ classGroup: selectedClass.cls, mode: 'GROUP' })
                              }}
                            >
                              + Masukkan Siswa
                            </Button>
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => {
                                setConfirmErr('')
                                setConfirmAction({
                                  title: 'Perpanjang Semua Anggota?',
                                  body: `Semua anggota aktif di kelas "${selectedClass.cls.name}" akan dibuatkan siklus baru, tagihan, dan jadwal otomatis.`,
                                  confirmLabel: 'Ya, Perpanjang Semua',
                                  run: async () => {
                                    const res = await api.renewClassCycles(selectedClass.cls.id)
                                    notify(`${fmtNum(res.renewed)} anggota kelas diperpanjang`)
                                    refreshAll()
                                  },
                                })
                              }}
                            >
                              Perpanjang Semua
                            </Button>
                          </>
                        )}
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            setSelectedClass(null)
                            setAddScheduleOpen(false)
                          }}
                        >
                          Tutup
                        </Button>
                      </div>
                    }
                  >
                    <div className="space-y-4">
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <p className="text-xs font-bold uppercase tracking-wider text-[#59665f]">Pilihan Jam</p>
                          {isOwner && (
                            <Button size="sm" variant="secondary" onClick={() => setAddScheduleOpen((v) => !v)}>
                              + Tambah Jam
                            </Button>
                          )}
                        </div>

                        {isOwner && addScheduleOpen && (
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
                            className="p-3 rounded-xl bg-[#F8FAF9] border border-[#E3E8E5] grid sm:grid-cols-2 gap-2.5"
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
                            <Input name="startTime" label="Jam Mulai *" type="time" defaultValue="16:00" required />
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
                                    className={`h-7 px-2 rounded-lg text-xs font-semibold border cursor-pointer ${
                                      active ? 'bg-[#316e4d] text-white border-[#316e4d]' : 'bg-white border-[#cbd5cf] text-[#4C5751]'
                                    }`}
                                  >
                                    {d.short}
                                  </button>
                                )
                              })}
                            </div>
                            <div className="sm:col-span-2 flex justify-end gap-2">
                              <Button type="button" size="sm" variant="secondary" onClick={() => setAddScheduleOpen(false)}>
                                Batal
                              </Button>
                              <Button type="submit" size="sm">Simpan Jam</Button>
                            </div>
                          </form>
                        )}

                        {((classes.find((x) => x.id === selectedClass.cls.id)?.schedules) || []).length === 0 ? (
                          <p className="text-xs text-[#65716c]">Belum ada pilihan jam. Tambahkan pilihan jam dulu.</p>
                        ) : (
                          <div className="space-y-2">
                            {((classes.find((x) => x.id === selectedClass.cls.id)?.schedules) || []).map((sch: ClassSchedule) => (
                              <div key={sch.id} className="p-2.5 rounded-xl bg-[#F8FAF9] border border-[#E3E8E5] flex items-center justify-between gap-2 text-xs">
                                <div>
                                  <p className="font-semibold text-[#141c18]">
                                    {sch.label} · {sch.teacherName}
                                  </p>
                                  <p className="text-[#65716c] tabular">
                                    {DAY_CHIPS.filter((d) => sch.daysOfWeek.includes(d.value)).map((d) => d.short).join('+')} {sch.startTime} ({sch.durationMinutes}m) · {fmtNum(sch.memberCount)}/{fmtNum(sch.capacity)} siswa
                                  </p>
                                </div>
                                {isOwner && (
                                  <Button
                                    size="sm"
                                    variant="danger"
                                    onClick={async () => {
                                      try {
                                        await api.deleteClassSchedule(selectedClass.cls.id, sch.id)
                                        notify('Pilihan jam dihapus')
                                        refreshSome(['classes', 'audit'])
                                      } catch (ex: unknown) {
                                        setErr(errMsg(ex, 'Gagal menghapus pilihan jam'))
                                      }
                                    }}
                                  >
                                    Hapus
                                  </Button>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="space-y-2 border-t border-[#EEF2EF] pt-3">
                        <p className="text-xs font-bold uppercase tracking-wider text-[#59665f]">Anggota Aktif</p>
                        {selectedClass.members.filter((m) => m.active).length === 0 ? (
                          <p className="text-xs text-[#65716c]">Belum ada anggota aktif di kelas ini.</p>
                        ) : (
                          <div className="divide-y divide-[#EEF2EF]">
                            {selectedClass.members
                              .filter((m) => m.active)
                              .map((m) => (
                                <div key={m.id} className="py-2 flex items-center justify-between text-xs">
                                  <span className="font-semibold">
                                    {m.studentName} <span className="font-normal text-[#65716c]">({m.level})</span>
                                  </span>
                                  {isOwner && (
                                    <button
                                      type="button"
                                      onClick={async () => {
                                        await api.removeClassMember(selectedClass.cls.id, m.studentId)
                                        notify('Anggota dikeluarkan dari kelas')
                                        openClassMembers(selectedClass.cls)
                                        refreshSome(['classes', 'audit'])
                                      }}
                                      className="text-[#B91C1C] font-semibold hover:underline cursor-pointer"
                                    >
                                      Keluarkan
                                    </button>
                                  )}
                                </div>
                              ))}
                          </div>
                        )}
                      </div>
                    </div>
                  </Panel>
                )}
              </div>
            </div>
          )}


          {/* JADWAL & LAPORAN */}
          {tab === 'lessons' && (
            <div className="space-y-4">
              <SubTabBar
                items={[
                  { id: 'lessons', label: 'Jadwal & Absen' },
                  { id: 'reports', label: 'Laporan & Review' },
                  { id: 'scores', label: 'Nilai Ujian' },
                  { id: 'availability', label: isOwner ? 'Jadwal Kosong Guru' : 'Jadwal Kosong Saya' },
                ]}
                active={subTab}
                onChange={(id) => {
                  setSubTab(id as SubTab)
                  setShowCreate(false)
                }}
              />
              {subTab === 'lessons' && (
                <div className="space-y-4">
              {lessonWarnings.length > 0 && (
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
              )}
              <PageHeader
                eyebrow="Agenda Sesi"
                title="Jadwal & Kehadiran"
                action={
                  isStaff && (
                    <div className="flex flex-wrap gap-2">
                      {lessons.some((l) => l.status === 'SCHEDULED' && wibDateKey(l.startsAt) === wibTodayYMD(1)) && (
                        <Button variant="secondary" onClick={() => setBulkWaLessonsOpen(true)}>
                          Ingatkan Sesi Besok
                        </Button>
                      )}
                      <Button
                        variant="secondary"
                        onClick={() => {
                          setShowCreate(false)
                          setHolidayOpen((v) => !v)
                        }}
                      >
                        Liburkan Tanggal
                      </Button>
                      <Button
                        onClick={() => {
                          setHolidayOpen(false)
                          if (showCreate) {
                            setShowCreate(false)
                            setLessonCycleIds([])
                          } else {
                            openLessonCreate()
                          }
                        }}
                      >
                        <Plus size={15} /> Buat Jadwal
                      </Button>
                    </div>
                  )
                }
              />

              {isOwner && holidayOpen && (
                <Panel title="Liburkan Jadwal (Hari Libur)">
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
                          notify(`${fmtNum(res.cancelled)} sesi diliburkan (kuota & honor tidak terpotong)`)
                          setHolidayOpen(false)
                          refreshSome(['lessons', 'summary', 'audit'])
                        } catch (ex: unknown) {
                          setErr(errMsg(ex, 'Gagal meliburkan jadwal'))
                        }
                      })
                    }}
                    className="grid sm:grid-cols-2 gap-4"
                  >
                    <Input name="startDate" label="Dari Tanggal (WIB) *" type="date" required defaultValue={wibTodayYMD()} />
                    <Input name="endDate" label="Sampai Tanggal (WIB) *" type="date" required defaultValue={wibTodayYMD()} />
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
                      <Button type="button" variant="secondary" onClick={() => setHolidayOpen(false)}>
                        Batal
                      </Button>
                      <Button type="submit" variant="danger" disabled={!!busy.holidayCancel} loading={!!busy.holidayCancel}>
                        Liburkan Sesi Terjadwal
                      </Button>
                    </div>
                  </form>
                </Panel>
              )}

              {isOwner && showCreate && (
                <Panel title="Buat Jadwal Sesi">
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
                    className="grid sm:grid-cols-3 gap-4"
                  >
                    {lessonFormErr && (
                      <div className="sm:col-span-3 text-xs bg-rose-50 border border-rose-200 text-rose-700 p-2.5 rounded-lg">
                        {lessonFormErr}
                      </div>
                    )}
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
                    <div className="sm:col-span-3 space-y-1.5">
                      <span className="block text-xs font-medium text-[#59665f]">
                        Peserta tambahan (boleh pilih banyak; bila kelas dipilih, peserta manual ini MENAMBAH anggota
                        kelas, bukan menggantikan)
                      </span>
                      <div className="max-h-36 overflow-y-auto border border-[#cbd5cf] rounded-xl p-2 grid sm:grid-cols-2 gap-1">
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
                              className="accent-[#316e4d]"
                            />
                            <span>
                              {c.studentName} — {c.name}
                              {!c.paidAt && <span className="text-[#B45309] font-semibold"> (belum lunas)</span>}
                            </span>
                          </label>
                          ))}
                        {cycles.filter((c) => c.usedSlots < c.total).length === 0 && (
                          <p className="text-xs text-[#65716c] px-2 py-1">Belum ada paket siswa yang masih aktif.</p>
                        )}
                      </div>
                    </div>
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
                    <div className="sm:col-span-3 space-y-2">
                      <span className="block text-xs font-medium text-[#59665f]">
                        Hari dalam Seminggu (untuk pola berulang, mis. Senin + Kamis)
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {DAY_CHIPS.map((d) => {
                          const active = lessonDays.includes(d.value)
                          return (
                            <button
                              key={d.value}
                              type="button"
                              aria-pressed={active}
                              title={d.label}
                              onClick={() => {
                                setLessonDaysTouched(true)
                                setLessonDays((prev) =>
                                  active ? prev.filter((x) => x !== d.value) : [...prev, d.value],
                                )
                              }}
                              className={`px-3 py-1.5 rounded-full text-xs font-semibold border cursor-pointer transition-colors ${
                                active
                                  ? 'bg-[#316e4d] border-[#316e4d] text-white'
                                  : 'bg-white border-[#cbd5cf] text-[#4C5751] hover:border-[#316e4d]/60'
                              }`}
                            >
                              {d.label}
                            </button>
                          )
                        })}
                      </div>
                      <p className="text-xs text-[#4C5751]">
                        {lessonDays.length === 0 ? (
                          <span className="text-[#B91C1C] font-semibold">Pilih minimal satu hari.</span>
                        ) : (
                          <>
                            <b className="text-[#316e4d]">{fmtNum(lessonSessionCount)} sesi akan dibuat</b>{' '}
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
                        <div className="text-xs bg-[#F8FAF9] border border-[#E3E8E5] rounded-xl px-3 py-2 space-y-0.5">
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
                    </div>
                    <div className="sm:col-span-3 flex justify-end gap-2">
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
                </Panel>
              )}

              <div className="grid lg:grid-cols-12 gap-4 items-start">
                <Panel
                  className={selectedLesson ? 'lg:col-span-7' : 'lg:col-span-12'}
                  title="Daftar Sesi"
                  action={
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="search"
                        value={lessonQuery}
                        onChange={(e) => setLessonQuery(e.target.value)}
                        placeholder="Cari sesi / guru..."
                        className="h-8 px-2.5 bg-[#F8FAF9] border border-[#E3E8E5] rounded-lg text-xs w-36 sm:w-44"
                      />
                      <select
                        value={lessonTeacherFilter}
                        onChange={(e) => setLessonTeacherFilter(e.target.value)}
                        aria-label="Filter guru"
                        className="h-8 px-2.5 bg-[#F8FAF9] border border-[#E3E8E5] rounded-lg text-xs"
                      >
                        <option value="">Semua Guru</option>
                        {teachers
                          .filter((t) => t.active)
                          .map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.name}
                            </option>
                          ))}
                      </select>
                      <select
                        value={lessonSort}
                        onChange={(e) => setLessonSort(e.target.value as typeof lessonSort)}
                        aria-label="Urutkan sesi"
                        className="h-8 px-2.5 bg-[#F8FAF9] border border-[#E3E8E5] rounded-lg text-xs"
                      >
                        <option value="DATE_ASC">Terdekat (Tanggal ↑)</option>
                        <option value="DATE_DESC">Terbaru (Tanggal ↓)</option>
                        <option value="TITLE_ASC">Judul (A–Z)</option>
                        <option value="TEACHER_ASC">Guru (A–Z)</option>
                      </select>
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
                  }
                >
                  <div className="divide-y divide-[#EEF2EF]">
                    {lessons
                      .filter((l) => {
                        if (lessonFilter !== 'ALL' && l.status !== lessonFilter) return false
                        if (lessonTeacherFilter && l.teacherId !== lessonTeacherFilter) return false
                        const lq = lessonQuery.trim().toLowerCase()
                        return !lq || l.title.toLowerCase().includes(lq) || (l.teacherName || '').toLowerCase().includes(lq)
                      })
                      .sort((a, b) => {
                        if (lessonSort === 'DATE_DESC') return b.startsAt.localeCompare(a.startsAt)
                        if (lessonSort === 'TITLE_ASC') return a.title.localeCompare(b.title, 'id')
                        if (lessonSort === 'TEACHER_ASC') return (a.teacherName || '').localeCompare(b.teacherName || '', 'id')
                        return a.startsAt.localeCompare(b.startsAt)
                      })
                      .map((l) => (
                      <div key={l.id} className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-3">
                        <div>
                          <p className="text-[13.5px] font-semibold flex items-center gap-2">
                            {l.title}
                            {wibDateKey(l.startsAt) === wibTodayYMD() && <Badge tone="warn">Hari ini</Badge>}
                            {l.status === 'SCHEDULED' && wibDateKey(l.startsAt) === wibTodayYMD(1) && <Badge tone="neutral">Besok</Badge>}
                          </p>
                          <p className="text-xs text-[#65716c] tabular">
                            {fmtDate(l.startsAt)} · {l.teacherName} · {l.location}
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <Badge tone={l.status === 'COMPLETED' ? 'brand' : l.status === 'CANCELLED' ? 'danger' : 'neutral'}>
                            {l.status === 'COMPLETED' ? 'Selesai' : l.status === 'CANCELLED' ? 'Dibatalkan' : 'Terjadwal'}
                          </Badge>
                          <Button size="sm" variant="secondary" onClick={() => openLesson(l.id)}>
                            Detail
                          </Button>
                          {isOwner && l.status !== 'COMPLETED' && (
                            <Button size="sm" variant="danger" onClick={() => confirmDeleteLesson(l)}>
                              Hapus
                            </Button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </Panel>

                {selectedLesson && (
                  <div ref={lessonDetailRef} className="lg:col-span-5">
                  <Panel
                    title={selectedLesson.lesson.title}
                    subtitle={`${fmtDate(selectedLesson.lesson.startsAt)} · ${selectedLesson.lesson.status === 'COMPLETED' ? 'Selesai' : selectedLesson.lesson.status === 'CANCELLED' ? 'Dibatalkan' : 'Terjadwal'}`}
                    action={
                      isOwner && (
                        <div className="flex flex-wrap gap-1.5">
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => {
                            setModalErr('')
                            setDuplicateTarget(selectedLesson.lesson)
                          }}
                        >
                          Duplikat
                        </Button>
                        {selectedLesson.lesson.status === 'SCHEDULED' && (
                          <>
                        <Button size="sm" variant="secondary" onClick={() => setEditLessonOpen((v) => !v)}>
                          Ubah Jadwal
                        </Button>
                        <Button
                          size="sm"
                          variant="danger"
                          onClick={() => {
                            setConfirmErr('')
                            setConfirmAction({
                              title: 'Batalkan Sesi?',
                              body: `Sesi "${selectedLesson.lesson.title}" akan dibatalkan.`,
                              confirmLabel: 'Ya, Batalkan Sesi',
                              danger: true,
                              run: async () => {
                                await api.cancelLesson(selectedLesson.lesson.id, 'Dibatalkan oleh pemilik')
                                notify('Sesi dibatalkan')
                                openLesson(selectedLesson.lesson.id)
                                refreshSome(['lessons','summary','audit'])
                              },
                            })
                          }}
                        >
                          Batalkan
                        </Button>
                          </>
                        )}
                        {selectedLesson.lesson.status !== 'COMPLETED' && (
                          <Button
                            size="sm"
                            variant="danger"
                            onClick={() => confirmDeleteLesson(selectedLesson.lesson)}
                          >
                            Hapus
                          </Button>
                        )}
                        </div>
                      )
                    }
                  >
                    {editLessonOpen && selectedLesson.lesson.status === 'SCHEDULED' && (
                      <form
                        className="mb-4 pb-4 border-b border-[#EEF2EF] grid gap-3"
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
                            await openLesson(selectedLesson.lesson.id)
                            refreshSome(['lessons','audit'])
                          } catch (ex: unknown) {
                            setErr(errMsg(ex, 'Gagal mengubah jadwal'))
                          }
                          })
                        }}
                      >
                        <p className="text-[13.5px] font-bold">Ubah Jadwal</p>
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
                          <Button type="button" variant="secondary" onClick={() => setEditLessonOpen(false)}>
                            Batal
                          </Button>
                          <Button type="submit" disabled={!!busy.editLesson} loading={!!busy.editLesson}>
                            {busy.editLesson ? 'Menyimpan…' : 'Simpan Perubahan'}
                          </Button>
                        </div>
                      </form>
                    )}
                    {selectedLesson.lesson.status === 'SCHEDULED' ? (
                      <form
                        className="space-y-4"
                        onSubmit={async (e) => {
                          e.preventDefault()
                          const participants = selectedLesson.participants || []
                          if (participants.length === 0) {
                            setFinishErr('Belum ada peserta. Tambahkan peserta dulu di bawah.')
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
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-[13.5px] font-bold">Selesaikan Sesi</p>
                          <Button
                            size="sm"
                            variant="secondary"
                            type="button"
                            onClick={() =>
                              setFinishState((prev) =>
                                Object.fromEntries(
                                  Object.entries(prev).map(([id, v]) => [id, { ...v, attendance: 'PRESENT' as const }]),
                                ),
                              )
                            }
                          >
                            Semua Hadir
                          </Button>
                        </div>
                        <Input
                          label="Materi yang Dibahas *"
                          placeholder="Mis. Perkalian Pecahan"
                          value={finishTopic}
                          onChange={(e) => setFinishTopic(e.target.value)}
                        />
                        {isOwner && (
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
                              <p className="text-[11px] text-[#B45309]">
                                Guru pengganti dipilih — honor sesi ini akan masuk ke guru yang mengajar.
                              </p>
                            )}
                          </div>
                        )}
                        {finishErr && (
                          <div className="text-xs bg-rose-50 border border-rose-200 text-rose-700 p-2.5 rounded-lg">
                            {finishErr}
                          </div>
                        )}
                        <div className="space-y-3">
                          {(selectedLesson.participants || []).map((p) => {
                            const st = finishState[p.id] || {
                              attendance: 'PRESENT' as const,
                              progress: '',
                              understanding: 'Baik',
                            }
                            const setSt = (patch: Partial<typeof st>) =>
                              setFinishState((prev) => ({ ...prev, [p.id]: { ...st, ...patch } }))
                            return (
                              <div key={p.id} className="border border-[#E3E8E5] rounded-xl p-3 space-y-2.5">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div>
                                    <p className="text-[13.5px] font-semibold">{p.studentName}</p>
                                    <p className="text-xs text-[#65716c]">{p.cycleName}</p>
                                  </div>
                                  <div className="flex rounded-lg border border-[#cbd5cf] overflow-hidden">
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
                                        className={`px-2.5 py-1.5 text-xs font-semibold cursor-pointer ${
                                          st.attendance === value
                                            ? value === 'PRESENT'
                                              ? 'bg-[#316e4d] text-white'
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
                                {st.attendance === 'PRESENT' && (
                                  <div className="space-y-1.5">
                                    <div className="grid sm:grid-cols-[1fr_130px] gap-2">
                                      <textarea
                                        rows={2}
                                        value={st.progress}
                                        onChange={(e) => setSt({ progress: e.target.value })}
                                        placeholder="Perkembangan anak (boleh singkat, kosong = mengikuti dengan baik)"
                                        className="w-full p-2.5 bg-white border border-[#cbd5cf] rounded-xl text-[13px] text-[#141c18]"
                                      />
                                      <select
                                        value={st.understanding}
                                        onChange={(e) => setSt({ understanding: e.target.value })}
                                        className="h-9 px-2 bg-white border border-[#cbd5cf] rounded-xl text-xs self-start"
                                        aria-label="Tingkat pemahaman"
                                      >
                                        <option value="Sangat Baik">Sangat Baik</option>
                                        <option value="Baik">Baik</option>
                                        <option value="Cukup">Cukup</option>
                                        <option value="Perlu Latihan">Perlu Latihan</option>
                                      </select>
                                    </div>
                                    {(selectedLesson.participants || []).filter(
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
                                          className="text-[11px] text-[#316e4d] font-semibold hover:underline cursor-pointer"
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
                            <p className="text-[13px] text-[#65716c]">Belum ada peserta pada sesi ini.</p>
                          )}
                        </div>
                        <label className="flex items-center gap-2 text-xs text-[#4c5751] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={finishSubmit}
                            onChange={(e) => setFinishSubmit(e.target.checked)}
                            className="accent-[#316e4d]"
                          />
                          <span>Langsung ajukan laporan untuk review pemilik</span>
                        </label>
                        <Button type="submit" disabled={finishing} className="w-full">
                          {finishing ? 'Menyimpan…' : 'Simpan Absen & Laporan'}
                        </Button>
                      </form>
                    ) : (
                      <div className="divide-y divide-[#EEF2EF]">
                        {(selectedLesson.participants || []).map((p) => {
                          const rep = (selectedLesson.reports || []).find((r) => r.participationId === p.id)
                          return (
                            <div key={p.id} className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-3">
                              <div>
                                <p className="text-[13.5px] font-semibold">{p.studentName}</p>
                                <p className="text-xs text-[#65716c]">{p.cycleName}</p>
                              </div>
                              <div className="flex items-center gap-2">
                                {isOwner &&
                                  selectedLesson.lesson.status === 'SCHEDULED' &&
                                  wibDateKey(selectedLesson.lesson.startsAt) === wibTodayYMD(1) &&
                                  p.guardianPhone && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const text = `Halo Bapak/Ibu, mengingatkan sesi ${selectedLesson.lesson.title} besok ${fmtDate(selectedLesson.lesson.startsAt)} dengan ${selectedLesson.lesson.teacherName || 'guru'} untuk ${p.studentName}. Sampai jumpa!`
                                        window.open(waUrl(p.guardianPhone || '', text), '_blank', 'noopener,noreferrer')
                                      }}
                                      className="inline-flex items-center h-8 px-3 rounded-xl text-xs font-semibold bg-[#EAF3EE] text-[#316e4d] cursor-pointer"
                                    >
                                      Ingatkan via WA
                                    </button>
                                  )}
                                <Badge tone={p.attendance === 'PRESENT' ? 'brand' : 'warn'}>
                                  {p.attendance === 'PRESENT'
                                    ? 'Hadir'
                                    : p.absenceReason === 'Izin'
                                      ? 'Izin'
                                      : p.attendance === 'ABSENT'
                                        ? 'Absen'
                                        : '-'}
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
                    )}

                    {isOwner && selectedLesson.lesson.status === 'SCHEDULED' && (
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
                            openLesson(selectedLesson.lesson.id)
                            refreshSome(['lessons'])
                          } catch (ex: unknown) {
                            setErr(errMsg(ex, 'Gagal menambah peserta'))
                          }
                          })
                        }}
                        className="mt-4 pt-3 border-t border-[#EEF2EF] flex gap-2"
                      >
                        <select
                          name="cycleId"
                          required
                          className="flex-1 h-9 px-3 bg-white border border-[#cbd5cf] rounded-xl text-xs"
                        >
                          <option value="">Tambah peserta susulan...</option>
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
                        </select>
                        <Button size="sm" type="submit" disabled={!!busy.addParticipant} loading={!!busy.addParticipant}>
                          {busy.addParticipant ? '…' : 'Tambah'}
                        </Button>
                      </form>
                    )}

                  </Panel>
                  </div>
                )}
              </div>
                </div>
              )}

              {subTab === 'scores' && (
                <div className="space-y-4">
                  <PageHeader
                    eyebrow="Evaluasi Akademik"
                    title="Nilai & Hasil Ujian"
                    subtitle="Catat nilai ulangan, UTS, UAS, atau Try Out siswa. Nilai dari guru menunggu persetujuan Owner sebelum tampil di Portal Wali."
                  />
                  <Panel title="Catat Nilai Ujian">
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault()
                        const form = e.currentTarget
                        const fd = new FormData(form)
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
                            notify(isOwner ? 'Nilai ujian dicatat & disetujui' : 'Nilai ujian dicatat (menunggu review Owner)')
                            form.reset()
                            refreshSome(['examScores', 'audit'])
                          } catch (ex: unknown) {
                            setErr(errMsg(ex, 'Gagal mencatat nilai ujian'))
                          }
                        })
                      }}
                      className="grid sm:grid-cols-3 gap-3"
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
                      <Input name="examDate" label="Tanggal Ujian *" type="date" required defaultValue={wibTodayYMD()} />
                      <Input name="note" label="Catatan (opsional)" placeholder="Mis. Materi pecahan" />
                      <div className="sm:col-span-3 flex justify-end">
                        <Button type="submit" disabled={!!busy.createExamScore} loading={!!busy.createExamScore}>
                          Simpan Nilai
                        </Button>
                      </div>
                    </form>
                  </Panel>

                  <Panel title="Riwayat Nilai Ujian">
                    {examScores.length === 0 ? (
                      <p className="text-[13px] text-[#65716c]">Belum ada nilai ujian yang dicatat.</p>
                    ) : (
                      <div className="divide-y divide-[#EEF2EF]">
                        {examScores.map((sc, idx) => {
                          const prev = examScores.slice(idx + 1).find(
                            (p) => p.studentId === sc.studentId && p.subject.toLowerCase() === sc.subject.toLowerCase(),
                          )
                          const delta = prev ? sc.score - prev.score : null
                          return (
                            <div key={sc.id} className="py-3 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                              <div>
                                <p className="text-[13.5px] font-semibold flex flex-wrap items-center gap-2">
                                  <span>{sc.studentName}</span>
                                  <span className="text-xs font-normal text-[#65716c]">· {sc.subject} ({sc.examType})</span>
                                  <Badge tone="brand">{fmtNum(sc.score)}</Badge>
                                  {delta !== null && delta !== 0 && (
                                    <span className={`text-xs font-semibold tabular ${delta > 0 ? 'text-[#316e4d]' : 'text-[#B91C1C]'}`}>
                                      {delta > 0 ? `+${delta}` : delta} vs sebelumnya
                                    </span>
                                  )}
                                </p>
                                <p className="text-xs text-[#65716c] tabular">
                                  {sc.examDate} · Dicatat oleh {sc.authorName}{sc.note ? ` · ${sc.note}` : ''}
                                </p>
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                <Badge tone={sc.status === 'APPROVED' ? 'brand' : 'warn'}>
                                  {sc.status === 'APPROVED' ? 'Disetujui' : 'Menunggu Review'}
                                </Badge>
                                {isOwner && sc.status === 'PENDING' && (
                                  <Button
                                    size="sm"
                                    onClick={async () => {
                                      try {
                                        await api.approveExamScore(sc.id)
                                        notify('Nilai disetujui & tampil di Portal Wali')
                                        refreshSome(['examScores', 'audit'])
                                      } catch (ex: unknown) {
                                        setErr(errMsg(ex, 'Gagal menyetujui nilai'))
                                      }
                                    }}
                                  >
                                    Setujui
                                  </Button>
                                )}
                                {isOwner && (
                                  <Button
                                    size="sm"
                                    variant="danger"
                                    onClick={async () => {
                                      try {
                                        await api.deleteExamScore(sc.id)
                                        notify('Catatan nilai dihapus')
                                        refreshSome(['examScores', 'audit'])
                                      } catch (ex: unknown) {
                                        setErr(errMsg(ex, 'Gagal menghapus nilai'))
                                      }
                                    }}
                                  >
                                    Hapus
                                  </Button>
                                )}
                              </div>
                            </div>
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
                    eyebrow="Ketersediaan Mengajar"
                    title={isOwner ? 'Jadwal Kosong Guru' : 'Jadwal Kosong Saya'}
                    subtitle={
                      isOwner
                        ? 'Rentang jam kosong mingguan yang disetor tiap guru, untuk bahan menyusun jadwal.'
                        : 'Setor rentang jam kosong mingguan Anda agar pemilik mudah menyusun jadwal.'
                    }
                  />
                  {isOwner ? (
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
                          <p className="text-[13px] text-[#65716c]">Belum ada guru aktif.</p>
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
                          <div className="text-xs bg-rose-50 border border-rose-200 text-rose-700 p-2.5 rounded-lg">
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
                                <p className="text-[13.5px] font-bold">{d.label}</p>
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
                                <p className="text-xs text-[#65716c]">Tidak ada jadwal kosong hari ini.</p>
                              ) : (
                                daySlots.map(({ slot, idx }) => (
                                  <div key={idx} className="flex flex-wrap items-end gap-2">
                                    <label className="block space-y-1">
                                      <span className="block text-[11px] font-medium text-[#59665f]">Mulai</span>
                                      <input
                                        type="time"
                                        step={900}
                                        value={slot.startTime}
                                        onChange={(e) => {
                                          setAvailDirty(true)
                                          setAvailDraft((prev) =>
                                            prev.map((x, i) => (i === idx ? { ...x, startTime: e.target.value } : x)),
                                          )
                                        }}
                                        className="h-[40px] px-2.5 bg-white border border-[#cbd5cf] rounded-xl text-[13px] tabular"
                                      />
                                    </label>
                                    <label className="block space-y-1">
                                      <span className="block text-[11px] font-medium text-[#59665f]">Selesai</span>
                                      <input
                                        type="time"
                                        step={900}
                                        value={slot.endTime}
                                        onChange={(e) => {
                                          setAvailDirty(true)
                                          setAvailDraft((prev) =>
                                            prev.map((x, i) => (i === idx ? { ...x, endTime: e.target.value } : x)),
                                          )
                                        }}
                                        className="h-[40px] px-2.5 bg-white border border-[#cbd5cf] rounded-xl text-[13px] tabular"
                                      />
                                    </label>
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
                          <span className="text-xs text-[#65716c]">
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
                eyebrow="Evaluasi Belajar"
                title="Laporan & Review"
                action={
                  <div className="flex flex-wrap items-center gap-2">
                    {isOwner && reports.filter((r) => r.status === 'SUBMITTED').length > 0 && (
                      <Button
                        size="sm"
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
                        Setujui Semua ({fmtNum(reports.filter((r) => r.status === 'SUBMITTED').length)})
                      </Button>
                    )}
                    <SubTabBar
                      items={[
                        { id: 'ALL', label: 'Semua' },
                        { id: 'SUBMITTED', label: 'Menunggu Review' },
                        { id: 'APPROVED', label: 'Disetujui' },
                        { id: 'DRAFT', label: 'Draft / Revisi' },
                      ]}
                      active={reportFilter}
                      onChange={(id) => setReportFilter(id as typeof reportFilter)}
                    />
                  </div>
                }
              />
              <Panel>
                {reports.filter((r) =>
                  reportFilter === 'ALL'
                    ? true
                    : reportFilter === 'DRAFT'
                    ? r.status === 'DRAFT' || r.status === 'REVISION'
                    : r.status === reportFilter,
                ).length === 0 ? (
                  <p className="text-[13px] text-[#65716c]">Belum ada laporan pada filter ini.</p>
                ) : (
                  <div className="divide-y divide-[#EEF2EF]">
                    {reports
                      .filter((r) =>
                        reportFilter === 'ALL'
                          ? true
                          : reportFilter === 'DRAFT'
                          ? r.status === 'DRAFT' || r.status === 'REVISION'
                          : r.status === reportFilter,
                      )
                      .map((r) => (
                      <div key={r.id} className="py-4 first:pt-0 last:pb-0 space-y-2.5">
                        <div className="flex flex-col md:flex-row md:items-start justify-between gap-3">
                          <div className="space-y-1 min-w-0">
                            <p className="text-[13.5px] font-semibold">
                              {r.studentName} — {r.lessonTitle} (v{fmtNum(r.version)})
                            </p>
                            <p className="text-xs text-[#65716c] tabular">
                              {r.lessonStartsAt ? `${fmtDate(r.lessonStartsAt)} WIB · ` : ''}Guru: {r.authorName}
                            </p>
                          </div>
                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            <Badge
                              tone={r.status === 'APPROVED' ? 'brand' : r.status === 'SUBMITTED' ? 'warn' : 'neutral'}
                            >
                              {reportStatusLabel(r.status)}
                            </Badge>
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
                            {isOwner && r.status === 'SUBMITTED' && (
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
                        <dl className="grid sm:grid-cols-2 gap-x-4 gap-y-1.5 text-[13px] bg-[#F8FAF9] border border-[#E3E8E5] rounded-xl p-3">
                          <div>
                            <dt className="text-[11px] font-semibold uppercase tracking-wide text-[#65716c]">Materi</dt>
                            <dd className="text-[#334139]">{r.topic || '—'}</dd>
                          </div>
                          <div>
                            <dt className="text-[11px] font-semibold uppercase tracking-wide text-[#65716c]">Pemahaman</dt>
                            <dd className="text-[#334139]">{r.understanding || '—'}</dd>
                          </div>
                          <div className="sm:col-span-2">
                            <dt className="text-[11px] font-semibold uppercase tracking-wide text-[#65716c]">Perkembangan</dt>
                            <dd className="text-[#334139] whitespace-pre-wrap">{r.progress || '—'}</dd>
                          </div>
                          <div>
                            <dt className="text-[11px] font-semibold uppercase tracking-wide text-[#65716c]">Kendala</dt>
                            <dd className="text-[#334139] whitespace-pre-wrap">{r.difficulty || '—'}</dd>
                          </div>
                          <div>
                            <dt className="text-[11px] font-semibold uppercase tracking-wide text-[#65716c]">Tindak Lanjut</dt>
                            <dd className="text-[#334139] whitespace-pre-wrap">{r.nextSteps || '—'}</dd>
                          </div>
                          {r.reviewNote && (
                            <div className="sm:col-span-2">
                              <dt className="text-[11px] font-semibold uppercase tracking-wide text-[#B45309]">
                                Catatan Revisi Pemilik
                              </dt>
                              <dd className="text-[#92400E] whitespace-pre-wrap">{r.reviewNote}</dd>
                            </div>
                          )}
                        </dl>
                      </div>
                    ))}
                  </div>
                )}
              </Panel>
                </div>
              )}
            </div>
          )}

          {/* SETTINGS, TEACHERS & AUDIT */}
          {tab === 'settings' && isOwner && settings && (
            <div className="space-y-4">
              <SubTabBar
                items={[
                  { id: 'settings', label: 'Aturan Bimbel' },
                  { id: 'teachers', label: 'Daftar Guru' },
                  { id: 'audit', label: 'Audit Log' },
                ]}
                active={subTab}
                onChange={(id) => {
                  setSubTab(id as SubTab)
                  setShowCreate(false)
                }}
              />
              {subTab === 'settings' && (
                <div className="space-y-4">
              <PageHeader
                eyebrow="Konfigurasi"
                title="Pengaturan & Audit Log"
                action={
                  <a
                    href="/api/backup"
                    className="inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-xl text-[13px] font-semibold bg-white border border-[#dce3df] text-[#141c18] hover:bg-[#f4f8f5]"
                  >
                    <Download size={14} /> Unduh Backup SQLite (.db)
                  </a>
                }
              />
              <Panel title="Aturan Operasional & Rekening Tagihan">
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
                    if (linkDays < 1) {
                      setErr('Masa berlaku tautan wali minimal 1 hari.')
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
                    <p className="text-[11px] text-[#65716c]">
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
                    <p className="text-[11px] text-[#65716c]">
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
                    label="Masa Berlaku Tautan Wali (Hari)"
                    defaultValue={settings.linkDays ?? 7}
                  />
                  <NumberInput
                    name="durationMinutes"
                    label="Durasi Sesi Default (Menit)"
                    defaultValue={settings.durationMinutes ?? 60}
                  />
                  <div className="md:col-span-2">
                    <label className="block space-y-1.5">
                      <span className="block text-xs font-medium text-[#59665f]">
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
                  <div className="md:col-span-2">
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
                    eyebrow="Tenaga Pengajar"
                    title="Daftar Guru"
                    action={
                      <Button onClick={() => setShowCreate((v) => !v)}>
                        <Plus size={15} /> Tambah Guru
                      </Button>
                    }
                  />
                  {showCreate && (
                    <Panel title="Tambah Guru Baru">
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
                          <Button type="button" variant="secondary" onClick={() => setShowCreate(false)}>
                            Batal
                          </Button>
                          <Button type="submit" disabled={!!busy.createTeacher} loading={!!busy.createTeacher}>{busy.createTeacher ? 'Menyimpan…' : 'Simpan Guru'}</Button>
                        </div>
                      </form>
                    </Panel>
                  )}
                  {editingTeacher && (
                    <Panel title={`Edit Guru — ${editingTeacher.name}`}>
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
                        <label className="flex items-center gap-2 text-xs text-[#2f3b35] sm:col-span-2 pt-1">
                          <input type="checkbox" name="active" defaultChecked={editingTeacher.active} className="accent-[#316e4d]" />
                          Guru aktif (menonaktifkan guru akan mengakhiri sesi loginnya)
                        </label>
                        <div className="sm:col-span-2 flex justify-end gap-2">
                          <Button type="button" variant="secondary" onClick={() => setEditingTeacher(null)}>
                            Batal
                          </Button>
                          <Button type="submit" disabled={!!busy.editStudent || !!busy.editTeacher}>Simpan Perubahan</Button>
                        </div>
                      </form>
                    </Panel>
                  )}
                  {transferTeacher && (
                    <Panel title={`Pindahkan Semua Sesi — ${transferTeacher.name}`}>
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
                              refreshSome(['teachers', 'lessons', 'summary', 'audit'])
                            } catch (ex: unknown) {
                              setErr(errMsg(ex, 'Gagal memindahkan sesi guru'))
                            }
                          })
                        }}
                        className="space-y-4"
                      >
                        <p className="text-xs text-[#65716c]">
                          Memindahkan semua sesi berstatus Terjadwal ke guru pengganti (dicek bentrok). Riwayat sesi selesai dan honor lama tetap milik {transferTeacher.name}.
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
                        <label className="flex items-center gap-2 text-xs text-[#2f3b35]">
                          <input type="checkbox" name="deactivate" defaultChecked className="accent-[#316e4d]" />
                          Sekaligus nonaktifkan akun {transferTeacher.name}
                        </label>
                        <div className="flex justify-end gap-2">
                          <Button type="button" variant="secondary" onClick={() => setTransferTeacher(null)}>
                            Batal
                          </Button>
                          <Button type="submit" disabled={!!busy.transferTeacher} loading={!!busy.transferTeacher}>
                            Pindahkan Sesi
                          </Button>
                        </div>
                      </form>
                    </Panel>
                  )}
                  <Panel>
                    <div className="divide-y divide-[#EEF2EF]">
                      {teachers.map((t) => (
                        <div key={t.id} className="py-3.5 first:pt-0 last:pb-0 flex items-center justify-between">
                          <div>
                            <p className="text-[13.5px] font-semibold">
                              {t.name} <span className="text-xs font-normal text-[#65716c]">({roleLabel(t.role)})</span>
                            </p>
                            <p className="text-xs text-[#65716c]">
                              {t.email}
                              {t.subjects ? ` · ${t.subjects}` : ''}
                            </p>
                          </div>
                          <div className="flex items-center gap-2">
                            <Badge tone={t.active ? 'brand' : 'neutral'}>{t.active ? 'Aktif' : 'Nonaktif'}</Badge>
                            {t.role === 'TEACHER' && (
                              <>
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  onClick={() => {
                                    setShowCreate(false)
                                    setEditingTeacher(null)
                                    setTransferTeacher(t)
                                  }}
                                >
                                  Pindahkan Sesi
                                </Button>
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  onClick={() => {
                                    setShowCreate(false)
                                    setTransferTeacher(null)
                                    setEditingTeacher(t)
                                  }}
                                >
                                  Edit
                                </Button>
                              </>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </Panel>
                </div>
              )}

              {subTab === 'audit' && (
              <Panel title="Riwayat Aktivitas Terbaru" action={<ShieldCheck size={16} className="text-[#316e4d]" />}>
                <div className="divide-y divide-[#EEF2EF]">
                  {auditEvents.map((a) => (
                    <div key={a.id} className="py-2.5 first:pt-0 last:pb-0 text-xs flex justify-between gap-4">
                      <span>
                        <b className="text-[#141c18]">{a.actorName}</b> · {a.detail}
                      </span>
                      <span className="text-[#65716c] tabular shrink-0">{fmtDate(a.createdAt)}</span>
                    </div>
                  ))}
                </div>
              </Panel>
              )}
            </div>
          )}
        </main>
      </div>

      {/* Mobile Bottom Nav (Pas 5 tombol untuk Pemilik, 4 untuk Guru) */}
      <nav
        className={`md:hidden fixed bottom-0 left-0 right-0 bg-white border-t border-[#E3E8E5] grid z-40 ${
          isOwner ? 'grid-cols-5' : 'grid-cols-4'
        }`}
      >
        {navItems
          .filter((n) => !n.ownerOnly || isOwner)
          .map((item) => {
            const Icon = item.icon
            const active = tab === item.id
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => switchTab(item.id)}
                className={`py-2 flex flex-col items-center gap-0.5 text-[11px] font-medium cursor-pointer ${
                  active ? 'text-[#316e4d] font-bold' : 'text-[#65716c]'
                }`}
              >
                <Icon size={16} />
                <span>{item.shortLabel}</span>
              </button>
            )
          })}
      </nav>

      {/* Pendaftaran Siswa Cepat 1-Pintu */}
      {wizardOpen && (
        <div className="fixed inset-0 z-50 bg-black/30 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="w-full max-w-md max-h-[90vh] overflow-y-auto bg-white rounded-2xl border border-[#E3E8E5] p-5 shadow-xl space-y-4">
            <h2 className="text-[16px] font-bold text-[#141c18]">Pendaftaran Siswa Cepat</h2>
            {wizardDone ? (
              <div className="space-y-3 text-sm">
                <div className="p-3.5 rounded-xl bg-[#EAF3EE] border border-[#CFE0D5] text-[#1f5137]">
                  <p className="font-semibold">Pendaftaran {wizardDone.studentName} selesai!</p>
                  <p className="text-xs mt-1">Siswa, paket belajar, tagihan, dan tautan wali sudah siap.</p>
                </div>
                {wizardDone.token ? (
                  <div className="p-3 rounded-xl bg-[#F8FAF9] border border-[#E3E8E5] text-xs break-all">
                    {window.location.origin}/p/{wizardDone.token}
                  </div>
                ) : (
                  <p className="text-xs text-[#B45309]">Tautan wali belum dibuat; buat dari menu Siswa &amp; Paket.</p>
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
                    className="inline-flex items-center h-8 px-3 rounded-xl text-xs font-semibold bg-[#EAF3EE] text-[#316e4d] cursor-pointer"
                  >
                    Kirim WA
                  </button>
                  <Button
                    size="sm"
                    onClick={() => {
                      const cycleId = wizardDone.cycleId
                      setWizardOpen(false)
                      switchTab('lessons', 'lessons')
                      openLessonCreate(cycleId ? [cycleId] : [])
                    }}
                  >
                    Buat Jadwal Pertama
                  </Button>
                  <Button size="sm" variant="secondary" onClick={() => setWizardOpen(false)}>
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
                  const templateId = String(fd.get('templateId') || '')
                  const feePerSession = optNum(fd, 'feePerSession')
                  if (!name || !guardianName || !guardianPhone || !templateId) {
                    setWizardErr('Lengkapi Nama Siswa, Nama Wali, No. HP Wali, dan Pilihan Paket.')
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
                        cycle: { templateId, feePerSession },
                        createInvoice: fd.get('autoInvoice') === 'on',
                        invoiceDueDate: wibTodayYMD(7),
                        createParentLink: true,
                      })
                      setWizardDone({
                        studentName: res.student?.name || name,
                        guardian: guardianName,
                        phone: guardianPhone,
                        token: res.parentLink?.token || '',
                        cycleId: res.cycle?.id || '',
                      })
                      clearDirty('wizard')
                      refreshAll()
                    } catch (ex: unknown) {
                      setWizardErr(errMsg(ex, 'Gagal mendaftarkan siswa'))
                    }
                  })
                }}
                className="space-y-3"
              >
                {wizardErr && (
                  <div className="text-xs bg-rose-50 border border-rose-200 text-rose-700 p-2.5 rounded-lg">
                    {wizardErr}
                  </div>
                )}
                <Input name="name" label="Nama Siswa *" required />
                <Select name="level" label="Jenjang *" defaultValue="SD 5">
                  {['SD 1', 'SD 2', 'SD 3', 'SD 4', 'SD 5', 'SD 6', 'SMP 7', 'SMP 8', 'SMP 9', 'SMA 10', 'SMA 11', 'SMA 12', 'Umum'].map((lv) => (
                    <option key={lv} value={lv}>{lv}</option>
                  ))}
                </Select>
                <div className="grid grid-cols-2 gap-2.5">
                  <Input name="guardianName" label="Nama Wali *" required />
                  <Input name="guardianPhone" label="No. HP Wali *" type="tel" inputMode="tel" required />
                </div>
                <Select
                  name="templateId"
                  label="Paket Belajar *"
                  required
                  value={wizardTemplateId}
                  onChange={(e) => setWizardTemplateId(e.target.value)}
                >
                  <option value="">Pilih template paket...</option>
                  {packages.filter((p) => p.active).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} — {rp(p.price)} ({fmtNum(p.total)}x)
                    </option>
                  ))}
                </Select>
                {(() => {
                  const tpl = packages.find((p) => p.id === wizardTemplateId)
                  if (!tpl) return null
                  const feeDefault =
                    tpl.feePerSession > 0 ? tpl.feePerSession : defaultFee(settings, tpl.service)
                  return (
                    <div className="space-y-1.5">
                      <NumberInput
                        key={`wizard-fee-${wizardTemplateId}`}
                        name="feePerSession"
                        label="Honor Guru per Siswa per Sesi (Rp)"
                        placeholder="75.000"
                        defaultValue={feeDefault}
                      />
                      <p className="text-[11px] text-[#65716c]">
                        Terisi otomatis dari pilihan paket/pengaturan; boleh diubah untuk siswa ini.
                      </p>
                    </div>
                  )
                })()}
                <label className="flex items-center gap-2 text-xs text-[#4c5751] cursor-pointer">
                  <input type="checkbox" name="autoInvoice" defaultChecked className="accent-[#316e4d]" />
                  <span>Sekaligus terbitkan tagihan wali</span>
                </label>
                <div className="flex justify-end gap-2 pt-1">
                  <Button type="button" variant="secondary" onClick={() => guardLeave(() => setWizardOpen(false))}>
                    Batal
                  </Button>
                  <Button type="submit" disabled={!!busy.wizard} loading={!!busy.wizard}>
                    {busy.wizard ? 'Memproses…' : 'Daftarkan & Buat Tautan'}
                  </Button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Confirm Invoice Paid Modal */}
      {confirmPayInv && (
        <div className="fixed inset-0 z-50 bg-black/30 backdrop-blur-[1px] flex items-center justify-center p-4">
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
            className="w-full max-w-sm max-h-[90vh] overflow-y-auto bg-white rounded-2xl border border-[#E3E8E5] p-5 shadow-xl space-y-3"
          >
            <h2 className="text-[16px] font-bold text-[#141c18]">Konfirmasi Pelunasan</h2>
            <p className="text-xs text-[#65716c]">
              {confirmPayInv.invoiceNo} · <b>{confirmPayInv.studentName}</b> ({rp(confirmPayInv.amount)})
            </p>
            {modalErr && (
              <div className="text-xs bg-rose-50 border border-rose-200 text-rose-700 p-2.5 rounded-lg">{modalErr}</div>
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
        </div>
      )}

      {/* Revise Report Modal */}
      {reviseTarget && (
        <div className="fixed inset-0 z-50 bg-black/30 backdrop-blur-[1px] flex items-center justify-center p-4">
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
            className="w-full max-w-sm max-h-[90vh] overflow-y-auto bg-white rounded-2xl border border-[#E3E8E5] p-5 shadow-xl space-y-3"
          >
            <h2 className="text-[16px] font-bold text-[#141c18]">Minta Revisi · {reviseTarget.studentName}</h2>
            <div className="text-xs bg-[#F8FAF9] border border-[#E3E8E5] rounded-xl p-3 space-y-1">
              <p><b>Materi:</b> {reviseTarget.topic || '—'} · <b>Pemahaman:</b> {reviseTarget.understanding || '—'}</p>
              <p className="whitespace-pre-wrap">{reviseTarget.progress || '—'}</p>
            </div>
            {modalErr && (
              <div className="text-xs bg-rose-50 border border-rose-200 text-rose-700 p-2.5 rounded-lg">{modalErr}</div>
            )}
            <label className="block space-y-1.5">
              <span className="block text-xs font-medium text-[#59665f]">Catatan Revisi *</span>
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
        </div>
      )}

      {/* Report Editor Modal (dari Detail Sesi) */}
      {reportTarget && (
        <div className="fixed inset-0 z-50 bg-black/30 backdrop-blur-[1px] flex items-center justify-center p-4">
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
            className="w-full max-w-md max-h-[90vh] overflow-y-auto bg-white rounded-2xl border border-[#E3E8E5] p-5 shadow-xl space-y-3"
          >
            <h2 className="text-[16px] font-bold text-[#141c18]">
              {reportTarget.report ? 'Edit Laporan' : 'Laporan Belajar'} · {reportTarget.studentName}
            </h2>
            {reportTarget.report?.reviewNote && (
              <div className="text-xs bg-[#FEF3C7] border border-[#FDE68A] text-[#92400E] p-2.5 rounded-lg">
                <b>Catatan revisi pemilik:</b> {reportTarget.report.reviewNote}
              </div>
            )}
            {modalErr && (
              <div className="text-xs bg-rose-50 border border-rose-200 text-rose-700 p-2.5 rounded-lg">{modalErr}</div>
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
              <span className="block text-xs font-medium text-[#59665f]">Perkembangan Anak *</span>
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
            <label className="flex items-center gap-2 text-xs text-[#4c5751] cursor-pointer">
              <input type="checkbox" name="submitAlso" defaultChecked className="accent-[#316e4d]" />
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
        </div>
      )}

      {/* Change Password Modal */}
      {pwOpen && (
        <div className="fixed inset-0 z-50 bg-black/30 backdrop-blur-[1px] flex items-center justify-center p-4">
          <form
            onSubmit={handleChangePw}
            className="w-full max-w-sm max-h-[90vh] overflow-y-auto bg-white rounded-2xl border border-[#E3E8E5] p-5 shadow-xl space-y-4"
          >
            <h2 className="text-[16px] font-bold text-[#141c18]">Ganti Kata Sandi</h2>
            {modalErr && (
              <div className="text-xs bg-rose-50 border border-rose-200 text-rose-700 p-2.5 rounded-lg">{modalErr}</div>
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
        </div>
      )}

      {/* Konfirmasi aksi destruktif/finansial */}
      {enrollModal && (
        <div className="fixed inset-0 z-50 bg-black/30 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="w-full max-w-md max-h-[90vh] overflow-y-auto bg-white rounded-2xl border border-[#E3E8E5] p-5 shadow-xl space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-[16px] font-bold text-[#141c18]">
                {enrollModal.mode === 'GROUP' ? 'Daftarkan ke Kelas Kelompok' : 'Daftarkan Les Privat'}
              </h2>
              <button type="button" onClick={() => setEnrollModal(null)} className="text-xs text-[#65716c] hover:underline cursor-pointer">
                Tutup
              </button>
            </div>
          <div className="mb-3 flex gap-2">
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

          <form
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
                      `${res.lessonsCreated > 0 ? `${fmtNum(res.lessonsCreated)} jadwal dibuat & ` : ''}siswa terdaftar${res.warnings?.length ? ` (${res.warnings[0]})` : ''}`,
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
                  }
                  setEnrollModal(null)
                  refreshAll()
                } catch (ex: unknown) {
                  setErr(errMsg(ex, 'Gagal mendaftarkan keikutsertaan'))
                }
              })
            }}
            className="space-y-3"
          >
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
                <div className="grid grid-cols-2 gap-3">
                  <NumberInput name="price" label="Harga Paket (Rp) *" required placeholder="800.000" />
                  <NumberInput name="total" label="Jumlah Pertemuan *" required defaultValue={4} />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <NumberInput name="feePerSession" label="Honor Guru / Sesi (Rp)" defaultValue={defaultFee(settings, 'PRIVATE')} />
                  <Input name="startTime" label="Jam Mulai *" type="time" defaultValue="16:00" required />
                </div>
                <div className="space-y-1">
                  <span className="block text-xs font-medium text-[#59665f]">Hari Rutin *</span>
                  <div className="flex flex-wrap gap-1">
                    {DAY_CHIPS.map((d) => {
                      const active = enrollDays.includes(d.value)
                      return (
                        <button
                          key={d.value}
                          type="button"
                          onClick={() =>
                            setEnrollDays((prev) =>
                              prev.includes(d.value) ? prev.filter((x) => x !== d.value) : [...prev, d.value],
                            )
                          }
                          className={`h-7 px-2 rounded-lg text-xs font-semibold border cursor-pointer ${
                            active ? 'bg-[#316e4d] text-white border-[#316e4d]' : 'bg-white border-[#cbd5cf] text-[#4C5751]'
                          }`}
                        >
                          {d.short}
                        </button>
                      )
                    })}
                  </div>
                </div>
              </>
            )}

            <div className="grid grid-cols-2 gap-3">
              <NumberInput name="discount" label="Diskon (Rp, opsional)" placeholder="0" />
              <Input name="discountNote" label="Catatan Diskon" placeholder="Kakak-beradik" />
            </div>
            <Input name="startDate" label="Mulai Tanggal (WIB)" type="date" defaultValue={wibTodayYMD(1)} />
            <div className="flex justify-end gap-2 pt-1">
              <Button type="button" variant="secondary" onClick={() => setEnrollModal(null)}>
                Batal
              </Button>
              <Button type="submit" disabled={!!busy.enrollStudent} loading={!!busy.enrollStudent}>
                Daftarkan &amp; Buat Jadwal
              </Button>
            </div>
          </form>
          </div>
        </div>
      )}

      {stopModal && (
        <div className="fixed inset-0 z-50 bg-black/30 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="w-full max-w-sm max-h-[90vh] overflow-y-auto bg-white rounded-2xl border border-[#E3E8E5] p-5 shadow-xl space-y-3">
            <h2 className="text-[16px] font-bold text-[#141c18]">Berhenti: {stopModal.studentName}</h2>
          <form
            onSubmit={async (e) => {
              e.preventDefault()
              const fd = new FormData(e.currentTarget)
              const quotaAction = String(fd.get('quotaAction') || 'FREEZE') as 'FORFEIT' | 'FREEZE' | 'REFUND'
              try {
                const res = await api.updateCycleStatus(stopModal.cycle.id, { status: 'STOPPED', quotaAction })
                const refundMsg = res.refundAmount > 0 ? ` · Refund prorata ${rp(res.refundAmount)}` : ''
                const archMsg = res.classArchived ? ' · Kelas diarsipkan otomatis' : ''
                notify(`Keikutsertaan dihentikan${refundMsg}${archMsg}`)
                setStopModal(null)
                refreshAll()
              } catch (ex: unknown) {
                setErr(errMsg(ex, 'Gagal menghentikan keikutsertaan'))
              }
            }}
            className="space-y-4"
          >
            <p className="text-xs text-[#65716c]">
              Paket: <b>{stopModal.cycle.name}</b> · Sisa kuota:{' '}
              <b>{fmtNum(Math.max(0, stopModal.cycle.total - stopModal.cycle.usedSlots))} pertemuan</b>. Siswa akan otomatis dikeluarkan dari sesi mendatang.
            </p>
            <Select name="quotaAction" label="Perlakuan Sisa Kuota" defaultValue="FREEZE">
              <option value="FREEZE">Bekukan (dapat dipakai lagi bila kembali)</option>
              <option value="FORFEIT">Hanguskan sisa kuota</option>
              <option value="REFUND">Refund prorata</option>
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
        </div>
      )}

      {transferCycleModal && (
        <div className="fixed inset-0 z-50 bg-black/30 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="w-full max-w-md max-h-[90vh] overflow-y-auto bg-white rounded-2xl border border-[#E3E8E5] p-5 shadow-xl space-y-3">
            <h2 className="text-[16px] font-bold text-[#141c18]">Pindah Kelas: {transferCycleModal.studentName}</h2>
            <p className="text-xs text-[#65716c]">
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
        </div>
      )}

      {bulkWaInvoicesOpen && (
        <div className="fixed inset-0 z-50 bg-black/30 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto bg-white rounded-2xl border border-[#E3E8E5] p-5 shadow-xl space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-[16px] font-bold text-[#141c18]">Ingatkan Tagihan via WhatsApp</h2>
              <button type="button" onClick={() => setBulkWaInvoicesOpen(false)} className="text-xs text-[#65716c] hover:underline cursor-pointer">
                Tutup
              </button>
            </div>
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
                    <div key={inv.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                      <div>
                        <p className="font-semibold text-[13px]">{inv.studentName} · {inv.guardianName}</p>
                        <p className="text-[#65716c] tabular">{inv.invoiceNo} · {rp(inv.amount)} · Tempo {fmtShortDate(inv.dueDate)}</p>
                      </div>
                      <a
                        href={href}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => setSentWaKeys((prev) => (prev.includes(key) ? prev : [...prev, key]))}
                        className={`inline-flex items-center h-8 px-3 rounded-xl font-semibold ${
                          sent ? 'bg-[#eaf3ee] text-[#316e4d]' : 'bg-[#316e4d] text-white'
                        }`}
                      >
                        {sent ? 'Sudah Dibuka ✓' : 'Buka WA'}
                      </a>
                    </div>
                  )
                })}
            </div>
          </div>
        </div>
      )}

      {bulkWaLessonsOpen && (
        <div className="fixed inset-0 z-50 bg-black/30 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto bg-white rounded-2xl border border-[#E3E8E5] p-5 shadow-xl space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-[16px] font-bold text-[#141c18]">Pengingat Sesi Besok</h2>
              <button type="button" onClick={() => setBulkWaLessonsOpen(false)} className="text-xs text-[#65716c] hover:underline cursor-pointer">
                Tutup
              </button>
            </div>
            <div className="divide-y divide-[#EEF2EF]">
              {lessons
                .filter((l) => l.status === 'SCHEDULED' && wibDateKey(l.startsAt) === wibTodayYMD(1))
                .map((l) => (
                  <div key={l.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                    <div>
                      <p className="font-semibold text-[13px]">{l.title}</p>
                      <p className="text-[#65716c] tabular">{fmtDate(l.startsAt)} · {l.teacherName} · {l.location}</p>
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
        </div>
      )}

      {confirmAction && (
        <div className="fixed inset-0 z-50 bg-black/30 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="w-full max-w-sm max-h-[90vh] overflow-y-auto bg-white rounded-2xl border border-[#E3E8E5] p-5 shadow-xl space-y-3">
            <h2 className="text-[16px] font-bold text-[#141c18]">{confirmAction.title}</h2>
            <p className="text-[13px] text-[#4C5751] leading-relaxed">{confirmAction.body}</p>
            {confirmErr && (
              <div className="text-xs bg-rose-50 border border-rose-200 text-rose-700 p-2.5 rounded-lg">{confirmErr}</div>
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
        </div>
      )}

      {/* Perpanjang paket siswa (owner) */}
      {renewTarget && (
        <div className="fixed inset-0 z-50 bg-black/30 backdrop-blur-[1px] flex items-center justify-center p-4">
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
                      ? `Paket ${renewTarget.studentName} diperpanjang & tagihan diterbitkan`
                      : `Paket ${renewTarget.studentName} diperpanjang`,
                  )
                  setRenewTarget(null)
                  refreshSome(['cycles','invoices','summary','audit'])
                } catch (ex: unknown) {
                  setModalErr(errMsg(ex, 'Gagal memperpanjang paket'))
                }
              })
            }}
            className="w-full max-w-sm max-h-[90vh] overflow-y-auto bg-white rounded-2xl border border-[#E3E8E5] p-5 shadow-xl space-y-3"
          >
            <h2 className="text-[16px] font-bold text-[#141c18]">Perpanjang Paket</h2>
            <div className="text-xs bg-[#F8FAF9] border border-[#E3E8E5] rounded-xl p-3 space-y-1">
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
              <p className="text-[#65716c] tabular">
                {renewTarget.cycle.feePerSession > 0
                  ? `Honor guru ${rp(renewTarget.cycle.feePerSession)}/siswa/sesi ikut disalin ke paket baru.`
                  : 'Paket ini skema honor lama; paket baru memakai nominal honor dari pengaturan.'}
              </p>
              <p className="text-[#65716c]">Paket baru dibuat dengan harga dan jumlah pertemuan yang sama.</p>
            </div>
            {modalErr && (
              <div className="text-xs bg-rose-50 border border-rose-200 text-rose-700 p-2.5 rounded-lg">{modalErr}</div>
            )}
            <label className="flex items-center gap-2 text-xs text-[#4c5751] cursor-pointer">
              <input type="checkbox" name="createInvoice" defaultChecked className="accent-[#316e4d]" />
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
        </div>
      )}

      {/* Duplikat sesi (owner) */}
      {duplicateTarget && (
        <div className="fixed inset-0 z-50 bg-black/30 backdrop-blur-[1px] flex items-center justify-center p-4">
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
            className="w-full max-w-sm max-h-[90vh] overflow-y-auto bg-white rounded-2xl border border-[#E3E8E5] p-5 shadow-xl space-y-3"
          >
            <h2 className="text-[16px] font-bold text-[#141c18]">Duplikat Sesi</h2>
            <p className="text-xs text-[#65716c]">
              <b>{duplicateTarget.title}</b> · semula {fmtDate(duplicateTarget.startsAt)}. Peserta dan pengaturan sesi
              disalin ke jadwal baru.
            </p>
            {modalErr && (
              <div className="text-xs bg-rose-50 border border-rose-200 text-rose-700 p-2.5 rounded-lg">{modalErr}</div>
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
        </div>
      )}

      {/* Edit pilihan paket (owner) */}
      {editingPackage && (
        <div className="fixed inset-0 z-50 bg-black/30 backdrop-blur-[1px] flex items-center justify-center p-4">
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
            className="w-full max-w-sm max-h-[90vh] overflow-y-auto bg-white rounded-2xl border border-[#E3E8E5] p-5 shadow-xl space-y-3"
          >
            <h2 className="text-[16px] font-bold text-[#141c18]">Edit Pilihan Paket</h2>
            {modalErr && (
              <div className="text-xs bg-rose-50 border border-rose-200 text-rose-700 p-2.5 rounded-lg">{modalErr}</div>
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
              <p className="text-[11px] text-[#65716c]">
                Berlaku untuk paket siswa baru dari pilihan ini; paket yang sudah berjalan tidak berubah.
              </p>
            </div>
            <label className="flex items-center gap-2 text-xs text-[#4c5751] cursor-pointer">
              <input type="checkbox" name="active" defaultChecked={editingPackage.active} className="accent-[#316e4d]" />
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
        </div>
      )}

      {/* Konfirmasi pelunasan paket (pilih metode) */}
      {confirmPayCycle && (
        <div className="fixed inset-0 z-50 bg-black/30 backdrop-blur-[1px] flex items-center justify-center p-4">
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
            className="w-full max-w-sm max-h-[90vh] overflow-y-auto bg-white rounded-2xl border border-[#E3E8E5] p-5 shadow-xl space-y-3"
          >
            <h2 className="text-[16px] font-bold text-[#141c18]">Konfirmasi Pelunasan Paket</h2>
            <p className="text-xs text-[#65716c]">
              {confirmPayCycle.studentName} · <b>{confirmPayCycle.name}</b> ({rp(confirmPayCycle.price)})
            </p>
            {modalErr && (
              <div className="text-xs bg-rose-50 border border-rose-200 text-rose-700 p-2.5 rounded-lg">{modalErr}</div>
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
        </div>
      )}

      {err && !loadError && (
        <div
          role="alert"
          className="fixed bottom-64 md:bottom-52 right-4 md:right-6 z-[80] flex items-start gap-2.5 bg-[#FEF2F2] text-[#B91C1C] text-sm font-medium pl-4 pr-2 py-3 rounded-xl shadow-2xl border border-[#FECACA] max-w-[calc(100vw-2rem)] w-[min(24rem,calc(100vw-2rem))]"
        >
          <span aria-hidden className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#DC2626] text-white text-[11px] font-bold">!</span>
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
        <div className="fixed bottom-36 md:bottom-24 right-4 md:right-6 z-[70] w-[min(24rem,calc(100vw-2rem))] bg-white border border-[#316e4d]/40 px-4 py-3 rounded-2xl shadow-2xl text-[13px] space-y-2">
          <p className="font-semibold text-[#141c18]">Tautan Portal Orang Tua</p>
          <a
            href={generatedLink}
            target="_blank"
            rel="noreferrer"
            className="block break-all font-semibold text-[#316e4d] underline"
          >
            {window.location.origin + generatedLink}
          </a>
          <p className="text-xs text-[#6b7a70]">Tautan permanen siswa ini; bisa ditampilkan dan dikirim ulang kapan saja.</p>
          <span className="flex flex-wrap gap-1.5">
            {pendingWaUrl && (
              <a
                href={pendingWaUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center h-8 px-3 rounded-xl text-xs font-semibold bg-[#EAF3EE] text-[#316e4d]"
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
          <span aria-hidden className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-500 text-[11px] font-bold">✓</span>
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

function SubTabBar({
  items,
  active,
  onChange,
}: {
  items: Array<{ id: string; label: string }>
  active: string
  onChange: (id: string) => void
}) {
  return (
    <div className="inline-flex flex-wrap gap-1.5 bg-white border border-[#E3E8E5] p-1 rounded-xl shadow-[0_1px_4px_rgba(17,24,39,0.03)]">
      {items.map((item) => {
        const isActive = active === item.id
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => onChange(item.id)}
            className={`px-3.5 py-1.5 rounded-lg text-[12.5px] font-semibold transition-colors cursor-pointer ${
              isActive
                ? 'bg-gradient-to-br from-[#316e4d] to-[#1f5137] text-white shadow-sm'
                : 'text-[#59665f] hover:bg-[#F4F8F5] hover:text-[#141c18]'
            }`}
          >
            {item.label}
          </button>
        )
      })}
    </div>
  )
}
