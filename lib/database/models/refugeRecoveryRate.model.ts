import { Schema, model, models } from 'mongoose';

const schema = new Schema({
  _id: { type: String, required: true },
  attempts: { type: Number, required: true },
  expiresAt: { type: Date, required: true, expires: 0 },
});

const RefugeRecoveryRate = models.RefugeRecoveryRate || model('RefugeRecoveryRate', schema);

export async function countRecoveryAttempt(key: string) {
  const windowMs = 30 * 60_000;
  const window = Math.floor(Date.now() / windowMs);
  const _id = `${key}:${window}`;
  const attempt = await RefugeRecoveryRate.findOneAndUpdate(
    { _id },
    { $inc: { attempts: 1 }, $setOnInsert: { expiresAt: new Date((window + 1) * windowMs) } },
    { upsert: true, new: true }
  ).lean<{ attempts: number }>();
  if (!attempt) throw new Error('Could not count refuge recovery attempt');
  return attempt.attempts;
}
