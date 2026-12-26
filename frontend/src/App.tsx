import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import {
  ArrowDownLeft, ArrowLeftRight, ArrowRight, ArrowUpRight, Bell, Check, ChevronDown,
  CircleHelp, CreditCard, Download, Eye, EyeOff, Landmark, LayoutDashboard, LoaderCircle,
  LogOut, Menu, MoreHorizontal, Plus, Search, ShieldCheck, Sparkles, TrendingUp, Wallet, X,
} from 'lucide-react'

const API = '/api'
type User = { id: string; name: string; email: string; role: string }
type Account = { id: string; account_number: string; balance: string; currency: string; created_at: string }
type Transaction = {
  id: string; transaction_type: 'deposit' | 'withdrawal' | 'transfer_in' | 'transfer_out'
  status: string; amount: string; description: string; counterparty_account_id?: string | null; created_at: string
}
type Session = { access_token: string; user: User; account: Account | null }
type Operation = 'deposit' | 'withdraw' | 'transfer'

async function request<T>(path: string, token?: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers)
  if (options.body) headers.set('Content-Type', 'application/json')
  if (token) headers.set('Authorization', `Bearer ${token}`)
  const response = await fetch(`${API}${path}`, { ...options, headers })
  if (!response.ok) {
    const payload = await response.json().catch(() => ({ detail: 'Something went wrong. Please try again.' }))
    throw new Error(payload.detail ?? `Request failed (${response.status})`)
  }
  return response.json() as Promise<T>
}

function money(value: string | number, currency = 'USD') {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(Number(value))
}

