export interface User {
  id: string
  name: string
  email: string
  role: 'OWNER' | 'ADMIN' | 'TEACHER'
  active: boolean
  phone: string
  subjects: string
}

export interface Settings {
  id: string
  name: string
  groupPercent: number
  privatePercent: number
  groupFee: number
  privateFee: number
  maxMakeups: number | null
  minNoticeHours: number | null
  linkDays: number | null
  durationMinutes: number | null
  makeupAbsencePolicy: 'REOPEN' | 'FORFEIT' | null
  bankInfo: string
  adminWhatsapp: string
}

export interface DashboardSummary {
  activeStudents: number
  activeTeachers: number
  scheduledLessons: number
  pendingReports: number
  unpaidFees: number
  openMakeups: number
}

export interface Student {
  id: string
  name: string
  level: string
  school: string
  guardianName: string
  guardianPhone: string
  address: string
  notes: string
  curriculum?: 'NASIONAL' | 'INTERNASIONAL'
  isTrial?: boolean
  active: boolean
  activeCycles?: number
}

export interface Cycle {
  id: string
  studentId: string
  studentName?: string
  name: string
  service: 'GROUP' | 'PRIVATE'
  price: number
  discount?: number
  discountNote?: string
  total: number
  teacherPercent: number
  feePerSession: number
  maxMakeups: number
  minNoticeHours: number
  makeupAbsencePolicy: string
  startsAt: string
  paidAt: string | null
  paymentMethod: string
  paymentReference: string
  usedSlots: number
  remainingSlots?: number
  pendingMakeups: number
  state: string
  classId?: string | null
  scheduleId?: string | null
  teacherId?: string | null
  teacherName?: string
  daysOfWeek?: number[]
  startTime?: string
  status?: 'ACTIVE' | 'PAUSED' | 'STOPPED' | 'COMPLETED'
  quotaAction?: '' | 'FORFEIT' | 'FREEZE' | 'REFUND'
  stoppedAt?: string | null
  refundAmount: number
  refundPaidAt?: string | null
}

export interface OpenMakeup {
  id: string
  cycleId: string
  studentName: string
  cycleName: string
  teacherId: string | null
  durationMinutes: number
  location: string
  grantedAt: string
}

export interface ClassSchedule {
  id: string
  classId: string
  label: string
  teacherId: string
  teacherName?: string
  daysOfWeek: number[]
  startTime: string
  durationMinutes: number
  capacity: number
  priceOverride?: number | null
  feeOverride?: number | null
  active: boolean
  memberCount: number
}

export interface ClassGroup {
  id: string
  name: string
  subject: string
  service: 'GROUP' | 'PRIVATE'
  location: string
  curriculum?: 'NASIONAL' | 'INTERNASIONAL'
  price: number
  totalSessions: number
  feePerSession: number
  isIntensive?: boolean
  archived: boolean
  active: boolean
  memberCount: number
  schedules?: ClassSchedule[]
}

export interface EnrollResult {
  cycle: Cycle
  invoice?: Invoice
  lessonsCreated: number
  warnings?: string[]
}

export interface CycleStatusResult {
  status: 'ACTIVE' | 'PAUSED' | 'STOPPED' | 'COMPLETED'
  remainingSlots: number
  refundAmount: number
  classArchived: boolean
  invoicesCancelled: number
  invoiceCreated: boolean
  lessonsRestored: number
  warnings?: string[] | null
}

export interface PackageTemplate {
  id: string
  name: string
  service: 'GROUP' | 'PRIVATE'
  price: number
  discount?: number
  discountNote?: string
  total: number
  feePerSession: number
  active: boolean
}

export interface Lesson {
  id: string
  title: string
  classId: string | null
  className?: string
  teacherId: string
  teacherName?: string
  startsAt: string
  endsAt: string
  location: string
  status: 'SCHEDULED' | 'COMPLETED' | 'CANCELLED'
  cancellationReason: string | null
  participantCount?: number
  heldCount?: number
}

export interface Participation {
  id: string
  lessonId: string
  cycleId: string
  studentId?: string
  studentName?: string
  guardianPhone?: string
  cycleName?: string
  attendance: 'PRESENT' | 'ABSENT' | null
  notifiedAt: string | null
  absenceReason: string
  makeupId: string | null
  paid?: boolean
  attendanceLocked?: boolean
  service?: 'GROUP' | 'PRIVATE'
  minNoticeHours: number
}

