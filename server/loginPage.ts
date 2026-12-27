import { createHash } from 'node:crypto'

const STYLE = `
:root{color-scheme:light;--bg:#fbfbf9;--control:#fff;--ink:#14161a;--ink-2:#5d6167;--line:#8c9095;--accent:#2f5d4f;--on:#fff;--error:#a92b2c}
@media(prefers-color-scheme:dark){:root{color-scheme:dark;--bg:#15171a;--control:#1d2024;--ink:#eeefec;--ink-2:#a0a4a8;--line:#70757b;--accent:#7fc0a6;--on:#15171a;--error:#f08a86}}
*{box-sizing:border-box}
body{margin:0;padding:18vh 20px 40px;background:var(--bg);color:var(--ink);font:16px/1.45 system-ui,sans-serif}
main{max-width:340px;margin:0 auto}
h1{font-size:22px;margin:0 0 24px;padding-bottom:12px;border-bottom:1px solid var(--ink)}
label{display:block;margin-bottom:6px}
input,button{width:100%;height:44px;font:inherit;border-radius:3px;border:1px solid var(--line);color:inherit}
input{padding:0 12px;background:var(--control)}
button{margin-top:12px;background:var(--accent);border-color:var(--accent);color:var(--on);cursor:pointer}
:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
p{margin:12px 0 0;font-size:14px;color:var(--ink-2)}
.error{color:var(--error)}
`

/** Allows exactly this style block and nothing else inline. */
export const LOGIN_CSP =
  `default-src 'none'; style-src 'sha256-${createHash('sha256').update(STYLE).digest('base64')}'; ` +
  "base-uri 'none'; form-action 'self'; frame-ancestors 'none'"

export const loginPage = (failed: boolean) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Log in – Investment simulator</title>
<style>${STYLE}</style>
</head>
<body>
<main>
<h1>Investment simulator</h1>
<form method="post" action="/login">
<label for="code">Access code</label>
<input id="code" name="code" type="password" autocomplete="current-password" maxlength="100" required autofocus${failed ? ' aria-invalid="true" aria-describedby="error"' : ''}>
${failed ? '<p class="error" id="error" role="alert">This code is not valid. Check it for typos, or ask for a new one.</p>\n' : ''}<button>Log in</button>
</form>
<p>You need a personal code from the owner of this app.</p>
</main>
</body>
</html>
`
