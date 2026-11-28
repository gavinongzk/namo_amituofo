import { NextRequest, NextResponse } from 'next/server';
import { createOrder } from '@/lib/actions/order.actions';
import { CreateOrderParams, CustomFieldGroup } from '@/types';
import { REGISTRATION_CLOSED_MESSAGE } from '@/lib/utils/registrationDeadline';

export async function POST(req: NextRequest) {
  console.log("Received POST request to /api/createOrder");

  try {
    const body = await req.json();
    console.log("Request body:", body);
    const { eventId, customFieldValues }: CreateOrderParams = body;

    if (!eventId || !customFieldValues.length) {
      return new NextResponse("Event ID and custom field values are required", { status: 400 });
    }

    const newOrder = await createOrder({
      eventId,
      createdAt: new Date(),
      customFieldValues: customFieldValues.map((group: CustomFieldGroup) => ({
        groupId: group.groupId,
        cancelled: false,
        fields: group.fields.map((field) => ({
          id: field.id,
          label: field.label,
          type: field.type,
          value: field.value === null || field.value === undefined ? '' : field.value,
        })),
        __v: group.__v,
        qrCode: group.qrCode,
      })),
    });

    return NextResponse.json({ message: 'Order created successfully', order: newOrder });
  } catch (error) {
    if (error instanceof Error && error.message === REGISTRATION_CLOSED_MESSAGE) {
      return new NextResponse(REGISTRATION_CLOSED_MESSAGE, { status: 410 });
    }
    console.error('Error in POST /api/orders:', error);
    return new NextResponse(`Error creating order: ${(error as Error).message}`, { status: 500 });
  }
}

export function OPTIONS() {
  return NextResponse.json({ status: 'OK' }, { status: 200 });
}