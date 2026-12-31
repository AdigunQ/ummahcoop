'use client'

import { useState } from 'react'
import { CircleHelp } from 'lucide-react'
import { Drawer } from '@/components/member/account-ui'

const membership = [
  ['How do I join?', 'Select Register, enter your Staff ID and full name, then create a password. Choose your savings plan and send the application for review.'],
  ['When can I sign in?', 'You can sign in with your Staff ID and password once a cooperative admin approves your application.'],
  ['What will come out of my salary?', 'Enter your monthly savings in the deduction estimate. The first month includes a one-time form fee. The monthly fee applies every month.'],
  ['Where can I check my deductions?', 'After signing in, open Transactions to see savings, fees and repayments for each month.'],
]
const signIn = [
  ['Check your Staff ID', 'Enter the full ID on your payslip, including any zeros at the start.'],
  ['Check your approval', 'If you recently registered, a cooperative admin needs to approve your application before you can sign in.'],
  ['Forgot your password?', 'Contact your cooperative admin for help resetting your password. Do not share your current password.'],
]

export function MemberHelp({ login = false }: { login?: boolean }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" className="member-help" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <CircleHelp size={19} aria-hidden />
        <span>{login ? 'Need help signing in?' : 'How it works'}</span>
      </button>
      <Drawer open={open} onClose={() => setOpen(false)} title={login ? 'Sign-in help' : 'How Ummah Coop works'}>
        <dl className="member-answers">
          {(login ? signIn : membership).map(([question, answer]) => (
            <div key={question}>
              <dt>{question}</dt>
              <dd>{answer}</dd>
            </div>
          ))}
        </dl>
      </Drawer>
    </>
  )
}
