import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const files: Record<string, unknown> = {
  '/demo-api/projects.json': [{ id: 'prj_a', name: 'Casa A' }, { id: 'prj_b', name: 'Casa B' }],
  '/demo-api/projects/prj_a.json': { id: 'prj_a', name: 'Casa A', revision: 3, updated_at: 'x', model: { levels: [] } },
  '/demo-api/auth/demo.json': { access_token: 'a', refresh_token: 'r', user: { id: 'usr_demo' } },
}

let demo: typeof import('./demoApi')

beforeAll(async () => {
  // la demo guarda el `fetch` real al cargarse: se cambia antes de importarla
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) =>
      url in files ? new Response(JSON.stringify(files[url]), { status: 200 }) : new Response('', { status: 404 }),
    ),
  )
  demo = await import('./demoApi')
})

beforeEach(() => localStorage.clear())

const call = (path: string, method = 'GET', body?: unknown) =>
  demo.handleDemo(path, new URLSearchParams(), method, body ? { body: JSON.stringify(body) } : undefined)

describe('demo sin servidor', () => {
  it('cualquier forma de entrar da la sesión demo', async () => {
    for (const path of ['/auth/demo', '/auth/login', '/auth/refresh']) {
      expect(await (await call(path, 'POST')).json()).toMatchObject({ refresh_token: 'r' })
    }
  })

  it('lista y abre los proyectos de la copia', async () => {
    expect(await (await call('/projects')).json()).toHaveLength(2)
    expect(await (await call('/projects/prj_a')).json()).toMatchObject({ name: 'Casa A', revision: 3 })
    expect((await call('/projects/prj_zzz')).status).toBe(404)
  })

  it('guardar el modelo sube la revisión y sobrevive a recargar', async () => {
    const saved = await (await call('/projects/prj_a/model', 'PUT', { levels: [{ id: 'l1' }] })).json()
    expect(saved.revision).toBe(4)
    expect(await (await call('/projects/prj_a')).json()).toMatchObject({ revision: 4, model: { levels: [{ id: 'l1' }] } })
  })

  it('borrar lo quita de la lista', async () => {
    expect((await call('/projects/prj_a', 'DELETE')).status).toBe(204)
    expect(await (await call('/projects')).json()).toEqual([{ id: 'prj_b', name: 'Casa B' }])
  })

  it('lo que necesita el servidor responde 503 con un aviso', async () => {
    const res = await call('/projects/prj_a/assistant', 'POST', { message: 'hola' })
    expect(res.status).toBe(503)
    expect((await res.json()).detail).toBe(demo.DEMO_UNAVAILABLE)
  })
})
