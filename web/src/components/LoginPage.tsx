import { useEffect, useState } from 'react'
import { BookOpen, Check, CircleAlert, Info, KeyRound } from 'lucide-react'
import { PasswordInput } from './ui'

const FIELD =
  'w-full h-[52px] px-4 bg-white border border-[#b9c6be] rounded-xl text-[16px] text-[#17231d] placeholder:text-[#5d6b63] transition-[border-color,box-shadow] hover:border-[#7f9187] focus:border-[#1f5d40] focus:shadow-[0_0_0_4px_rgba(31,93,64,0.16)] focus-visible:outline-none'

/** Keyboard HP terbuka: area yang terlihat jauh lebih pendek dari jendelanya. */
function useKeyboardOpen() {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    const view = window.visualViewport
    if (!view) return
    // Tinggi terbesar pada lebar yang sama; di sebagian Android jendela ikut memendek bersama keyboard.
    let width = view.width
    let tallest = view.height
    const measure = () => {
      if (view.scale > 1.05) return
      if (view.width !== width) {
        width = view.width
        tallest = view.height
      }
      tallest = Math.max(tallest, view.height)
      setOpen(tallest - view.height > 150)
    }
    view.addEventListener('resize', measure)
    return () => view.removeEventListener('resize', measure)
  }, [])
  return open
}

function Brand() {
  return (
    <div className="flex items-center gap-3 text-[17px] font-bold tracking-tight">
      <span className="grid h-10 w-10 place-items-center rounded-[11px] bg-white text-[#1f5d40] lg:h-9 lg:w-9 lg:rounded-[10px] lg:bg-[#1f5d40] lg:text-white">
        <BookOpen size={20} aria-hidden />
      </span>
      Bimbel Agape
    </div>
  )
}

