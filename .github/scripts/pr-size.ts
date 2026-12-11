import { execFileSync } from 'node:child_process'

interface ChangedFile {
  lines: number
  name: string
}

interface LabelEvent {
  actorLogin: string
  event: string
  labelName: string
}

const MAX_LINES = 300
const EXCEPTION_LABEL = 'size-exception'
const OWNER = 'Slocaly'
const LOCKFILE = /(?:^|\/)pnpm-lock\.yaml$/u
const GENERATED_FILE = /\.gen\.[cm]?[jt]sx?$/u
const UNCOUNTED_FILES = [LOCKFILE, GENERATED_FILE]
const NONE = 0
const ONE = 1
const RENAME_EXTRA_FIELDS = 2
const EVENTS_PER_PAGE = 100
const FIRST_PAGE = 1
const COLUMN_WIDTH = 6

const { BASE_SHA = 'origin/main', HEAD_SHA = 'HEAD', GH_TOKEN, GITHUB_REPOSITORY } = process.env
const pullRequestNumber = process.env['PR_NUMBER']

function toLineCount(numstatValue: string | undefined): number {
  const count = Number(numstatValue)
  return Number.isNaN(count) ? NONE : count
}

function parseNumstat(output: string): ChangedFile[] {
  const fields = output.split('\0').filter((field) => field !== '')
  const files: ChangedFile[] = []
  let index = NONE
  while (index < fields.length) {
    const [added, removed, path] = (fields[index] ?? '').split('\t')
    const isRename = path === ''
    const name = isRename ? fields[index + RENAME_EXTRA_FIELDS] : path
    files.push({ lines: toLineCount(added) + toLineCount(removed), name: name ?? '' })
    index += isRename ? ONE + RENAME_EXTRA_FIELDS : ONE
  }
  return files
}

function changedFiles(): ChangedFile[] {
  const args = ['diff', '--numstat', '-z', '--find-renames', `${BASE_SHA}...${HEAD_SHA}`]
  return parseNumstat(execFileSync('git', args, { encoding: 'utf8' }))
}

function isObject(value: unknown): value is object {
  return typeof value === 'object' && Boolean(value)
}

function readProperty(value: unknown, key: string): unknown {
  return isObject(value) && key in value ? Reflect.get(value, key) : undefined
}

function toLabelEvent(value: unknown): LabelEvent | undefined {
  const event = readProperty(value, 'event')
  const labelName = readProperty(readProperty(value, 'label'), 'name')
  const actorLogin = readProperty(readProperty(value, 'actor'), 'login')
  if (
    typeof event === 'string' &&
    typeof labelName === 'string' &&
    typeof actorLogin === 'string'
  ) {
    return { actorLogin, event, labelName }
  }
  return undefined
}

async function eventsPage(url: string, token: string): Promise<unknown[]> {
  const response = await fetch(url, { headers: { authorization: `Bearer ${token}` } })
  if (!response.ok) {
    throw new Error(`GitHub events: ${response.status}`)
  }
  const body: unknown = await response.json()
  if (!Array.isArray(body)) {
    throw new TypeError('GitHub events: unexpected response')
  }
  const events: unknown[] = body
  return events
}

async function pullRequestEvents(
  eventsUrl: string,
  token: string,
  page: number,
): Promise<unknown[]> {
  const batch = await eventsPage(`${eventsUrl}?per_page=${EVENTS_PER_PAGE}&page=${page}`, token)
  if (batch.length < EVENTS_PER_PAGE) {
    return batch
  }
  return [...batch, ...(await pullRequestEvents(eventsUrl, token, page + ONE))]
}

async function isExceptionLabelLastSetByOwner(): Promise<boolean> {
  if (
    pullRequestNumber === undefined ||
    GH_TOKEN === undefined ||
    GITHUB_REPOSITORY === undefined
  ) {
    return false
  }
  const eventsUrl = `https://api.github.com/repos/${GITHUB_REPOSITORY}/issues/${pullRequestNumber}/events`
  const events = await pullRequestEvents(eventsUrl, GH_TOKEN, FIRST_PAGE)
  const lastLabelEvent = events
    .map((event) => toLabelEvent(event))
    .findLast((event) => event?.labelName === EXCEPTION_LABEL)
  return lastLabelEvent?.event === 'labeled' && lastLabelEvent.actorLogin === OWNER
}

const files = changedFiles().filter(
  ({ name }) => !UNCOUNTED_FILES.some((pattern) => pattern.test(name)),
)
const total = files.reduce((sum, { lines }) => sum + lines, NONE)
console.log(`${total} changed lines (limit: ${MAX_LINES})`)

if (total > MAX_LINES) {
  if (await isExceptionLabelLastSetByOwner()) {
    console.log(`Allowed: ${OWNER} added the "${EXCEPTION_LABEL}" label.`)
  } else {
    for (const { name, lines } of files.toSorted((left, right) => right.lines - left.lines)) {
      console.log(`${String(lines).padStart(COLUMN_WIDTH)}  ${name}`)
    }
    console.error('This pull request is too large. Split it into smaller ones.')
    process.exitCode = 1
  }
}
