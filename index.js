/**
 * Host half of the Quick Buttons bundle.
 *
 * Owns the durable button registry, the `quick_buttons` agent tool, and the
 * browser routes the Client half reads, deletes and runs through. A prompt
 * button is submitted by the browser as an ordinary user message; a bash
 * button is executed here through the Harness shell executor, in the open
 * session's working directory.
 */
import { createHash } from 'node:crypto'
import {
  ButtonInputError,
  ButtonStore,
  DEFAULT_TIMEOUT_MS,
  MAX_BUTTONS,
  MAX_COMMAND_LENGTH,
  MAX_INSTRUCTION_LENGTH,
  MAX_LABEL_LENGTH,
  MAX_TIMEOUT_MS,
  MIN_TIMEOUT_MS,
  defaultStoreFile,
} from './store.js'

export const name = 'quick-buttons'

/** The registry is unusable without the tool service; everything else is optional. */
export const inject = ['tools']

const STATE_ROUTE = '/plugin/quick-buttons/state'
const DELETE_ROUTE = '/plugin/quick-buttons/delete'
const RUN_ROUTE = '/plugin/quick-buttons/run'
const MAX_BODY_BYTES = 8 * 1024
const MAX_STDOUT_BYTES = 32 * 1024

const TOOL_DESCRIPTION = [
  'Create, list, update, or delete Quick Buttons: saved actions rendered as one-click buttons that belong to the current conversation only.',
  'A button has one of two kinds.',
  '`prompt` (the default) stores an instruction; clicking it sends that instruction to the current session as an ordinary user prompt.',
  '`bash` stores a shell command; clicking it runs the command in the current session working directory and reports the outcome in a popup at the bottom right. Bash buttons run directly, without asking the model to call a tool.',
  'A button is scoped to the conversation at the root of the calling agent\'s tree, so a button created by a subagent belongs to the parent conversation the user is looking at; it never appears in another conversation.',
  'Use `create` when the user asks for a reusable one-click action, `list` to show this conversation\'s buttons with ids and payloads, and `update` or `delete` with a button id. The user can also delete any button from the button panel in the UI.',
  'Keep labels short (at most 32 characters). A prompt instruction must stand alone; a bash command runs non-interactively with a timeout (30 seconds by default) and stdin closed.',
].join(' ')

function sendJson(res, status, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
    ...extraHeaders,
  })
  res.end(body)
}

/**
 * Apply the Connection's Host/Origin fence and browser-session authentication
 * to this plugin's routes, so no unauthenticated local caller can run a stored
 * command. Without a Connection (non-Web composition) fall back to a
 * same-origin check.
 */
function requestAllowed(ctx, req) {
  const connection = ctx.get('connection')
  if (connection !== undefined) {
    try {
      return connection.requestRejection({ headers: req.headers }) === undefined
    } catch {
      return false
    }
  }
  return sameOrigin(req)
}

function sameOrigin(req) {
  const origin = req.headers.origin
  if (typeof origin !== 'string' || origin.length === 0) return true
  try {
    return new URL(origin).host === req.headers.host
  } catch {
    return false
  }
}

function refuse(ctx, req, res) {
  if (requestAllowed(ctx, req)) return false
  sendJson(res, 403, { ok: false, error: 'request rejected: an authenticated Web GUI session is required' })
  return true
}

async function readJsonBody(req) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > MAX_BODY_BYTES) throw new ButtonInputError('request body is too large')
    chunks.push(chunk)
  }
  if (size === 0) return {}
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw new ButtonInputError('request body must be JSON')
  }
}

/** The browser-facing shape of one button. */
function toWire(button) {
  if (button.kind === 'bash') {
    return {
      id: button.id,
      kind: 'bash',
      label: button.label,
      command: button.command,
      timeoutMs: button.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    }
  }
  return { id: button.id, kind: 'prompt', label: button.label, instruction: button.instruction }
}

