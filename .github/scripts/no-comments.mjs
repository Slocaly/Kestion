import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { parseSync } from 'oxc-parser'

const SCRIPT_FILE = /\.[cm]?[jt]sx?$/
const QUOTED_STRING = /"(?:\\.|[^"\\])*"|'[^']*'/g
const TEXT_FORMATS = [
  { file: /\.ya?ml$|(^|\/)(\.gitignore|CODEOWNERS)$/, comment: /(^|\s)#/ },
  { file: /\.jsonc?$/, comment: /\/[/*]/ },
  { file: /\.css$/, comment: /\/\*/ },
  { file: /\.(html|svg)$/, comment: /<!--/ },
]
const GENERATED_FILE = /(^|\/)pnpm-lock\.yaml$/

function repositoryFiles() {
  const args = ['ls-files', '-z', '--cached', '--others', '--exclude-standard']
  return execFileSync('git', args, { encoding: 'utf8' })
    .split('\0')
    .filter((file) => file && existsSync(file) && !GENERATED_FILE.test(file))
}

function scriptCommentLines(file, source) {
  return parseSync(file, source).comments.map(
    ({ start }) => source.slice(0, start).split('\n').length,
  )
}

function textCommentLines(source, comment) {
  return source
    .split('\n')
    .flatMap((line, index) => (comment.test(line.replace(QUOTED_STRING, '""')) ? [index + 1] : []))
}

function commentLines(file) {
  const source = readFileSync(file, 'utf8')
  if (SCRIPT_FILE.test(file)) return scriptCommentLines(file, source)
  const format = TEXT_FORMATS.find((candidate) => candidate.file.test(file))
  return format ? textCommentLines(source, format.comment) : []
}

const found = repositoryFiles().flatMap((file) =>
  commentLines(file).map((line) => `${file}:${line}`),
)

if (found.length > 0) {
  console.error(`Comments are not allowed:\n${found.join('\n')}`)
  process.exit(1)
}
