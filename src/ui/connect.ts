/**
 * Connecting a free AI model. The person signs in on openrouter.ai and approves; OpenRouter then hands this page a key.
 * The key stays in this browser. It is never part of the code or the repository, because this page is public.
 */
const KEY = 'openrouter-key'
const VERIFIER = 'openrouter-verifier'

export const savedKey = () => localStorage.getItem(KEY)
export const disconnect = () => localStorage.removeItem(KEY)

const base64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

export async function connect(): Promise<void> {
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)))
  const state = base64url(crypto.getRandomValues(new Uint8Array(16)))
  sessionStorage.setItem(VERIFIER, JSON.stringify({ verifier, state }))
  const challenge = base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))))
  const params = new URLSearchParams({
    callback_url: location.origin + location.pathname, code_challenge: challenge, code_challenge_method: 'S256', state,
    key_label: 'Invoice checks demo', limit: '1', expiration: '90-days', // free models cost nothing; the limit is only a safety net
  })
  location.assign(`https://openrouter.ai/auth?${params}`)
}

/** Runs when the page opens. If we are coming back from OpenRouter, swap the one-time code for a key. */
export async function finishConnecting(): Promise<string | null> {
  const params = new URLSearchParams(location.search)
  const code = params.get('code')
  if (!code) return null
  const saved = JSON.parse(sessionStorage.getItem(VERIFIER) ?? 'null') as { verifier: string; state: string } | null
  sessionStorage.removeItem(VERIFIER)
  history.replaceState(null, '', location.pathname + location.hash) // take the code out of the address bar
  if (!saved || params.get('state') !== saved.state) return 'The AI sign-in was not started from this page, so it was ignored. Try connecting again.'
  try {
    const response = await fetch('https://openrouter.ai/api/v1/auth/keys', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, code_verifier: saved.verifier, code_challenge_method: 'S256' }),
    })
    const { key } = (await response.json()) as { key?: string }
    if (!response.ok || !key) throw new Error()
    localStorage.setItem(KEY, key)
    return null
  } catch {
    return 'OpenRouter did not finish the sign-in. Try connecting again.'
  }
}
