/**
 * Durable Quick Button registry.
 *
 * One JSON document holds every button in creation order. A button is either a
 * `prompt` (a saved instruction the browser sends as a user message) or a
 * `bash` (a saved shell command the Host executes when clicked). Writes are
 * serialized, written to a temporary file, and renamed into place so a crash
 * or concurrent request never leaves a truncated document.
 */
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'

export const MAX_BUTTONS = 50
export const MAX_LABEL_LENGTH = 32
export const MAX_INSTRUCTION_LENGTH = 4000
export const MAX_COMMAND_LENGTH = 4000
export const MIN_TIMEOUT_MS = 1000
export const MAX_TIMEOUT_MS = 300000
export const DEFAULT_TIMEOUT_MS = 30000

/** A rejected create/update input, reported to the agent as a tool failure. */
export class ButtonInputError extends Error {
  constructor(message) {
    super(message)
    this.name = 'ButtonInputError'
  }
}

const KINDS = new Set(['prompt', 'bash'])
const clone = (button) => ({ ...button })

/** IDs are short, opaque, and stable. */
function newId(taken) {
  for (;;) {
    const id = randomUUID().replaceAll('-', '').slice(0, 8)
    if (!taken.has(id)) return id
  }
}

/** Unknown kinds and pre-kind documents load as prompt buttons. */
function storedKind(value) {
  return value.kind === 'bash' ? 'bash' : 'prompt'
}

function isStoredButton(value) {
  if (value === null || typeof value !== 'object') return false
  if (typeof value.id !== 'string' || typeof value.label !== 'string') return false
  return storedKind(value) === 'bash'
    ? typeof value.command === 'string'
    : typeof value.instruction === 'string'
}

function toStoredButton(value) {
  const button = {
    id: value.id,
    kind: storedKind(value),
    label: value.label,
    createdAt: Number.isFinite(value.createdAt) ? value.createdAt : Date.now(),
  }
  if (button.kind === 'bash') {
    button.command = value.command
    if (Number.isFinite(value.timeoutMs)) button.timeoutMs = value.timeoutMs
  } else {
    button.instruction = value.instruction
  }
  if (typeof value.sessionId === 'string' && value.sessionId.length > 0) {
    button.sessionId = value.sessionId
  }
  return button
}

function normalizeLabel(input) {
  const label = String(input.label ?? '')
    .replace(/\s+/g, ' ')
    .trim()
  if (label.length === 0) throw new ButtonInputError('label is required')
  if ([...label].length > MAX_LABEL_LENGTH) {
    throw new ButtonInputError(`label must be at most ${MAX_LABEL_LENGTH} characters`)
  }
  return label
}

function normalizeTimeout(value) {
  if (value === undefined || value === null || value === '') return DEFAULT_TIMEOUT_MS
  const timeoutMs = Number(value)
  if (!Number.isInteger(timeoutMs) || timeoutMs < MIN_TIMEOUT_MS || timeoutMs > MAX_TIMEOUT_MS) {
    throw new ButtonInputError(`timeoutMs must be an integer between ${MIN_TIMEOUT_MS} and ${MAX_TIMEOUT_MS}`)
  }
  return timeoutMs
}

/**
 * Validate and normalize a create/update input; throws ButtonInputError.
 * @param input - raw fields; `kind` defaults to `prompt`.
 * @returns the stored fields for that kind, without id/createdAt.
 */
export function normalizeButtonInput(input) {
  if (input === null || typeof input !== 'object') {
    throw new ButtonInputError('button input must be an object')
  }
  const kind = input.kind === undefined || input.kind === null || input.kind === '' ? 'prompt' : String(input.kind)
  if (!KINDS.has(kind)) throw new ButtonInputError('kind must be "prompt" or "bash"')
  const label = normalizeLabel(input)
  if (kind === 'bash') {
    const command = String(input.command ?? '').trim()
    if (command.length === 0) throw new ButtonInputError('command is required for a bash button')
    if (command.length > MAX_COMMAND_LENGTH) {
      throw new ButtonInputError(`command must be at most ${MAX_COMMAND_LENGTH} characters`)
    }
    return { kind, label, command, timeoutMs: normalizeTimeout(input.timeoutMs) }
  }
  const instruction = String(input.instruction ?? '').trim()
  if (instruction.length === 0) throw new ButtonInputError('instruction is required for a prompt button')
  if (instruction.length > MAX_INSTRUCTION_LENGTH) {
    throw new ButtonInputError(`instruction must be at most ${MAX_INSTRUCTION_LENGTH} characters`)
  }
  return { kind, label, instruction }
}

