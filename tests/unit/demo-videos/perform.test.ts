import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { Page } from '@playwright/test'
import { describe, expect, it } from 'vitest'
import { fileInput, fileToDrop } from '../../../runtime/demo-videos/rig/perform.js'
import { PROJECT_ROOT } from '../../../runtime/demo-videos/rig/project.js'

async function fileOnDisk(name: string) {
  const directory = await mkdtemp(path.join(tmpdir(), 'demo-video-drop-'))
  const file = path.join(directory, name)
  await writeFile(file, 'a signed delivery note', 'utf8')
  return file
}

/** A page that answers every lookup with the same recorder, so a test can read
 *  back which locator a move asked for without opening a browser. */
function pageRecording(asked: string[]) {
  const locator = {
    locator: (selector: string) => {
      asked.push(`locator(${selector})`)
      return locator
    },
    nth: (index: number) => {
      asked.push(`nth(${index})`)
      return locator
    },
    first: () => {
      asked.push('first()')
      return locator
    },
  }
  const page = {
    getByRole: (role: string, options: { name?: string }) => {
      asked.push(`getByRole(${role}, ${options.name})`)
      return locator
    },
    getByLabel: (label: string) => {
      asked.push(`getByLabel(${label})`)
      return locator
    },
  }
  return page as unknown as Page
}

describe('fileToDrop', () => {
  it('resolves the file against the project root', async () => {
    const file = await fileOnDisk('delivery-note.pdf')

    expect(await fileToDrop(path.relative(PROJECT_ROOT, file))).toBe(file)
  })

  it('fails naming the path when the file is not there', async () => {
    await expect(
      fileToDrop('demo-videos/order-tracking/delivery-note.pdf'),
    ).rejects.toThrow(
      path.join(PROJECT_ROOT, 'demo-videos/order-tracking/delivery-note.pdf'),
    )
  })

  it('says which root the path was looked for under', async () => {
    await expect(fileToDrop('nowhere.pdf')).rejects.toThrow(
      'relative to the project root',
    )
  })
})

describe('fileInput', () => {
  it('delivers through the file input the dropzone keeps inside itself', () => {
    const asked: string[] = []

    const { where } = fileInput(pageRecording(asked), {
      do: 'drop',
      at: { role: 'button', name: 'Drop a PDF here' },
      file: 'demo-videos/order-tracking/delivery-note.pdf',
    })

    expect(asked).toEqual([
      'getByRole(button, Drop a PDF here)',
      'nth(0)',
      'locator(input[type=file])',
      'first()',
    ])
    expect(where).toBe('a file input inside role=button name=Drop a PDF here')
  })

  it('delivers through the input the move names when the product keeps it elsewhere', () => {
    const asked: string[] = []

    const { where } = fileInput(pageRecording(asked), {
      do: 'drop',
      at: { role: 'button', name: 'Drop a PDF here' },
      file: 'demo-videos/order-tracking/delivery-note.pdf',
      into: { label: 'Delivery note' },
    })

    expect(asked).toEqual(['getByLabel(Delivery note)', 'nth(0)'])
    expect(where).toBe('label=Delivery note')
  })
})
