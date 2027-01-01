import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  ArrowRightLeft,
  Bell,
  BookOpen,
  CalendarPlus,
  CalendarX,
  Check,
  ChevronDown,
  ClipboardList,
  CreditCard,
  FilePenLine,
  FileText,
  UserPlus,
  Wallet,
  ChevronRight,
  KeyRound,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  X,
  type LucideIcon,
} from 'lucide-react'
import type { AppNotification, NotificationList } from '../api'
import { fmtNum, WIB_TZ, wibDateKey, wibTodayYMD } from './ui'

export interface NavEntry {
  label: string
  icon: LucideIcon
  active: boolean
  badge?: number
  onClick: () => void
}
export interface NavGroup {
  title: string
  items: NavEntry[]
}
export interface SearchResult {
  key: string
  label: string
  sub: string
  onPick: () => void
}
interface Account {
  name: string
  role: string
  loggingOut: boolean
  onPassword: () => void
  onLogout: () => void
}

const COLLAPSE_KEY = 'bimbel_sidebar_collapsed'

const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join('')

/** Tombol dengan panel melayang; tertutup lewat Escape, klik di luar, atau setelah memilih isi. */
function Popover({
  label,
  trigger,
  triggerClass,
  panelClass,
  children,
}: {
  label: string
  trigger: ReactNode
  triggerClass: string
  panelClass: string
  children: (close: () => void) => ReactNode
}) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      setOpen(false)
      button.current?.focus()
    }
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div ref={root} className="relative">
      <button
        ref={button}
        type="button"
        aria-label={label}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={`cursor-pointer ${triggerClass}`}
      >
        {trigger}
      </button>
      {open && (
        <div
          className={`absolute z-50 rounded-2xl border border-[#dfe6e1] bg-white p-1.5 text-[#17231d] shadow-[0_16px_40px_rgba(16,33,25,0.18)] ${panelClass}`}
        >
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  )
}

function AccountItems({ account, close }: { account: Account; close: () => void }) {
  const item = 'flex h-11 w-full cursor-pointer items-center gap-3 rounded-[10px] px-3 text-[14.5px] font-medium'
  return (
    <>
      <button
        type="button"
        onClick={() => {
          close()
          account.onPassword()
        }}
        className={`${item} hover:bg-[#f1f5f2]`}
      >
        <KeyRound size={18} aria-hidden /> Ganti Sandi
      </button>
      <button
        type="button"
        disabled={account.loggingOut}
        onClick={() => {
          close()
          account.onLogout()
        }}
        className={`${item} text-[#8d2018] hover:bg-[#fdecea]`}
      >
        <LogOut size={18} aria-hidden /> Keluar
      </button>
    </>
  )
}

