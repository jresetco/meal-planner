/** The audit as one HTML file without outside parts. Dark on screen, white on paper. */
import type { Audit, AuditFood, AuditLine } from './audit'

const esc = (text: string): string =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** `what` names the row in the copied corrections. */
const wrong = (id: string, what: string): string => `
  <div class="wrong" data-id="${esc(id)}" data-what="${esc(what)}">
    <label><input type="checkbox"> Wrong</label>
    <input type="text" aria-label="What should it be?" placeholder="What should it be?" hidden>
  </div>`

const amounts = ({ recipes, store, isConverted }: AuditFood): string => `
  <dl>
    <div><dt>Recipes ask for</dt><dd>${esc(recipes || 'No amount')}</dd></div>
    <div><dt>${isConverted ? 'Buy' : 'On the list'}</dt><dd class="${isConverted ? 'store' : ''}">${esc(store || 'No amount')}</dd></div>
  </dl>`

const foodRow = (food: AuditFood): string => `
  <li class="food">
    <div class="head"><h3>${esc(food.name)}</h3>${wrong(`food:${food.key}`, `${food.name} (${food.recipes || 'no amount'} -> ${food.store || 'no amount'})`)}</div>
    ${food.doubts.length > 0 ? `<p class="doubt">${food.doubts.map(esc).join(' · ')}</p>` : ''}
    ${amounts(food)}
    <ul>${food.lines.map(({ line, recipe }) => `<li>${esc(line)} <small>${esc(recipe)}</small></li>`).join('')}</ul>
  </li>`

const lineRow = ({ recipe, line, keys, read, store, leftOut, doubts }: AuditLine, i: number): string => `
  <tr data-text="${esc(`${line} ${recipe} ${keys.join(' ')}`.toLowerCase())}">
    <td>${esc(line)}<small>${esc(recipe)}</small></td>
    <td>${leftOut ? `<em>${esc(leftOut)}, left out</em>` : esc(keys.join(', '))}${doubts.map(doubt => `<small class="doubt">${esc(doubt)}</small>`).join('')}</td>
    <td>${esc(read)}</td>
    <td>${esc(store)}</td>
    <td>${wrong(`line:${i}:${line}`, `"${line}" (${recipe}) -> ${leftOut ? 'left out' : keys.join(', ')}`)}</td>
  </tr>`

const lineDoubt = (line: AuditLine, i: number): string => `
  <li class="food">
    <div class="head"><h3>${esc(line.line)}</h3>${wrong(`doubt:${i}:${line.line}`, `"${line.line}" (${line.recipe}) -> ${line.keys.join(', ')}`)}</div>
    <p class="doubt">${line.doubts.map(esc).join(' · ')}</p>
    <p>Read as <b>${esc(line.keys.join(', '))}</b>${line.store ? `, ${esc(line.store)}` : ''} <small>${esc(line.recipe)}</small></p>
  </li>`

