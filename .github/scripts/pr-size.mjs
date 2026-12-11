// Fails when a pull request changes more lines than allowed (see docs/PLAN.md).
// Runs in CI, and locally against origin/main: node .github/scripts/pr-size.mjs
import { execFileSync } from 'node:child_process'

const MAX_LINES = 300
const EXCEPTION_LABEL = 'size-exception'
const OWNER = 'Slocaly'
// Lockfile and generated files don't count.
const IGNORED = [/(^|\/)pnpm-lock\.yaml$/, /\.gen\.[cm]?[jt]sx?$/]

const { BASE_SHA = 'origin/main', HEAD_SHA = 'HEAD', PR_NUMBER, GH_TOKEN, GITHUB_REPOSITORY } = process.env

function changedFiles() {
  const args = ['diff', '--numstat', '-z', '--find-renames', `${BASE_SHA}...${HEAD_SHA}`]
  const fields = execFileSync('git', args, { encoding: 'utf8' }).split('\0')
  const files = []
  for (let i = 0; i < fields.length; i++) {
    if (!fields[i]) continue
    const [added, removed, path] = fields[i].split('\t')
    // For a rename, `path` is empty and the old and new paths are the next two fields.
    const name = path || fields[(i += 2)]
    // Binary files report "-" instead of a number of lines.
    files.push({ name, lines: (Number(added) || 0) + (Number(removed) || 0) })
  }
  return files
}

// The exception only counts if the owner is the last one who added the label.
async function ownerGrantedException() {
  if (!PR_NUMBER) return false
  const events = []
  for (let page = 1; ; page++) {
    const url = `https://api.github.com/repos/${GITHUB_REPOSITORY}/issues/${PR_NUMBER}/events?per_page=100&page=${page}`
    const response = await fetch(url, { headers: { authorization: `Bearer ${GH_TOKEN}` } })
    if (!response.ok) throw new Error(`GitHub events: ${response.status}`)
    const batch = await response.json()
    events.push(...batch)
    if (batch.length < 100) break
  }
  const last = events.findLast((event) => event.label?.name === EXCEPTION_LABEL)
  return last?.event === 'labeled' && last.actor.login === OWNER
}

const files = changedFiles().filter(({ name }) => !IGNORED.some((pattern) => pattern.test(name)))
const total = files.reduce((sum, { lines }) => sum + lines, 0)
console.log(`${total} changed lines (limit: ${MAX_LINES})`)

if (total > MAX_LINES) {
  if (await ownerGrantedException()) {
    console.log(`Allowed: ${OWNER} added the "${EXCEPTION_LABEL}" label.`)
  } else {
    for (const { name, lines } of files.toSorted((a, b) => b.lines - a.lines)) {
      console.log(`${String(lines).padStart(6)}  ${name}`)
    }
    console.error('This pull request is too large. Split it into smaller ones.')
    process.exit(1)
  }
}
