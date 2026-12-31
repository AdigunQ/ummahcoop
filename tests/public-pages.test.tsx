import assert from 'node:assert/strict'
import test from 'node:test'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import HomePage from '../src/app/page'
import { DeductionEstimate, savingsAmount } from '../src/components/public/deduction-estimate'
import { AuthShell } from '../src/components/public/auth-shell'
import { EntryField } from '../src/components/public/entry-field'
import { MemberHelp } from '../src/components/public/member-help'

test('home shares the savings illustration and keeps the calculator and member actions accessible', () => {
  const html = renderToStaticMarkup(<HomePage />)
  assert.equal(html.match(/href="\/login"/g)?.length, 1)
  assert.equal(html.match(/href="\/register"/g)?.length, 1)
  assert.doesNotMatch(html, /href="\/(admin|dashboard)/)
  assert.match(html, /for="monthly-savings"/)
  assert.match(html, /aria-haspopup="dialog"/)
  assert.match(html, /How it works/)
  assert.equal(html.match(/class="savings-art" aria-hidden="true"/g)?.length, 1)
  assert.match(html, /href="#main-content"/)
  assert.match(html, /<main[^>]+id="main-content"/)
  assert.match(html, /aria-label="Reduce savings by ₦5,000"/)
  assert.match(html, /aria-label="Increase savings by ₦5,000"/)
})

test('the deduction estimate separates savings from one-time and recurring fees', () => {
  const html = renderToStaticMarkup(<DeductionEstimate savings={30000.25} />)
  assert.match(html, /Monthly savings<\/dt><dd>₦30,000.25/)
  assert.match(html, /First month<\/dt><dd>₦31,100.25/)
  assert.match(html, /Each month after<\/dt><dd>₦30,100.25/)
  const empty = renderToStaticMarkup(<DeductionEstimate savings={null} />)
  assert.doesNotMatch(empty, /First month|Each month after|Not set/)
  assert.match(empty, /Monthly fee<\/dt><dd>₦100/)
  assert.match(empty, /One-time form fee<\/dt><dd>₦1,000/)
})

test('only valid savings amounts produce estimates, without silently rounding kobo', () => {
  assert.equal(savingsAmount(' 20,000.25 '), 20000.25)
  assert.equal(savingsAmount('10000'), 10000)
  assert.equal(savingsAmount('1,000,000,000'), 1_000_000_000)
  for (const input of ['', '0', '1,00', '-2000', '20,000.111', '1000000001', '3e4']) {
    assert.equal(savingsAmount(input), null, input)
  }
})

test('sign-in help opens from a button that cannot submit the form', () => {
  const html = renderToStaticMarkup(<MemberHelp login />)
  assert.match(html, /<button type="button"[^>]+aria-haspopup="dialog"/)
  assert.match(html, /Need help signing in\?/)
  assert.match(html, /<dialog[^>]+aria-labelledby=/)
})

test('savings fields identify the currency without changing staff IDs', () => {
  const amount = renderToStaticMarkup(<EntryField id="thriftAmount" currency
    label="Monthly thrift" inputMode="decimal" testId="register-thrift-amount-input" />)
  assert.match(amount, /for="thriftAmount">Monthly thrift<span class="sr-only"> \(₦\)/)
  assert.match(amount, /class="entry-currency" aria-hidden="true">₦/)
  const id = renderToStaticMarkup(<EntryField id="staffId" label="Staff ID"
    testId="register-staffid-input" defaultValue="001234" />)
  assert.match(id, /type="text"/)
  assert.match(id, /value="001234"/)
  assert.doesNotMatch(id, /₦/)
})

test('an incomplete estimate shows just the relevant next step instead of outdated totals', () => {
  const html = renderToStaticMarkup(<DeductionEstimate savings={null} message={<p>Choose a savings plan.</p>} />)
  assert.match(html, /Choose a savings plan\./)
  assert.doesNotMatch(html, /Enter your monthly savings|First month|Each month after/)
})

test('password fields have an explicit label, a non-submitting toggle and an associated error', () => {
  const html = renderToStaticMarkup(<EntryField id="confirmPassword" testId="register-confirm-password-input"
    label="Confirm password" type="password" error="Passwords do not match" />)
  assert.match(html, /for="confirmPassword"/)
  assert.match(html, /type="password"/)
  assert.match(html, /aria-describedby="confirmPassword-error"/)
  assert.match(html, /role="alert" id="confirmPassword-error"/)
  assert.match(html, /type="button"[^>]+aria-label="Show password confirmation"/)
})

test('both entry pages link to the other form and keep the savings illustration decorative', () => {
  for (const registration of [false, true]) {
    const html = renderToStaticMarkup(<AuthShell registration={registration}><form /></AuthShell>)
    const destination = registration ? '/login' : '/register'
    assert.equal(html.split('href="' + destination + '"').length - 1, 1)
    assert.match(html, /class="savings-art" aria-hidden="true"/)
    assert.match(html, /<main[^>]+id="auth-form"/)
  }
})

test('the compact estimate keeps its accessible name, fees and both totals', () => {
  const html = renderToStaticMarkup(<DeductionEstimate savings={30000} compact />)
  assert.match(html, /aria-labelledby="estimate-title"/)
  assert.match(html, /id="estimate-title" class="sr-only">Deduction estimate/)
  assert.match(html, /Monthly fee<\/dt><dd>₦100</)
  assert.match(html, /One-time form fee<\/dt><dd>₦1,000</)
  assert.match(html, /First month<\/dt><dd>₦31,100</)
  assert.match(html, /Each month after<\/dt><dd>₦30,100</)
})
