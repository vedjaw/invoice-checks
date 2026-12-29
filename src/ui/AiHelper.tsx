import { useRef, useState } from 'react'
import { FREE_MODELS } from '../engine/ai'
import { connect, disconnect, savedKey } from './connect'

export function AiHelper() {
  const dialog = useRef<HTMLDialogElement>(null)
  const [on, setOn] = useState(savedKey() !== null)
  return (
    <>
      <button className="quiet ai" onClick={() => dialog.current?.showModal()}>
        AI helper: <strong>{on ? 'on' : 'off'}</strong>
      </button>
      <dialog ref={dialog} aria-labelledby="ai-title">
        <h2 id="ai-title">AI helper</h2>
        <p>Rules match invoice lines first. The AI is only asked about a line when no item code, wording or model number fits.</p>
        <ul>
          <li>It suggests a PO line. The unit and price, or the model number, must agree before the suggestion is used.</li>
          <li>It sees item names, units and prices. It never sees vendor names, tax numbers or bank details.</li>
          <li>It uses free models through OpenRouter, starting with {FREE_MODELS[0].replace(':free', '')}. New accounts get 50 free requests a day.</li>
        </ul>
        {on ? (
          <p>Connected. The key is kept in this browser only.</p>
        ) : (
          <p>You sign in on openrouter.ai and approve. OpenRouter then creates a key for this browser. No key is stored in the page or its code.</p>
        )}
        <div className="actions">
          <button onClick={() => dialog.current?.close()}>Close</button>
          {on ? (
            <button
              onClick={() => {
                disconnect()
                setOn(false)
              }}
            >
              Disconnect
            </button>
          ) : (
            <button className="primary" onClick={() => void connect()}>
              Connect with OpenRouter
            </button>
          )}
        </div>
      </dialog>
    </>
  )
}