export interface Report {
  id: string
  participationId: string
  authorId: string
  authorName?: string
  studentName?: string
  lessonTitle?: string
  lessonStartsAt?: string
  version: number
  status: 'DRAFT' | 'SUBMITTED' | 'REVISION' | 'APPROVED'
  topic: string
  understanding: string
  progress: string
  difficulty: string
  nextSteps: string
  reviewNote: string
}

export interface Fee {
  id: string
  teacherId: string
  teacherName?: string
  studentName?: string
  lessonTitle?: string
  cycleId?: string
  cycleName?: string
  cycleCompleted?: boolean
  amount: number
  earnedAt: string
  payoutId: string | null
}

export interface Payout {
  id: string
  teacherId: string
  teacherName?: string
  amount: number
  paidAt: string
  reference: string
  feeCount?: number
}

export interface ParentLink {
  id: string
  studentId: string
  studentName?: string
  guardianName?: string
  token?: string
  version: number
  expiresAt: string
  revokedAt: string | null
  createdAt: string
}

export interface AvailabilitySlot {
  id?: string
  teacherId: string
  teacherName?: string
  dayOfWeek: number // 0=Minggu..6=Sabtu
  startTime: string // "HH:mm"
  endTime: string // "HH:mm"
  note: string
}

/** Kejadian untuk satu pengguna; dibaca: [actor] verb [subject] extra. */
export interface AppNotification {
  id: string
  kind: string
  actor: string
  verb: string
  subject: string
  extra: string
  link: '' | 'lesson' | 'lessons' | 'invoice' | 'honor' | 'scores' | 'student'
  linkId: string
  createdAt: string
  readAt: string | null
}

export interface NotificationList {
  items: AppNotification[]
  unread: number
}

export interface AuditEvent {
  id: string
  actorName?: string
  action: string
  entityId: string
  detail: string
  createdAt: string
}

export interface Invoice {
  id: string
  invoiceNo: string
  cycleId: string
  cycleName?: string
  studentId: string
  studentName?: string
  guardianName?: string
  guardianPhone?: string
  amount: number
  dueDate: string
  status: 'UNPAID' | 'PAID' | 'CANCELLED'
  paymentInfo: string
  notes: string
  paidAt: string | null
  proofUploadedAt?: string | null
  createdAt: string
}

export interface Announcement {
  id: string
  title: string
  body: string
  active: boolean
  createdBy: string
  authorName?: string
  createdAt: string
}

export interface ExamScore {
  id: string
  studentId: string
  studentName?: string
  examType: 'ULANGAN' | 'UTS' | 'UAS' | 'TRY_OUT'
  subject: string
  score: number
  examDate: string
  note: string
  status: 'PENDING' | 'APPROVED'
  authorId: string
  authorName?: string
  approvedAt?: string | null
  createdAt: string
}

export class ApiError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) },
    ...init,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    if (res.status === 401 && !path.startsWith('/api/auth/login')) {
      window.dispatchEvent(new CustomEvent('bimbel:unauthorized'))
    }
    throw new ApiError(data.error || `HTTP ${res.status}`, res.status)
  }
  return data as T
}

