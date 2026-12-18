// @vitest-environment jsdom
import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { MemoryRouter } from 'react-router'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { RootTooltipProvider } from '@/components/ui/tooltip'
import { registry } from '@/contrib/registry'
import { loadRuntimePlugin, unloadRuntimePlugin } from '@/contrib/runtime-loader'
import { routeBlobImportsToDataUrls } from '@/contrib/runtime-loader.test-helpers'
import { queryClient } from '@/lib/query-client'
import { I18nProvider } from '@/i18n'
import * as session from '@/store/session'

interface RestOptions {
  method?: string
  body?: {
    presets?: { default?: { chairman?: { model?: string }; lite?: boolean } }
  }
}

interface RestCall {
  owner: string
  pluginId: string
  path: string
  opts?: RestOptions
}

type RestHandler = (pluginId: string, path: string, opts?: RestOptions) => Promise<unknown>

const restState = vi.hoisted(() => ({
  owner: 'source-a',
  calls: [] as RestCall[],
  handler: null as RestHandler | null,
}))

vi.mock('@/hermes', async importOriginal => {
  const actual = await importOriginal<Record<string, unknown>>()
  return {
    ...actual,
    pluginRest: (pluginId: string, path: string, opts?: RestOptions) => {
      if (!restState.handler) throw new Error('REST handler not initialized')
      return restState.handler(pluginId, path, opts)
    },
  }
})

const SEATS = [
  ['First-Principles Analyst', 'Reason from fundamentals.'],
  ['Skeptic', 'Hunt for failure modes.'],
  ['Pragmatist', 'What works in practice.'],
  ['Researcher', 'Ground claims in evidence.'],
].map(([name, role]) => ({ name, role }))

function preset(chairman: string) {
  return {
    enabled: true,
    members: SEATS.map((seat, index) => ({
      provider: 'openrouter',
      model: `member-${chairman}-${index + 1}`,
      enabled: true,
      ...seat,
    })),
    judge: { provider: '', model: '', enabled: true },
    chairman: { provider: 'openrouter', model: chairman },
    lite: false,
  }
}

const PRESETS: Record<string, ReturnType<typeof preset>> = {
  'source-a': preset('chair-a'),
  'source-b': preset('chair-b'),
}

let restoreBlobs = () => {}

beforeAll(() => {
  restoreBlobs = routeBlobImportsToDataUrls()
})

afterAll(() => {
  restoreBlobs()
})

beforeEach(async () => {
  restState.calls = []
  restState.owner = 'source-a'
  restState.handler = async (pluginId, path, opts) => {
    const owner = restState.owner
    restState.calls.push({ owner, pluginId, path, opts })
    if (opts?.method === 'POST') return { ok: true }
    if (path === '/config') return { seats: SEATS, preset: PRESETS[owner] }
    if (path === '/models') return { providers: [] }
    if (path.startsWith('/runs')) return { runs: [] }
    throw new Error(`Unexpected REST path: ${path}`)
  }

  queryClient.clear()
  selectOwner('source-a')
  const sourcePath = process.env.COUNCIL_PLUGIN_SRC
  if (!sourcePath) throw new Error('COUNCIL_PLUGIN_SRC must point to the Council desktop/plugin.js')
  expect(await loadRuntimePlugin(readFileSync(sourcePath, 'utf8'), 'hermes-council/plugin.js')).toBe('hermes-council')
})

afterEach(() => {
  cleanup()
  unloadRuntimePlugin('hermes-council')
  session.$sessions.set([])
  session.$selectedStoredSessionId.set(null)
  session.setConnection(null)
  queryClient.clear()
})

function selectOwner(connectionId: string) {
  restState.owner = connectionId
  const storedId = `stored-${connectionId}`
  act(() => {
    session.$sessions.set([
      { connection_id: connectionId, id: storedId, profile: 'default' } as never,
    ])
    session.$selectedStoredSessionId.set(storedId)
  })
}

function renderPanel() {
  const route = registry.getArea('routes').find(
    contribution =>
      contribution.source === 'plugin:hermes-council' &&
      (contribution.data as { path?: string } | undefined)?.path === '/council'
  )
  if (!route?.render) throw new Error('Council route was not registered')

  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <I18nProvider configClient={null} initialLocale="en">
          <RootTooltipProvider>{route.render()}</RootTooltipProvider>
        </I18nProvider>
      </MemoryRouter>
    </QueryClientProvider>
  )
}

async function expectChair(model: string) {
  await waitFor(() => expect(screen.getAllByText(new RegExp(model)).length).toBeGreaterThan(0))
}

describe('Council desktop owner isolation', () => {
  it('keeps cached configs separate when switching between same-named profiles', async () => {
    renderPanel()
    await expectChair('chair-a')

    selectOwner('source-b')
    await act(async () => {
      await queryClient.invalidateQueries()
    })
    await expectChair('chair-b')

    // No invalidation on the return trip: A's own cache entry must be used,
    // rather than B's freshly cached preset under one shared key.
    selectOwner('source-a')
    expect(screen.getAllByText(/chair-a/).length).toBeGreaterThan(0)
    expect(screen.queryAllByText(/chair-b/)).toHaveLength(0)
  })

  it('does not autosave an outgoing owner\'s edit to the incoming owner', async () => {
    renderPanel()
    await expectChair('chair-a')

    fireEvent.click(screen.getByRole('switch'))
    selectOwner('source-b')
    await act(async () => {
      await queryClient.invalidateQueries()
      await new Promise(resolve => setTimeout(resolve, 750))
    })

    const incomingPosts = restState.calls.filter(
      call => call.owner === 'source-b' && call.opts?.method === 'POST'
    )
    expect(incomingPosts).toEqual([])
  })

  it('does not duplicate an edited roster after manual Save', async () => {
    renderPanel()
    await expectChair('chair-a')

    fireEvent.click(screen.getByRole('switch'))
    fireEvent.click(screen.getByRole('button', { name: 'Save council' }))
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 750))
    })

    const posts = restState.calls.filter(call => call.opts?.method === 'POST')
    expect(posts).toHaveLength(1)
  })
})