function Avatar({ name }: { name: string }) {
  return (
    <span
      aria-hidden
      className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[#d5ebdf] text-[14px] font-bold text-[#17513a]"
    >
      {initialsOf(name)}
    </span>
  )
}

function Logo() {
  return (
    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-linear-to-b from-[#3d9a6c] to-[#23704c] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.22)]">
      <BookOpen size={21} aria-hidden />
    </span>
  )
}

export function Sidebar({ title, groups }: { title: string; groups: NavGroup[] }) {
  const [collapsed, setCollapsed] = useState(() => {
    const saved = localStorage.getItem(COLLAPSE_KEY)
    return saved === null ? window.innerWidth < 1024 : saved === '1'
  })
  const toggle = () => {
    localStorage.setItem(COLLAPSE_KEY, collapsed ? '0' : '1')
    setCollapsed(!collapsed)
  }

  return (
    <aside
      className={`glass sticky top-4 z-30 my-4 ml-4 hidden h-[calc(100dvh-32px)] shrink-0 flex-col rounded-[26px] px-3 text-[#2b3a32] transition-[width] duration-200 motion-reduce:transition-none md:flex ${
        collapsed ? 'w-[72px]' : 'w-[236px]'
      }`}
    >
      <div className={`flex items-center gap-3 pb-3 pt-4 ${collapsed ? 'justify-center' : 'px-2'}`}>
        <Logo />
        {!collapsed && (
          <span className="line-clamp-2 min-w-0 flex-1 text-[17px] font-bold leading-tight tracking-tight text-[#17231d]">
            {title}
          </span>
        )}
      </div>

      <nav aria-label="Menu utama" className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1 py-2">
        {groups.map((group, i) => (
          <div key={group.title} className={i > 0 ? 'mt-4' : ''}>
            {collapsed ? (
              i > 0 && <div className="mx-3 mb-4 border-t border-[#17402c]/15" />
            ) : (
              <div className="px-3.5 pb-1.5 text-[13.5px] text-[#4a5a51]">{group.title}</div>
            )}
            {group.items.map((item) => {
              const Icon = item.icon
              return (
                <button
                  key={item.label}
                  type="button"
                  aria-current={item.active ? 'page' : undefined}
                  aria-label={collapsed ? item.label : undefined}
                  title={collapsed ? item.label : undefined}
                  onClick={item.onClick}
                  className={`relative mb-1 flex h-[44px] w-full cursor-pointer items-center gap-3 rounded-full text-left text-[15px] transition-colors ${
                    collapsed ? 'justify-center' : 'px-3.5'
                  } ${
                    item.active
                      ? 'bg-linear-to-b from-[#2b7a54] to-[#1f5d40] font-semibold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.25),0_6px_16px_rgba(31,93,64,0.28)]'
                      : 'font-medium hover:bg-white/70'
                  }`}
                >
                  <Icon size={19} aria-hidden className="shrink-0" />
                  {!collapsed && item.label}
                  {!!item.badge &&
                    (collapsed ? (
                      <span className="absolute right-1.5 top-1.5 h-2.5 w-2.5 rounded-full border-2 border-white bg-[#c96a10]" />
                    ) : (
                      <span className="tabular ml-auto rounded-full bg-[#ffd9a0] px-2 py-px text-[13px] font-bold text-[#4d2a03]">
                        {fmtNum(item.badge)}
                      </span>
                    ))}
                </button>
              )
            })}
          </div>
        ))}
      </nav>

      <button
        type="button"
        onClick={toggle}
        aria-label={collapsed ? 'Lebarkan menu' : 'Ciutkan menu'}
        title={collapsed ? 'Lebarkan menu' : undefined}
        className={`mb-3 mt-2 flex h-11 shrink-0 cursor-pointer items-center gap-3 rounded-full text-[14.5px] font-medium text-[#4a5a51] transition-colors hover:bg-white/70 hover:text-[#17231d] ${
          collapsed ? 'justify-center' : 'px-3.5'
        }`}
      >
        {collapsed ? <PanelLeftOpen size={19} aria-hidden /> : <PanelLeftClose size={19} aria-hidden />}
        {!collapsed && 'Ciutkan menu'}
      </button>
    </aside>
  )
}

/** Menu bawah di HP: paling banyak lima tombol. Halaman selebihnya ada di lembar "Menu". */
export function PhoneNav({ groups, primary }: { groups: NavGroup[]; primary: string[] }) {
  const sheet = useRef<HTMLDialogElement>(null)
  const [open, setOpen] = useState(false)
  const all = groups.flatMap((g) => g.items)
  const fits = all.length <= 5
  const bar = fits ? all : primary.flatMap((label) => all.filter((item) => item.label === label))
  const rest = groups
    .map((g) => ({ ...g, items: g.items.filter((item) => !bar.includes(item)) }))
    .filter((g) => g.items.length > 0)
  const restItems = rest.flatMap((g) => g.items)
  const restBadge = restItems.reduce((a, item) => a + (item.badge || 0), 0)

  useEffect(() => {
    if (!open) return
    sheet.current?.showModal()
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = overflow
    }
  }, [open])

  const tab = (label: string, Icon: LucideIcon, active: boolean, badge: number, onClick: () => void, menu = false) => (
    <button
      key={label}
      type="button"
      onClick={onClick}
      aria-current={active && !menu ? 'page' : undefined}
      aria-haspopup={menu ? 'dialog' : undefined}
      aria-label={badge ? `${label}, ${fmtNum(badge)} perlu tindakan` : label}
      className={`flex min-h-[62px] min-w-0 flex-1 cursor-pointer flex-col items-center justify-center gap-0.5 text-[12px] ${
        active ? 'font-bold text-[#17513a]' : 'font-medium text-[#2b3a32]'
      }`}
    >
      <span className={`relative grid h-[30px] w-12 place-items-center rounded-full transition-colors ${active ? 'bg-[#cfe6d9]' : ''}`}>
        <Icon size={21} aria-hidden />
        {badge > 0 && (
          <span className="absolute -top-0.5 left-[29px] grid h-[18px] min-w-[18px] place-items-center rounded-full bg-[#d3281e] px-1 text-[11px] font-bold text-white">
            {badge > 99 ? '99+' : badge}
          </span>
        )}
      </span>
      <span className="max-w-full truncate">{label}</span>
    </button>
  )

  return (
    <>
      <nav
        aria-label="Menu utama"
        className="phone-nav glass fixed inset-x-6 bottom-[calc(16px+env(safe-area-inset-bottom))] z-40 mx-auto flex max-w-[420px] rounded-[26px] px-1.5 md:hidden"
      >
        {bar.map((item) => tab(item.label, item.icon, item.active, item.badge || 0, item.onClick))}
        {!fits && tab('Menu', Menu, restItems.some((item) => item.active), restBadge, () => setOpen(true), true)}
      </nav>
      {open && (
        <dialog
          ref={sheet}
          aria-label="Menu lainnya"
          onClose={() => setOpen(false)}
          onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()}
          className="phone-sheet fixed inset-x-0 bottom-0 top-auto m-0 w-full max-w-none rounded-t-[26px] bg-white p-0 text-[#17231d] backdrop:bg-black/35 md:hidden"
        >
          <div className="max-h-[80dvh] overflow-y-auto px-4 pb-[calc(20px+env(safe-area-inset-bottom))] pt-3">
            <div className="flex items-center justify-between pl-2">
              <h2 className="text-[18px] font-bold tracking-tight">Menu</h2>
              <button
                type="button"
                aria-label="Tutup menu"
                onClick={() => sheet.current?.close()}
                className="grid h-11 w-11 cursor-pointer place-items-center rounded-full text-[#4a5a51]"
              >
                <X size={21} aria-hidden />
              </button>
            </div>
            {rest.map((group) => (
              <section key={group.title} className="mt-2">
                <h3 className="px-2 pb-1 pt-2 text-[14px] text-[#5d6b63]">{group.title}</h3>
                {group.items.map((item) => {
                  const Icon = item.icon
                  return (
                    <button
                      key={item.label}
                      type="button"
                      aria-current={item.active ? 'page' : undefined}
                      onClick={() => {
                        sheet.current?.close()
                        item.onClick()
                      }}
                      className={`flex min-h-[56px] w-full cursor-pointer items-center gap-3.5 rounded-2xl px-2 text-left text-[16px] ${
                        item.active ? 'bg-[#e6f2eb] font-semibold text-[#17513a]' : 'font-medium active:bg-[#f1f7f3]'
                      }`}
                    >
                      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#e6f2eb] text-[#17513a]">
                        <Icon size={20} aria-hidden />
                      </span>
                      <span className="flex-1">{item.label}</span>
                      {!!item.badge && (
                        <span className="rounded-full bg-[#ffd9a0] px-2 py-px text-[13.5px] font-bold text-[#4d2a03]">
                          {fmtNum(item.badge)}
                        </span>
                      )}
                      <ChevronRight size={18} aria-hidden className="text-[#7d8c84]" />
                    </button>
                  )
                })}
              </section>
            ))}
          </div>
        </dialog>
      )}
    </>
  )
}