export const api = {
  me: () => req<{ user: User }>('/api/auth/me'),
  login: (email: string, password: string, remember: boolean) =>
    req<{ user: User }>('/api/auth/login', { method: 'POST', body: JSON.stringify({ email, password, remember }) }),
  logout: () => req('/api/auth/logout', { method: 'POST' }),
  dashboard: () => req<DashboardSummary>('/api/dashboard'),
  notifications: () => req<NotificationList>('/api/notifications'),
  /** Tanpa ids: tandai semua dibaca. */
  readNotifications: (ids: string[] = []) =>
    req('/api/notifications/read', { method: 'POST', body: JSON.stringify({ ids }) }),
  settings: () => req<Settings>('/api/settings'),
  updateSettings: (body: Partial<Settings>) =>
    req<Settings>('/api/settings', { method: 'PUT', body: JSON.stringify(body) }),
  users: () => req<User[]>('/api/users'),
  createTeacher: (body: { name: string; email: string; password: string; phone: string; subjects: string; role?: 'TEACHER' | 'ADMIN' }) =>
    req<User>('/api/users', { method: 'POST', body: JSON.stringify(body) }),
  updateTeacher: (id: string, body: { name: string; phone: string; subjects: string; active: boolean }) =>
    req<{ status: string }>(`/api/users/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  resetUserPassword: (id: string, newPassword: string) =>
    req<{ status: string }>(`/api/users/${id}/password`, { method: 'PUT', body: JSON.stringify({ newPassword }) }),
  transferTeacherLessons: (fromTeacherId: string, body: { toTeacherId: string; deactivate: boolean }) =>
    req<{ transferred: number }>(`/api/users/${fromTeacherId}/transfer-lessons`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  students: () => req<Student[]>('/api/students'),
  studentDetail: (id: string) =>
    req<{ student: Student; cycles: Cycle[]; makeups: unknown[]; parentLinks: ParentLink[] }>(`/api/students/${id}`),
  createStudent: (body: Partial<Student>) =>
    req<Student>('/api/students', { method: 'POST', body: JSON.stringify(body) }),
  createTrialStudent: (body: {
    name: string
    level: string
    school?: string
    curriculum?: string
    guardianName: string
    guardianPhone: string
    teacherId?: string
    startsAt?: string
    location?: string
  }) => req<{ student: Student; lesson?: Lesson }>('/api/students/trial', { method: 'POST', body: JSON.stringify(body) }),
  updateStudent: (id: string, body: Partial<Student>) =>
    req<{ status: string }>(`/api/students/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  cycles: (studentId = '') => req<Cycle[]>(`/api/cycles${studentId ? `?studentId=${studentId}` : ''}`),
  createCycle: (body: Record<string, unknown>) =>
    req<Cycle>('/api/cycles', { method: 'POST', body: JSON.stringify(body) }),
  createCycleWithInvoice: (body: { cycle: Record<string, unknown>; dueDate?: string }) =>
    req<{ cycle: Cycle; invoice: Invoice }>('/api/cycles/with-invoice', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  wizardRegister: (body: {
    student: Partial<Student>
    enrollment: {
      classId?: string
      scheduleId?: string
      teacherId?: string
      name?: string
      price?: number
      total?: number
      feePerSession?: number
      daysOfWeek?: number[]
      startTime?: string
      durationMinutes?: number
    }
    createInvoice: boolean
    invoiceDueDate?: string
    createParentLink: boolean
  }) =>
    req<{ student: Student; cycle: Cycle; invoice?: Invoice; parentLink?: ParentLink; lessonsCreated: number; warnings?: string[] | null }>(
      '/api/wizard/register',
      { method: 'POST', body: JSON.stringify(body) },
    ),
  markCyclePaid: (id: string, method: string, reference: string) =>
    req(`/api/cycles/${id}/pay`, { method: 'POST', body: JSON.stringify({ method, reference }) }),
  renewCycle: (id: string, body: { createInvoice: boolean; dueDate?: string }) =>
    req<{ cycle: Cycle; invoice?: Invoice; lessonsScheduled: number; warnings?: string[] | null }>(`/api/cycles/${id}/renew`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updateCycleStatus: (id: string, body: { status: 'ACTIVE' | 'PAUSED' | 'STOPPED' | 'COMPLETED'; quotaAction?: 'FORFEIT' | 'FREEZE' | 'REFUND' }) =>
    req<CycleStatusResult>(`/api/cycles/${id}/status`, { method: 'POST', body: JSON.stringify(body) }),
  markRefundPaid: (id: string) => req(`/api/cycles/${id}/refund-paid`, { method: 'POST' }),
  makeups: () => req<OpenMakeup[]>('/api/makeups'),
  scheduleMakeup: (id: string, body: { teacherId: string; startsAt: string; durationMinutes: number; location: string }) =>
    req<{ lesson: Lesson; warnings?: string[] | null }>(`/api/makeups/${id}/schedule`, { method: 'POST', body: JSON.stringify(body) }),
  transferCycleClass: (id: string, body: { toClassId: string; toScheduleId: string }) =>
    req<{ remainingSlots: number }>(`/api/cycles/${id}/transfer-class`, { method: 'POST', body: JSON.stringify(body) }),
  enrollStudent: (body: {
    studentId: string
    classId?: string
    scheduleId?: string
    teacherId?: string
    name?: string
    price?: number
    total?: number
    feePerSession?: number
    daysOfWeek?: number[]
    startTime?: string
    durationMinutes?: number
    location?: string
    startDate?: string
    discount?: number
    discountNote?: string
    createInvoice?: boolean
  }) => req<EnrollResult>('/api/enrollments', { method: 'POST', body: JSON.stringify(body) }),
  classes: () => req<ClassGroup[]>('/api/classes'),
  createClass: (body: Record<string, unknown>) =>
    req<ClassGroup>('/api/classes', { method: 'POST', body: JSON.stringify(body) }),
  addClassSchedule: (
    classId: string,
    body: {
      label: string
      teacherId: string
      daysOfWeek: number[]
      startTime: string
      durationMinutes?: number
      capacity?: number
    },
  ) =>
    req<{ schedule: ClassSchedule; warnings?: string[] }>(`/api/classes/${classId}/schedules`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updateClassSchedule: (
    classId: string,
    scheduleId: string,
    body: {
      label: string
      teacherId: string
      daysOfWeek: number[]
      startTime: string
      durationMinutes?: number
      capacity?: number
      priceOverride?: number | null
      feeOverride?: number | null
    },
  ) =>
    req<{ schedule: ClassSchedule; warnings?: string[]; lessonsMoved: number }>(
      `/api/classes/${classId}/schedules/${scheduleId}`,
      { method: 'PUT', body: JSON.stringify(body) },
    ),
  deleteClassSchedule: (classId: string, scheduleId: string) =>
    req(`/api/classes/${classId}/schedules/${scheduleId}`, { method: 'DELETE' }),
  renewClassCycles: (classId: string) =>
    req<{ renewed: number; skipped: number; unscheduled: number }>(`/api/classes/${classId}/renew-all`, { method: 'POST' }),
  classMembers: (classId: string) =>
    req<Array<{ id: string; studentId: string; studentName: string; level: string; active: boolean }>>(
      `/api/classes/${classId}/members`,
    ),
  addClassMember: (classId: string, studentId: string) =>
    req(`/api/classes/${classId}/members`, { method: 'POST', body: JSON.stringify({ studentId }) }),
  addClassMembersBulk: (classId: string, studentIds: string[]) =>
    req<{ added: number; skipped: number }>(`/api/classes/${classId}/members/bulk`, {
      method: 'POST',
      body: JSON.stringify({ studentIds }),
    }),
  removeClassMember: (classId: string, studentId: string) =>
    req(`/api/classes/${classId}/members/${studentId}`, { method: 'DELETE' }),
  packages: () => req<PackageTemplate[]>('/api/packages'),
  createPackage: (body: Partial<PackageTemplate>) =>
    req<PackageTemplate>('/api/packages', { method: 'POST', body: JSON.stringify(body) }),
  updatePackage: (
    id: string,
    body: { name: string; service: 'GROUP' | 'PRIVATE'; price: number; total: number; feePerSession?: number; active: boolean },
  ) => req<PackageTemplate>(`/api/packages/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  lessons: () => req<Lesson[]>('/api/lessons'),
  lessonDetail: (id: string) =>
    req<{ lesson: Lesson; participants: Participation[]; reports: Report[] }>(`/api/lessons/${id}`),
  createLesson: (body: Record<string, unknown>) =>
    req<{ lessons: Lesson[]; warnings?: string[] }>('/api/lessons', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updateLesson: (id: string, body: Record<string, unknown>) =>
    req<{ status: string; warnings?: string[] }>(`/api/lessons/${id}`, {
      method: 'PUT',
      body: JSON.stringify(body),
    }),
  cancelLesson: (id: string, reason: string) =>
    req(`/api/lessons/${id}/cancel`, { method: 'POST', body: JSON.stringify({ reason }) }),
  deleteLesson: (id: string) => req(`/api/lessons/${id}`, { method: 'DELETE' }),
  holidayCancel: (body: { startDate: string; endDate: string; classId?: string; reason: string }) =>
    req<{ cancelled: number; rescheduled: number; warnings?: string[] | null }>('/api/lessons/holiday', { method: 'POST', body: JSON.stringify(body) }),
  duplicateLesson: (id: string, startsAt: string) =>
    req<{ lesson: Lesson; warnings?: string[] }>(`/api/lessons/${id}/duplicate`, {
      method: 'POST',
      body: JSON.stringify({ startsAt }),
    }),
  availability: () => req<AvailabilitySlot[]>('/api/availability'),
  saveAvailability: (body: {
    teacherId?: string
    slots: Array<{ dayOfWeek: number; startTime: string; endTime: string; note: string }>
  }) =>
    req<AvailabilitySlot[]>('/api/availability', { method: 'PUT', body: JSON.stringify(body) }),
  addParticipant: (lessonId: string, cycleId: string) =>
    req(`/api/lessons/${lessonId}/participants`, { method: 'POST', body: JSON.stringify({ cycleId }) }),
  finalizeAttendance: (id: string, entries: Array<{ participationId: string; attendance: 'PRESENT' | 'ABSENT'; absenceReason?: string }>) =>
    req(`/api/lessons/${id}/attendance`, { method: 'POST', body: JSON.stringify({ entries }) }),
  finishLesson: (
    id: string,
    body: {
      entries: Array<{ participationId: string; attendance: 'PRESENT' | 'ABSENT'; absenceReason?: string; notifiedAt?: string | null }>
      reports: Array<{
        participationId: string
        topic: string
        progress: string
        understanding: string
        difficulty: string
        nextSteps: string
      }>
      submit: boolean
      actualTeacherId?: string
    },
  ) => req(`/api/lessons/${id}/finish`, { method: 'POST', body: JSON.stringify(body) }),
  reports: () => req<Report[]>('/api/reports'),
  saveReport: (body: Record<string, unknown>) =>
    req<Report>('/api/reports', { method: 'POST', body: JSON.stringify(body) }),
  copyClassTopic: (lessonId: string, topic: string) =>
    req<{ copied: number }>('/api/reports/copy-topic', { method: 'POST', body: JSON.stringify({ lessonId, topic }) }),
  submitReport: (id: string) => req(`/api/reports/${id}/submit`, { method: 'POST' }),
  reviewReport: (id: string, decision: 'APPROVED' | 'REVISION', note: string) =>
    req(`/api/reports/${id}/review`, { method: 'POST', body: JSON.stringify({ decision, note }) }),
  approveAllReports: (lessonId = '') =>
    req<{ approved: number }>('/api/reports/approve-all', { method: 'POST', body: JSON.stringify({ lessonId }) }),
  fees: () => req<Fee[]>('/api/fees'),
  payouts: () => req<Payout[]>('/api/payouts'),
  createPayout: (teacherId: string, reference: string, feeIds?: string[]) =>
    req<Payout>('/api/payouts', { method: 'POST', body: JSON.stringify({ teacherId, reference, feeIds }) }),
  parentLinks: () => req<ParentLink[]>('/api/parent-links'),
  createParentLink: (studentId: string) =>
    req<{ token: string; link: ParentLink }>(`/api/students/${studentId}/parent-links`, { method: 'POST' }),
  rotateParentLink: (studentId: string) =>
    req<{ token: string; link: ParentLink }>(`/api/students/${studentId}/parent-link/rotate`, { method: 'POST' }),
  revokeParentLink: (linkId: string) => req(`/api/parent-links/${linkId}/revoke`, { method: 'POST' }),
  parentPortal: (token: string) =>
    req<{ bimbelName: string; student: Student; cycles: Cycle[]; reports: Report[]; expiresAt: string }>(`/api/p/${token}`),
  audit: () => req<AuditEvent[]>('/api/audit'),
  invoices: (status = '') => req<Invoice[]>(`/api/invoices${status ? `?status=${status}` : ''}`),
  createInvoice: (body: { cycleId: string; dueDate?: string; paymentInfo?: string; notes?: string }) =>
    req<Invoice>('/api/invoices', { method: 'POST', body: JSON.stringify(body) }),
  markInvoicePaid: (id: string, method: string, reference: string) =>
    req(`/api/invoices/${id}/pay`, { method: 'POST', body: JSON.stringify({ method, reference }) }),
  cancelInvoice: (id: string) => req(`/api/invoices/${id}/cancel`, { method: 'POST' }),
  announcements: () => req<Announcement[]>('/api/announcements'),
  createAnnouncement: (body: { title: string; body: string }) =>
    req<Announcement>('/api/announcements', { method: 'POST', body: JSON.stringify(body) }),
  deleteAnnouncement: (id: string) => req(`/api/announcements/${id}`, { method: 'DELETE' }),
  examScores: (studentId = '') =>
    req<ExamScore[]>(`/api/exam-scores${studentId ? `?studentId=${studentId}` : ''}`),
  createExamScore: (body: {
    studentId: string
    examType: 'ULANGAN' | 'UTS' | 'UAS' | 'TRY_OUT'
    subject: string
    score: number
    examDate: string
    note: string
  }) => req<ExamScore>('/api/exam-scores', { method: 'POST', body: JSON.stringify(body) }),
  approveExamScore: (id: string) => req(`/api/exam-scores/${id}/approve`, { method: 'POST' }),
  deleteExamScore: (id: string) => req(`/api/exam-scores/${id}`, { method: 'DELETE' }),
}
