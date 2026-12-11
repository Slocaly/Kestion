import { createSign } from 'node:crypto'
import { homedir } from 'node:os'
import path from 'node:path'
import { readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'

const APP_ID = '6169520'
const REPO_OWNER = 'Slocaly'
const REPO_NAME = 'Kestion'
const KEY_PATH = path.join(homedir(), '.config/kestion-agent/private-key.pem')
const OWNER_CO_AUTHOR = 'Co-authored-by: Audart Lucas <48870153+Slocaly@users.noreply.github.com>'
const MILLISECONDS_PER_SECOND = 1000
const CLOCK_DRIFT_SECONDS = 60
const JWT_LIFETIME_SECONDS = 540
const NODE_AND_SCRIPT_ARGUMENTS = 2
const USAGE_EXIT_CODE = 2
const FAILURE_EXIT_CODE = 1
const CLEAR_PERSONAL_CREDENTIAL_HELPERS = ''
const APP_TOKEN_CREDENTIAL_HELPER =
  '!f() { echo username=x-access-token; echo "password=$GH_TOKEN"; }; f'

function isObject(value: unknown): value is object {
  return typeof value === 'object' && Boolean(value)
}

function readProperty(value: unknown, key: string): unknown {
  return isObject(value) && key in value ? Reflect.get(value, key) : undefined
}

function readString(value: unknown, key: string): string {
  const property = readProperty(value, key)
  if (typeof property !== 'string') {
    throw new TypeError(`Unexpected GitHub response: "${key}" is not a string`)
  }
  return property
}

function readNumber(value: unknown, key: string): number {
  const property = readProperty(value, key)
  if (typeof property !== 'number') {
    throw new TypeError(`Unexpected GitHub response: "${key}" is not a number`)
  }
  return property
}

function encodeJwtPart(value: unknown): string {
  return Buffer.from(JSON.stringify(value)).toString('base64url')
}

function appJwt(): string {
  const now = Math.floor(Date.now() / MILLISECONDS_PER_SECOND)
  const header = encodeJwtPart({ alg: 'RS256', typ: 'JWT' })
  const payload = encodeJwtPart({
    exp: now + JWT_LIFETIME_SECONDS,
    iat: now - CLOCK_DRIFT_SECONDS,
    iss: APP_ID,
  })
  const signature = createSign('RSA-SHA256')
    .update(`${header}.${payload}`)
    .sign(readFileSync(KEY_PATH), 'base64url')
  return `${header}.${payload}.${signature}`
}

async function github(endpoint: string, token: string, init: RequestInit = {}): Promise<unknown> {
  const response = await fetch(`https://api.github.com${endpoint}`, {
    ...init,
    headers: {
      accept: 'application/vnd.github+json',
      authorization: `Bearer ${token}`,
      'user-agent': 'kestion-agent',
    },
  })
  if (!response.ok) {
    throw new Error(`GitHub ${endpoint}: ${response.status} ${await response.text()}`)
  }
  const body: unknown = await response.json()
  return body
}

interface BotIdentity {
  email: string
  name: string
}

async function installationToken(jwt: string): Promise<string> {
  const installation = await github(`/repos/${REPO_OWNER}/${REPO_NAME}/installation`, jwt)
  const accessToken = await github(
    `/app/installations/${readNumber(installation, 'id')}/access_tokens`,
    jwt,
    { body: JSON.stringify({ repositories: [REPO_NAME] }), method: 'POST' },
  )
  return readString(accessToken, 'token')
}

async function botIdentity(jwt: string, token: string): Promise<BotIdentity> {
  const slug = readString(await github('/app', jwt), 'slug')
  const name = `${slug}[bot]`
  const botId = readNumber(await github(`/users/${encodeURIComponent(name)}`, token), 'id')
  return { email: `${botId}+${name}@users.noreply.github.com`, name }
}

function withOwnerAsCoAuthor(command: string, args: string[]): string[] {
  const [subcommand, ...subcommandArgs] = args
  const isGitCommit = command === 'git' && subcommand === 'commit'
  return isGitCommit ? ['commit', '--trailer', OWNER_CO_AUTHOR, ...subcommandArgs] : args
}

function agentEnvironment(token: string, { email, name }: BotIdentity): NodeJS.ProcessEnv {
  return {
    ...process.env,
    GH_TOKEN: token,
    GIT_AUTHOR_EMAIL: email,
    GIT_AUTHOR_NAME: name,
    GIT_COMMITTER_EMAIL: email,
    GIT_COMMITTER_NAME: name,
    GIT_CONFIG_COUNT: '2',
    GIT_CONFIG_KEY_0: 'credential.https://github.com.helper',
    GIT_CONFIG_KEY_1: 'credential.https://github.com.helper',
    GIT_CONFIG_VALUE_0: CLEAR_PERSONAL_CREDENTIAL_HELPERS,
    GIT_CONFIG_VALUE_1: APP_TOKEN_CREDENTIAL_HELPER,
  }
}

async function runAsAgent(command: string, args: string[]): Promise<number> {
  const jwt = appJwt()
  const token = await installationToken(jwt)
  const identity = await botIdentity(jwt, token)
  const result = spawnSync(command, withOwnerAsCoAuthor(command, args), {
    env: agentEnvironment(token, identity),
    stdio: 'inherit',
  })
  return result.status ?? FAILURE_EXIT_CODE
}

const [command, ...args] = process.argv.slice(NODE_AND_SCRIPT_ARGUMENTS)

if (command === undefined) {
  console.error('Usage: as-agent.ts <command> [args...]')
  process.exitCode = USAGE_EXIT_CODE
} else {
  process.exitCode = await runAsAgent(command, args)
}
