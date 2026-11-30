'use client'

import { useEffect, useMemo, useState, type FormEvent } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { RefugeRegistrationForm } from '@/components/shared/RefugeRegistrationForm'
import { getRefugeBrowserKey } from '@/lib/forms/refugeBrowserAccess'
import type { RefugeFormData } from '@/lib/forms/refugeForm'

type Submission = RefugeFormData & { _id: string; createdAt: string; recoveryToken?: string }

export default function RefugeRegistrationClient({ eventTitle }: { eventTitle?: string }) {
  const eventId = useSearchParams()?.get('eventId') || undefined
  return <RefugeResponses key={eventId ?? 'all'} eventId={eventId} eventTitle={eventTitle} />
}

function RefugeResponses({ eventId, eventTitle }: { eventId?: string; eventTitle?: string }) {
  const searchParams = useSearchParams()
  const [submissions, setSubmissions] = useState<Submission[]>([])
  const [selection, setSelection] = useState<string | null>(null)
  const [formVersion, setFormVersion] = useState(0)
  const [skipPrefill, setSkipPrefill] = useState(false)
  const [refresh, setRefresh] = useState(0)
  const [loading, setLoading] = useState(true)
  const [loadFailed, setLoadFailed] = useState(false)

  const [recovered, setRecovered] = useState<Submission[]>([])
  const [recoveredId, setRecoveredId] = useState<string | null>(null)
  const [recovering, setRecovering] = useState(false)
  const [recoveryError, setRecoveryError] = useState('')
  const recoveredResponse = recovered.find(submission => submission._id === recoveredId)
  const editing = recoveredResponse ?? submissions.find(submission => submission._id === selection)
  const chooseResponse = Boolean(eventId) && selection === null && submissions.length > 0

  const initialValues = useMemo(() => {
    if (skipPrefill) return undefined
    const values = {
      chineseName: searchParams?.get('chineseName') || '',
      englishName: searchParams?.get('englishName') || '',
      age: searchParams?.get('age') || '',
      dob: searchParams?.get('dob') || '',
      gender: searchParams?.get('gender') || '',
      contactNumber: searchParams?.get('contactNumber') || '',
      address: searchParams?.get('address') || '',
    }
    return Object.values(values).some(Boolean) ? values : undefined
  }, [searchParams, skipPrefill])

  useEffect(() => {
    const browserKey = getRefugeBrowserKey()
    if (!browserKey) {
      setLoading(false)
      return
    }

    const controller = new AbortController()
    async function loadSubmissions(key: string) {
      setLoadFailed(false)
      try {
        const query = new URLSearchParams({ scope: 'mine' })
        if (eventId) query.set('eventId', eventId)
        const response = await fetch(`/api/refuge-registration?${query}`, {
          headers: { 'X-Refuge-Browser-Key': key },
          cache: 'no-store',
          signal: controller.signal,
        })
        if (!response.ok) throw new Error('Failed to load refuge responses')
        const { registrations } = await response.json()
        if (!controller.signal.aborted) setSubmissions(registrations)
      } catch {
        if (!controller.signal.aborted) setLoadFailed(true)
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }
    void loadSubmissions(browserKey)
    return () => controller.abort()
  }, [eventId, refresh])

  async function findResponse(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    setRecovering(true)
    setRecoveryError('')
    setRecovered([])
    setRecoveredId(null)
    try {
      const response = await fetch('/api/refuge-registration?scope=recover', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        cache: 'no-store',
        body: JSON.stringify({ contactNumber: fields.get('contactNumber'), dob: fields.get('dob') }),
      })
      const result = await response.json()
      if (!response.ok) {
        setRecoveryError(result.error || '查找失败，请重试 / Could not find responses. Try again.')
        return
      }
      setRecovered(result.registrations)
    } catch {
      setRecoveryError('查找失败，请重试 / Could not find responses. Try again.')
    } finally {
      setRecovering(false)
    }
  }

  function startNewRegistration() {
    setRecovered([])
    setRecoveredId(null)
    setSelection('new')
    setSkipPrefill(true)
    setFormVersion(version => version + 1)
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-amber-50 via-orange-50 to-yellow-50 px-4 py-8">
      <header className="mx-auto mb-5 max-w-4xl">
        <h1 className="text-2xl font-bold text-primary-900">皈依报名 / Refuge registration</h1>
        {eventTitle && <p className="mt-1 break-words text-primary-800">{eventTitle}</p>}
      </header>
      <details className="mx-auto mb-4 max-w-4xl rounded-xl border border-primary-200 bg-white p-4">
        <summary className="cursor-pointer font-semibold text-primary-900">
          查找过去的报名 / Find my refuge response
        </summary>
        <form className="mt-4 space-y-3" onSubmit={findResponse}>
          <p className="text-sm text-primary-700">
            输入原报名使用的电话号码和出生日期。 / Enter the phone number and date of birth from your original submission.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="refuge-recovery-phone" className="text-sm font-semibold">电话号码 / Phone number</label>
              <Input id="refuge-recovery-phone" name="contactNumber" type="tel" autoComplete="tel" maxLength={40} required />
            </div>
            <div>
              <label htmlFor="refuge-recovery-dob" className="text-sm font-semibold">出生日期 / Date of birth</label>
              <Input id="refuge-recovery-dob" name="dob" type="date" autoComplete="bday" required />
            </div>
          </div>
          <Button type="submit" disabled={recovering} className="min-h-11">
            {recovering ? '查找中… / Finding…' : '查找报名 / Find response'}
          </Button>
        </form>
        {recoveryError && <p role="alert" className="mt-3 text-sm text-red-700">{recoveryError}</p>}
        {recovered.length > 0 && (
          <ul className="mt-3 divide-y border-t">
            {recovered.map(submission => (
              <li key={submission._id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>{submission.englishName} / {submission.chineseName} · {new Date(submission.createdAt).toLocaleString()}</span>
                <Button variant="outline" onClick={() => {
                  setRecoveredId(submission._id)
                  setFormVersion(version => version + 1)
                }}>
                  修改 / Edit
                </Button>
              </li>
            ))}
          </ul>
        )}
      </details>
      {loading && <p className="mx-auto max-w-4xl" role="status">正在载入报名资料 / Loading responses</p>}
      {(submissions.length > 0 || loadFailed) && (
        <section className="mx-auto mb-4 max-w-4xl rounded-xl bg-white p-4 shadow-sm">
          <h2 className="font-semibold text-orange-800">
            {eventId ? '此活动的报名资料 / Responses for this event' : '此浏览器的报名资料 / Responses from this browser'}
          </h2>
          {loadFailed && (
            <Button variant="outline" className="mt-2" onClick={() => {
              setLoading(true)
              setRefresh(value => value + 1)
            }}>
              无法载入资料，重试 / Could not load responses. Retry
            </Button>
          )}
          {submissions.length > 0 && (
            <p className="mt-1 text-sm text-primary-700">
              请使用提交报名时的浏览器查看或修改资料。 / Use the browser you submitted with to view or edit responses.
            </p>
          )}
          <ul className="divide-y">
            {submissions.map(submission => (
              <li key={submission._id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>{submission.englishName} / {submission.chineseName} · {new Date(submission.createdAt).toLocaleString()}</span>
                <Button variant="outline" onClick={() => {
                  setRecovered([])
                  setRecoveredId(null)
                  setSelection(submission._id)
                  setFormVersion(version => version + 1)
                }}>
                  修改 / Edit
                </Button>
              </li>
            ))}
          </ul>
          {(editing || chooseResponse) && (
            <Button variant="outline" onClick={startNewRegistration}>
              新报名 / New Registration
            </Button>
          )}
        </section>
      )}
      {(recoveredResponse || (!recovering && recovered.length === 0 && !loading && !loadFailed && !chooseResponse)) && (
        <RefugeRegistrationForm
          key={`${editing?._id ?? 'new'}-${formVersion}`}
          initialValues={editing ? {
            chineseName: editing.chineseName,
            englishName: editing.englishName,
            age: editing.age,
            dob: editing.dob,
            gender: editing.gender,
            contactNumber: editing.contactNumber,
            address: editing.address,
          } : initialValues}
          registrationId={editing?._id}
          recoveryToken={editing?.recoveryToken}
          eventId={recoveredResponse ? undefined : eventId}
          autoFocusEnglishName={Boolean(editing) || (!skipPrefill && searchParams?.get('autofocus') === '1')}
          onSubmitted={(data, nextRecoveryToken) => {
            if (recoveredResponse && nextRecoveryToken) {
              setRecovered(responses => responses.map(response => response._id === recoveredResponse._id
                ? { ...response, ...data, recoveryToken: nextRecoveryToken }
                : response))
            } else {
              setSelection(editing?._id ?? 'new')
            }
            setRefresh(value => value + 1)
          }}
          onRegisterAnother={startNewRegistration}
        />
      )}
      {eventId && (
        <div className="mx-auto mt-4 max-w-4xl">
          <Link href="/refuge-registration" className="text-orange-800 underline">
            查看此浏览器的所有皈依报名 / View all refuge responses from this browser
          </Link>
        </div>
      )}
    </div>
  )
}
