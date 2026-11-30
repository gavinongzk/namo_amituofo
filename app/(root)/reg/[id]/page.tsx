'use client'

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { getOrderById, getOrderDetailsWithoutExpirationCheck } from '@/lib/actions/order.actions';
import { formatBilingualDateTime } from '@/lib/utils';
import { CustomFieldGroup, CustomField } from '@/types';
import Image from 'next/image';
import jsPDF from 'jspdf';
import 'jspdf-autotable';
import { Button } from '@/components/ui/button';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { OrderDetailsPageProps } from '@/types';
import { Pencil, X, Check, ArrowDown, ArrowRight, CalendarDays, ChevronDown, Download, Flower2, MapPin, Maximize2, ScanLine } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { useToast } from '@/hooks/use-toast';
import { convertPhoneNumbersToLinks, prepareRegistrationIdentifiers, toChineseOrdinal } from '@/lib/utils';
import { eventDefaultValues, fieldLooksLikeRefugeQuestion } from "@/constants";
import QrCodeWithLogo from '@/components/shared/QrCodeWithLogo';
import * as Sentry from '@sentry/nextjs';
import { isEqual } from 'lodash';
import { useRouter } from 'next/navigation';
import { useUser } from "@clerk/nextjs";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

import { Card } from '@/components/ui/card'
import Link from 'next/link'

interface CancelButtonProps {
  groupId: string;
  onCancel: (groupId: string, queueNumber?: string) => void;
  participantInfo?: string;
  queueNumber?: string;
}

const convertToGoogleMapsLink = (location: string) => {
  const encodedLocation = encodeURIComponent(location);
  // Create URLs for both web and mobile deep links
  const webUrl = `https://www.google.com/maps/search/?api=1&query=${encodedLocation}`;
  const mobileUrl = `comgooglemaps://?q=${encodedLocation}&zoom=17`;
  const appleMapsUrl = `maps://maps.apple.com/?q=${encodedLocation}`;
  
  return {
    webUrl,
    mobileUrl,
    appleMapsUrl
  };
};