export function LoginPage({
  busy,
  error,
  notice,
  onLogin,
}: {
  busy: boolean
  error: string
  notice: string
  onLogin: (email: string, password: string, remember: boolean) => void
}) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [remember, setRemember] = useState(false)
  const [showHelp, setShowHelp] = useState(false)
  const typing = useKeyboardOpen()

  return (
    <div className="flex min-h-dvh flex-col bg-[#1f5d40] text-[#17231d] lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.08fr)] lg:bg-white lg:p-4">
      {/* HP dan tablet: identitas di atas, formulir di lembar putih dalam jangkauan jempol. */}
      <div
        className={`relative min-h-[172px] flex-1 [@media(max-height:600px)]:min-h-[84px] overflow-hidden px-6 pt-[calc(22px+env(safe-area-inset-top))] text-white sm:px-10 lg:hidden ${
          typing ? 'hidden' : ''
        }`}
      >
        <div className="relative mx-auto max-w-[400px]">
          <Brand />
          <p className="mt-6 max-w-[320px] [@media(max-height:600px)]:hidden text-balance text-[25px] font-semibold leading-[1.18] tracking-[-0.025em]">
            Jadwal, absen, dan tagihan bimbel di satu tempat.
          </p>
          <div aria-hidden className="absolute inset-x-0 top-full select-none pt-7 [@media(max-height:600px)]:hidden">
            <AttendanceCard className="login-float w-full" />
          </div>
        </div>
      </div>

      <div
        className={`login-sheet relative flex flex-col bg-white px-6 pb-[calc(24px+env(safe-area-inset-bottom))] sm:px-10 lg:min-h-0 lg:py-6 ${
          typing ? 'flex-1 pt-3' : 'rounded-t-[28px] pt-7 max-lg:shadow-[0_-14px_40px_rgba(8,32,20,0.22)]'
        }`}
      >
        <div className="max-lg:hidden">
          <Brand />
        </div>

        <main className="mx-auto w-full max-w-[400px] lg:my-auto lg:pb-10 lg:pt-8">
          <h1 className={`font-bold leading-tight tracking-[-0.03em] lg:text-[34px] ${typing ? 'text-[22px]' : 'text-[28px]'}`}>
            Masuk
          </h1>
          <p className={`mt-1.5 text-[15.5px] text-[#5d6b63] lg:mt-2 lg:block lg:text-[16px] ${typing ? 'hidden' : ''}`}>
            Pakai akun yang dibuat pemilik bimbel.
          </p>

          {error ? (
            <Message tone="error">{error}</Message>
          ) : notice ? (
            <Message tone="info">{notice}</Message>
          ) : null}

          <form
            className={`lg:mt-7 ${typing ? 'mt-1.5' : 'mt-5'}`}
            onSubmit={(e) => {
              e.preventDefault()
              onLogin(email, password, remember)
            }}
          >
            <label htmlFor="login-email" className="mb-2 block text-[15px] font-semibold">
              Email
            </label>
            <input
              id="login-email"
              type="email"
              name="email"
              required
              // Di HP fokus otomatis langsung memunculkan keyboard dan menutupi halaman.
              autoFocus={window.matchMedia('(min-width: 1024px)').matches}
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="next"
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="nama@email.com"
              className={FIELD}
            />

            <label htmlFor="login-password" className="mb-2 mt-4 block text-[15px] font-semibold lg:mt-5">
              Kata sandi
            </label>
            <PasswordInput
              id="login-password"
              name="password"
              required
              autoComplete="current-password"
              enterKeyHint="go"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className={FIELD}
            />
            <div className="mt-2 flex items-center justify-between gap-3">
            <label className="flex min-h-11 cursor-pointer items-center gap-3 text-[15px]">
              <span className="relative grid h-[22px] w-[22px] shrink-0 place-items-center">
                <input
                  type="checkbox"
                  name="remember"
                  checked={remember}
                  onChange={(e) => setRemember(e.target.checked)}
                  className="peer h-full w-full cursor-pointer appearance-none rounded-md border border-[#7f9187] bg-white transition-colors checked:border-[#1f5d40] checked:bg-[#1f5d40]"
                />
                <Check
                  size={15}
                  strokeWidth={3}
                  aria-hidden
                  className="pointer-events-none absolute scale-50 text-white opacity-0 transition peer-checked:scale-100 peer-checked:opacity-100"
                />
              </span>
              Ingat saya
            </label>
              <button
                type="button"
                aria-expanded={showHelp}
                aria-controls="login-help"
                onClick={() => setShowHelp((v) => !v)}
                className="min-h-11 cursor-pointer rounded text-[15px] font-semibold text-[#1f5d40] hover:underline"
              >
                Lupa kata sandi?
              </button>
            </div>
            <div id="login-help" aria-live="polite">
              {showHelp && (
                <p className="mt-1 flex gap-2.5 rounded-xl bg-[#eff5f1] px-4 py-3 text-[15px] text-[#24402f]">
                  <KeyRound size={19} className="mt-0.5 shrink-0" aria-hidden />
                  Minta pemilik bimbel mengatur ulang kata sandimu di menu Guru & Admin.
                </p>
              )}
            </div>

            <button
              type="submit"
              disabled={busy}
              aria-busy={busy || undefined}
              className={`login-btn h-[54px] lg:mt-4 w-full cursor-pointer rounded-xl text-[16px] font-semibold text-white disabled:cursor-default disabled:opacity-70 ${typing ? 'mt-1' : 'mt-3'}`}
            >
              {busy ? 'Memproses…' : 'Masuk'}
            </button>
          </form>
        </main>
      </div>

      <Preview />
    </div>
  )
}

function Message({ tone, children }: { tone: 'error' | 'info'; children: string }) {
  const Icon = tone === 'error' ? CircleAlert : Info
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={`mt-4 flex gap-2.5 rounded-xl px-4 py-3 text-[15px] lg:mt-6 ${
        tone === 'error' ? 'bg-[#fdecea] text-[#8d2018]' : 'bg-[#e9f1f6] text-[#1d4257]'
      }`}
    >
      <Icon size={19} className="mt-0.5 shrink-0" aria-hidden />
      {children}
    </div>
  )
}

// Sample data only: this page is public, so it must never show real students.
const STUDENTS = [
  { name: 'Alya Putri', cls: 'Matematika SD 5', used: 7, total: 8, paid: true },
  { name: 'Bima Saputra', cls: 'Matematika SD 5', used: 2, total: 8, paid: false },
  { name: 'Dewi Lestari', cls: 'Privat IPA', used: 2, total: 4, paid: true },
  { name: 'Raka Pratama', cls: 'Bahasa Inggris SMP 8', used: 5, total: 8, paid: true },
  { name: 'Gita Maharani', cls: 'Matematika SD 5', used: 4, total: 8, paid: true },
  { name: 'Eka Wijaya', cls: 'Bahasa Inggris SMP 8', used: 6, total: 8, paid: true },
]
const ATTENDANCE = ['Alya Putri', 'Bima Saputra', 'Gita Maharani']