/** Render a compact list the model can hand back to the user. */
function describe(buttons) {
  if (buttons.length === 0) return 'No quick buttons exist yet.'
  return buttons
    .map((button) => {
      const kind = button.kind === 'bash' ? `bash, ${Math.round((button.timeoutMs ?? DEFAULT_TIMEOUT_MS) / 1000)}s` : 'prompt'
      const raw = button.kind === 'bash' ? `$ ${button.command}` : button.instruction
      const payload = raw.length > 240 ? `${raw.slice(0, 240)}…` : raw
      return `- ${button.label} (id: ${button.id}, ${kind}) → ${payload}`
    })
    .join('\n')
}

/**
 * Buttons belong to the user-facing conversation, not to the agent scope that
 * happens to call the tool. A subagent resolves to its tree root, so a button
 * it creates shows up in the parent conversation instead of vanishing into the
 * child session.
 */
function ownerSessionOf(ctx, agent) {
  if (agent === undefined) return undefined
  const subagents = ctx.get('subagents')
  if (subagents !== undefined) {
    try {
      const root = subagents.rootOf(agent)
      if (typeof root?.id === 'string' && root.id.length > 0) return root.id
    } catch (error) {
      console.warn('[quick-buttons] could not resolve the conversation root:', error?.message ?? error)
    }
  }
  return agent.id
}

function defineTool(store, ctx) {
  return {
    name: 'quick_buttons',
    description: TOOL_DESCRIPTION,
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        action: {
          type: 'string',
          enum: ['create', 'list', 'update', 'delete'],
          description: 'Operation to perform.',
        },
        kind: {
          type: 'string',
          enum: ['prompt', 'bash'],
          description:
            'Button kind. `prompt` sends the saved instruction as a user message; `bash` runs the saved shell command. Defaults to `prompt`.',
        },
        label: {
          type: 'string',
          description: `Button text, 1-${MAX_LABEL_LENGTH} characters. Required for create; optional for update.`,
        },
        instruction: {
          type: 'string',
          description: `Prompt button only: complete instruction sent as a user prompt when clicked, at most ${MAX_INSTRUCTION_LENGTH} characters. Required when creating a prompt button.`,
        },
        command: {
          type: 'string',
          description: `Bash button only: shell command executed in the open session working directory when clicked, at most ${MAX_COMMAND_LENGTH} characters. Required when creating a bash button.`,
        },
        timeoutMs: {
          type: 'integer',
          description: `Bash button only: execution timeout in milliseconds, ${MIN_TIMEOUT_MS}-${MAX_TIMEOUT_MS}. Defaults to ${DEFAULT_TIMEOUT_MS}.`,
        },
        id: {
          type: 'string',
          description: 'Button id from list or a previous create. Required for update and delete.',
        },
      },
      required: ['action'],
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: { message: { type: 'string' } },
        required: ['message'],
      },
      render: (_args, value) => [{ type: 'text', text: String(value?.message ?? '') }],
    },
    async execute(args, exec) {
      const action = args?.action
      const sessionId = ownerSessionOf(ctx, exec?.agent)
      if (typeof sessionId !== 'string' || sessionId.length === 0) {
        throw new ButtonInputError('quick buttons belong to one conversation; open a session and retry')
      }
      if (action === 'list') {
        return { message: describe(await store.list(sessionId)) }
      }
      if (action === 'create') {
        const button = await store.create(args, { sessionId })
        const behaviour =
          button.kind === 'bash'
            ? `clicking it runs \`${button.command}\` in the current session working directory`
            : 'clicking it sends its instruction to the current session'
        return {
          message: `Created ${button.kind} quick button "${button.label}" (id: ${button.id}) for this conversation; ${behaviour}. It appears only in this conversation.\n${describe(await store.list(sessionId))}`,
        }
      }
      const id = typeof args?.id === 'string' ? args.id.trim() : ''
      if (id.length === 0) throw new ButtonInputError(`action "${action}" requires a button id`)
      if (action === 'update') {
        const patch = {
          kind: args?.kind,
          label: args?.label,
          instruction: args?.instruction,
          command: args?.command,
          timeoutMs: args?.timeoutMs,
        }
        if (Object.values(patch).every((value) => value === undefined)) {
          throw new ButtonInputError('update requires at least one of kind, label, instruction, command, or timeoutMs')
        }
        const current = await store.find(id)
        if (current === undefined || current.sessionId !== sessionId) {
          throw new ButtonInputError(`no quick button has id "${id}" in this conversation`)
        }
        const updated = await store.update(id, patch)
        if (updated === undefined) throw new ButtonInputError(`no quick button has id "${id}" in this conversation`)
        return { message: `Updated ${updated.kind} quick button "${updated.label}" (id: ${updated.id}).` }
      }
      if (action === 'delete') {
        const current = await store.find(id)
        if (current === undefined || current.sessionId !== sessionId) {
          throw new ButtonInputError(`no quick button has id "${id}" in this conversation`)
        }
        const removed = await store.remove(id)
        if (removed === undefined) throw new ButtonInputError(`no quick button has id "${id}" in this conversation`)
        return {
          message: `Deleted quick button "${removed.label}" (id: ${removed.id}).\n${describe(await store.list(sessionId))}`,
        }
      }
      throw new ButtonInputError(`unknown action "${String(action)}"; use create, list, update, or delete`)
    },
  }
}

