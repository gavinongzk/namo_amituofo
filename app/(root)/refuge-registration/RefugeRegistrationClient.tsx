'use client'

import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { RefugeRegistrationForm } from '@/components/shared/RefugeRegistrationForm'
import { getRefugeBrowserKey } from '@/lib/forms/refugeBrowserAccess'
import type { RefugeFormData } from '@/lib/forms/refugeForm'

type Submission = RefugeFormData & { _id: string; createdAt: string }

export default function RefugeRegistrationClient() {
  const searchParams = useSearchParams()
  const [submissions, setSubmissions] = useState<Submission[]>([])
  const [editing, setEditing] = useState<Submission | null>(null)
  const [formVersion, setFormVersion] = useState(0)
  const [skipPrefill, setSkipPrefill] = useState(false)
  const [refresh, setRefresh] = useState(0)
  const [loadFailed, setLoadFailed] = useState(false)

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
    if (!browserKey) return

    const controller = new AbortController()
    async function loadSubmissions(key: string) {
      setLoadFailed(false)
      try {
        const response = await fetch('/api/refuge-registration?scope=mine', {
          headers: { 'X-Refuge-Browser-Key': key },
          cache: 'no-store',
          signal: controller.signal,
        })
        if (!response.ok) throw new Error('Failed to load refuge responses')
        const { registrations } = await response.json()
        if (!controller.signal.aborted) setSubmissions(registrations)
      } catch {
        if (!controller.signal.aborted) setLoadFailed(true)
      }
    }
    void loadSubmissions(browserKey)
    return () => controller.abort()
  }, [refresh])

  function startNewRegistration() {
    setEditing(null)
    setSkipPrefill(true)
    setFormVersion(version => version + 1)
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-amber-50 via-orange-50 to-yellow-50 px-4 py-8">
      {(submissions.length > 0 || loadFailed) && (
        <section className="mx-auto mb-4 max-w-4xl rounded-xl bg-white p-4 shadow-sm">
          <h2 className="font-semibold text-orange-800">此浏览器的报名资料 / Responses from this browser</h2>
          {loadFailed && (
            <Button variant="outline" className="mt-2" onClick={() => setRefresh(value => value + 1)}>
              无法载入资料，重试 / Could not load responses. Retry
            </Button>
          )}
          <ul className="divide-y">
            {submissions.map(submission => (
              <li key={submission._id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>{submission.englishName} / {submission.chineseName} · {new Date(submission.createdAt).toLocaleString()}</span>
                <Button variant="outline" onClick={() => {
                  setEditing(submission)
                  setFormVersion(version => version + 1)
                }}>
                  修改 / Edit
                </Button>
              </li>
            ))}
          </ul>
          {editing && (
            <Button variant="outline" onClick={startNewRegistration}>
              新报名 / New Registration
            </Button>
          )}
        </section>
      )}
      {editing && (
        <h2 className="mx-auto mb-4 max-w-4xl font-semibold text-orange-800">
          修改皈依报名 / Edit Refuge Response
        </h2>
      )}
      <RefugeRegistrationForm
        key={formVersion}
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
        autoFocusEnglishName={Boolean(editing) || (!skipPrefill && searchParams?.get('autofocus') === '1')}
        onSubmitted={() => setRefresh(value => value + 1)}
        onRegisterAnother={startNewRegistration}
      />
    </div>
  )
}
