import { hashCode, isValidName, newCode } from './access.ts'

// Usage: npm run access -- anna ben
const names = process.argv.slice(2)
if (names.length === 0 || !names.every(isValidName)) {
  console.error('Usage: npm run access -- name [name…]\nNames can contain letters, digits, _ and -, without spaces.')
  process.exit(1)
}
const people = names.map((name) => ({ name, code: newCode() }))
console.log('Send each person their code privately. Codes are not stored anywhere, so copy them now:\n')
for (const p of people) console.log(`  ${p.name}: ${p.code}`)
console.log('\nAdd these lines to APP_USERS in Render, under Environment:\n')
for (const p of people) console.log(`${p.name}:${hashCode(p.code)}`)
