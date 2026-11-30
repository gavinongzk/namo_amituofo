import { NextRequest, NextResponse } from 'next/server';
import { connectToDatabase } from '@/lib/database';
import RefugeRegistration from '@/lib/database/models/refugeRegistration.model';
import { auth } from '@clerk/nextjs';
import { createHash } from 'node:crypto';
import { countRecoveryAttempt } from '@/lib/database/models/refugeRecoveryRate.model';
import { issueRecoveryToken, normalizeRecoveryPhone, recoveryFields, recoveryPhonePattern, recoveryRateKey, validRecoveryToken } from '@/lib/forms/refugeRecovery';
import { refugeFormSchema, refugeFieldOrder, type RefugeFormData } from '@/lib/forms/refugeForm';

const objectIdPattern = /^[a-f0-9]{24}$/i;
const responseFields = ['createdAt', ...refugeFieldOrder].join(' ');
type RecoveryRecord = RefugeFormData & { _id: unknown; createdAt: Date };

function getBrowserKeyHash(request: NextRequest) {
  const key = request.headers.get('X-Refuge-Browser-Key');
  return key && /^[a-f0-9]{64}$/.test(key)
    ? createHash('sha256').update(key).digest('hex')
    : null;
}

export async function GET(request: NextRequest) {
  try {
    if (request.nextUrl.searchParams.get('scope') === 'mine') {
      const browserKeyHash = getBrowserKeyHash(request);
      if (!browserKeyHash) {
        return NextResponse.json({ error: 'Missing browser key' }, { status: 401 });
      }

      const eventId = request.nextUrl.searchParams.get('eventId');
      if (eventId !== null && !objectIdPattern.test(eventId)) {
        return NextResponse.json({ error: 'Invalid event ID' }, { status: 400 });
      }
      await connectToDatabase();
      const registrations = await RefugeRegistration.find({ browserKeyHash, ...(eventId ? { eventId } : {}) })
        .select(responseFields)
        .sort({ createdAt: -1 })
        .lean();
      return NextResponse.json({ registrations }, {
        headers: { 'Cache-Control': 'private, no-store' },
      });
    }

    const { sessionClaims } = auth();
    const role = sessionClaims?.role as string;
    if (role !== 'superadmin') {
      return NextResponse.json({ error: 'Unauthorized: Only superadmins can view refuge registrations' }, { status: 403 });
    }

    await connectToDatabase();

    // Fetch all registrations from dedicated collection
    const registrations = await RefugeRegistration.find({}).sort({ createdAt: -1 });

    console.log('Refuge registrations found:', registrations.length);

    return NextResponse.json({
      success: true,
      registrations: registrations
    });

  } catch (error) {
    console.error('Error fetching refuge registrations:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}

async function recoverResponse(request: NextRequest, body: { contactNumber?: unknown; dob?: unknown }) {
  const headers = { 'Cache-Control': 'private, no-store' };
  const reply = (data: object, status = 200) => NextResponse.json(data, { status, headers });
  const phone = typeof body.contactNumber === 'string' ? normalizeRecoveryPhone(body.contactNumber.trim()) : null;
  if (!phone || typeof body.dob !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(body.dob)) {
    return reply({ error: '请输入有效的电话号码和出生日期 / Enter a valid phone number and date of birth' }, 400);
  }

  const ip = request.ip ?? request.headers.get('x-vercel-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown';
  const ipAttempts = await countRecoveryAttempt(recoveryRateKey('ip', ip));
  if (ipAttempts > 20 || await countRecoveryAttempt(recoveryRateKey('phone', phone)) > 5) {
    return reply({ error: '尝试次数过多，请稍后重试 / Too many attempts. Please try again later.' }, 429);
  }

  const records = await RefugeRegistration.find({
    dob: body.dob, contactNumber: recoveryPhonePattern(phone),
  }).select(responseFields).sort({ createdAt: -1 }).lean<RecoveryRecord[]>();
  if (!records.length) {
    return reply({ error: '未找到匹配的报名 / No matching response. Check the original phone number and date of birth.' }, 404);
  }
  return reply({ registrations: records.map(record => {
    const fields = recoveryFields(record);
    return {
      _id: record._id,
      createdAt: record.createdAt,
      ...fields,
      contactNumber: phone,
      recoveryToken: issueRecoveryToken(String(record._id), fields),
    };
  }) });
}

export async function POST(request: NextRequest) {
  try {
    await connectToDatabase();

    const body = await request.json();
    if (request.nextUrl.searchParams.get('scope') === 'recover') return await recoverResponse(request, body ?? {});
    const {
      chineseName,
      englishName,
      age,
      dob,
      gender,
      contactNumber,
      address,
      eventId
    } = body;

    if (eventId !== undefined && (typeof eventId !== 'string' || !objectIdPattern.test(eventId))) {
      return NextResponse.json({ error: 'Invalid event ID' }, { status: 400 });
    }

    // Validate required fields
    if (!chineseName || !englishName || !age || !dob || !gender || !contactNumber || !address) {
      return NextResponse.json(
        { error: 'Missing required fields / 缺少必填项' },
        { status: 400 }
      );
    }

    // Create registration record
    const registrationDoc = await RefugeRegistration.create({
      chineseName,
      englishName,
      age,
      dob,
      gender,
      contactNumber,
      address,
      eventId,
      browserKeyHash: getBrowserKeyHash(request) ?? undefined,
      createdAt: new Date()
    });

    return NextResponse.json({
      success: true,
      message: '报名成功！/ Registration successful!',
      registrationId: registrationDoc._id
    });

  } catch (error) {
    console.error('Error processing refuge registration:', error);
    console.error('Error details:', {
      message: error instanceof Error ? error.message : 'Unknown error',
      stack: error instanceof Error ? error.stack : undefined,
      name: error instanceof Error ? error.name : undefined
    });
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}

export async function PATCH(request: NextRequest) {
  const browserKeyHash = getBrowserKeyHash(request);
  try {
    const body = await request.json();
    const registrationId = body?.registrationId;
    const eventId = body?.eventId;
    const recoveryToken = body?.recoveryToken;
    if (!browserKeyHash && typeof recoveryToken !== 'string') {
      return NextResponse.json({ error: 'Missing edit credentials' }, { status: 401 });
    }
    if (eventId !== undefined && (typeof eventId !== 'string' || !objectIdPattern.test(eventId))) {
      return NextResponse.json({ error: 'Invalid event ID' }, { status: 400 });
    }
    const fields = refugeFormSchema.safeParse(body);
    if (typeof registrationId !== 'string' || !objectIdPattern.test(registrationId) || !fields.success) {
      return NextResponse.json({ error: '资料无效 / Invalid registration details' }, { status: 400 });
    }
    if (!['male', 'female'].includes(fields.data.gender)) {
      return NextResponse.json({ error: '性别无效 / Invalid gender' }, { status: 400 });
    }

    await connectToDatabase();
    let filter: Record<string, unknown> = { _id: registrationId, browserKeyHash, ...(eventId ? { eventId } : {}) };
    let nextRecoveryToken: string | undefined;
    if (recoveryToken !== undefined) {
      const record = await RefugeRegistration.findById(registrationId).select(responseFields).lean<RecoveryRecord>();
      if (!record || typeof recoveryToken !== 'string' || !validRecoveryToken(recoveryToken, registrationId, record)) {
        return NextResponse.json({ error: '编辑权限已过期，请重新查找 / Edit access expired. Find your response again.' }, { status: 403 });
      }
      filter = { _id: registrationId, ...recoveryFields(record) };
      nextRecoveryToken = issueRecoveryToken(registrationId, fields.data, Number(recoveryToken.split('.')[0]));
    }
    const registration = await RefugeRegistration.findOneAndUpdate(
      filter,
      { $set: fields.data },
      { runValidators: true }
    ).select('_id').lean();

    if (!registration) {
      return NextResponse.json({ error: '未找到报名资料 / Registration not found' }, { status: 404 });
    }
    return NextResponse.json({ success: true, recoveryToken: nextRecoveryToken });
  } catch (error) {
    console.error('Error editing refuge registration:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function PUT(request: NextRequest) {
  try {
    await connectToDatabase();
    
    const { sessionClaims } = auth();
    const role = sessionClaims?.role as string;
    if (role !== 'superadmin') {
      return NextResponse.json({ error: 'Unauthorized: Only superadmins can update refuge registrations' }, { status: 403 });
    }

    const body = await request.json();
    const { registrationId, ...fieldUpdates } = body;

    if (!registrationId) {
      return NextResponse.json(
        { error: 'Missing registrationId' },
        { status: 400 }
      );
    }

    // Find and update the registration
    const registration = await RefugeRegistration.findByIdAndUpdate(
      registrationId,
      fieldUpdates,
      { new: true, runValidators: true }
    );

    if (!registration) {
      return NextResponse.json(
        { error: 'Registration not found' },
        { status: 404 }
      );
    }

    return NextResponse.json({
      success: true,
      message: '更新成功 / Update successful',
      registration
    });

  } catch (error) {
    console.error('Error updating refuge registration:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}

export async function DELETE(request: NextRequest) {
  try {
    await connectToDatabase();
    
    const { sessionClaims } = auth();
    const role = sessionClaims?.role as string;
    if (role !== 'superadmin') {
      return NextResponse.json({ error: 'Unauthorized: Only superadmins can delete refuge registrations' }, { status: 403 });
    }

    const { searchParams } = new URL(request.url);
    const registrationId = searchParams.get('id');

    if (!registrationId) {
      return NextResponse.json(
        { error: 'Missing registration ID' },
        { status: 400 }
      );
    }

    // Find and delete the registration
    const registration = await RefugeRegistration.findByIdAndDelete(registrationId);
    
    if (!registration) {
      return NextResponse.json(
        { error: 'Registration not found' },
        { status: 404 }
      );
    }

    return NextResponse.json({
      success: true,
      message: '删除成功 / Delete successful'
    });

  } catch (error) {
    console.error('Error deleting refuge registration:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}

