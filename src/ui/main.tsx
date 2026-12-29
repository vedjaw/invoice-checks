import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { AiHelper } from './AiHelper'
import { finishConnecting } from './connect'
import { InvoiceView } from './InvoiceView'
import { Invoices } from './Invoices'
import { Orders } from './Orders'
import { start } from './store'
import { Tables } from './Tables'
import './styles.css'

const TABS = [['#/', 'Invoices'], ['#/orders', 'Purchase orders'], ['#/tables', 'Database']] as const

function App({ notice }: { notice: string | null }) {
  const [hash, setHash] = useState(location.hash || '#/')
  useEffect(() => {
    const update = () => {
      setHash(location.hash || '#/')
      scrollTo(0, 0)
    }
    addEventListener('hashchange', update)
    return () => removeEventListener('hashchange', update)
  }, [])
  const invoice = hash.match(/^#\/invoices\/(\d+)$/)
  const tab = hash.startsWith('#/orders') ? '#/orders' : hash.startsWith('#/tables') ? '#/tables' : '#/'
  return (
    <>
      <header className="bar">
        <a className="brand" href="#/">Invoice checks</a>
        <nav aria-label="Main">
          {TABS.map(([to, label]) => (
            <a key={to} href={to} aria-current={tab === to ? 'page' : undefined}>
              {label}
            </a>
          ))}
        </nav>
        <AiHelper />
      </header>
      {notice && <p className="error banner" role="alert">{notice}</p>}
      {invoice ? <InvoiceView key={invoice[1]} id={Number(invoice[1])} /> : tab === '#/orders' ? <Orders /> : tab === '#/tables' ? <Tables initial={hash.split('/')[2]} /> : <Invoices />}
      <footer>Demo with fictional companies and invoices. Everything runs and stays in this browser. Do not upload real invoices.</footer>
    </>
  )
}

function Message({ title, text }: { title: string; text: string }) {
  return (
    <main className="page">
      <h1>{title}</h1>
      <p>{text}</p>
      <button className="primary" onClick={() => location.reload()}>Try again</button>
    </main>
  )
}

const root = createRoot(document.getElementById('root')!)
try {
  const notice = await finishConnecting()
  const state = await start()
  root.render(
    state === 'ready' ? (
      <StrictMode>
        <App notice={notice} />
      </StrictMode>
    ) : (
      <Message title="Already open in another tab" text="The database can only be open in one tab at a time. Close the other tab, then try again." />
    ),
  )
} catch (e) {
  console.error(e)
  root.render(<Message title="The database could not start" text="This page needs a recent browser with storage allowed. Private windows can block it." />)
}
