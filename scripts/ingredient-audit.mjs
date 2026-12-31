/**
 * Runs the grocery list's ingredient rules over a file of recipes and writes a
 * page to check the result with. Uses the built-in parser only: no AI, no
 * database, nothing leaves this computer.
 *
 *   node scripts/ingredient-audit.mjs <recipes.json> <report.html>
 *   node scripts/ingredient-audit.mjs <recipes.json> --text     (a plain listing in the terminal)
 *
 * recipes.json: [{ "name": "Soup", "servings": "4", "ingredients": "2 carrots\n1 onion" }]
 * The report holds the text of the recipes, so keep it out of the repository.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { runnerImport } from 'vite'

const root = resolve(import.meta.dirname, '..')
const load = async path => (await runnerImport(resolve(root, path), { root, resolve: { tsconfigPaths: true }, logLevel: 'error' })).module

const [input, output] = process.argv.slice(2)
if (!input || !output) {
  console.error('Usage: node scripts/ingredient-audit.mjs <recipes.json> <report.html | --text>')
  process.exit(1)
}

const { auditRecipes, asText } = await load('scripts/ingredient-audit/audit.ts')
const { reportPage } = await load('scripts/ingredient-audit/report.ts')
const audit = await auditRecipes(JSON.parse(readFileSync(input, 'utf8')))
if (output === '--text') console.log(asText(audit))
else {
  writeFileSync(output, reportPage(audit))
  console.log(`${audit.lines.length} lines from ${audit.recipeCount} recipes, ${audit.foods.length} items: ${resolve(output)}`)
}