export class ButtonStore {
  constructor(file) {
    this.file = file
    this.pending = Promise.resolve()
  }

  /**
   * Read the document without caching. A missing or unreadable file starts
   * empty, and a fresh read keeps this process consistent with edits made by
   * another one (a deleted file never resurrects from memory).
   */
  async read() {
    try {
      const parsed = JSON.parse(await readFile(this.file, 'utf8'))
      const buttons = Array.isArray(parsed?.buttons)
        ? parsed.buttons.filter(isStoredButton).map(toStoredButton)
        : []
      return { version: 1, buttons }
    } catch (error) {
      if (error?.code !== 'ENOENT') {
        console.warn(`[quick-buttons] ignoring unreadable store at ${this.file}:`, error?.message ?? error)
      }
      return { version: 1, buttons: [] }
    }
  }

  /** Buttons owned by one conversation; other conversations never see them. */
  async list(sessionId) {
    const state = await this.read()
    return state.buttons.filter((button) => button.sessionId === sessionId).map(clone)
  }

  async find(id) {
    const state = await this.read()
    const button = state.buttons.find((entry) => entry.id === id)
    return button === undefined ? undefined : clone(button)
  }

  async create(input, options = {}) {
    const fields = normalizeButtonInput(input)
    const sessionId = typeof options.sessionId === 'string' ? options.sessionId.trim() : ''
    if (sessionId.length === 0) {
      throw new ButtonInputError('quick buttons belong to one conversation; open a session and retry')
    }
    return this.#mutate((state) => {
      if (state.buttons.length >= MAX_BUTTONS) {
        throw new ButtonInputError(`at most ${MAX_BUTTONS} quick buttons are allowed; delete one first`)
      }
      const taken = new Set(state.buttons.map((button) => button.id))
      const button = {
        id: newId(taken),
        ...fields,
        sessionId,
        createdAt: Date.now(),
      }
      return { next: { version: 1, buttons: [...state.buttons, button] }, result: clone(button) }
    })
  }

  /**
   * Replace the editable fields of one button. A kind change requires the new
   * kind's payload, because the other payload is dropped rather than kept.
   */
  async update(id, patch) {
    return this.#mutate((state) => {
      const index = state.buttons.findIndex((button) => button.id === id)
      if (index < 0) return { next: state, result: undefined }
      const current = state.buttons[index]
      const requestedKind = patch?.kind ?? current.kind
      const sameKind = requestedKind === current.kind
      const fields = normalizeButtonInput({
        kind: requestedKind,
        label: patch?.label ?? current.label,
        instruction: patch?.instruction ?? (sameKind && current.kind === 'prompt' ? current.instruction : undefined),
        command: patch?.command ?? (sameKind && current.kind === 'bash' ? current.command : undefined),
        timeoutMs: patch?.timeoutMs ?? (sameKind && current.kind === 'bash' ? current.timeoutMs : undefined),
      })
      const updated = {
        id: current.id,
        ...fields,
        createdAt: current.createdAt,
      }
      if (current.sessionId !== undefined) updated.sessionId = current.sessionId
      const buttons = state.buttons.slice()
      buttons[index] = updated
      return { next: { version: 1, buttons }, result: clone(updated) }
    })
  }

  /** Remove one button; resolves to the removed button or undefined. */
  async remove(id) {
    return this.#mutate((state) => {
      const index = state.buttons.findIndex((button) => button.id === id)
      if (index < 0) return { next: state, result: undefined }
      const removed = state.buttons[index]
      const buttons = state.buttons.filter((button) => button.id !== id)
      return { next: { version: 1, buttons }, result: clone(removed) }
    })
  }

  async #mutate(change) {
    const run = this.pending.then(async () => {
      const state = await this.read()
      const { next, result } = change(state)
      if (next !== state) await this.#save(next)
      return result
    })
    this.pending = run.then(
      () => undefined,
      () => undefined,
    )
    return run
  }

  async #save(state) {
    await mkdir(path.dirname(this.file), { recursive: true })
    const temporary = `${this.file}.${process.pid}.${Date.now()}.tmp`
    const document = `${JSON.stringify({ version: 1, buttons: state.buttons }, null, 2)}\n`
    await writeFile(temporary, document, 'utf8')
    await rename(temporary, this.file)
  }
}

/** The store file this profile uses unless the environment overrides it. */
export function defaultStoreFile() {
  const home = process.env.DSH_HOME || path.join(process.env.HOME || '.', '.dsh')
  return process.env.DSH_QUICK_BUTTONS_FILE || path.join(home, 'quick-buttons.json')
}
