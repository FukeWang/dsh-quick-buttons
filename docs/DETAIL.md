# Quick buttons

Saves a complete instruction **or a shell command** as a button inside one conversation. Ask the agent for the button; it appears in a small floating panel at the right edge of that conversation, and clicking it runs the action and reports the result in a popup that closes itself.

## What it does

- **The agent creates the button.** Ask for a reusable action ("give me a button that reviews my current changes" or "give me a button that runs the test suite"), and the agent calls the `quick_buttons` tool to save it.
- **Prompt buttons send an instruction.** A click submits the saved instruction to the open session as an ordinary user prompt, so it runs like anything you typed yourself.
- **Bash buttons run a command.** A click executes the saved shell command in the open session's working directory through the Harness shell executor and reports the exit status and output in a popup at the bottom right. The command row carries a leading `$` so it is distinguishable at a glance.
- **You delete the button.** The `×` on a chip asks for a one-step confirmation (naming the button), then removes it for every session and browser tab of this profile.
- **Buttons belong to one conversation.** A button is stored with the conversation that created it and is never listed in any other conversation. Switching to another session hides the panel unless that session has its own buttons.
- **A subagent's button belongs to its parent conversation.** When a subagent creates a button, the tool resolves the root of the agent tree, so the button appears in the conversation you are actually looking at instead of disappearing into the child session. A subagent's list and delete calls resolve to that same root.

## Using it

Ask the agent in plain language:

- "Make a prompt button called /review/ that reviews the current changes and lists the risks."
- "Add a button that runs `pnpm test`."
- "Make a command button that shows `git status --short`."
- "Which quick buttons do I have?"
- "Delete the button with id 3f9c1a7b."

The agent tool is `quick_buttons` with four actions:

| Action | Required arguments | Result |
| --- | --- | --- |
| `create` | `label`, plus `instruction` (prompt) or `command` (bash) | Adds a button and shows it above the composer. |
| `list` | none | Returns every button with its id, kind, and payload. |
| `update` | `id`, plus any of `kind`, `label`, `instruction`, `command`, `timeoutMs` | Changes the button; switching kind requires the new kind's payload. |
| `delete` | `id` | Removes the button. |

Limits: a label is 1-32 characters, an instruction or command is at most 4000 characters, and one profile holds up to 50 buttons. A prompt instruction must stand alone, because it is sent without the conversation that created it. A bash command runs non-interactively with stdin closed.

## Command execution details

- Commands run in the working directory of the session whose button row you clicked, with the Harness shell executor and its configured sandbox policy.
- The default timeout is 30 seconds; the agent can set `timeoutMs` between 1 second and 5 minutes per button. On expiry the process is killed and the result says so.
- Output is captured and shown in the page only: it is not added to the conversation log and the model does not see it. The panel shows the tail of the output (up to 32 KB of stdout), the exit code or terminating signal, and the duration.
- A refused sandbox, a timeout, or a non-zero exit is reported in the panel instead of being thrown away.
- Only one command runs at a time in a given button row; the other command chips stay disabled until it settles.
- Running a command requires the authenticated Web GUI session, so a stray local process or another page cannot trigger a stored command through these routes.

## Where it lives

- A small **floating pill** (`⚡` with the button count) sits at the right edge of the window, outside the message flow. The message composer and the conversation are not resized or covered.
- Clicking the pill opens a panel listing this conversation's buttons; each row shows the label and, for a command, the exact command.
- Clicking a button closes the panel and reports the outcome in a **toast at the bottom right** that dismisses itself after about ten seconds (hover or focus pauses the countdown, `×` closes it immediately). Prompt buttons confirm with a short "Sent" toast; command buttons show a live "Running…" toast, then the exit state, duration, and output tail.
- The list is refreshed every few seconds, so a button the agent just created appears on its own.
- Buttons are stored in `quick-buttons.json` under the Harness home directory (`DSH_HOME`, usually `~/.dsh`); set `DSH_QUICK_BUTTONS_FILE` to use another path. Buttons without a conversation id (from a pre-scoping version) are not shown anywhere.
- Deleting the plugin leaves that file untouched; removing it resets the button lists.

## Limitations

- Only the Web GUI renders the buttons. CLI and headless sessions keep the tool but show no chip row.
- A prompt click queues the instruction; if the agent is already working in that session, it waits for the current turn instead of interrupting it.
- Command buttons are fire-and-forget: there is no interactive stdin, pager, long-running daemon support, and no cancel button while a command runs; the timeout is the only stop. For those, open a terminal.
- The result popup is transient by design: long output is capped and only its tail is shown. The same output is not written into the conversation, so the model does not see it.
- Button instructions and commands are plain text; they cannot carry attachments, images, or a different agent preset.
