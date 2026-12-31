'use client'

import { useState, type InputHTMLAttributes } from 'react'
import { Eye, EyeOff } from 'lucide-react'

type Props = InputHTMLAttributes<HTMLInputElement> & {
  id: string
  label: string
  error?: string
  currency?: boolean
  testId: string
}

export function EntryField({ id, label, type = 'text', testId, error, currency, ...props }: Props) {
  const [visible, setVisible] = useState(false)
  const password = type === 'password'
  const errorId = id + '-error'
  return (
    <div className="entry-field">
      <label htmlFor={id}>{label}{currency && <span className="sr-only"> (₦)</span>}</label>
      <div className="entry-control">
        {currency && <span className="entry-currency" aria-hidden>₦</span>}
        <input {...props} className="settings-input" id={id} name={id} data-testid={testId}
          required type={password && visible ? 'text' : type}
          aria-invalid={!!error} aria-describedby={error ? errorId : undefined} />
        {password && <button type="button" className="entry-toggle"
          aria-label={(visible ? 'Hide ' : 'Show ') + (id === 'confirmPassword' ? 'password confirmation' : 'password')}
          aria-controls={id} onClick={() => setVisible(current => !current)}
          data-testid={testId.replace(/-input$/, '-toggle')}>
          {visible ? <EyeOff size={21} aria-hidden /> : <Eye size={21} aria-hidden />}
        </button>}
      </div>
      {error && <p className="entry-error" role="alert" id={errorId}
        data-testid={testId.replace(/-input$/, '-error')}>{error}</p>}
    </div>
  )
}
