/**
 * Demo sin servidor (VITE_DEMO=1): la web responde sola lo que pediría a la API.
 *
 * - Los datos son una copia de la cuenta demo (`scripts/demo_snapshot.py` → `public/demo-api/`).
 * - Lo que se edita (muros, muebles, fachada, nombres) se guarda en este navegador.
 * - Lo que necesita el servidor de verdad (subir planos, IA, fotos, renders) responde
 *   con un aviso claro en vez de fallar.
 */
import { applyOps, type ModelOp } from '@/domain/ops'
import type { BuildingModel } from '@/api/types'

const STATIC = '/demo-api'
const KEY = 'plano3d-demo:'
const realFetch = window.fetch.bind(window)

type Stored = { model?: BuildingModel; revision?: number; name?: string; updated_at?: string }
type DemoProject = { id: string; name: string; revision: number; updated_at: string; model: BuildingModel } & Record<string, unknown>

function readStored(id: string): Stored | null {
  try {
    const raw = localStorage.getItem(KEY + id)
    return raw ? (JSON.parse(raw) as Stored) : null
  } catch {
    return null
  }
}

function writeStored(id: string, patch: Stored): void {
  try {
    localStorage.setItem(KEY + id, JSON.stringify({ ...readStored(id), ...patch }))
  } catch {
    /* sin almacenamiento: el cambio dura lo que la pestaña */
  }
}

function deleted(): string[] {
  try {
    return JSON.parse(localStorage.getItem(KEY + 'deleted') ?? '[]') as string[]
  } catch {
    return []
  }
}

const json = (body: unknown, status = 200) =>
  new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

export const DEMO_UNAVAILABLE =
  'Esta es la demo sin servidor: puedes ver y editar los proyectos, pero subir planos, la IA, las fotos y los renders necesitan la app completa.'
const unavailable = () => json({ detail: DEMO_UNAVAILABLE }, 503)
const notFound = () => json({ detail: 'No existe en la demo' }, 404)

async function staticFile(rel: string): Promise<Response | null> {
  const res = await realFetch(`${STATIC}/${rel}`)
  return res.ok ? res : null
}

async function staticJson<T>(rel: string, fallback: T): Promise<T> {
  const res = await staticFile(`${rel}.json`)
  return res ? ((await res.json()) as T) : fallback
}

export async function loadProject(id: string): Promise<DemoProject | null> {
  if (deleted().includes(id)) return null
  const res = await staticFile(`projects/${encodeURIComponent(id)}.json`)
  if (!res) return null
  return { ...((await res.json()) as DemoProject), ...readStored(id) }
}

function touch(project: DemoProject, model: BuildingModel): DemoProject {
  const next = { ...project, model, revision: project.revision + 1, updated_at: new Date().toISOString() }
  writeStored(project.id, { model, revision: next.revision, updated_at: next.updated_at })
  return next
}

export function applyDemoOps(project: DemoProject, ops: readonly ModelOp[]): DemoProject {
  return touch(project, applyOps(project.model, ops))
}

async function body<T>(init?: RequestInit): Promise<T | null> {
  if (typeof init?.body !== 'string') return null
  try {
    return JSON.parse(init.body) as T
  } catch {
    return null
  }
}

/** Responde una petición a `/api/...` como lo haría el servidor de la demo. */
export async function handleDemo(path: string, search: URLSearchParams, method: string, init?: RequestInit): Promise<Response> {
  const parts = path.split('/').filter(Boolean).map(decodeURIComponent)
  const [head, id, sub, subId] = parts

  if (head === 'auth') {
    if (id === 'config' || id === 'me') return json(await staticJson(`auth/${id}`, {}))
    if (['demo', 'login', 'register', 'refresh'].includes(id ?? '') && method === 'POST') {
      return json(await staticJson('auth/demo', {}))
    }
    if (id === 'ws-ticket') return json({ ticket: 'demo', expires_in: 60 })
    if (id === 'logout' || (id === 'demo' && sub === 'reset')) {
      if (sub === 'reset') localStorage.clear()
      return json(null, 204)
    }
    return unavailable()
  }
  if (head === 'featured') return json(await staticJson(id ? `featured/${id}` : 'featured', id ? null : []))
  if (head === 'photos' && id === 'status') return json(await staticJson('photos/status', { enabled: false }))

  if (head === 'projects') {
    if (!id) {
      if (method !== 'GET') return unavailable()
      const list = await staticJson<{ id: string }[]>('projects', [])
      const gone = deleted()
      return json(list.filter((p) => !gone.includes(p.id)).map((p) => ({ ...p, ...pick(readStored(p.id)) })))
    }
    if (id === 'blank') return unavailable()
    const project = await loadProject(id)
    if (!project) return notFound()

    if (!sub) {
      if (method === 'GET') return json(project)
      if (method === 'DELETE') {
        localStorage.setItem(KEY + 'deleted', JSON.stringify([...deleted(), id]))
        return json(null, 204)
      }
      if (method === 'PATCH') {
        const patch = await body<{ name?: string }>(init)
        if (patch?.name) writeStored(id, { name: patch.name })
        return json({ ...project, ...patch })
      }
      return unavailable()
    }
    if (sub === 'model' && method === 'PUT') {
      const model = await body<BuildingModel>(init)
      return model ? json(touch(project, model)) : unavailable()
    }
    if (sub === 'facade' && method === 'PUT') {
      const req = await body<{ style: string; custom: unknown }>(init)
      if (!req) return unavailable()
      return json(touch(project, { ...project.model, facade: req.style, facade_custom: req.custom } as BuildingModel))
    }
    if (method !== 'GET') return unavailable()
    if (sub === 'image') {
      const kind = search.get('kind') === 'original' ? 'original' : 'rectified'
      return (await staticFile(`projects/${id}/image-${kind}`)) ?? notFound()
    }
    if (sub === 'renders' && subId) return (await staticFile(`projects/${id}/renders/${subId}`)) ?? notFound()
    if (sub === 'revisions' || sub === 'progress' || sub === 'renders') {
      return json(await staticJson(`projects/${id}/${sub}`, []))
    }
    if (sub === 'shares') return json([])
    return notFound()
  }
  return method === 'GET' ? notFound() : unavailable()
}

function pick(s: Stored | null) {
  if (!s) return {}
  const out: Record<string, unknown> = {}
  if (s.name) out.name = s.name
  if (s.updated_at) out.updated_at = s.updated_at
  return out
}