function Icon({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <span className={`icon ${className}`}>{children}</span>
}

export default function App() {
  const [session, setSession] = useState<Session | null>(() => {
    try { return JSON.parse(localStorage.getItem('quantplux-session') || 'null') as Session | null } catch { return null }
  })
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login')
  const [user, setUser] = useState<User | null>(session?.user ?? null)
  const [account, setAccount] = useState<Account | null>(session?.account ?? null)
  const [transactions, setTransactions] = useState<Transaction[]>([])
  const [adminData, setAdminData] = useState<Record<string, unknown> | null>(null)
  const [loading, setLoading] = useState(Boolean(session))
  const [pageLoading, setPageLoading] = useState(false)
  const [error, setError] = useState('')
  const [authBusy, setAuthBusy] = useState(false)
  const [operation, setOperation] = useState<Operation | null>(null)
  const [notice, setNotice] = useState('')
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('all')
  const [showBalance, setShowBalance] = useState(true)
  const [mobileNav, setMobileNav] = useState(false)
  const token = session?.access_token

  const refresh = useCallback(async () => {
    if (!session) return
    setPageLoading(true)
    try {
      if (session.user.role === 'admin') {
        const [admin, list] = await Promise.all([
          request<Record<string, unknown>>('/admin/dashboard', session.access_token),
          request<Transaction[]>('/transactions?limit=50', session.access_token),
        ])
        setAdminData(admin)
        setTransactions(list)
      } else {
        const [currentAccount, list] = await Promise.all([
          request<Account>('/accounts/me', session.access_token),
          request<Transaction[]>('/transactions?limit=50', session.access_token),
        ])
        setAccount(currentAccount)
        setTransactions(list)
        const updated = { ...session, account: currentAccount }
        localStorage.setItem('quantplux-session', JSON.stringify(updated))
      }
      setError('')
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to load your dashboard.'
      if (message.includes('sign in')) signOut()
      else setError(message)
    } finally {
      setPageLoading(false)
      setLoading(false)
    }
  }, [session])

  useEffect(() => { if (session) void refresh() }, [session?.access_token, refresh])

  function signOut() {
    localStorage.removeItem('quantplux-session')
    setSession(null); setUser(null); setAccount(null); setTransactions([]); setAdminData(null)
  }

  async function handleAuth(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setAuthBusy(true); setError('')
    try {
      const path = authMode === 'register' ? '/auth/register' : '/auth/login'
      const body = authMode === 'register'
        ? { name: String(form.get('name')), email: String(form.get('email')), password: String(form.get('password')) }
        : { email: String(form.get('email')), password: String(form.get('password')) }
      const result = await request<Session>(path, undefined, { method: 'POST', body: JSON.stringify(body) })
      localStorage.setItem('quantplux-session', JSON.stringify(result))
      setSession(result); setUser(result.user); setAccount(result.account)
    } catch (err) { setError(err instanceof Error ? err.message : 'Unable to authenticate.') }
    finally { setAuthBusy(false) }
  }

  async function runOperation(kind: Operation, amount: string, description: string, recipient: string) {
    if (!token) return
    const route = kind === 'withdraw' ? 'withdraw' : kind
    const body = kind === 'transfer'
      ? { amount, description: description || undefined, recipient_account_number: recipient }
      : { amount, description: description || undefined }
    await request(`/transactions/${route}`, token, { method: 'POST', body: JSON.stringify(body) })
    await refresh()
    setOperation(null)
    setNotice(kind === 'transfer' ? 'Transfer sent successfully.' : `${kind === 'deposit' ? 'Deposit' : 'Withdrawal'} completed successfully.`)
    window.setTimeout(() => setNotice(''), 3800)
  }

  async function downloadStatement() {
    try {
      const response = await fetch(`${API}/transactions/statement`, { headers: { Authorization: `Bearer ${token}` } })
      if (!response.ok) throw new Error('Unable to download your statement.')
      const url = URL.createObjectURL(await response.blob())
      const link = document.createElement('a')
      link.href = url; link.download = 'quantplux-statement.csv'; link.click()
      URL.revokeObjectURL(url)
    } catch (err) { setError(err instanceof Error ? err.message : 'Unable to download your statement.') }
  }

  const isAdmin = user?.role === 'admin'
  const visibleTransactions = useMemo(() => transactions.filter((item) => {
    const matchesType = filter === 'all' || item.transaction_type.startsWith(filter)
    const matchesQuery = `${item.description} ${item.transaction_type} ${item.status}`.toLowerCase().includes(query.toLowerCase())
    return matchesType && matchesQuery
  }), [transactions, filter, query])

  if (!session || !user) return <AuthScreen mode={authMode} setMode={setAuthMode} onSubmit={handleAuth} busy={authBusy} error={error} />
  if (loading) return <div className="loading-screen"><div className="brand-mark"><Landmark size={21} /></div><LoaderCircle className="spin" size={22} /><span>Preparing your dashboard</span></div>

  return (
    <div className="app-shell">
      {mobileNav && <button className="scrim" aria-label="Close navigation" onClick={() => setMobileNav(false)} />}
      <aside className={`sidebar ${mobileNav ? 'sidebar-open' : ''}`}>
        <a className="brand" href="#" onClick={(event) => event.preventDefault()}><span className="brand-mark"><Landmark size={19} /></span><span>quantplux<span className="brand-period">.</span></span></a>
        <div className="workspace-label">WORKSPACE</div>
        <nav className="side-nav">
          <button className="side-link active" onClick={() => setMobileNav(false)}><LayoutDashboard size={17} /> Overview</button>
          {!isAdmin && <button className="side-link" onClick={() => { setOperation('transfer'); setMobileNav(false) }}><ArrowLeftRight size={17} /> Transfers</button>}
          {!isAdmin && <button className="side-link" onClick={downloadStatement}><CreditCard size={17} /> Statements</button>}
          {isAdmin && <button className="side-link" onClick={() => setMobileNav(false)}><ShieldCheck size={17} /> Admin overview</button>}
        </nav>
        <div className="sidebar-bottom">
          <div className="help-card"><div className="help-icon"><CircleHelp size={17} /></div><strong>Need a hand?</strong><span>We’re here whenever you need us.</span><button onClick={() => setNotice('For this demo, please contact support@quantplux.example.')}>Get support <ArrowRight size={14} /></button></div>
          <button className="profile-row" onClick={signOut}><div className="avatar">{user.name.split(' ').map((part) => part[0]).slice(0, 2).join('').toUpperCase()}</div><div className="profile-meta"><strong>{user.name}</strong><span>{isAdmin ? 'Administrator' : 'Personal account'}</span></div><LogOut className="logout-icon" size={16} /></button>
        </div>
      </aside>

      <main className="main-panel">
        <header className="topbar">
          <button className="mobile-menu" aria-label="Open menu" onClick={() => setMobileNav(true)}><Menu size={21} /></button>
          <div className="breadcrumbs">Workspace <span>/</span> <strong>Overview</strong></div>
          <div className="topbar-right"><span className="live-status"><span /> All systems normal</span><button className="icon-button notification" aria-label="Notifications" onClick={() => setNotice('You’re all caught up.')}><Bell size={18} /><i /></button><div className="top-avatar">{user.name[0].toUpperCase()}</div></div>
        </header>

        <div className="content">
          {notice && <div className="toast"><Check size={16} />{notice}<button onClick={() => setNotice('')} aria-label="Dismiss"><X size={15} /></button></div>}
          {error && <div className="inline-error"><CircleHelp size={16} />{error}<button onClick={() => setError('')} aria-label="Dismiss"><X size={15} /></button></div>}
          <section className="welcome-row"><div><div className="eyebrow"><Sparkles size={13} /> YOUR FINANCIAL HOME</div><h1>{isAdmin ? 'Admin overview' : `Good ${greeting()}, ${user.name.split(' ')[0]}`}</h1><p>{isAdmin ? 'A clear view across your Quantplux community.' : 'Here’s what’s happening with your money today.'}</p></div>{!isAdmin && <div className="welcome-actions"><button className="button button-outline" onClick={downloadStatement}><Download size={16} /> Statement</button><button className="button button-dark" onClick={() => setOperation('transfer')}><ArrowLeftRight size={16} /> Send money</button></div>}</section>

          {isAdmin ? <AdminDashboard data={adminData} transactions={transactions} /> : (
            <>
              <section className="metrics-grid">
                <div className="balance-card">
                  <div className="balance-top"><span>Total balance</span><button className="balance-eye" onClick={() => setShowBalance(!showBalance)} aria-label={showBalance ? 'Hide balance' : 'Show balance'}>{showBalance ? <Eye size={16} /> : <EyeOff size={16} />}</button><span className="account-chip"><span /> Checking account</span></div>
                  <div className="balance-amount">{showBalance ? money(account?.balance ?? '0', account?.currency) : '••••••••'}</div>
                  <div className="account-number">Account ending in <strong>{account?.account_number.slice(-4) ?? '••••'}</strong><button onClick={() => { if (account?.account_number) { void navigator.clipboard.writeText(account.account_number); setNotice('Account number copied.') } }}>Copy full number</button></div>
                  <div className="balance-glow" />
                </div>
                <div className="metric-card"><div className="metric-heading"><span>Money in</span><Icon className="metric-icon mint"><ArrowDownLeft size={18} /></Icon></div><strong>{money(transactions.filter((item) => ['deposit', 'transfer_in'].includes(item.transaction_type)).reduce((sum, item) => sum + Number(item.amount), 0))}</strong><span className="metric-foot">Across recent activity</span><div className="mini-bars">{[31, 45, 35, 60, 43, 74, 50, 82, 56, 69, 49, 94].map((height, index) => <i key={index} style={{ height: `${height}%` }} />)}</div></div>
                <div className="metric-card"><div className="metric-heading"><span>Money out</span><Icon className="metric-icon peach"><ArrowUpRight size={18} /></Icon></div><strong>{money(transactions.filter((item) => ['withdrawal', 'transfer_out'].includes(item.transaction_type)).reduce((sum, item) => sum + Number(item.amount), 0))}</strong><span className="metric-foot">Across recent activity</span><div className="mini-bars peach-bars">{[62, 45, 73, 39, 56, 47, 68, 39, 76, 51, 63, 40].map((height, index) => <i key={index} style={{ height: `${height}%` }} />)}</div></div>
              </section>

              <section className="quick-actions">
                <div className="section-heading"><div><h2>Quick actions</h2><p>Move money in just a few taps.</p></div></div>
                <div className="action-grid">
                  <button className="action-card" onClick={() => setOperation('deposit')}><span className="action-icon action-mint"><Plus size={19} /></span><span><strong>Add money</strong><small>Deposit to your account</small></span><ArrowRight size={17} className="action-arrow" /></button>
                  <button className="action-card" onClick={() => setOperation('transfer')}><span className="action-icon action-blue"><ArrowLeftRight size={19} /></span><span><strong>Transfer</strong><small>Send to an account</small></span><ArrowRight size={17} className="action-arrow" /></button>
                  <button className="action-card" onClick={() => setOperation('withdraw')}><span className="action-icon action-peach"><ArrowUpRight size={19} /></span><span><strong>Withdraw</strong><small>Move money out</small></span><ArrowRight size={17} className="action-arrow" /></button>
                </div>
              </section>
            </>
          )}

          <section className="transactions-section">
            <div className="section-heading transaction-heading"><div><h2>{isAdmin ? 'Recent activity' : 'Recent transactions'}</h2><p>{isAdmin ? 'Latest activity across all accounts.' : 'A little history goes a long way.'}</p></div><button className="text-link" onClick={downloadStatement}>Download statement <ArrowRight size={15} /></button></div>
            <div className="transaction-controls"><div className="search-box"><Search size={16} /><input aria-label="Search transactions" placeholder="Search transactions" value={query} onChange={(event) => setQuery(event.target.value)} /><kbd>⌘ K</kbd></div><label className="filter-select"><span className="sr-only">Filter transaction type</span><select value={filter} onChange={(event) => setFilter(event.target.value)}><option value="all">All activity</option><option value="deposit">Deposits</option><option value="withdrawal">Withdrawals</option><option value="transfer">Transfers</option></select><ChevronDown size={15} /></label><button className="more-button" aria-label="More transaction options" onClick={() => setNotice('All transactions are shown in your downloadable statement.')}><MoreHorizontal size={19} /></button></div>
            <TransactionList transactions={visibleTransactions} currency={account?.currency} isAdmin={isAdmin} />
            {pageLoading && <div className="refresh-indicator"><LoaderCircle className="spin" size={15} /> Updating your activity</div>}
          </section>
          <footer className="footer"><span>© 2026 Quantplux Financial, Inc.</span><span>Built for your peace of mind <span className="footer-heart">✳</span></span></footer>
        </div>
      </main>
      {operation && <OperationModal type={operation} onClose={() => setOperation(null)} onSubmit={runOperation} balance={account?.balance ?? '0.00'} />}
    </div>
  )
}

function greeting() {
  const hour = new Date().getHours()
  return hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening'
}

function AuthScreen({ mode, setMode, onSubmit, busy, error }: {
  mode: 'login' | 'register'; setMode: (mode: 'login' | 'register') => void
  onSubmit: (event: FormEvent<HTMLFormElement>) => void; busy: boolean; error: string
}) {
  const [visible, setVisible] = useState(false)
  return <div className="auth-page"><div className="auth-left"><a className="brand auth-brand" href="#" onClick={(event) => event.preventDefault()}><span className="brand-mark"><Landmark size={19} /></span><span>quantplux<span className="brand-period">.</span></span></a><div className="auth-story"><div className="story-kicker"><span /> BANKING, THOUGHTFULLY DONE</div><h1>A better kind<br />of <em>balance.</em></h1><p>Money should move at the speed of life. Meet banking that feels refreshingly human.</p><div className="story-proof"><div className="proof-avatars"><i>J</i><i>M</i><i>A</i><i>+</i></div><span><strong>Made for real life.</strong><br />Trusted by our growing community.</span></div></div><div className="auth-decoration decoration-one" /><div className="auth-decoration decoration-two" /><div className="auth-side-footer"><span>SIMULATED BANKING FOR EVERYDAY LIFE</span><span>Member FDIC · Equal Housing Lender</span></div></div><div className="auth-right"><div className="auth-form-wrap"><div className="auth-mobile-brand"><Landmark size={19} /> quantplux<span>.</span></div><div className="auth-eyebrow">WELCOME {mode === 'login' ? 'BACK' : 'ABOARD'}</div><h2>{mode === 'login' ? 'Good to see you.' : 'Let’s get you started.'}</h2><p className="auth-subtitle">{mode === 'login' ? 'Sign in to pick up right where you left off.' : 'Create your personal account in just a moment.'}</p><form className="auth-form" onSubmit={onSubmit}>{mode === 'register' && <label>Full name<span className="input-wrap"><input name="name" placeholder="How should we call you?" autoComplete="name" minLength={2} required /></span></label>}<label>Email address<span className="input-wrap"><input name="email" type="email" placeholder="you@example.com" autoComplete="email" required /></span></label><label>Password<span className="input-wrap"><input name="password" type={visible ? 'text' : 'password'} placeholder={mode === 'register' ? 'At least 8 characters' : 'Your password'} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} minLength={mode === 'register' ? 8 : undefined} required /><button type="button" className="password-toggle" onClick={() => setVisible(!visible)} aria-label={visible ? 'Hide password' : 'Show password'}>{visible ? <EyeOff size={16} /> : <Eye size={16} />}</button></span></label>{error && <div className="auth-error"><CircleHelp size={15} />{error}</div>}<button className="button button-dark auth-submit" type="submit" disabled={busy}>{busy ? <><LoaderCircle size={17} className="spin" /> One moment…</> : <>{mode === 'login' ? 'Sign in to Quantplux' : 'Create your account'}<ArrowRight size={16} /></>}</button></form><div className="auth-switch">{mode === 'login' ? <>New around here? <button onClick={() => setMode('register')}>Create an account</button></> : <>Already have an account? <button onClick={() => setMode('login')}>Sign in</button></>}</div><div className="auth-security"><ShieldCheck size={16} /><span>256-bit encryption <i /> Your information stays yours</span></div></div><div className="auth-legal">A smarter way to keep your money moving <span>·</span> <a href="https://www.consumerfinance.gov/" target="_blank" rel="noreferrer">Privacy & security</a></div></div></div>
}

