import { spawnSync } from 'node:child_process'
import { createSign } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const APP_ID = '6169520'
const REPO = 'Slocaly/Kestion'
const KEY_PATH = join(homedir(), '.config/kestion-agent/private-key.pem')
const OWNER_CO_AUTHOR = 'Co-authored-by: Audart Lucas <48870153+Slocaly@users.noreply.github.com>'

const encodeJwtPart = (value) => Buffer.from(JSON.stringify(value)).toString('base64url')

function appJwt() {
  const now = Math.floor(Date.now() / 1000)
  const header = encodeJwtPart({ alg: 'RS256', typ: 'JWT' })
  const payload = encodeJwtPart({ iat: now - 60, exp: now + 540, iss: APP_ID })
  const signature = createSign('RSA-SHA256')
    .update(`${header}.${payload}`)
    .sign(readFileSync(KEY_PATH), 'base64url')
  return `${header}.${payload}.${signature}`
}

async function github(path, token, init = {}) {
  const response = await fetch(`https://api.github.com${path}`, {
    ...init,
    headers: {
      accept: 'application/vnd.github+json',
      authorization: `Bearer ${token}`,
      'user-agent': 'kestion-agent',
    },
  })
  if (!response.ok) {
    throw new Error(`GitHub ${path}: ${response.status} ${await response.text()}`)
  }
  return response.json()
}

const [command, ...args] = process.argv.slice(2)
if (!command) {
  console.error('Usage: as-agent.mjs <command> [args...]')
  process.exit(2)
}

const jwt = appJwt()
const { slug } = await github('/app', jwt)
const installation = await github(`/repos/${REPO}/installation`, jwt)
const { token } = await github(`/app/installations/${installation.id}/access_tokens`, jwt, {
  method: 'POST',
  body: JSON.stringify({ repositories: [REPO.split('/')[1]] }),
})
const name = `${slug}[bot]`
const { id } = await github(`/users/${encodeURIComponent(name)}`, token)
const email = `${id}+${name}@users.noreply.github.com`

const clearPersonalCredentialHelpers = ''
const appTokenCredentialHelper =
  '!f() { echo username=x-access-token; echo "password=$GH_TOKEN"; }; f'

const isGitCommit = command === 'git' && args[0] === 'commit'
const commandArgs = isGitCommit ? ['commit', '--trailer', OWNER_CO_AUTHOR, ...args.slice(1)] : args

const result = spawnSync(command, commandArgs, {
  stdio: 'inherit',
  env: {
    ...process.env,
    GH_TOKEN: token,
    GIT_AUTHOR_NAME: name,
    GIT_AUTHOR_EMAIL: email,
    GIT_COMMITTER_NAME: name,
    GIT_COMMITTER_EMAIL: email,
    GIT_CONFIG_COUNT: '2',
    GIT_CONFIG_KEY_0: 'credential.https://github.com.helper',
    GIT_CONFIG_VALUE_0: clearPersonalCredentialHelpers,
    GIT_CONFIG_KEY_1: 'credential.https://github.com.helper',
    GIT_CONFIG_VALUE_1: appTokenCredentialHelper,
  },
})
process.exit(result.status ?? 1)