const NOTICE_LOOK: Record<string, { icon: LucideIcon; tone: string }> = {
  INVOICE_PROOF: { icon: CreditCard, tone: 'bg-[#e2f1e8] text-[#1f5d40]' },
  REPORT_SUBMITTED: { icon: FileText, tone: 'bg-[#eaedfb] text-[#3b4aa0]' },
  REPORT_APPROVED: { icon: Check, tone: 'bg-[#e2f1e8] text-[#1f5d40]' },
  REPORT_REVISION: { icon: FilePenLine, tone: 'bg-[#fdf0dc] text-[#8a4b06]' },
  LESSON_CANCELLED: { icon: CalendarX, tone: 'bg-[#fdecea] text-[#a32a20]' },
  LESSON_SCHEDULED: { icon: CalendarPlus, tone: 'bg-[#e2f1e8] text-[#1f5d40]' },
  LESSONS_TRANSFERRED: { icon: ArrowRightLeft, tone: 'bg-[#eaedfb] text-[#3b4aa0]' },
  PAYOUT: { icon: Wallet, tone: 'bg-[#e2f1e8] text-[#1f5d40]' },
  EXAM_SCORE: { icon: ClipboardList, tone: 'bg-[#eaedfb] text-[#3b4aa0]' },
  EXAM_APPROVED: { icon: Check, tone: 'bg-[#e2f1e8] text-[#1f5d40]' },
  ENROLL: { icon: UserPlus, tone: 'bg-[#e2f1e8] text-[#1f5d40]' },
}

