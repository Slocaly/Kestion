import { execFileSync } from 'node:child_process'

const MAX_LINES = 300
const EXCEPTION_LABEL = 'size-exception'
const OWNER = 'Slocaly'
const LOCKFILE = /(^|\/)pnpm-lock\.yaml$/
const GENERATED_FILE = /\.gen\.[cm]?[jt]sx?$/
const UNCOUNTED_FILES = [LOCKFILE, GENERATED_FILE]

const {
  BASE_SHA = 'origin/main',
  HEAD_SHA = 'HEAD',
  PR_NUMBER,
  GH_TOKEN,
  GITHUB_REPOSITORY,
} = process.env

const toLineCountOrZeroForBinary = (numstatValue) => Number(numstatValue) || 0

function changedFiles() {
  const args = ['diff', '--numstat', '-z', '--find-renames', `${BASE_SHA}...${HEAD_SHA}`]
  const fields = execFileSync('git', args, { encoding: 'utf8' }).split('\0')
  const files = []
  for (let i = 0; i < fields.length; i++) {
    if (!fields[i]) continue
    const [added, removed, path] = fields[i].split('\t')
    const isRename = path === ''
    const name = isRename ? fields[(i += 2)] : path
    files.push({
      name,
      lines: toLineCountOrZeroForBinary(added) + toLineCountOrZeroForBinary(removed),
    })
  }
  return files
}

async function pullRequestEvents() {
  const events = []
  for (let page = 1; ; page++) {
    const url = `https://api.github.com/repos/${GITHUB_REPOSITORY}/issues/${PR_NUMBER}/events?per_page=100&page=${page}`
    const response = await fetch(url, { headers: { authorization: `Bearer ${GH_TOKEN}` } })
    if (!response.ok) throw new Error(`GitHub events: ${response.status}`)
    const batch = await response.json()
    events.push(...batch)
    if (batch.length < 100) return events
  }
}

async function isExceptionLabelLastSetByOwner() {
  if (!PR_NUMBER) return false
  const events = await pullRequestEvents()
  const lastLabelEvent = events.findLast((event) => event.label?.name === EXCEPTION_LABEL)
  return lastLabelEvent?.event === 'labeled' && lastLabelEvent.actor.login === OWNER
}

const files = changedFiles().filter(
  ({ name }) => !UNCOUNTED_FILES.some((pattern) => pattern.test(name)),
)
const total = files.reduce((sum, { lines }) => sum + lines, 0)
console.log(`${total} changed lines (limit: ${MAX_LINES})`)

if (total > MAX_LINES) {
  if (await isExceptionLabelLastSetByOwner()) {
    console.log(`Allowed: ${OWNER} added the "${EXCEPTION_LABEL}" label.`)
  } else {
    for (const { name, lines } of files.toSorted((a, b) => b.lines - a.lines)) {
      console.log(`${String(lines).padStart(6)}  ${name}`)
    }
    console.error('This pull request is too large. Split it into smaller ones.')
    process.exit(1)
  }
}