const STYLE = `
:root {
  color-scheme: dark;
  --page: #14181d; --card: #1d232a; --line: #343d47; --text: #e8ecf0; --soft: #aeb9c4;
  --good: #7fd6a0; --doubt: #f0c069; --link: #8fc2ff; --wrong: #3a2326;
}
* { box-sizing: border-box; }
body { margin: 0; background: var(--page); color: var(--text); font: 16px/1.5 system-ui, sans-serif; }
main { max-width: 1100px; margin: 0 auto; padding: 24px 16px 120px; }
h1 { font-size: 1.7rem; margin: 0 0 4px; } h2 { font-size: 1.25rem; margin: 40px 0 4px; } h3 { font-size: 1rem; margin: 0; overflow-wrap: anywhere; }
p { margin: 4px 0; } small { color: var(--soft); font-size: .85rem; } td small { display: block; }
nav { display: flex; flex-wrap: wrap; gap: 4px 20px; margin: 16px 0; } a { color: var(--link); }
.counts { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 12px; margin: 20px 0; padding: 0; list-style: none; }
.counts li { background: var(--card); border: 1px solid var(--line); border-radius: 10px; padding: 12px; } .counts b { display: block; font-size: 1.5rem; }
.foods { list-style: none; padding: 0; display: grid; gap: 12px; margin: 12px 0; }
.food { background: var(--card); border: 1px solid var(--line); border-radius: 10px; padding: 12px 16px; }
.food ul { margin: 8px 0 0; padding-left: 20px; } .food ul li { overflow-wrap: anywhere; }
.head { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 4px 16px; }
.doubt { color: var(--doubt); } .store { color: var(--good); font-weight: 600; }
dl { display: flex; flex-wrap: wrap; gap: 4px 32px; margin: 6px 0; } dl div { display: flex; gap: 8px; } dt { color: var(--soft); } dd { margin: 0; }
.wrong { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; } .wrong label { display: inline-flex; gap: 6px; align-items: center; min-height: 32px; cursor: pointer; white-space: nowrap; }
input[type=checkbox] { width: 20px; height: 20px; } input[type=text], input[type=search], textarea { background: var(--page); color: var(--text); border: 1px solid var(--soft); border-radius: 6px; padding: 6px 10px; font: inherit; max-width: 100%; }
button { background: var(--link); color: #0c1a2b; border: 0; border-radius: 8px; padding: 10px 16px; font: inherit; font-weight: 600; cursor: pointer; }
:is(button, input, a, textarea):focus-visible { outline: 3px solid var(--link); outline-offset: 2px; }
.is-wrong { background: var(--wrong); }
.table { overflow-x: auto; } table { border-collapse: collapse; width: 100%; min-width: 760px; } th, td { text-align: left; vertical-align: top; padding: 8px; border-bottom: 1px solid var(--line); overflow-wrap: anywhere; } th { color: var(--soft); font-weight: 600; }
td:first-child { width: 36%; }
#bar { position: fixed; inset: auto 0 0; background: var(--card); border-top: 1px solid var(--line); padding: 10px 16px; display: flex; flex-wrap: wrap; gap: 8px 16px; align-items: center; justify-content: center; }
#copied { width: 100%; max-width: 900px; height: 120px; }
[hidden] { display: none !important; }
@media print {
  :root { color-scheme: light; --page: #fff; --card: #fff; --line: #bbb; --text: #111; --soft: #444; --good: #14532d; --doubt: #7a4a00; --link: #111; --wrong: #f3dede; }
  #bar, nav, .search { display: none; } .food, tr { break-inside: avoid; } main { padding: 0; max-width: none; } table { min-width: 0; font-size: 10pt; }
}`

const SCRIPT = `
const KEY = 'ingredient-audit'
let saved = {}
try { saved = JSON.parse(localStorage.getItem(KEY)) || {} } catch {}
const rows = [...document.querySelectorAll('.wrong')]
const status = document.getElementById('status')
const show = () => { const n = Object.keys(saved).length; status.textContent = n === 0 ? 'Nothing marked wrong' : n + ' marked wrong' }
const store = () => { try { localStorage.setItem(KEY, JSON.stringify(saved)) } catch {} show() }
for (const row of rows) {
  const { id, what } = row.dataset
  const [box, note] = row.querySelectorAll('input')
  const mark = () => { note.hidden = !box.checked; row.closest('li.food, tr').classList.toggle('is-wrong', box.checked) }
  box.checked = id in saved
  note.value = saved[id]?.note ?? ''
  mark()
  box.addEventListener('change', () => { if (box.checked) saved[id] = { what, note: note.value }; else delete saved[id]; mark(); store(); if (box.checked) note.focus() })
  note.addEventListener('input', () => { saved[id] = { what, note: note.value }; store() })
}
show()
document.getElementById('copy').addEventListener('click', async () => {
  const entries = Object.values(saved)
  const text = entries.length === 0 ? 'No corrections.' : 'My corrections\\n' + entries.map(({ what, note }) => '- ' + what + (note ? ': ' + note : ': wrong')).join('\\n')
  const area = document.getElementById('copied')
  area.value = text
  try { await navigator.clipboard.writeText(text); status.textContent = 'Copied' } catch { area.hidden = false; area.select(); status.textContent = 'Copy the text above' }
})
const lines = [...document.querySelectorAll('tr[data-text]')]
document.getElementById('search').addEventListener('input', event => {
  const words = event.target.value.toLowerCase().split(/\\s+/).filter(Boolean)
  let shown = 0
  for (const line of lines) { const hit = words.every(word => line.dataset.text.includes(word)); line.hidden = !hit; if (hit) shown++ }
  document.getElementById('found').textContent = shown + ' of ' + lines.length + ' lines'
})`

