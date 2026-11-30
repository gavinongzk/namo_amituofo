import * as z from 'zod'
import { parsePhoneNumberFromString } from 'libphonenumber-js/min'

const singaporeDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Singapore', year: 'numeric', month: '2-digit', day: '2-digit',
})

export function refugeToday(now = new Date()) {
  const parts = Object.fromEntries(singaporeDate.formatToParts(now).map(part => [part.type, part.value]))
  return `${parts.year}-${parts.month}-${parts.day}`
}

// Older responses can store dates as day/month/year or year/month/day.
export function normalizeRefugeDob(value: string): string | null {
  const text = value.trim()
  const iso = /^(\d{4})([-/])(\d{1,2})\2(\d{1,2})$/.exec(text)
  const legacy = /^(\d{1,2})([-/])(\d{1,2})\2(\d{4})$/.exec(text)
  if (!iso && !legacy) return null
  const [year, month, day] = iso ? [iso[1], iso[3], iso[4]] : [legacy![4], legacy![3], legacy![1]]
  const date = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`
  const parsed = new Date(`${date}T00:00:00Z`)
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().startsWith(`${date}T`) ? date : null
}

export function refugeAge(dob: string, today = refugeToday()): number | null {
  const date = normalizeRefugeDob(dob)
  if (!date || date > today) return null
  const age = Number(today.slice(0, 4)) - Number(date.slice(0, 4)) - Number(today.slice(5) < date.slice(5))
  return age <= 130 ? age : null
}

export function normalizeRefugePhone(value: string) {
  const text = value.trim()
  if (text.length > 40 || !/^\+?[\d\s().-]+$/.test(text)) return null
  const digits = text.replace(/\D/g, '')
  const input = !text.startsWith('+') && /^(65|60)\d{8,10}$/.test(digits) ? `+${digits}` : text
  const phone = parsePhoneNumberFromString(input, 'SG')
  return phone?.isValid() ? phone.number : null
}

export const refugeFormSchema = z.object({
  chineseName: z.string().trim().min(1, '中文姓名是必填项 / Chinese Name is required'),
  englishName: z.string().trim().min(1, '英文姓名是必填项 / English Name is required'),
  age: z.string().optional().default(''),
  dob: z.string().refine(value => refugeAge(value) !== null, '请输入有效的出生日期 / Enter a valid date of birth'),
  gender: z.string().refine((value): boolean => value === 'male' || value === 'female', '请选择性别 / Select a gender'),
  contactNumber: z.string().refine(value => normalizeRefugePhone(value) !== null, '请输入有效的联系号码 / Enter a valid phone number'),
  address: z.string().trim().min(1, '地址是必填项 / Address is required'),
}).transform(fields => ({
  ...fields,
  dob: normalizeRefugeDob(fields.dob)!,
  age: String(refugeAge(fields.dob)),
  contactNumber: String(normalizeRefugePhone(fields.contactNumber)),
}))

export type RefugeFormData = z.infer<typeof refugeFormSchema>
export type RefugeFieldKey = keyof RefugeFormData
export type RefugeFormValues = Partial<Record<RefugeFieldKey, string>>

export const refugeFieldOrder: RefugeFieldKey[] = [
  'chineseName',
  'englishName',
  'age',
  'dob',
  'gender',
  'contactNumber',
  'address',
]

export function firstMissingRefugeField(values: RefugeFormValues): RefugeFieldKey | null {
  for (const k of refugeFieldOrder) {
    if (!values[k] || !String(values[k]).trim()) return k
  }
  return null
}

export function refugeQuestionForField(field: RefugeFieldKey): string {
  switch (field) {
    case 'chineseName':
      return '请告诉我您的中文姓名。 / What is your Chinese name?'
    case 'englishName':
      return '请告诉我您的英文姓名。 / What is your English name?'
    case 'age':
      return '请问您今年几岁？ / What is your age?'
    case 'dob':
      return '请告诉我您的出生日期（例如 1990-01-30）。 / What is your date of birth (e.g. 1990-01-30)?'
    case 'gender':
      return '请问性别是男众还是女众？ / Gender: male or female?'
    case 'contactNumber':
      return '请告诉我您的联系号码（含国家码，例如 +65...）。 / What is your contact number (with country code, e.g. +65...)?'
    case 'address':
      return '请告诉我您的地址。 / What is your address?'
  }
}