/** "Baru saja", "5 menit lalu", "2 jam lalu", "Kemarin 16.20", "Sen, 22 Des". */
function noticeTime(iso: string) {
  const mins = Math.floor((Date.now() - new Date(iso).getTime()) / 60000)
  const key = wibDateKey(iso)
  const today = wibTodayYMD()
  const clock = new Date(iso).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', timeZone: WIB_TZ })
  if (mins < 1) return 'Baru saja'
  if (mins < 60) return `${mins} menit lalu`
  if (key === today) return `${Math.floor(mins / 60)} jam lalu`
  const yesterday = new Date(Date.parse(today + 'T00:00:00Z') - 86400000).toISOString().slice(0, 10)
  if (key === yesterday) return `Kemarin ${clock}`
  return new Date(iso).toLocaleDateString('id-ID', { weekday: 'short', day: 'numeric', month: 'short', timeZone: WIB_TZ })
}

function NoticeBell({
  data,
  onOpen,
  onReadAll,
}: {
  data: NotificationList
  onOpen: (n: AppNotification) => void
  onReadAll: () => void
}) {
  const { items, unread } = data
  const today = wibTodayYMD()
  const firstOlder = items.findIndex((n) => wibDateKey(n.createdAt) !== today)
  return (
    <Popover
      label={unread > 0 ? `Notifikasi, ${unread} belum dibaca` : 'Notifikasi'}
      triggerClass="glass relative grid h-11 w-11 place-items-center md:h-12 md:w-12 rounded-full text-[#2b3a32] transition-colors hover:text-[#1f5d40]"
      panelClass="-right-14 top-[calc(100%+8px)] w-[min(360px,calc(100vw-24px))] md:right-0 md:w-[380px] max-h-[min(72vh,600px)] overflow-y-auto overscroll-contain"
      trigger={
        <>
          <Bell size={20} aria-hidden />
          {unread > 0 && (
            <span className="tabular absolute -right-1 -top-1 grid h-[19px] min-w-[19px] md:h-[21px] md:min-w-[21px] place-items-center rounded-full bg-[#d3281e] px-1 text-[12px] font-bold text-white">
              {unread > 9 ? '9+' : unread}
            </span>
          )}
        </>
      }
    >
      {(close) => (
        <>
          <div className="flex min-h-[44px] items-center justify-between gap-3 pl-3 pr-1">
            <span className="text-[15px] font-bold">Notifikasi</span>
            {unread > 0 && (
              <button
                type="button"
                onClick={onReadAll}
                className="min-h-[40px] cursor-pointer rounded-lg px-2 text-[13.5px] font-semibold text-[#1f5d40] hover:bg-[#eaf3ee]"
              >
                Tandai semua dibaca
              </button>
            )}
          </div>
          {items.length === 0 && <p className="px-3 pb-3 text-[14.5px] text-[#5d6b63]">Belum ada notifikasi.</p>}
          {items.map((n, i) => {
            const look = NOTICE_LOOK[n.kind] ?? { icon: Bell, tone: 'bg-[#eaf0ec] text-[#46544c]' }
            const Icon = look.icon
            const fresh = !n.readAt
            const group = i === 0 && firstOlder !== 0 ? 'Hari ini' : i === firstOlder ? 'Sebelumnya' : ''
            return (
              <div key={n.id}>
                {group && <div className="px-3 pb-1 pt-2 text-[12.5px] font-semibold text-[#6b7a71]">{group}</div>}
                <button
                  type="button"
                  onClick={() => {
                    close()
                    onOpen(n)
                  }}
                  className={`flex w-full cursor-pointer items-start gap-3 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-[#eef4f0] ${
                    fresh ? 'bg-[#f3f8f5]' : ''
                  }`}
                >
                  <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-[10px] ${look.tone}`}>
                    <Icon size={18} aria-hidden />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className={`block text-[14px] leading-[1.4] text-[#141c18] ${fresh ? '' : 'text-[#3b4a42]'}`}>
                      {n.actor && <b className="font-semibold">{n.actor}</b>} {n.verb}
                      {n.subject && (
                        <>
                          {' '}
                          <b className="font-semibold">{n.subject}</b>
                        </>
                      )}
                      {n.extra && <span className="text-[#5d6b63]"> {n.extra}</span>}
                    </span>
                    <span className="mt-0.5 block text-[12.5px] text-[#6b7a71]">{noticeTime(n.createdAt)}</span>
                  </span>
                  {fresh && <span aria-label="Belum dibaca" className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-[#2e8b5e]" />}
                </button>
              </div>
            )
          })}
        </>
      )}
    </Popover>
  )
}

export function TopBar({
  title,
  query,
  onQuery,
  results,
  notifications,
  onOpenNotification,
  onReadAllNotifications,
  account,
  searchHint = 'Cari siswa, jadwal, atau tagihan…',
}: {
  title: string
  query: string
  onQuery: (v: string) => void
  results: SearchResult[]
  notifications: NotificationList
  onOpenNotification: (n: AppNotification) => void
  onReadAllNotifications: () => void
  account: Account
  searchHint?: string
}) {
  // Di HP pencarian cukup satu ikon, supaya bar atas tidak memakan dua baris.
  const [searching, setSearching] = useState(false)
  const closeSearch = () => {
    onQuery('')
    setSearching(false)
  }
  return (
    <header className="glass-fade sticky top-0 z-20 px-4 pb-2 pt-[calc(8px+env(safe-area-inset-top))] md:px-6 md:pb-2 md:pt-4">
      <div className="flex items-center gap-2 md:gap-2.5">
        <span className={`${searching ? 'hidden' : 'flex'} min-w-0 flex-1 items-center gap-2.5 md:hidden`}>
          <Logo />
          <span className="truncate text-[16.5px] font-bold tracking-tight">{title}</span>
        </span>
        <div className={`${searching ? '' : 'max-md:hidden'} min-w-0 flex-1 md:mr-auto md:max-w-[480px]`}>
          <SearchBox
            key={searching ? 'open' : 'idle'}
            hint={searchHint}
            autoFocus={searching}
            query={query}
            onQuery={onQuery}
            results={results.map((r) => ({
              ...r,
              onPick: () => {
                r.onPick()
                setSearching(false)
              },
            }))}
          />
        </div>
        <button
          type="button"
          aria-label={searching ? 'Tutup pencarian' : 'Cari'}
          onClick={() => (searching ? closeSearch() : setSearching(true))}
          className="glass grid h-11 w-11 shrink-0 cursor-pointer place-items-center rounded-full text-[#2b3a32] md:hidden"
        >
          {searching ? <X size={20} aria-hidden /> : <Search size={20} aria-hidden />}
        </button>
        <div className={`${searching ? 'max-md:hidden' : ''} flex shrink-0 items-center gap-2.5`}>
        <NoticeBell data={notifications} onOpen={onOpenNotification} onReadAll={onReadAllNotifications} />
        <Popover
          label={`Akun ${account.name}`}
          triggerClass="glass flex h-11 items-center gap-2.5 rounded-full p-px md:h-12 md:p-[3px] text-left md:pr-4"
          panelClass="right-0 top-[calc(100%+8px)] w-[224px]"
          trigger={
            <>
              <Avatar name={account.name} />
              <span className="hidden max-w-[170px] md:block">
                <span className="block truncate text-[14.5px] font-semibold leading-tight">{account.name}</span>
                <span className="block text-[13px] leading-tight text-[#4a5a51]">{account.role}</span>
              </span>
              <ChevronDown size={16} aria-hidden className="hidden shrink-0 text-[#4a5a51] md:block" />
            </>
          }
        >
          {(close) => (
            <>
              <div className="px-3 pb-1.5 pt-2 md:hidden">
                <div className="truncate text-[15px] font-semibold">{account.name}</div>
                <div className="text-[13.5px] text-[#5d6b63]">{account.role}</div>
              </div>
              <AccountItems account={account} close={close} />
            </>
          )}
        </Popover>
        </div>
      </div>
    </header>
  )
}

function SearchBox({
  query,
  onQuery,
  results,
  autoFocus,
  hint = 'Cari siswa, jadwal, atau tagihan…',
}: {
  query: string
  onQuery: (v: string) => void
  results: SearchResult[]
  autoFocus: boolean
  hint?: string
}) {
  return (
    <div className="relative">
      <Search size={19} aria-hidden className="absolute left-4 top-1/2 z-10 -translate-y-1/2 text-[#4a5a51]" />
      <input
        type="search"
        autoFocus={autoFocus}
        aria-label={hint.replace(/…$/, "")}
        value={query}
        onChange={(e) => onQuery(e.target.value)}
        onKeyDown={(e) => e.key === 'Escape' && onQuery('')}
        placeholder={hint}
        className="glass h-12 w-full rounded-full pl-12 pr-4 text-[16px] text-[#17231d] placeholder:text-[#4a5a51] md:text-[15px]"
      />
      {query.trim() && (
        <div className="absolute left-0 right-0 top-[56px] z-50 overflow-hidden rounded-2xl border border-[#dfe6e1] bg-white shadow-[0_16px_40px_rgba(16,33,25,0.18)]">
          {results.length === 0 ? (
            <div className="px-4 py-3 text-[14.5px] text-[#5d6b63]">Tidak ada hasil untuk &ldquo;{query}&rdquo;</div>
          ) : (
            results.map((r) => (
              <button
                key={r.key}
                type="button"
                onClick={r.onPick}
                className="w-full cursor-pointer border-b border-[#e9eeea] px-4 py-2.5 text-left last:border-b-0 hover:bg-[#f1f5f2]"
              >
                <div className="text-[15px] font-semibold text-[#17231d]">{r.label}</div>
                <div className="text-[13.5px] text-[#5d6b63]">{r.sub}</div>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  )
}