const initials = (name: string) => name.split(' ').map((w) => w[0]).join('')

function Avatar({ name }: { name: string }) {
  return (
    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#dbeae1] text-[13px] font-semibold text-[#17513a]">
      {initials(name)}
    </span>
  )
}

function AttendanceCard({ className }: { className: string }) {
  return (
    <div className={`rounded-[18px] bg-white p-5 text-[14.5px] text-[#17231d] shadow-[0_24px_60px_rgba(8,32,20,0.34)] ${className}`}>
      <div className="flex items-baseline justify-between">
        <span className="tabular text-[24px] font-bold tracking-tight">16.00</span>
        <span className="text-[13.5px] text-[#5d6b63]">Sari, Ruang 1</span>
      </div>
      <div className="mb-3 mt-0.5 text-[15.5px] font-semibold">Absen Matematika SD 5</div>
      {ATTENDANCE.map((name, i) => (
        <div key={name} className="flex h-[52px] items-center gap-3 border-t border-[#e9eeea]">
          <Avatar name={name} />
          <span className="font-medium">{name}</span>
          <span
            className="login-tick ml-auto flex items-center gap-1 rounded-md bg-[#dcefe4] px-2 py-1 text-[13.5px] font-semibold text-[#17513a]"
            style={{ animationDelay: `${700 + i * 260}ms` }}
          >
            <Check size={14} strokeWidth={3} /> Hadir
          </span>
        </div>
      ))}
    </div>
  )
}

function Preview() {
  return (
    <div
      aria-hidden
      className="relative hidden select-none overflow-hidden rounded-[26px] bg-[#1f5d40] text-white lg:block"
    >
      <p className="text-balance px-12 pt-14 text-[clamp(30px,2.7vw,42px)] font-semibold leading-[1.14] tracking-[-0.03em] xl:px-16">
        Jadwal, absen, dan tagihan bimbel di satu tempat.
      </p>

      <div className="login-rise absolute bottom-0 left-32 right-0 top-[250px] overflow-hidden rounded-tl-[20px] bg-[#f3f6f4] pl-6 pt-6 text-[#17231d] xl:left-44">
        <div className="mb-4 text-[18px] font-bold tracking-tight">Siswa</div>
        <div className="w-full min-w-[560px] overflow-hidden rounded-tl-[14px] border border-[#e0e7e2] bg-white">
          {STUDENTS.map((s) => (
            <div key={s.name} className="flex h-[74px] items-center gap-3 border-b border-[#e9eeea] px-4 text-[14.5px]">
              <Avatar name={s.name} />
              <div className="w-[165px]">
                <div className="font-semibold">{s.name}</div>
                <div className="text-[13.5px] text-[#5d6b63]">{s.cls}</div>
              </div>
              <div className="w-[130px]">
                <div className="tabular">
                  {s.used} dari {s.total}
                </div>
                <div className="mt-1.5 h-[7px] overflow-hidden rounded bg-[#e3eae6]">
                  <div
                    className={`h-full ${s.total - s.used <= 1 ? 'bg-[#d98324]' : 'bg-[#2f7d57]'}`}
                    style={{ width: `${(s.used / s.total) * 100}%` }}
                  />
                </div>
              </div>
              <span
                className={`ml-3 2xl:ml-auto whitespace-nowrap rounded-md px-2.5 py-1 text-[13.5px] font-semibold ${
                  s.paid ? 'bg-[#dcefe4] text-[#17513a]' : 'bg-[#fbe3c4] text-[#7c4306]'
                }`}
              >
                {s.paid ? 'Lunas' : 'Belum lunas'}
              </span>
            </div>
          ))}
        </div>
      </div>

      <AttendanceCard className="login-float absolute bottom-12 left-12 w-[318px] xl:left-16" />
    </div>
  )
}