export function reportPage({ recipeCount, lines, foods, pairs }: Audit): string {
  const doubtful = foods.filter(food => food.doubts.length > 0)
  const doubtfulLines = lines.map((line, i) => ({ line, i })).filter(({ line }) => line.doubts.length > 0)
  const merged = foods.filter(food => food.lines.length > 1 && food.doubts.length === 0)
  const converted = foods.filter(food => food.isConverted)
  const leftOut = lines.filter(line => line.leftOut)
  const mergedLines = foods.filter(food => food.lines.length > 1).reduce((n, food) => n + food.lines.length, 0)
  const pairRows = (asks: boolean) => pairs.filter(pair => pair.asks === asks).map(({ a, b }) => `
    <li class="food"><div class="head"><h3>${esc(a)} / ${esc(b)}</h3>${wrong(`pair:${a}|${b}`, `${a} / ${b} (kept apart${asks ? ', asks' : ''})`)}</div></li>`).join('')

  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Ingredient audit</title><style>${STYLE}</style></head><body><main>
<h1>Ingredient audit</h1>
<p>What the grocery list makes of ${count(recipeCount, 'recipe')}, as if all were on one trip. Mark what is wrong, then copy your corrections with the button at the bottom.</p>
<p><small>This run used the built-in ingredient parser. In the app the AI reads recipes first; the merging and the store amounts are the same rules.</small></p>
<ul class="counts">
  <li><b>${lines.length}</b>recipe lines</li>
  <li><b>${foods.length}</b>items on the list</li>
  <li><b>${mergedLines}</b>lines merged into ${foods.filter(food => food.lines.length > 1).length} items</li>
  <li><b>${converted.length}</b>items with a store amount</li>
  <li><b>${doubtful.length + doubtfulLines.length}</b>worth a look</li>
  <li><b>${leftOut.length}</b>lines left out</li>
</ul>
<nav><a href="#doubtful">Worth a look</a><a href="#merged">Merged items</a><a href="#apart">Similar names kept apart</a><a href="#lines">Every line</a></nav>

<h2 id="doubtful">Worth a look</h2>
<p>The rules were less sure here, so start with these.</p>
<ul class="foods">${doubtful.map(foodRow).join('')}${doubtfulLines.map(({ line, i }) => lineDoubt(line, i)).join('')}</ul>

<h2 id="merged">Merged items</h2>
<p>${count(merged.length, 'item')} made of two or more lines. Merged items from the part above aren't repeated.</p>
<ul class="foods">${merged.map(foodRow).join('')}</ul>

<h2 id="apart">Similar names kept apart</h2>
<p>For these the list asks "Are these the same thing?" and remembers the answer.</p>
<ul class="foods">${pairRows(true)}</ul>
<p>These stay two items without a question. You can still merge them by hand.</p>
<ul class="foods">${pairRows(false)}</ul>

<h2 id="lines">Every line</h2>
<p class="search"><input type="search" id="search" aria-label="Search the lines" placeholder="Search lines, recipes or items"> <small id="found">${lines.length} lines</small></p>
<div class="table"><table><thead><tr><th>Recipe line</th><th>Item</th><th>Read as</th><th>Store amount for this line</th><th>Correct?</th></tr></thead>
<tbody>${lines.map(lineRow).join('')}</tbody></table></div>
</main>
<div id="bar"><textarea id="copied" aria-label="Your corrections" readonly hidden></textarea><span id="status" role="status"></span><button type="button" id="copy">Copy my corrections</button></div>
<script>${SCRIPT}</script></body></html>
`
}