const convertAddressesToLinks = (text: string) => {
  // Enhanced regex pattern to catch more Singapore address formats
  const addressRegex = /(?:\d+(?:\s*,\s*)?(?:Lor(?:ong)?|Jln|Jalan|Street|St|Road|Rd|Avenue|Ave|Lane|Ln|Drive|Dr|Boulevard|Blvd|Close|Cl|Way|Walk|Place|Pl|Square|Sq)\s*\d*\s*,\s*[A-Za-z\s,-]+(?:Singapore|S'pore|SG)?(?:\s+#\d{2,3}-\d{2,3})?(?:\s+S?\(?(?:\d{6}|\d{4})\)?)?)/gi;
  
  return text.replace(addressRegex, (match) => {
    const links = convertToGoogleMapsLink(match);
    return `<a href="${links.webUrl}" target="_blank" rel="noopener noreferrer" class="text-primary-500 hover:text-primary-600 transition-colors">${match}</a>`;
  });
};

const convertLinksInText = (text: string) => {
  // First convert phone numbers
  let processedText = convertPhoneNumbersToLinks(text);
  // Convert Google Maps links - handle both with and without newlines, and both full-width and half-width colons
  processedText = processedText.replace(
    /(?:Google Maps[：:]?\s*)(https?:\/\/(?:goo\.gl\/maps\/[^\s\n]+|maps\.google\.com\/[^\s\n]+))/gi,
    (match, url) => {
      return `Google Maps：<a href="${url}" target="_blank" rel="noopener noreferrer" class="text-primary-500 hover:text-primary-600 transition-colors">${url}</a>`;
    }
  );
  return processedText;
};

const isPostalCodeField = (field: CustomField): boolean => {
  const label = field.label.toLowerCase();
  return label.includes('postal') || 
         label.includes('postcode') || 
         label.includes('zip') || 
         label.includes('邮编') || 
         label.includes('邮政编码');
};

const QRCodeDisplay = React.memo(function QRCodeDisplay({ qrCode, isAttended, isNewlyMarked, queueNumber, mode }: { 
  qrCode: string, 
  isAttended: boolean,
  isNewlyMarked?: boolean,
  queueNumber?: string,
  mode?: 'pretty' | 'scan'
}) {
  return (
    <div className="w-full h-full flex items-center justify-center">
      <QrCodeWithLogo 
        qrCode={qrCode}
        isAttended={isAttended}
        isNewlyMarked={isNewlyMarked}
        queueNumber={queueNumber}
        mode={mode}
      />
    </div>
  );
});

const CancelButton: React.FC<CancelButtonProps> = ({ groupId, onCancel, participantInfo, queueNumber }) => {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button variant="destructive" className="w-full">
          取消报名 Cancel Registration
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>确认取消报名 / Confirm Cancellation</AlertDialogTitle>
          <AlertDialogDescription>
            您确定要取消 {participantInfo} 的报名吗？/ Are you sure you want to cancel the registration for {participantInfo}?
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>取消 / Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={() => onCancel(groupId, queueNumber)}>
            确认 / Confirm
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
};

const UncancelButton = React.memo(function UncancelButton({ groupId, onUncancel, participantInfo, queueNumber }: { 
  groupId: string;
  onUncancel: (groupId: string, queueNumber: string) => void;
  participantInfo?: string;
  queueNumber?: string;
}) {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button variant="outline" className="w-full">
          恢复报名 Restore Registration
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>确认恢复报名 / Confirm Restoration</AlertDialogTitle>
          <AlertDialogDescription>
            您确定要恢复 {participantInfo} 的报名吗？这将重新激活该报名。/ Are you sure you want to restore the registration for {participantInfo}? This will reactivate the registration.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>取消 / Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={() => queueNumber && onUncancel(groupId, queueNumber)}>
            确认 / Confirm
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
});

const OrderDetailsPage: React.FC<OrderDetailsPageProps> = ({ params: { id } }) => {
  const { toast } = useToast();
  const [order, setOrder] = useState<{
    _id: string;
    event: {
      title: string;
      showRefugeQuestion?: boolean;
      startDateTime: string;
      endDateTime: string;
      location?: string;
      registrationSuccessMessage?: string;
      _id?: string;
    };
    eventSupportsRefuge?: boolean;
    customFieldValues: CustomFieldGroup[];
    createdAt: string;
  } | null>(null);
  const [relatedOrders, setRelatedOrders] = useState<Array<{
    _id: string;
    event: {
      title: string;
      startDateTime: string;
      endDateTime: string;
      location?: string;
      registrationSuccessMessage?: string;
      _id?: string;
    };
    customFieldValues: CustomFieldGroup[];
    createdAt: string;
  }>>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [editingField, setEditingField] = useState<{
    groupId: string;
    field: string;
    label?: string;
    queueNumber?: string;
  } | null>(null);
  const [editValue, setEditValue] = useState('');
  const [newlyMarkedGroups, setNewlyMarkedGroups] = useState<Set<string>>(new Set());
  const previousOrder = useRef<typeof order>(null);
  const lastFetchTime = useRef<number>(0);
  const processedAttendances = useRef<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const { user } = useUser();
  const router = useRouter();
  const qrPreviewTrigger = useRef<HTMLButtonElement | null>(null);
  const [qrPreview, setQrPreview] = useState<{
    qrCode: string;
    queueNumber?: string;
    participantLabel?: string;
  } | null>(null);

  const playSuccessSound = () => {
    const audio = new Audio('/assets/sounds/success-beep.mp3');
    audio.play().catch(e => console.error('Error playing audio:', e));
  };

  const getRelatedOrdersForCurrentEvent = useCallback(
    async (phoneNumber: string, currentEventId: string) => {
      if (!phoneNumber || !currentEventId) return [];

      const isSuperAdmin = user?.publicMetadata.role === 'superadmin';
      const relatedOrdersResponse = await fetch(
        `/api/reg?phoneNumber=${encodeURIComponent(phoneNumber)}&eventId=${encodeURIComponent(currentEventId)}&includeOrderDetails=true${isSuperAdmin ? '&includeAllRegistrations=true' : ''}`
      );

      if (!relatedOrdersResponse.ok) return [];

      const groupedOrders = await relatedOrdersResponse.json();
      const currentEventOrders = groupedOrders.find((group: any) => group.event._id === currentEventId);
      if (!currentEventOrders || !Array.isArray(currentEventOrders.detailedOrders)) return [];

      return currentEventOrders.detailedOrders;
    },
    [user?.publicMetadata.role]
  );

  const checkAttendanceStatus = useCallback(async () => {
    if (!order?.event?._id) return;
    try {
      // Fetch the latest order details from the server
      const response = await fetch(`/api/reg/${order._id}`);
      if (!response.ok) throw new Error('Failed to fetch order');
      const latestOrder = await response.json();

      // Fetch related orders if needed (by phone number)
      const phoneNumbers = latestOrder.customFieldValues.flatMap((group: CustomFieldGroup) =>
        group.fields
          .filter((field: CustomField) => field.type === 'phone' || field.label.toLowerCase().includes('phone'))
          .map((field: CustomField) => field.value)
      );
      let updatedRelatedOrders = [];
      if (phoneNumbers.length > 0) {
        const phoneNumber = phoneNumbers[0];
        const detailedOrders = await getRelatedOrdersForCurrentEvent(phoneNumber, latestOrder.event._id);
        updatedRelatedOrders = detailedOrders.filter((o: any) => o && o._id !== latestOrder._id);
      }

      // Compare attendance and play sound if newly marked
      setOrder(prevOrder => {
        if (!prevOrder) return latestOrder;
        // Only update if changed
        if (!isEqual(prevOrder, latestOrder)) {
          const updatedOrder = {
            ...latestOrder,
            customFieldValues: latestOrder.customFieldValues.map((group: CustomFieldGroup) => {
              const prevGroup = prevOrder.customFieldValues.find(g => g.groupId === group.groupId);
              const wasAttended = prevGroup?.attendance;
              if (group.attendance && !wasAttended && !processedAttendances.current.has(group.groupId)) {
                playSuccessSound();
                setNewlyMarkedGroups(prev => new Set([...prev, group.groupId]));
                processedAttendances.current.add(group.groupId);
                setTimeout(() => {
                  setNewlyMarkedGroups(prev => {
                    const next = new Set(prev);
                    next.delete(group.groupId);
                    return next;
                  });
                }, 2000);
              }
              return group;
            })
          };
          return updatedOrder;
        }
        return prevOrder;
      });
      setRelatedOrders(prevRelatedOrders => {
        if (!isEqual(prevRelatedOrders, updatedRelatedOrders)) {
          return updatedRelatedOrders;
        }
        return prevRelatedOrders;
      });
    } catch (err) {
      console.error('Error checking attendance status:', err);
      Sentry.captureException(err);
    }
  }, [getRelatedOrdersForCurrentEvent, order?.event?._id, order?._id]);

  const fetchOrderDetails = useCallback(async () => {
    // Don't fetch if we've fetched recently (debounce)
    const now = Date.now();
    if (now - lastFetchTime.current < 2000) { // 2 second debounce
      return;
    }
    
    setIsLoading(true);
    try {
      // First get the initial order to get the phone number
      const initialOrder = await getOrderDetailsWithoutExpirationCheck(id);
      if (!initialOrder) {
        setError('Order not found');
        return;
      }

      // Extract phone numbers from the order
      const phoneNumbers = initialOrder.customFieldValues.flatMap((group: CustomFieldGroup) =>
        group.fields
          .filter((field: CustomField) => field.type === 'phone' || field.label.toLowerCase().includes('phone'))
          .map((field: CustomField) => field.value)
      );

      // If we have phone numbers, fetch orders
      if (phoneNumbers.length > 0) {
        const phoneNumber = phoneNumbers[0];
        const detailedOrders = await getRelatedOrdersForCurrentEvent(phoneNumber, initialOrder.event._id);

        // Filter out the current order and any null results
        const otherOrders = detailedOrders.filter((relatedOrder: any) => relatedOrder && relatedOrder._id !== initialOrder._id);

        // Load attendance state from localStorage
        const storageKey = `attendance_${initialOrder.event._id}`;
        const attendanceState: Record<string, boolean> = JSON.parse(localStorage.getItem(storageKey) || '{}');

        // Update attendance state from localStorage
        const updatedInitialOrder = {
          ...initialOrder,
          customFieldValues: initialOrder.customFieldValues.map((group: CustomFieldGroup) => ({
            ...group,
            attendance: group.queueNumber ? attendanceState[group.queueNumber] ?? group.attendance : group.attendance
          }))
        };
        setOrder(updatedInitialOrder);
        setRelatedOrders(otherOrders);
      } else {
        // No phone numbers found, just set the initial order
        setOrder(initialOrder);
        setRelatedOrders([]); // No related orders to fetch
      }

      setError(null);
      lastFetchTime.current = now;
    } catch (err: any) {
      console.error('Error fetching order details:', err);
      Sentry.captureException(err);
      setError(err.message || 'Failed to load order details');
    } finally {
      setIsLoading(false);
    }
  }, [getRelatedOrdersForCurrentEvent, id]);

  // Initial fetch
  useEffect(() => {
    const fetchData = async () => {
      try {
        await fetchOrderDetails();
      } catch (error) {
        console.error("Error fetching order details in useEffect:", error);
        setError("Failed to load registration details."); // Set an error state to display a user-friendly message
        setIsLoading(false); // Ensure loading state is turned off
      }
    };
    fetchData();
  }, [fetchOrderDetails]);

  const handleCancellation = async (groupId: string, queueNumber?: string): Promise<void> => {
    if (!queueNumber) {
        console.error('Cannot cancel registration: queueNumber is required');
        toast({
            variant: "destructive",
            title: "错误 / Error",
            description: '取消报名失败: 缺少队列号 / Cannot cancel registration: missing queue number',
        });
        return;
    }
    
    if (!order?.event?._id) {
        console.error('Cannot cancel registration: eventId is required');
        toast({
            variant: "destructive",
            title: "错误 / Error",
            description: '取消报名失败: 缺少活动ID / Cannot cancel registration: missing event ID',
        });
        return;
    }

    // Store the old values in case we need to revert (capture current state)
    const oldOrder = structuredClone(order);
    const oldRelatedOrders = structuredClone(relatedOrders);

    // Optimistically update local state first
    setOrder(prevOrder => {
        if (!prevOrder) return null;
        return {
            ...prevOrder,
            customFieldValues: prevOrder.customFieldValues.map(group =>
                group.queueNumber === queueNumber ? { ...group, cancelled: true } : group
            )
        };
    });

    setRelatedOrders(prevOrders => {
        return prevOrders.map(relatedOrder => ({
            ...relatedOrder,
            customFieldValues: relatedOrder.customFieldValues.map(group =>
                group.queueNumber === queueNumber ? { ...group, cancelled: true } : group
            )
        }));
    });

    try {
        // Prepare request data
        const requestData = {
            eventId: order.event._id,
            queueNumber,
            groupId,
            cancelled: true
        };

        // Make API call
        const res = await fetch('/api/cancel-registration', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(requestData),
        });

        if (res.ok) {
            toast({
                title: "成功 / Success",
                description: '报名已成功取消 / Registration cancelled successfully',
            });
            // Refetch data after successful cancellation to ensure state is accurate
            fetchOrderDetails();
        } else {
            // Revert state if API call fails
            setOrder(oldOrder);
            setRelatedOrders(oldRelatedOrders);
            const errorData = await res.json();
            console.error('Cancellation failed:', errorData);
            toast({
                variant: "destructive",
                title: "错误 / Error",
                description: `取消报名失败: ${errorData.message || '未知错误'} / Failed to cancel registration: ${errorData.message || 'Unknown error'}`,
            });
        }
    } catch (error) {
        // Revert state if an exception occurs
        setOrder(oldOrder);
        setRelatedOrders(oldRelatedOrders);
        console.error('Error during cancellation:', error);
        toast({
            variant: "destructive",
            title: "错误 / Error",
            description: '取消报名失败: 网络错误 / Failed to cancel registration: Network error',
        });
    }
  };

  const handleUncancellation = async (groupId: string, queueNumber: string): Promise<void> => {
    if (!queueNumber) {
        console.error('Cannot uncancel registration: queueNumber is required');
        toast({
            variant: "destructive",
            title: "错误 / Error",
            description: '恢复报名失败: 缺少队列号 / Cannot uncancel registration: missing queue number',
        });
        return;
    }
    
    if (!order?.event?._id) {
        console.error('Cannot uncancel registration: eventId is required');
        toast({
            variant: "destructive",
            title: "错误 / Error",
            description: '恢复报名失败: 缺少活动ID / Cannot uncancel registration: missing event ID',
        });
        return;
    }

    // Store the old values in case we need to revert (capture current state)
    const oldOrder = structuredClone(order);
    const oldRelatedOrders = structuredClone(relatedOrders);

    // Optimistically update local state first
    setOrder(prevOrder => {
        if (!prevOrder) return null;
        return {
            ...prevOrder,
            customFieldValues: prevOrder.customFieldValues.map(group =>
                group.queueNumber === queueNumber ? { ...group, cancelled: false } : group
            )
        };
    });

    setRelatedOrders(prevOrders => {
        return prevOrders.map(relatedOrder => ({
            ...relatedOrder,
            customFieldValues: relatedOrder.customFieldValues.map(group =>
                group.queueNumber === queueNumber ? { ...group, cancelled: false } : group
            )
        }));
    });

    try {
        // Prepare request data
        const requestData = {
            eventId: order.event._id,
            queueNumber,
            groupId,
            cancelled: false
        };

        // Make API call
        const res = await fetch('/api/cancel-registration', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(requestData),
        });

        if (res.ok) {
            toast({
                title: "成功 / Success",
                description: '报名已成功恢复 / Registration uncanceled successfully',
            });
            // Refetch data after successful uncancellation to ensure state is accurate
            fetchOrderDetails();
        } else {
             // Revert state if API call fails
            setOrder(oldOrder);
            setRelatedOrders(oldRelatedOrders);
            const errorData = await res.json();
            console.error('Uncancellation failed:', errorData);
            toast({
                variant: "destructive",
                title: "错误 / Error",
                description: `恢复报名失败: ${errorData.message || '未知错误'} / Failed to uncancel registration: ${errorData.message || 'Unknown error'}`,
            });
        }
    } catch (error) {
         // Revert state if an exception occurs
        setOrder(oldOrder);
        setRelatedOrders(oldRelatedOrders);
        console.error('Error during uncancellation:', error);
        toast({
            variant: "destructive",
            title: "错误 / Error",
            description: '恢复报名失败: 网络错误 / Failed to uncancel registration: Network error',
        });
    }
  };

  const handleEdit = (queueNumber: string, field: string, currentValue: string) => {
    // Search through all orders (main order and related orders) for the queue number
    let currentGroup = null;
    
    // First check the main order
    currentGroup = order?.customFieldValues.find(g => g.queueNumber === queueNumber);
    
    // If not found in main order, check related orders
    if (!currentGroup && relatedOrders) {
        for (const relatedOrder of relatedOrders) {
            currentGroup = relatedOrder.customFieldValues.find(g => g.queueNumber === queueNumber);
            if (currentGroup) break;
        }
    }
    
    if (!currentGroup) {
        console.error('Could not find group with queue number:', queueNumber);
        toast({
            variant: "destructive",
            title: "错误 / Error",
            description: 'Error: Could not find the correct registration to edit',
        });
        return;
    }

    const fieldData = currentGroup.fields.find(f => f.id === field);
    const fieldLabel = fieldData?.label || '';
    
    setEditingField({ 
        groupId: currentGroup.groupId,
        field, 
        label: fieldLabel,
        queueNumber
    });
    setEditValue(currentValue);
  };

  const handleSave = async (queueNumber: string) => {
    if (!editingField) return;
    
    try {
        const fieldToUpdate = editingField.field;
        const newValue = editValue;
        
        // Clear editing state immediately for responsive UI
        setEditingField(null);
        setEditValue('');

        // Store the old values in case we need to revert (capture current state)
        const oldOrder = structuredClone(order);
        const oldRelatedOrders = structuredClone(relatedOrders);

        // Find the order that contains this queue number
        let targetOrder = order;
        if (!order?.customFieldValues.some(g => g.queueNumber === queueNumber)) {
            targetOrder = relatedOrders.find(o => o.customFieldValues.some(g => g.queueNumber === queueNumber)) || order;
        }

        if (!targetOrder?.event?._id) {
            throw new Error('Cannot update: missing event ID');
        }

        // Optimistically update local state first
        setOrder(prevOrder => {
            if (!prevOrder) return null;
            return {
                ...prevOrder,
                customFieldValues: prevOrder.customFieldValues.map(group => {
                    if (group.queueNumber === queueNumber) {
                        return {
                            ...group,
                            fields: group.fields.map(field =>
                                field.id === fieldToUpdate
                                    ? { ...field, value: newValue }
                                    : field
                            ),
                        };
                    }
                    return group;
                }),
            };
        });

        setRelatedOrders(prevOrders => {
            return prevOrders.map(relatedOrder => ({
                ...relatedOrder,
                customFieldValues: relatedOrder.customFieldValues.map(group => {
                    if (group.queueNumber === queueNumber) {
                        return {
                            ...group,
                            fields: group.fields.map(field =>
                                field.id === fieldToUpdate
                                    ? { ...field, value: newValue }
                                    : field
                            ),
                        };
                    }
                    return group;
                }),
            }));
        });
        
        // Prepare request data
        const requestData = {
            eventId: targetOrder.event._id,
            queueNumber,
            field: fieldToUpdate,
            value: newValue,
            isFromOrderDetails: true
        };
        
        // Make API call in the background
        const response = await fetch('/api/update-registration', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(requestData),
        });

        if (!response.ok) {
            // Revert local state if API call fails
            setOrder(oldOrder);
            setRelatedOrders(oldRelatedOrders);
            const data = await response.json();
            throw new Error(data.message || 'Failed to update field');
        }

        // Update session storage in the background
        if (typeof window !== 'undefined') {
            sessionStorage.removeItem('eventLookupRegistrations');
            sessionStorage.removeItem('eventLookupAllRegistrations');
        }

        toast({
            title: "成功 / Success",
            description: '成功更新 Successfully updated',
        });
    } catch (error: any) {
        console.error('Error updating field:', error);
        Sentry.captureException(error);
        let errorMessage = '更新失败 Failed to update field';
        if (error.message) {
            errorMessage = error.message;
        }
        toast({
            variant: "destructive",
            title: "错误 / Error",
            description: errorMessage,
        });
    }
  };

  const handleCancel = () => {
    setEditingField(null);
    setEditValue('');
  };

  const allOrders = order
    ? [order, ...(relatedOrders || []).filter(relatedOrder => relatedOrder && relatedOrder._id !== order._id)]
    : [];

  const allCustomFieldValues = allOrders
    .flatMap(order =>
      order.customFieldValues.map(group => ({
        ...group,
        orderId: order._id,
        event: order.event,
      }))
    )
    .sort((a, b) => {
      const aNum = parseInt((a.queueNumber || '0').replace(/\D/g, ''));
      const bNum = parseInt((b.queueNumber || '0').replace(/\D/g, ''));
      return aNum - bNum;
    });

  const eventId = order?.event?._id;
  const refugeEnabled = eventId && order?.event?.showRefugeQuestion !== false && (
    order?.eventSupportsRefuge ??
    allCustomFieldValues.some(group => group.fields.some(field =>
      field.type === 'radio' && fieldLooksLikeRefugeQuestion(field)
    ))
  );

  if (isLoading) {
    return <div className="wrapper my-8 text-center">加载中... Loading...</div>;
  }

  if (!order) {
    return <div className="wrapper my-8 text-center text-2xl font-bold text-red-500">报名资料未找到 Registration not found</div>;
  }

  const eventStart = order.event?.startDateTime
    ? formatBilingualDateTime(new Date(order.event.startDateTime))
    : null;
  const eventEnd = order.event?.endDateTime
    ? formatBilingualDateTime(new Date(order.event.endDateTime))
    : null;
  const hasQrCode = allCustomFieldValues.some(group => !group.cancelled && group.qrCode);

  return (
    <div className="mx-auto my-4 max-w-6xl px-3 text-primary-900 sm:my-8 sm:px-6">
      <header className="rounded-2xl border border-primary-200 bg-primary-50 px-5 py-6 sm:px-8 sm:py-8">
        <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-primary-700">
          <Check aria-hidden="true" className="h-4 w-4" />
          报名成功 / Registration confirmed
        </div>
        <h1 className="break-words text-2xl font-bold leading-tight sm:text-4xl">{order.event?.title || '活动 / Event'}</h1>
        {eventStart && (
          <p className="mt-4 flex items-start gap-2 text-sm text-primary-800">
            <CalendarDays aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              {eventStart.cn.dateOnly} · {eventStart.cn.timeOnly}
              {eventEnd && <> – {eventEnd.cn.dateOnly !== eventStart.cn.dateOnly && `${eventEnd.cn.dateOnly} · `}{eventEnd.cn.timeOnly}</>}
            </span>
          </p>
        )}
        {order.event?.location && (
          <a
            href={convertToGoogleMapsLink(order.event.location).webUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-3 flex w-fit max-w-full items-start gap-2 text-sm text-primary-800 underline underline-offset-4"
          >
            <MapPin aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
            <span className="break-words">{order.event.location}</span>
          </a>
        )}
        {refugeEnabled && (
          <a href="#refuge-registration" className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-md text-sm font-semibold text-primary-700 underline underline-offset-4 lg:hidden">
            皈依报名 / Refuge registration <ArrowDown aria-hidden="true" className="h-4 w-4" />
          </a>
        )}
      </header>

      <Dialog
        open={!!qrPreview}
        onOpenChange={(open) => {
          if (!open) setQrPreview(null);
        }}
      >
        <DialogContent
          className="max-h-[90dvh] w-[calc(100%_-_1rem)] max-w-md overflow-y-auto"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            qrPreviewTrigger.current?.focus();
          }}
        >
          <DialogHeader>
            <DialogTitle>二维码 QR Code</DialogTitle>
            <DialogDescription>
              {qrPreview?.participantLabel ? `${qrPreview.participantLabel} — ` : ''}
              {qrPreview?.queueNumber ? `Queue #${qrPreview.queueNumber}` : ''}
            </DialogDescription>
          </DialogHeader>

          {qrPreview?.qrCode && (
            <div className="flex flex-col items-center gap-3">
              <div className="bg-white rounded-xl border border-grey-200 shadow-sm p-3 w-full max-w-[400px] aspect-square">
                <QRCodeDisplay
                  qrCode={qrPreview.qrCode}
                  isAttended={false}
                  isNewlyMarked={false}
                  queueNumber={qrPreview.queueNumber}
                  mode="scan"
                />
              </div>
              <div className="text-xs text-grey-600 text-center">
                提示：把手机屏幕亮度调高，会更容易扫描。<br />
                Tip: Increase screen brightness for faster scanning.
              </div>
              <div className="flex gap-2">
                <Button type="button" variant="outline" onClick={() => setQrPreview(null)}>
                  关闭 / Close
                </Button>
                <Button type="button" asChild>
                  <a
                    href={qrPreview.qrCode}
                    download={`qr-${qrPreview.queueNumber || 'code'}.png`}
                  >
                    保存二维码 / Save
                  </a>
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <div className="mt-6 grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_19rem]">
        <section aria-labelledby="check-in-heading" className="min-w-0">
          <div className="mb-4">
            <h2 id="check-in-heading" className="flex items-center gap-2 text-xl font-bold">
              <ScanLine aria-hidden="true" className="h-5 w-5 text-primary-700" />
              报到二维码 / Check-in QR codes
            </h2>
            {hasQrCode && (
              <p className="mt-1 text-sm leading-relaxed text-primary-700">
                请在报到处出示参加者的二维码。<br />
                Show each participant’s QR code at the check-in counter.
              </p>
            )}
          </div>
          <div className="space-y-4">
            {/* Display all participants sorted by queue number */}
            {allCustomFieldValues.map((group, index) => {
              if (!group) return null;
              
              const participantLabel = `${toChineseOrdinal(index + 1)}参加者 / Participant ${index + 1}`;
              const participantName = group.fields.find(field => field.label.toLowerCase().includes('name'))?.value;
              const qrCode = group.qrCode;
              const openPreview = (event: React.MouseEvent<HTMLButtonElement>) => {
                if (!qrCode) return;
                qrPreviewTrigger.current = event.currentTarget;
                setQrPreview({ qrCode, queueNumber: group.queueNumber, participantLabel });
              };

              return (
                <article key={`${group.orderId}-${group.groupId}`} className="overflow-hidden rounded-2xl border border-primary-200 bg-white">
                  <header className="flex flex-wrap items-center justify-between gap-3 border-b border-primary-100 bg-primary-50 px-4 py-3.5 sm:px-5">
                    <div className="min-w-0">
                      <h3 className="break-words text-base font-bold">{participantName || participantLabel}</h3>
                      {participantName && <p className="text-xs text-primary-700">{participantLabel}</p>}
                      {group.cancelled && <p className="mt-1 text-sm font-semibold text-red-800">已取消 / Cancelled</p>}
                    </div>
                    {/* Prominent Queue Number Display */}
                    {group.queueNumber && (
                      <div className="rounded-lg border border-primary-200 bg-white px-3 py-1.5">
                        <p className="text-xs text-primary-700">队列号 / Queue</p>
                        <p className="break-all text-xl font-bold tabular-nums">#{group.queueNumber}</p>
                      </div>
                    )}
                  </header>

                  {/* QR Code for this participant */}
                  {!group.cancelled && qrCode && (
                    <div className="grid justify-items-center gap-3 p-4 sm:grid-cols-[minmax(0,15rem)_minmax(0,1fr)] sm:items-center sm:justify-items-start sm:p-5">
                      <button
                        type="button"
                        className="aspect-square w-full max-w-[15rem] rounded-xl border border-primary-200 bg-white p-2 hover:border-primary-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-700"
                        onClick={openPreview}
                        aria-label={`放大二维码 / Enlarge QR code — ${participantName || participantLabel}`}
                        aria-haspopup="dialog"
                      >
                        <QRCodeDisplay
                          qrCode={qrCode}
                          isAttended={!!group.attendance}
                          isNewlyMarked={newlyMarkedGroups.has(group.groupId)}
                          queueNumber={group.queueNumber}
                          mode="scan"
                        />
                      </button>
                      <div className="flex w-full flex-wrap justify-center gap-2 sm:flex-col sm:items-start">
                        <Button type="button" className="min-h-11 gap-2 bg-primary-700 hover:bg-primary-800"
                          onClick={openPreview}
                          aria-haspopup="dialog"
                        >
                          <Maximize2 aria-hidden="true" className="h-4 w-4" />
                          放大 / Enlarge
                        </Button>
                        <Button asChild variant="outline" className="min-h-11 gap-2 border-primary-200">
                          <a href={qrCode} download={`qr-${group.queueNumber || 'code'}.png`}>
                            <Download aria-hidden="true" className="h-4 w-4" />
                            保存 / Save QR
                          </a>
                        </Button>
                      </div>
                    </div>
                  )}

                  {/* Registration Details Section */}
                  <details className="group border-t border-primary-100">
                    <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 px-4 py-3 text-sm font-semibold text-primary-800 hover:bg-primary-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-primary-700 sm:px-5 [&::-webkit-details-marker]:hidden">
                      管理活动报名 / Manage event registration
                      <ChevronDown aria-hidden="true" className="h-4 w-4 shrink-0 group-open:rotate-180" />
                    </summary>
                    <div className="space-y-4 border-t border-primary-100 p-4 sm:p-5">
                      {group.fields.filter(field => !isPostalCodeField(field)).map((field: CustomField) => (
                        <div key={field.id} className="flex flex-col sm:flex-row sm:items-center gap-2">
                          <span className="font-semibold text-grey-700 sm:w-1/3">{field.label}:</span>
                          <div className="flex-1 flex items-center gap-2">
                            {editingField?.queueNumber === group.queueNumber && editingField?.field === field.id ? (
                              <div className="flex min-w-0 flex-1 items-center gap-2">
                                <Input
                                  type="text"
                                  aria-label={field.label}
                                  value={editValue}
                                  onChange={(e) => setEditValue(e.target.value)}
                                  className="min-w-0 flex-1"
                                />
                                <Button
                                  size="icon"
                                  variant="ghost"
                                  aria-label="保存修改 / Save changes"
                                  onClick={() => {
                                    const queueNumber = group.queueNumber as string;
                                    if (!queueNumber) {
                                      console.error('Cannot save: missing queue number');
                                      toast({
                                          variant: "destructive",
                                          title: "错误 / Error",
                                          description: 'Cannot save: missing queue number',
                                      });
                                      return;
                                    }
                                    handleSave(queueNumber);
                                  }}
                                  className="h-9 w-9"
                                >
                                  <Check className="h-4 w-4" />
                                </Button>
                                <Button
                                  size="icon"
                                  variant="ghost"
                                  aria-label="取消修改 / Cancel changes"
                                  onClick={handleCancel}
                                  className="h-9 w-9"
                                >
                                  <X className="h-4 w-4" />
                                </Button>
                              </div>
                            ) : (
                              <>
                                <span className="flex min-w-0 flex-1 flex-wrap items-center gap-1 break-all">
                                  {field.type === 'radio'
                                    ? (field.value === 'yes' ? '是 Yes' : '否 No')
                                    : field.value || 'N/A'}
                                  {/* Only show edit button for editable fields */}
                                  {field.type !== 'radio' && (
                                    <Button
                                      size="sm"
                                      variant="ghost"
                                      onClick={() => {
                                        const queueNumber = group.queueNumber as string;
                                        if (!queueNumber) {
                                          console.error('Cannot edit: missing queue number');
                                          toast({
                                              variant: "destructive",
                                              title: "错误 / Error",
                                              description: 'Cannot edit: missing queue number',
                                          });
                                          return;
                                        }
                                        if (field.id) {
                                          const value = typeof field.value === 'string' ? field.value : '';
                                          handleEdit(queueNumber, field.id, value);
                                        }
                                      }}
                                      className="text-green-600 hover:text-green-700 hover:bg-green-50 p-1 h-auto"
                                    >
                                      <Pencil className="h-3 w-3" />
                                      <span className="text-xs ml-1">修改 Edit</span>
                                    </Button>
                                  )}
                                </span>
                              </>
                            )}
                          </div>
                        </div>
                      ))}

                      {!group.cancelled && !group.attendance && (
                        <CancelButton
                          groupId={group.groupId}
                          onCancel={(groupId) => handleCancellation(groupId, group.queueNumber)}
                          participantInfo={`${toChineseOrdinal(index + 1)}参加者 (${group.fields.find(field => field.label.toLowerCase().includes('name'))?.value || 'Unknown'})`}
                          queueNumber={group.queueNumber}
                        />
                      )}

                      {group.cancelled && (
                        <UncancelButton
                          groupId={group.groupId}
                          onUncancel={(groupId, queueNumber) => handleUncancellation(groupId, queueNumber)}
                          participantInfo={`${toChineseOrdinal(index + 1)}参加者 (${group.fields.find(field => field.label.toLowerCase().includes('name'))?.value || 'Unknown'})`}
                          queueNumber={group.queueNumber}
                        />
                      )}
                    </div>
                  </details>
                </article>
              );
            })}
          </div>
        </section>

        <aside className="min-w-0 space-y-4">
          {refugeEnabled && (
            <section id="refuge-registration" aria-labelledby="refuge-heading" className="scroll-mt-24 rounded-2xl border border-primary-200 bg-primary-50 p-5">
              <h2 id="refuge-heading" className="flex items-center gap-2 font-bold">
                <Flower2 aria-hidden="true" className="h-5 w-5 shrink-0 text-primary-700" />
                皈依报名 / Refuge registration
              </h2>
              <p className="my-3 text-sm leading-relaxed text-primary-700">
                提交新报名或修改此活动的皈依资料。<br />
                Register for refuge or edit a response for this event.
              </p>
              <Button asChild className="h-auto min-h-11 w-full justify-between gap-2 whitespace-normal bg-primary-700 text-left hover:bg-primary-800">
                <Link href={{ pathname: '/refuge-registration', query: { eventId } }}>
                  打开表格 / Open form
                  <ArrowRight aria-hidden="true" className="h-4 w-4 shrink-0" />
                </Link>
              </Button>
            </section>
          )}

          <section aria-labelledby="lookup-heading" className="rounded-2xl border border-primary-200 bg-white p-5">
            <h2 id="lookup-heading" className="font-bold">找回此页面 / Find this page again</h2>
            <p className="my-3 text-sm leading-relaxed text-primary-700">
              在活动查询中输入报名电话号码，再选择此活动。<br />
              Enter your registration phone number in Event Lookup, then select this event.
            </p>
            <Link href="/event-lookup" className="inline-flex min-h-11 items-center gap-2 rounded-md text-sm font-semibold text-primary-800 underline underline-offset-4">
              活动查询 / Event Lookup <ArrowRight aria-hidden="true" className="h-4 w-4" />
            </Link>
          </section>
        </aside>
      </div>

      <section aria-labelledby="information-heading" className="mt-6 rounded-2xl border border-primary-200 bg-primary-50 p-5 sm:p-6">
        <h2 id="information-heading" className="mb-2 text-lg font-bold">重要信息 / Important information</h2>
        <div
          className="break-words whitespace-pre-wrap text-sm leading-relaxed text-primary-800"
          dangerouslySetInnerHTML={{ __html: convertLinksInText(eventDefaultValues.registrationSuccessMessage) }}
        />
      </section>
    </div>
  );
};

// Wrap the component with React.memo
export default React.memo(OrderDetailsPage);