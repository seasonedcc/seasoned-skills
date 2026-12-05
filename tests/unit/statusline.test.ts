import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MANAGED_RUNTIME_VALUES } from '../../src/footprint/settings.js'
import { fakeCommands } from './fake-commands.js'

const script = fileURLToPath(new URL('../../runtime/statusline.sh', import.meta.url))

const GREEN = '\x1b[32m'
const YELLOW = '\x1b[33m'
const RED = '\x1b[31m'
const RESET = '\x1b[0m'
const DIM = '\x1b[2m'
const ALARM = '\x1b[41;97;1m'

interface Session {
  percentage: number | null
  tokens: number
  model?: string
  effort?: string
}

const plain = (line: string) =>
  [GREEN, YELLOW, RED, RESET, DIM, ALARM].reduce(
    (text, style) => text.replaceAll(style, ''),
    line,
  )

describe('the status line', () => {
  let root: string

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'seasoned-skills-statusline-')))
    fakeCommands(root, { cat: null, jq: null, cut: null }, { only: true })
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    rmSync(root, { recursive: true, force: true })
  })

  const contextLine = ({
    percentage,
    tokens,
    model = 'Opus 5.5',
    effort = 'high',
  }: Session) => {
    const result = spawnSync(script, {
      input: JSON.stringify({
        model: { display_name: model },
        effort: { level: effort },
        context_window: {
          used_percentage: percentage,
          total_input_tokens: tokens,
          context_window_size: 1_000_000,
        },
      }),
      encoding: 'utf8',
      timeout: 10_000,
    })
    expect(result.status).toBe(0)
    expect(result.stdout).toMatch(/^[^\n]+\n$/)
    return result.stdout.trimEnd()
  }

  it('fills the bar toward the compaction point and labels it with the token count alone', () => {
    expect(plain(contextLine({ percentage: 48, tokens: 158_000 }))).toBe(
      '▓▓▓▓▓▓▓▓▓░░░░░░░░░░░ 48% (158k) Opus 5.5 high',
    )
  })

  it('stays green below three quarters of the way to the compaction point', () => {
    expect(contextLine({ percentage: 48, tokens: 158_000 }).startsWith(GREEN)).toBe(true)
    expect(contextLine({ percentage: 74, tokens: 244_000 }).startsWith(GREEN)).toBe(true)
  })

  it('turns yellow from three quarters of the way until the compaction point', () => {
    expect(contextLine({ percentage: 75, tokens: 248_000 }).startsWith(YELLOW)).toBe(true)
    expect(contextLine({ percentage: 99, tokens: 327_000 }).startsWith(YELLOW)).toBe(true)
  })

  it('turns red at the compaction point', () => {
    expect(contextLine({ percentage: 100, tokens: 330_000 }).startsWith(RED)).toBe(true)
  })

  it('shows an empty green bar before the first response', () => {
    const line = contextLine({ percentage: null, tokens: 0 })
    expect(line.startsWith(GREEN)).toBe(true)
    expect(plain(line)).toBe('░░░░░░░░░░░░░░░░░░░░ 0% (0) Opus 5.5 high')
  })

  it('keeps the token count quiet up to the compaction window', () => {
    const line = contextLine({ percentage: 100, tokens: 330_000 })
    expect(plain(line)).toBe('▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓ 100% (330k) Opus 5.5 high')
    expect(line).not.toContain(ALARM)
  })

  it('sounds the alarm on the token count past the compaction window', () => {
    const line = contextLine({ percentage: 100, tokens: 341_000 })
    expect(plain(line)).toBe('▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓ 100% (🚨 341k 🚨) Opus 5.5 high')
    expect(line).toContain(`🚨 ${ALARM}341k${RESET} 🚨`)
    expect(line).toContain(`${DIM}Opus 5.5${RESET}`)
    expect(plain(contextLine({ percentage: 100, tokens: 330_001 }))).toContain(
      '(🚨 330k 🚨)',
    )
  })

  it('sounds the alarm on a session demoted from Opus at high effort', () => {
    const otherModel = contextLine({ percentage: 48, tokens: 158_000, model: 'Sonnet 5' })
    expect(plain(otherModel)).toBe('▓▓▓▓▓▓▓▓▓░░░░░░░░░░░ 48% (158k) 🚨 Sonnet 5 high 🚨')
    expect(otherModel).toContain(`🚨 ${ALARM}Sonnet 5${RESET}`)
    expect(otherModel).not.toContain(`${ALARM}158k`)

    const otherEffort = contextLine({ percentage: 48, tokens: 158_000, effort: 'medium' })
    expect(plain(otherEffort)).toBe(
      '▓▓▓▓▓▓▓▓▓░░░░░░░░░░░ 48% (158k) 🚨 Opus 5.5 medium 🚨',
    )
    expect(otherEffort).toContain(`${ALARM}medium${RESET} 🚨`)
  })

  it('sounds both alarms at once', () => {
    expect(
      plain(contextLine({ percentage: 100, tokens: 341_000, model: 'Sonnet 5' })),
    ).toBe('▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓ 100% (🚨 341k 🚨) 🚨 Sonnet 5 high 🚨')
  })

  it('holds the same compaction window the managed settings write', () => {
    const [, window] =
      readFileSync(script, 'utf8').match(/^AUTO_COMPACT_WINDOW=(\d+)$/m) ?? []
    expect(Number(window)).toBe(MANAGED_RUNTIME_VALUES.autoCompactWindow)
  })
})
