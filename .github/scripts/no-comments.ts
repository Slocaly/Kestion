import { existsSync, readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { parseSync } from 'oxc-parser'

const SCRIPT_FILE = /\.[cm]?[jt]sx?$/u
const QUOTED_STRING = /"(?:\\.|[^"\\])*"|'[^']*'/gu
const TEXT_FORMATS = [
  { comment: /(?:^|\s)#/u, file: /\.ya?ml$|(?:^|\/)(?:\.gitignore|CODEOWNERS)$/u },
  { comment: /\/[/*]/u, file: /\.jsonc?$/u },
  { comment: /\/\*/u, file: /\.css$/u },
  { comment: /<!--/u, file: /\.(?:html|svg)$/u },
]
const GENERATED_FILE = /(?:^|\/)pnpm-lock\.yaml$/u
const START_OF_FILE = 0
const FIRST_LINE = 1

function repositoryFiles(): string[] {
  const args = ['ls-files', '-z', '--cached', '--others', '--exclude-standard']
  return execFileSync('git', args, { encoding: 'utf8' })
    .split('\0')
    .filter((file) => file !== '' && existsSync(file) && !GENERATED_FILE.test(file))
}

function scriptCommentLines(file: string, source: string): number[] {
  return parseSync(file, source).comments.map(
    ({ start }) => source.slice(START_OF_FILE, start).split('\n').length,
  )
}

function textCommentLines(source: string, comment: RegExp): number[] {
  return source
    .split('\n')
    .flatMap((line, index) =>
      comment.test(line.replaceAll(QUOTED_STRING, '""')) ? [index + FIRST_LINE] : [],
    )
}

function commentLines(file: string): number[] {
  const source = readFileSync(file, 'utf8')
  if (SCRIPT_FILE.test(file)) {
    return scriptCommentLines(file, source)
  }
  const format = TEXT_FORMATS.find((candidate) => candidate.file.test(file))
  if (!format) {
    return []
  }
  return textCommentLines(source, format.comment)
}

const found = repositoryFiles().flatMap((file) =>
  commentLines(file).map((line) => `${file}:${line}`),
)

if (found.some(Boolean)) {
  console.error(`Comments are not allowed:\n${found.join('\n')}`)
  process.exitCode = 1
}