function TransactionList({ transactions, currency, isAdmin }: { transactions: Transaction[]; currency?: string; isAdmin: boolean }) {
  if (!transactions.length) return <div className="empty-transactions"><div className="empty-icon"><Wallet size={22} /></div><strong>No transactions just yet</strong><span>Your recent account activity will show up here.</span></div>
  return <div className="transaction-table"><div className="table-head"><span>TRANSACTION</span><span>DATE</span><span>STATUS</span><span className="amount-col">AMOUNT</span></div>{transactions.map((item) => {
    const incoming = ['deposit', 'transfer_in'].includes(item.transaction_type)
    const title = item.description || item.transaction_type.replace('_', ' ')
    const subtitle = isAdmin ? `${item.transaction_type.replace('_', ' ')} · ${item.id.slice(0, 8)}` : ({
      deposit: 'Money added to your account', withdrawal: 'Money withdrawn from your account',
      transfer_in: 'Received into your account', transfer_out: 'Sent from your account',
    }[item.transaction_type])
    return <div className="table-row" key={item.id}><div className="transaction-name"><span className={`transaction-icon ${incoming ? 'incoming' : 'outgoing'}`}>{incoming ? <ArrowDownLeft size={17} /> : <ArrowUpRight size={17} />}</span><span><strong>{title}</strong><small>{subtitle}</small></span></div><span className="transaction-date">{new Date(item.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}<small>{new Date(item.created_at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}</small></span><span><span className={`status-badge ${item.status}`}><i />{item.status}</span></span><span className={`amount-cell ${incoming ? 'positive' : ''}`}>{incoming ? '+' : '−'}{money(item.amount, currency)}</span></div>
  })}</div>
}

function AdminDashboard({ data, transactions }: { data: Record<string, unknown> | null; transactions: Transaction[] }) {
  if (!data) return <div className="admin-wait"><LoaderCircle className="spin" size={18} /> Loading platform metrics</div>
  const stats = [
    { label: 'Total customers', value: String(data.total_customers ?? 0), icon: <ShieldCheck size={18} />, color: 'mint' },
    { label: 'Accounts opened', value: String(data.total_accounts ?? 0), icon: <CreditCard size={18} />, color: 'blue' },
    { label: 'Funds in accounts', value: money(String(data.total_balance ?? 0)), icon: <Wallet size={18} />, color: 'peach' },
    { label: 'Transactions', value: String(data.total_transactions ?? 0), icon: <TrendingUp size={18} />, color: 'violet' },
  ]
  return <section className="admin-grid">{stats.map((stat) => <div className="admin-card" key={stat.label}><Icon className={`metric-icon ${stat.color}`}>{stat.icon}</Icon><span>{stat.label}</span><strong>{stat.value}</strong><small>All time</small></div>)}<div className="admin-note"><div className="admin-note-icon"><ShieldCheck size={19} /></div><div><strong>Administrator access</strong><span>Customer credentials are never exposed in the admin dashboard.</span></div></div><span className="admin-transaction-data" data-count={transactions.length} /></section>
}

function OperationModal({ type, onClose, onSubmit, balance }: {
  type: Operation; onClose: () => void; onSubmit: (kind: Operation, amount: string, description: string, recipient: string) => Promise<void>; balance: string
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const labels = { deposit: { title: 'Add money', subtitle: 'Make a deposit into your account.', action: 'Confirm deposit' }, withdraw: { title: 'Withdraw money', subtitle: `Available balance: ${money(balance)}`, action: 'Confirm withdrawal' }, transfer: { title: 'Send money', subtitle: 'Transfer money to another Quantplux account.', action: 'Send transfer' } }[type]
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setBusy(true); setError('')
    try { await onSubmit(type, String(form.get('amount')), String(form.get('description') || ''), String(form.get('recipient') || '')) }
    catch (err) { setError(err instanceof Error ? err.message : 'This transaction could not be completed.') }
    finally { setBusy(false) }
  }
  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}><section className="operation-modal" role="dialog" aria-modal="true" aria-labelledby="operation-title"><div className="modal-header"><div className="operation-modal-icon">{type === 'deposit' ? <ArrowDownLeft size={19} /> : type === 'withdraw' ? <ArrowUpRight size={19} /> : <ArrowLeftRight size={19} />}</div><button className="icon-button" onClick={onClose} aria-label="Close"><X size={19} /></button></div><h2 id="operation-title">{labels.title}</h2><p>{labels.subtitle}</p><form onSubmit={submit}><label>Amount <span className="amount-input"><span>$</span><input name="amount" type="number" min="0.01" max="999999999999.99" step="0.01" placeholder="0.00" autoFocus required /></span></label>{type === 'transfer' && <label>Recipient account number<input name="recipient" placeholder="QP1234567890" minLength={6} maxLength={20} required /></label>}<label>Description <input name="description" maxLength={200} placeholder={type === 'transfer' ? 'What’s this for?' : 'Add a note (optional)'} /></label>{error && <div className="auth-error"><CircleHelp size={15} />{error}</div>}<button className="button button-dark modal-submit" type="submit" disabled={busy}>{busy ? <><LoaderCircle size={17} className="spin" /> Processing securely…</> : <>{labels.action}<ArrowRight size={16} /></>}</button><div className="secure-note"><ShieldCheck size={14} /> Secure, encrypted transaction</div></form></section></div>
}