/**
 * Register the registry tool and, when the Web carrier is present, the routes
 * the browser reads, deletes and runs through.
 * @param ctx - plugin context.
 */
export function apply(ctx) {
  const store = new ButtonStore(defaultStoreFile())

  ctx.effect(() => ctx.tools.register(defineTool(store, ctx)), 'quick-buttons: agent tool')

  // Routes wait for the Web carrier, which may activate after this plugin on a
  // cold boot; resolving it once here would silently skip them.
  ctx.inject(['webServer'], (webCtx) => {
    const webServer = webCtx.webServer

    webCtx.effect(
      () =>
        webServer.register({
          kind: 'exact',
          path: STATE_ROUTE,
          async handler(req, res) {
            if (req.method !== 'GET') {
              sendJson(res, 405, { ok: false, error: 'method not allowed' })
              return
            }
            if (refuse(ctx, req, res)) return
            const sessionId = (new URL(req.url ?? '/', 'http://quick-buttons.invalid').searchParams.get('sessionId') ?? '').trim()
            if (sessionId.length === 0) {
              sendJson(res, 400, { ok: false, error: 'sessionId is required; buttons are scoped to one conversation' })
              return
            }
            try {
              const buttons = await store.list(sessionId)
              const body = JSON.stringify({
                ok: true,
                buttons: buttons.map(toWire),
                limit: MAX_BUTTONS,
              })
              const etag = `"${createHash('sha1').update(body).digest('hex')}"`
              if (req.headers['if-none-match'] === etag) {
                res.writeHead(304, { etag, 'cache-control': 'no-store' })
                res.end()
                return
              }
              res.writeHead(200, {
                'content-type': 'application/json; charset=utf-8',
                'content-length': Buffer.byteLength(body),
                'cache-control': 'no-store',
                etag,
              })
              res.end(body)
            } catch (error) {
              sendJson(res, 500, { ok: false, error: error?.message ?? 'failed to read quick buttons' })
            }
          },
        }),
      'quick-buttons: state route',
    )

    webCtx.effect(
      () =>
        webServer.register({
          kind: 'exact',
          path: DELETE_ROUTE,
          async handler(req, res) {
            if (req.method !== 'POST') {
              sendJson(res, 405, { ok: false, error: 'method not allowed' })
              return
            }
            if (refuse(ctx, req, res)) return
            let body
            try {
              body = await readJsonBody(req)
            } catch (error) {
              sendJson(res, 400, { ok: false, error: error?.message ?? 'invalid request body' })
              return
            }
            const id = typeof body?.id === 'string' ? body.id.trim() : ''
            const sessionId = typeof body?.sessionId === 'string' ? body.sessionId.trim() : ''
            if (id.length === 0 || sessionId.length === 0) {
              sendJson(res, 400, { ok: false, error: 'id and sessionId are required' })
              return
            }
            try {
              const current = await store.find(id)
              if (current === undefined || current.sessionId !== sessionId) {
                sendJson(res, 404, { ok: false, error: `no quick button has id "${id}" in this conversation` })
                return
              }
              const removed = await store.remove(id)
              if (removed === undefined) {
                sendJson(res, 404, { ok: false, error: `no quick button has id "${id}"` })
                return
              }
              const buttons = await store.list(sessionId)
              sendJson(res, 200, {
                ok: true,
                removed: { id: removed.id, label: removed.label },
                buttons: buttons.map(toWire),
              })
            } catch (error) {
              sendJson(res, 500, { ok: false, error: error?.message ?? 'failed to delete quick button' })
            }
          },
        }),
      'quick-buttons: delete route',
    )

    webCtx.effect(
      () =>
        webServer.register({
          kind: 'exact',
          path: RUN_ROUTE,
          async handler(req, res) {
            if (req.method !== 'POST') {
              sendJson(res, 405, { ok: false, error: 'method not allowed' })
              return
            }
            if (refuse(ctx, req, res)) return
            let body
            try {
              body = await readJsonBody(req)
            } catch (error) {
              sendJson(res, 400, { ok: false, error: error?.message ?? 'invalid request body' })
              return
            }
            const id = typeof body?.id === 'string' ? body.id.trim() : ''
            const sessionId = typeof body?.sessionId === 'string' ? body.sessionId.trim() : ''
            if (id.length === 0 || sessionId.length === 0) {
              sendJson(res, 400, { ok: false, error: 'id and sessionId are required' })
              return
            }
            const button = await store.find(id)
            if (button === undefined) {
              sendJson(res, 404, { ok: false, error: `no quick button has id "${id}"` })
              return
            }
            if (button.kind !== 'bash') {
              sendJson(res, 400, { ok: false, error: 'only bash buttons run on the Host; prompt buttons are sent by the browser' })
              return
            }
            if (button.sessionId !== sessionId) {
              sendJson(res, 404, { ok: false, error: `no quick button has id "${id}" in this conversation` })
              return
            }
            const shell = ctx.get('shell')
            const agents = ctx.get('agents')
            const workingDirectory = ctx.get('workingDirectory')
            if (shell === undefined || agents === undefined || workingDirectory === undefined) {
              sendJson(res, 503, { ok: false, error: 'shell execution is unavailable in this composition' })
              return
            }
            const agent = agents.get(sessionId)
            if (agent === undefined) {
              sendJson(res, 409, { ok: false, error: 'the session is not live in this process; reopen it and retry' })
              return
            }
            try {
              const workdir = await workingDirectory.ensure(agent)
              const spec = shell.resolve({
                command: button.command,
                workdir,
                timeoutMs: button.timeoutMs ?? DEFAULT_TIMEOUT_MS,
                onExpiry: 'kill',
                stdoutMaxBytes: MAX_STDOUT_BYTES,
              })
              const startedAt = Date.now()
              const execution = await shell.execute(spec)
              const result = await execution.result()
              sendJson(res, 200, {
                ok: true,
                run: {
                  id: button.id,
                  label: button.label,
                  command: button.command,
                  exitCode: result.exitCode,
                  signal: result.signal,
                  timedOut: result.timedOut,
                  aborted: result.aborted,
                  timeoutMs: result.timeoutMs,
                  durationMs: Date.now() - startedAt,
                  stdout: result.stdout.text,
                  stderr: result.stderr.text,
                  truncated: {
                    stdout: result.stdout.truncated,
                    stderr: result.stderr.truncated,
                  },
                  ...(result.sandbox === undefined
                    ? {}
                    : {
                        sandbox: {
                          mode: result.sandbox.mode,
                          denied: result.sandbox.denied === true,
                          runnerFailed: result.sandbox.runnerFailed === true,
                        },
                      }),
                },
              })
            } catch (error) {
              sendJson(res, 500, { ok: false, error: `command failed to start: ${error?.message ?? 'unknown error'}` })
            }
          },
        }),
      'quick-buttons: run route',
    )
  })
}
