/**
 * Instala la demo sin servidor: `fetch`, `XMLHttpRequest` y `WebSocket` hacia `/api` los
 * contesta el propio navegador (ver `demoApi.ts`). Solo se importa con VITE_DEMO=1.
 */
import type { ModelOp } from '@/domain/ops'
import { applyDemoOps, DEMO_UNAVAILABLE, handleDemo, loadProject } from './demoApi'

function apiPath(url: string): URL | null {
  const u = new URL(url, window.location.href)
  return u.origin === window.location.origin && u.pathname.startsWith('/api/') ? u : null
}

const realFetch = window.fetch.bind(window)
window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
  const u = apiPath(url)
  if (!u) return realFetch(input, init)
  const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase()
  return handleDemo(u.pathname.slice('/api'.length), u.searchParams, method, init)
}

// las subidas con barra de avance usan XHR: en la demo terminan con el aviso
const realOpen = XMLHttpRequest.prototype.open
const realSend = XMLHttpRequest.prototype.send
const demoXhr = new WeakSet<XMLHttpRequest>()
XMLHttpRequest.prototype.open = function (this: XMLHttpRequest, method: string, url: string | URL, ...rest: unknown[]) {
  if (apiPath(String(url))) demoXhr.add(this)
  return (realOpen as (...a: unknown[]) => void).call(this, method, url, ...rest)
}
XMLHttpRequest.prototype.send = function (this: XMLHttpRequest, body?: Document | XMLHttpRequestBodyInit | null) {
  if (!demoXhr.has(this)) return realSend.call(this, body)
  Object.defineProperty(this, 'status', { value: 503 })
  Object.defineProperty(this, 'response', { value: { detail: DEMO_UNAVAILABLE } })
  setTimeout(() => this.onload?.(new ProgressEvent('load')), 300)
}

/** Sala de edición en vivo de mentira: confirma cada cambio y lo guarda en el navegador. */
class DemoSocket {
  readyState = 0
  onopen: ((ev: unknown) => void) | null = null
  onmessage: ((ev: { data: unknown }) => void) | null = null
  onerror: ((ev: unknown) => void) | null = null
  onclose: ((ev: { code?: number; reason?: string }) => void) | null = null
  private seq = 0
  private readonly projectId: string | null

  constructor(url: string) {
    const m = /\/collab\/([^/?]+)/.exec(url)
    this.projectId = m ? decodeURIComponent(m[1]!) : null
    setTimeout(() => {
      this.readyState = 1
      this.onopen?.({})
    }, 30)
  }

  private emit(msg: unknown) {
    setTimeout(() => this.onmessage?.({ data: JSON.stringify(msg) }), 0)
  }

  send(data: string) {
    const msg = JSON.parse(data) as { type: string; op_id?: string; ops?: ModelOp[] }
    if (msg.type === 'ping') return this.emit({ type: 'pong' })
    if (!this.projectId) return
    const id = this.projectId
    void loadProject(id).then((project) => {
      if (!project) return this.close(4404)
      if (msg.type === 'hello') {
        return this.emit({
          type: 'welcome',
          you: { id: 'demo', name: 'Tú', client: 'web' },
          seq: this.seq,
          revision: project.revision,
          peers: [],
          model: project.model,
        })
      }
      if (msg.type === 'ops' && msg.ops) {
        try {
          applyDemoOps(project, msg.ops)
        } catch {
          return this.emit({ type: 'reject', op_id: msg.op_id, reason: 'Cambio inválido' })
        }
        this.seq += 1
        this.emit({ type: 'applied', seq: this.seq, op_id: msg.op_id, ops: msg.ops, author: 'demo' })
      }
    })
  }

  close(code = 1000) {
    if (this.readyState === 3) return
    this.readyState = 3
    setTimeout(() => this.onclose?.({ code }), 0)
  }
}

const RealSocket = window.WebSocket
window.WebSocket = new Proxy(RealSocket, {
  construct(target, args: [string | URL, (string | string[])?]) {
    const url = String(args[0])
    if (url.includes('/api/ws/')) return new DemoSocket(url) as unknown as WebSocket
    return new target(...args)
  },
})
