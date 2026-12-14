import { appendFileSync, existsSync, readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { spawnSync } from "node:child_process"

const root = process.cwd()
const metadata = JSON.parse(readFileSync(join(root, "package.json"), "utf8"))
const testFile = /\.(test|spec)\.[cm]?[jt]sx?$/
const ignored = new Set(["node_modules", ".next", ".turbo", "coverage", "dist"])

function containsTests(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!ignored.has(entry.name) && containsTests(join(directory, entry.name))) return true
    } else if (testFile.test(entry.name)) {
      return true
    }
  }
  return false
}

if (!containsTests(root)) {
  const message = `NO TESTS: ${metadata.name} has no test files; its test suite is deferred.`
  console.log(message)
  const summaryPath = process.env.GITHUB_STEP_SUMMARY
  if (summaryPath && existsSync(summaryPath)) {
    appendFileSync(summaryPath, `\n### ${message}\n`)
  } else if (summaryPath) {
    appendFileSync(summaryPath, `### ${message}\n`)
  }
  process.exit(0)
}

const result = spawnSync("pnpm", ["exec", "vitest", "run"], {
  cwd: root,
  stdio: "inherit",
  env: process.env,
})
if (result.error) throw result.error
process.exit(result.status ?? 1)
