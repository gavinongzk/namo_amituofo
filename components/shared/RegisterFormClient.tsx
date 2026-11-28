'use client'

import { useState, useEffect, useMemo } from 'react'
import { useRouter } from 'next/navigation'
import { zodResolver } from "@hookform/resolvers/zod"
import { useForm, useFieldArray } from "react-hook-form"
import * as z from 'zod'
import { Button } from "@/components/ui/button"
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form"
import { Input } from "@/components/ui/input"
import { Checkbox } from "@/components/ui/checkbox"
import { IEvent } from '@/lib/database/models/event.model'
import { CreateOrderParams, CustomField, DuplicateRegistrationDetail } from "@/types"
import PhoneInput, { isValidPhoneNumber } from 'react-phone-number-input'
import { categoryCustomFields, CategoryName, REFUGE_QUESTION_CATEGORIES, fieldLooksLikeRefugeQuestion } from '@/constants'
import { useUser } from '@clerk/nextjs';
import { getCookie, setCookie, deleteCookie } from 'cookies-next';
import { useClerkEnabled } from '@/components/providers/ClerkEnabledContext';
import { isValidPersonName, sanitizePersonName } from '@/lib/utils/nameValidation';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog"
import { useToast } from "@/hooks/use-toast"
import { PlusIcon, Loader2Icon, RefreshCwIcon, ChevronLeftIcon } from 'lucide-react'
import Link from 'next/link'
import { debounce } from 'lodash';
import * as Sentry from '@sentry/nextjs';
import { validateSingaporePostalCode } from '@/lib/utils';
import { toChineseOrdinal } from '@/lib/utils/chineseNumerals';
import { clearAllClientCache, isClientSideError, getErrorMessage } from '@/lib/utils/cache';
import QrCodeWithLogo from '@/components/shared/QrCodeWithLogo';
import { createRegistrationFormSchema } from '@/lib/validator';

const getQuestionNumber = (personIndex: number, fieldIndex: number) => {
  return `${personIndex + 1}.${fieldIndex + 1}`;
};

const isValidName = isValidPersonName;
const sanitizeName = sanitizePersonName;

const isValidPostalCode = async (code: string, country: string) => {
  if (!code) return false;
  
  if (country === 'Singapore') {
    return await validateSingaporePostalCode(code);
  } else if (country === 'Malaysia') {
    return /^\d{5}$/.test(code);
  }
  
  // For other countries, accept 4-10 digits
  return /^\d{4,10}$/.test(code);
};

interface RegisterFormClientProps {
  event: IEvent & { category: { name: CategoryName } }
  initialOrderCount: number
}

const getCountryFromPhoneNumber = (phoneNumber: string | boolean | undefined) => {
  if (!phoneNumber || typeof phoneNumber !== 'string') return null;
  if (phoneNumber.startsWith('+60')) return 'Malaysia';
  if (phoneNumber.startsWith('+65')) return 'Singapore';
  return null;
};

// Function to check if a person's form is empty
const isGroupEmpty = (group: any, customFields: CustomField[]) => {
  const nameFieldId = customFields.find(f => f.label.toLowerCase().includes('name'))?.id;
  const phoneFieldId = customFields.find(f => f.type === 'phone')?.id;

  const nameValue = nameFieldId ? group[nameFieldId] : '';
  const phoneValue = phoneFieldId ? group[phoneFieldId] : '';

  // Consider a group empty if both name and phone are not filled
  return !nameValue && !phoneValue;
};

const RegisterFormClient = (props: RegisterFormClientProps) => {
  const clerkEnabled = useClerkEnabled();
  if (!clerkEnabled) {
    return <RegisterFormBody {...props} user={null} isLoaded />;
  }
  return <RegisterFormClientWithClerk {...props} />;
};

const RegisterFormClientWithClerk = (props: RegisterFormClientProps) => {
  const { user, isLoaded } = useUser();
  return <RegisterFormBody {...props} user={user} isLoaded={isLoaded} />;
};

const RegisterFormBody = ({
  event,
  initialOrderCount,
  user,
  isLoaded,
}: RegisterFormClientProps & {
  user: ReturnType<typeof useUser>['user'] | null
  isLoaded: boolean
}) => {
  const router = useRouter()
  const { toast } = useToast()
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [message, setMessage] = useState('');
  const [userCountry, setUserCountry] = useState<string | null>(null);
  const [showConfirmation, setShowConfirmation] = useState(false);
  const [duplicatePhoneNumbers, setDuplicatePhoneNumbers] = useState<DuplicateRegistrationDetail[]>([]);
  const [formValues, setFormValues] = useState<any>(null);
  const [isCountryLoading, setIsCountryLoading] = useState(true);
  const [phoneOverrides, setPhoneOverrides] = useState<Record<number, boolean>>({});
  const [phoneCountries, setPhoneCountries] = useState<Record<number, string | null>>({});
  const [postalOverrides, setPostalOverrides] = useState<Record<number, boolean>>({});
  const [numberOfFormsToShow, setNumberOfFormsToShow] = useState<number>(1);
  const [postalCheckedState, setPostalCheckedState] = useState<Record<number, boolean>>({});
  
  // New state for error handling and retry
  const [showErrorDialog, setShowErrorDialog] = useState(false);
  const [errorDetails, setErrorDetails] = useState<string>('');
  const [retryCount, setRetryCount] = useState(0);
  const [isRetrying, setIsRetrying] = useState(false);
  const maxRetries = 3;

  // Function to clear all client-side cache and storage
  const clearAllCache = async () => {
    try {
      await clearAllClientCache();
      
      // Clear specific cookies that might cause issues
      deleteCookie('lastUsedFields');
      deleteCookie('lastUsedPostal');
      deleteCookie('userCountry');
    } catch (error) {
      console.error('Error clearing cache:', error);
    }
  };

  // Function to handle retry after cache clearing
  const handleRetry = async () => {
    setIsRetrying(true);
    setRetryCount(prev => prev + 1);
    
    try {
      // Clear all cache first
      await clearAllCache();
      
      // Wait a moment for cache clearing to take effect
      await new Promise(resolve => setTimeout(resolve, 1000));
      
      // Refresh the page to get fresh data
      router.refresh();
      
      // Close error dialog
      setShowErrorDialog(false);
      setErrorDetails('');
      
      toast({
        title: "成功 / Success",
        description: "页面已刷新，请重试。/ Page refreshed, please try again.",
      });
      
    } catch (error) {
      console.error('Error during retry:', error);
      toast({
        variant: "destructive",
        title: "错误 / Error",
        description: "重试失败，请手动刷新页面。/ Retry failed, please refresh manually.",
      });
    } finally {
      setIsRetrying(false);
    }
  };

  // Function to handle client-side errors
  const handleClientSideError = (error: any, context: string = 'registration') => {
    console.error(`Client-side error in ${context}:`, error);
    
    // Capture error in Sentry
    Sentry.captureException(error, {
      tags: {
        context,
        retryCount,
        component: 'RegisterFormClient'
      }
    });
    
    // Get user-friendly error message
    const errorMessage = getErrorMessage(error);
    
    // Set error details for dialog
    setErrorDetails(errorMessage);
    setShowErrorDialog(true);
    
    // Show error toast
    toast({
      variant: "destructive",
      title: "错误 / Error",
      description: errorMessage,
    });
  };

  useEffect(() => {
    try {
      const savedPostalCode = getCookie('lastUsedPostal') || localStorage.getItem('lastUsedPostal');
      if (savedPostalCode) {
        const postalField = customFields.find(f => f.type === 'postal')?.id;
        if (postalField) {
          form.setValue(`groups.0.${postalField}`, savedPostalCode);
        }
      }
    } catch (error) {
      console.error('Error reading saved postal code:', error);
    }
  }, []);

  useEffect(() => {
    const detectCountry = async () => {
      setIsCountryLoading(true);
      try {
        // First check if we have a country in cookie
        const cookieCountry = getCookie('userCountry');
        if (cookieCountry) {
          setUserCountry(cookieCountry as string);
          setIsCountryLoading(false);
          return;
        }

        // Then check if user is logged in and has country in metadata
        if (isLoaded && user && user.publicMetadata.country) {
          setUserCountry(user.publicMetadata.country as string);
          setIsCountryLoading(false);
          return;
        }

        // If no cookie or user metadata, use IP detection
        const response = await fetch('https://get.geojs.io/v1/ip/country.json');
        const data = await response.json();
        const detectedCountry = data.country === 'SG' 
          ? 'Singapore' 
          : data.country === 'MY' 
            ? 'Malaysia' 
            : 'Singapore'; // Default to Others for non-SG/MY countries
        
        setUserCountry(detectedCountry);
        try {
          setCookie('userCountry', detectedCountry);
        } catch (error) {
          console.error('Error setting cookie:', error);
        }
      } catch (error) {
        console.error('Error detecting country:', error);
        Sentry.captureException(error);
        // Default to Singapore if detection fails
        setUserCountry('Singapore');
      } finally {
        setIsCountryLoading(false);
      }
    };
    detectCountry();
  }, [isLoaded, user]);

  const customFields = useMemo(() => {
    const raw = (categoryCustomFields[event.category.name as CategoryName] || categoryCustomFields.default) as CustomField[];
    return (REFUGE_QUESTION_CATEGORIES.includes(event.category.name as CategoryName) && event.showRefugeQuestion === false)
      ? raw.filter((f) => !fieldLooksLikeRefugeQuestion(f))
      : raw;
  }, [event.category.name, event.showRefugeQuestion]);

  const formSchema = useMemo(() => createRegistrationFormSchema(customFields), [customFields]);

  // Helper function to get default country code
  const getDefaultCountry = (country: string | null) => {
    return country === 'Malaysia' ? 'MY' : 'SG';
  };

  // Update form initialization with detected country
  const form = useForm<z.infer<typeof formSchema>>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      groups: Array(1).fill(null).map(() => Object.fromEntries(
        customFields.map(field => [
          field.id, 
          field.type === 'boolean'
            ? false
            : (field.type === 'radio' && fieldLooksLikeRefugeQuestion(field))
              ? 'no'
              : ''
        ])
      )),
    },
  });

  const { fields, append, remove } = useFieldArray({
    control: form.control,
    name: "groups"
  });

  // Add effect to revalidate postal fields when override status changes
  useEffect(() => {
    const postalFields = customFields.filter(field => field.type === 'postal');
    if (postalFields.length > 0 && form) {
      // For each person with a postal field
      for (let i = 0; i < form.getValues().groups.length; i++) {
        if (Object.keys(postalOverrides).includes(i.toString())) {
          // Trigger validation for each postal field
          postalFields.forEach(field => {
            // Add a small delay to ensure the state is updated before triggering validation
            setTimeout(() => {
              form.trigger(`groups.${i}.${field.id}`);
            }, 100);
          });
        }
      }
    }
  }, [postalOverrides, customFields, form]);

  const checkForDuplicatePhoneNumbers = async (payload: any) => {
    const phoneField = customFields.find(f => f.type === 'phone')?.id || '';
    const phoneNumbers = payload.groups.map((group: any) => group[phoneField]);
    
    try {
      const response = await fetch('/api/check-phone-numbers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ 
          phoneNumbers,
          eventId: payload.eventId || event._id 
        })
      });
      
      const { duplicates } = await response.json();
      return duplicates;
    } catch (error) {
      console.error('Error checking phone numbers:', error);
      Sentry.captureException(error);
      toast({
        variant: "destructive",
        title: "错误 / Error",
        description: "检查电话号码时出错 / Error checking phone numbers.",
      });
      return [];
    }
  };
  const onSubmit = async (values: z.infer<typeof formSchema>) => {
    // Prevent multiple submissions immediately
    if (isSubmitting) {
      return;
    }
    
    try {
      setIsSubmitting(true);
      
      saveFormData(values);

      // Filter out empty groups before further processing
      const filledGroups = values.groups.filter(group => !isGroupEmpty(group, customFields));

      // If all groups are empty after filtering, show a message and return
      if (filledGroups.length === 0) {
        toast({
          variant: "destructive",
          title: "错误 / Error",
          description: "请至少填写一份报名表格。/ Please fill in at least one registration form.",
        });
        setIsSubmitting(false);
        return;
      }

      // Validate phone numbers first
      const phoneField = customFields.find(f => f.type === 'phone')?.id;
      if (phoneField) {
        const phoneValidationErrors: string[] = [];
        
        for (let i = 0; i < filledGroups.length; i++) {
          const rawValue = filledGroups[i][phoneField];
          const phoneNumber = typeof rawValue === 'boolean' ? '' : String(rawValue || '');
          
          // Skip validation if phone override is active
          if (phoneOverrides[i]) {
            // For overridden numbers, just check if it starts with + and contains only numbers after that
            if (!/^\+\d+$/.test(phoneNumber)) {
              phoneValidationErrors.push(`${toChineseOrdinal(i + 1)}参加者的电话号码格式无效。必须以+开头，后跟数字 / Invalid phone number format for Participant ${i + 1}. Must start with + followed by numbers`);
            }
            continue;
          }
          
          // Regular phone validation for SG/MY numbers
          if (!isValidPhoneNumber(phoneNumber)) {
            phoneValidationErrors.push(`${toChineseOrdinal(i + 1)}参加者的电话号码无效 / Invalid phone number for Participant ${i + 1}`);
          }
        }
        
        if (phoneValidationErrors.length > 0) {
          toast({
            variant: "destructive",
            title: "错误 / Error",
            description: phoneValidationErrors.join('\n'),
          });
          setIsSubmitting(false);
          return;
        }
      }
      
      // Validate postal codes
      const postalField = customFields.find(f => f.type === 'postal')?.id;
      if (postalField) {
        const postalValidationErrors: string[] = [];
        
        for (let i = 0; i < filledGroups.length; i++) {
          // Ensure we're working with a string value
          const rawValue = filledGroups[i][postalField];
          const postalCode = typeof rawValue === 'boolean' ? '' : String(rawValue || '');
          
          // Skip validation if postal code is empty (since it's optional)
          if (!postalCode || !postalCode.trim()) {
            // Ensure empty string is passed instead of undefined or null
            filledGroups[i][postalField] = '';
            continue;
          }
          
          // Skip detailed validation if override is active
          if (postalOverrides[i]) {
            if (!/^\d+$/.test(postalCode)) {
              postalValidationErrors.push(`${toChineseOrdinal(i + 1)}参加者的邮区编号必须只包含数字 / Postal code for Person ${i + 1} must contain only numbers`);
            }
            continue;
          }
          
          try {
            const isValidCountryPostal = await isValidPostalCode(postalCode, userCountry || 'Singapore');
            if (!isValidCountryPostal) {
              postalValidationErrors.push(
                `${toChineseOrdinal(i + 1)}参加者: ${
                  userCountry === 'Singapore'
                    ? "新加坡邮区编号无效 / Invalid postal code for Singapore"
                    : userCountry === 'Malaysia'
                      ? "马来西亚邮区编号必须是5位数字 / Must be 5 digits for Malaysia"
                      : "请输入有效的邮区编号 / Please enter a valid postal code"
                }`
              );
            }
          } catch (error) {
            console.error("Error validating postal code:", error);
          }
        }
        
        if (postalValidationErrors.length > 0) {
          toast({
            variant: "destructive",
            title: "错误 / Error",
            description: postalValidationErrors.join('\n'),
          });
          setIsSubmitting(false);
          return;
        }
      }
      
      // Check for duplicate phone numbers using only filled groups
      const duplicates = await checkForDuplicatePhoneNumbers({
        groups: filledGroups,
        eventId: event._id
      } as any);
      
      if (duplicates.length > 0) {
        setDuplicatePhoneNumbers(duplicates);
        setFormValues({...values, groups: filledGroups});
        setShowConfirmation(true);
        setIsSubmitting(false);
        return;
      }
      
      await submitForm({...values, groups: filledGroups});
    } catch (error: any) {
      console.error('Error in onSubmit:', error);
      setIsSubmitting(false);
    } finally {
      // Cleanup handled by individual functions
    }
  };

  const submitForm = async (values: z.infer<typeof formSchema>) => {
    try {
      setMessage('');
      
      const customFieldValues = values.groups.map((group, index) => ({
        groupId: `group_${index + 1}`,
        fields: Object.entries(group).map(([key, value]) => {
          const field = customFields.find(f => f.id === key) as CustomField;
          // Save first person's postal code
          if (index === 0 && field?.type === 'postal' && value) {
            const postalValue = String(value);
            localStorage.setItem('lastUsedPostal', postalValue);
            setCookie('lastUsedPostal', postalValue, { maxAge: 60 * 60 * 24 * 30 }); // 30 days
          }
          return {
            id: key,
            label: field?.label || key,
            type: field?.type,
            value: value === null || value === undefined ? '' : String(value),
            options: field?.options || [],
          };
        })
      }));

      const orderData: CreateOrderParams = {
        eventId: event._id,
        createdAt: new Date(),
        customFieldValues,
      };

      const response = await fetch('/api/createOrder', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Cache-Control': 'no-cache, no-store, must-revalidate',
          'Pragma': 'no-cache',
          'Expires': '0'
        },
        body: JSON.stringify(orderData),
      });

      if (response.status === 410) {
        throw new Error(await response.text());
      }

      if (!response.ok) {
        throw new Error(`Failed to create order: ${response.statusText}`);
      }

      const data = await response.json();

      toast({
        title: "成功 / Success",
        description: "报名成功！/ Registration successful!",
      });
      router.push(`/reg/${data.order._id}`);
    } catch (error: any) {
      console.error('Error submitting form:', error);
      
      // Check if this is a client-side error that might benefit from cache clearing
      const isClientSideErrorType = isClientSideError(error);
      
              if (isClientSideErrorType && retryCount < maxRetries) {
        // Handle client-side error with retry option
        handleClientSideError(error, 'form-submission');
      } else {
        // Handle server-side errors or max retries exceeded
        Sentry.captureException(error);
        
        let errorMessage = "报名失败，请重试。/ Registration failed. Please try again.";
        if (error.response && error.response.data && error.response.data.message) {
          errorMessage = error.response.data.message;
        } else if (error.message) {
          if (error.message.startsWith('Failed to create order')) {
            errorMessage = `处理报名时出错: ${error.message} / Error processing registration: ${error.message}`;
          } else {
            errorMessage = error.message;
          }
        }
        
        toast({
          variant: "destructive",
          title: "错误 / Error",
          description: errorMessage,
        });
        setMessage(errorMessage);
      }
    } finally {
      setIsSubmitting(false);
    }
  };
  const isFullyBooked = initialOrderCount >= event.maxSeats;

  // Update the append function
  const handleAddPerson = () => {
    append(Object.fromEntries(
      customFields.map(field => [
        field.id,
        field.type === 'boolean'
          ? false
          : (field.type === 'radio' && fieldLooksLikeRefugeQuestion(field))
            ? 'no'
            : field.type === 'phone'
              ? (userCountry === 'Malaysia' ? '+60' : '+65')
              : ''
      ])
    ));
    // Increment the number of forms to show
    setNumberOfFormsToShow(prev => prev + 1);
    // Initialize the new person's postal checkbox as unchecked
    setPostalCheckedState(prev => ({
      ...prev,
      [fields.length]: false
    }));
  };

  useEffect(() => {
    // Load saved form data from cookies
    const savedFormData = getCookie('lastUsedFields');
    if (savedFormData) {
      try {
        const parsedData = JSON.parse(savedFormData as string);

        const refugeFieldIds = new Set(
          customFields.filter(f => f.type === 'radio' && fieldLooksLikeRefugeQuestion(f)).map(f => f.id)
        );

        Object.entries(parsedData).forEach(([fieldId, saved]) => {
          if (refugeFieldIds.has(fieldId)) return;

          const currentField = customFields.find(f => f.id === fieldId);
          if (!currentField) return;

          // New format stores {value, type}; old format stores the value directly
          const isNewFormat = saved !== null && typeof saved === 'object' && 'type' in saved && 'value' in saved;
          if (isNewFormat) {
            const entry = saved as { value: string | boolean; type: string };
            // Only restore if the saved type matches the current field type
            if (entry.type === currentField.type) {
              form.setValue(`groups.0.${fieldId}`, entry.value);
            }
          } else {
            // Legacy cookie: only restore into text/postal fields to avoid cross-category pollution
            if (currentField.type === 'text' || currentField.type === 'postal') {
              form.setValue(`groups.0.${fieldId}`, saved as string | boolean);
            }
          }
        });
      } catch (e) {
        console.error('Error parsing saved form data:', e);
      }
    }
  }, [customFields, form]);

  const saveFormData = (values: z.infer<typeof formSchema>) => {
    const firstPerson = values.groups[0];
    const refugeFieldIds = new Set(
      customFields.filter(f => f.type === 'radio' && fieldLooksLikeRefugeQuestion(f)).map(f => f.id)
    );
    const fieldsToSave: Record<string, { value: string | boolean; type: string }> = {};
    Object.entries(firstPerson).forEach(([key, value]) => {
      if (!refugeFieldIds.has(key)) {
        const field = customFields.find(f => f.id === key);
        if (field) {
          fieldsToSave[key] = { value, type: field.type };
        }
      }
    });

    setCookie('lastUsedFields', JSON.stringify(fieldsToSave), {
      maxAge: 60 * 60 * 24 * 30 // 30 days
    });
  };

  const debouncedSaveForm = useMemo(
    () => debounce((values: z.infer<typeof formSchema>) => {
      saveFormData(values);
    }, 1000),
    [customFields]
  );

  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            // We don't need to track the current step anymore
            // as it's not used anywhere
          }
        });
      },
      { threshold: 0.5 }
    );

    fields.forEach((_, index) => {
      const element = document.getElementById(`person-${index}`);
      if (element) observer.observe(element);
    });

    return () => observer.disconnect();
  }, [fields.length]);

  useEffect(() => {
    const phoneFieldId = customFields.find(f => f.type === 'phone')?.id;
    const postalFieldId = customFields.find(f => f.type === 'postal')?.id;

    const subscription = form.watch((value, { name }) => {
      if (!name) return;
      // name format: "groups.{index}.{fieldId}"
      const parts = name.split('.');
      if (parts.length < 3) return;
      const personIndex = parseInt(parts[1]);
      const fieldId = parts[2];

      if (phoneFieldId && fieldId === phoneFieldId) {
        const phoneValue = value?.groups?.[personIndex]?.[phoneFieldId];
        const detectedCountry = getCountryFromPhoneNumber(phoneValue);
        if (detectedCountry) {
          setPhoneCountries(prev => ({
            ...prev,
            [personIndex]: detectedCountry
          }));
        }
      }

      if (postalFieldId && fieldId === postalFieldId) {
        debouncedSaveForm(form.getValues());
      }
    });

    return () => subscription.unsubscribe();
  }, [form, debouncedSaveForm, customFields]);

  return (
    <>
      {/* Error Dialog */}
      <Dialog open={showErrorDialog} onOpenChange={setShowErrorDialog}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <RefreshCwIcon className="h-5 w-5 text-orange-500" />
              遇到问题 / Issue Encountered
            </DialogTitle>
            <DialogDescription>
              {errorDetails}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="text-sm text-grey-600">
              <p>这可能是由于缓存问题导致的。我们可以：</p>
              <p className="mt-1">This might be due to cache issues. We can:</p>
              <ul className="list-disc list-inside mt-2 space-y-1">
                <li>清除所有缓存数据 / Clear all cached data</li>
                <li>刷新页面获取最新数据 / Refresh the page for fresh data</li>
                <li>重新尝试提交 / Retry the submission</li>
              </ul>
            </div>
            <div className="text-xs text-grey-500">
              重试次数 / Retry count: {retryCount}/{maxRetries}
            </div>
          </div>
          <DialogFooter className="flex gap-2">
            <Button
              variant="outline"
              onClick={() => setShowErrorDialog(false)}
              disabled={isRetrying}
            >
              取消 / Cancel
            </Button>
            <Button
              onClick={handleRetry}
              disabled={isRetrying || retryCount >= maxRetries}
              className="flex items-center gap-2"
            >
              {isRetrying ? (
                <>
                  <Loader2Icon className="h-4 w-4 animate-spin" />
                  处理中... / Processing...
                </>
              ) : (
                <>
                  <RefreshCwIcon className="h-4 w-4" />
                  清除缓存并重试 / Clear Cache & Retry
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <style jsx global>{`
        .phone-input-enhanced .PhoneInputInput {
          border: 2px solid #e5e7eb;
          border-radius: 0.5rem;
          padding: 0.75rem 1rem;
          font-size: 1.125rem;
          line-height: 1.75rem;
          height: 3rem;
          transition: border-color 0.2s, box-shadow 0.2s;
        }
        
        .phone-input-enhanced .PhoneInputInput:focus {
          border-color: #3b82f6;
          box-shadow: 0 0 0 2px rgba(59, 130, 246, 0.1);
          outline: none;
        }
        
        .phone-input-enhanced .PhoneInputCountrySelect {
          border: 2px solid #e5e7eb;
          border-radius: 0.5rem 0 0 0.5rem;
          padding: 0.75rem 0.5rem;
        }
        
        .phone-input-enhanced .PhoneInputCountrySelect:focus {
          border-color: #3b82f6;
          box-shadow: 0 0 0 2px rgba(59, 130, 246, 0.1);
          outline: none;
        }
      `}</style>
      <div className="max-w-3xl mx-auto space-y-4 notranslate" translate="no">
        <div className="flex flex-col gap-3">
          <Link
            href={`/events/details/${event._id}`}
            className="inline-flex w-fit items-center gap-1.5 text-sm font-medium text-primary-600 hover:text-primary-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 focus-visible:ring-offset-2 rounded-sm"
          >
            <ChevronLeftIcon className="h-4 w-4 shrink-0" aria-hidden />
            返回活动详情 / Back to event details
          </Link>
        </div>
        <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-8">
              {isCountryLoading && (
                <div className="flex items-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-sm text-blue-800">
                  <Loader2Icon className="h-4 w-4 animate-spin" />
                  <span>正在检测国家，您可以先填写表格。/ Detecting country, you can fill the form now.</span>
                </div>
              )}
              {message && <p className="text-red-500">{message}</p>}
              {isFullyBooked ? (
                <div className="p-6 bg-red-50 rounded-lg border border-red-200 text-center">
                  <p className="text-red-600 font-medium text-lg">
                    此活动名额已满。若有需要，请联系本寺 Whatsapp: {' '}
                    <a 
                      href="https://wa.me/6588184848" 
                      target="_blank" 
                      rel="noopener noreferrer"
                      className="text-blue-600 hover:text-blue-800 underline"
                    >
                      +65-8818 4848
                    </a>
                    。
                  </p>
                  <p className="text-red-600 font-medium text-lg mt-2">
                    This event is fully booked. If you need assistance, please contact the temple via Whatsapp: {' '}
                    <a 
                      href="https://wa.me/6588184848" 
                      target="_blank" 
                      rel="noopener noreferrer"
                      className="text-blue-600 hover:text-blue-800 underline"
                    >
                      +65-8818 4848
                    </a>
                    .
                  </p>
                </div>
              ) : (
                <>
                  {fields.slice(0, numberOfFormsToShow).map((field, personIndex) => (
                    <div 
                      key={field.id}
                      id={`person-${personIndex}`}
                      className="bg-white sm:rounded-xl sm:border sm:border-grey-200 sm:shadow-sm overflow-hidden scroll-mt-6"
                    >
                      <div className="bg-gradient-to-r from-primary-500/10 to-transparent px-4 sm:px-6 py-3 sm:py-4 border-b border-grey-200">
                        <h3 className="text-lg sm:text-xl font-semibold text-primary-700">
                          {toChineseOrdinal(personIndex + 1)}参加者 / Participant {personIndex + 1}
                        </h3>
                      </div>

                      <div className="p-4 sm:p-6 space-y-6 sm:space-y-8">
                        {customFields.map((customField: CustomField, fieldIndex) => (
                          <FormField
                            key={customField.id}
                            control={form.control}
                            name={`groups.${personIndex}.${customField.id}`}
                            render={({ field: formField }) => (
                                                          <FormItem className="space-y-3 sm:space-y-4 p-2 sm:p-4 rounded-lg border border-grey-100 bg-grey-50/30 hover:bg-grey-50/50 transition-colors">
                              <FormLabel className="flex items-start gap-2 sm:gap-3 text-grey-800 font-medium">
                                <span className="flex items-center gap-1.5 sm:gap-2">
                                  <span className="inline-flex items-center justify-center w-5 h-5 sm:w-6 sm:h-6 text-xs font-semibold text-white bg-primary-500 rounded-full">
                                    {getQuestionNumber(personIndex, fieldIndex)}
                                  </span>
                                  <span className="text-sm sm:text-base">{customField.label}</span>
                                </span>
                              </FormLabel>
                                
                                <FormControl>
                                  <div className="pl-4 sm:pl-8 space-y-2 sm:space-y-3">
                                    {customField.type === 'boolean' ? (
                                      <div className="flex items-center gap-2 sm:gap-3 p-2 sm:p-3 bg-white rounded-md border border-grey-200 hover:border-primary-300 transition-colors">
                                        <Checkbox
                                          checked={formField.value as boolean}
                                          onCheckedChange={formField.onChange}
                                          className="h-4 w-4 sm:h-5 sm:w-5 rounded-md data-[state=checked]:bg-primary-500 data-[state=checked]:border-primary-500"
                                        />
                                        <span className="text-xs sm:text-sm text-grey-600">已了解 / Understood</span>
                                      </div>
                                    ) : customField.type === 'phone' ? (
                                      <div className="space-y-2 sm:space-y-3 p-2 sm:p-4 bg-white rounded-md border border-grey-200">
                                        <div className="hidden sm:flex items-center gap-2 mb-2">
                                          <div className="w-2 h-2 bg-green-500 rounded-full"></div>
                                          <span className="text-sm font-medium text-grey-700">Phone Number</span>
                                        </div>
                                        {phoneOverrides[personIndex] ? (
                                          <div className="space-y-2">
                                            <Input
                                              {...formField}
                                              value={String(formField.value)}
                                              type="tel"
                                              className="w-full h-10 sm:h-12 text-base sm:text-lg border-2 focus:border-primary-500 focus:ring-2 focus:ring-primary-100 rounded-lg"
                                              placeholder="e.g. +8613812345678"
                                            />
                                            <p className="text-sm text-grey-600 pl-1">
                                              Format: +[country code][number]
                                            </p>
                                            <button
                                              type="button"
                                              onClick={() => {
                                                setPhoneOverrides(prev => ({
                                                  ...prev,
                                                  [personIndex]: false
                                                }));
                                                form.setValue(`groups.${personIndex}.${customField.id}`, userCountry === 'Malaysia' ? '+60' : '+65');
                                              }}
                                              className="text-primary-500 hover:text-primary-600 hover:underline text-xs mt-1"
                                            >
                                              Switch back to SG/MY phone number format 切换回新马电话格式
                                            </button>
                                          </div>
                                        ) : (
                                          <div className="space-y-2">
                                            <div className="phone-input-container w-full">
                                              <PhoneInput
                                                value={formField.value as string}
                                                onChange={(value) => formField.onChange(value || '')}
                                                defaultCountry={getDefaultCountry(userCountry)}
                                                countries={["SG", "MY"]}
                                                international
                                                countryCallingCodeEditable={false}
                                                className="h-10 sm:h-12 text-base sm:text-lg phone-input-enhanced"
                                                withCountryCallingCode
                                              />
                                            </div>
                                            <div className="hidden sm:flex items-center gap-2 text-xs text-grey-500 bg-blue-50 p-2 rounded">
                                              <div className="w-1 h-1 bg-blue-400 rounded-full"></div>
                                              <span>Singapore (+65) or Malaysia (+60) numbers only</span>
                                            </div>
                                            <button
                                              type="button"
                                              onClick={() => {
                                                setPhoneOverrides(prev => ({
                                                  ...prev,
                                                  [personIndex]: true
                                                }));
                                                form.setValue(`groups.${personIndex}.${customField.id}`, '');
                                              }}
                                              className="text-primary-500 hover:text-primary-600 hover:underline text-xs mt-1"
                                            >
                                              使用其他国家的电话号码？点击这里 Using a phone number from another country? Click here
                                            </button>
                                          </div>
                                        )}
                                      </div>
                                    ) : customField.type === 'radio' ? (
                                      <div className="p-2 sm:p-4 bg-white rounded-md border border-grey-200">
                                        <div className="hidden sm:flex items-center gap-2 mb-3">
                                          <div className="w-2 h-2 bg-purple-500 rounded-full"></div>
                                          <span className="text-sm font-medium text-grey-700">请选择一个选项 / Please select one option</span>
                                        </div>
                                        <div className="flex flex-col gap-2 sm:gap-3">
                                          {customField.options && customField.options.map((option) => (
                                            <label key={option.value} className="flex items-center gap-2 sm:gap-3 p-2 sm:p-3 border border-grey-200 rounded-lg cursor-pointer hover:bg-grey-50 hover:border-primary-300 transition-colors">
                                              <input
                                                type="radio"
                                                value={option.value}
                                                checked={formField.value === option.value}
                                                onChange={() => formField.onChange(option.value)}
                                                className="w-4 h-4 sm:w-5 sm:h-5 text-primary-600 focus:ring-primary-500 focus:ring-2"
                                              />
                                              <span className="text-sm sm:text-base text-grey-700 font-medium">{option.label}</span>
                                            </label>
                                          ))}
                                        </div>
                                      </div>
                                    ) : customField.type === 'postal' ? (
                                      <div className="space-y-2 sm:space-y-3 p-2 sm:p-4 bg-white rounded-md border border-grey-200">
                                        <div className="flex items-center gap-2 mb-1 sm:mb-2">
                                          <div className="w-2 h-2 bg-blue-500 rounded-full sm:block hidden"></div>
                                          <span className="text-xs sm:text-sm font-medium text-grey-700">Postal Code</span>
                                        </div>
                                        <Input 
                                          {...formField}
                                          type="tel"
                                          className="w-full h-10 sm:h-12 text-base sm:text-lg border-2 focus:border-primary-500 focus:ring-2 focus:ring-primary-100 rounded-lg"
                                          value={String(formField.value)}
                                          placeholder={
                                            postalOverrides[personIndex]
                                              ? "输入邮区编号 Enter postal code"
                                              : phoneCountries[personIndex] === 'Malaysia' || (!phoneCountries[personIndex] && userCountry === 'Malaysia')
                                                ? "e.g. 12345"
                                                : "e.g. 123456"
                                          }
                                          onChange={(e) => {
                                            // Only allow numbers when in override mode
                                            if (postalOverrides[personIndex]) {
                                              const numericValue = e.target.value.replace(/[^0-9]/g, '');
                                              formField.onChange(numericValue);
                                            } else {
                                              formField.onChange(e);
                                            }
                                          }}
                                        />
                                        <button
                                          type="button"
                                          onClick={() => {
                                            // Update the override state
                                            const newOverrideState = !postalOverrides[personIndex];
                                            
                                            // Clear the field first
                                            form.setValue(`groups.${personIndex}.${customField.id}`, '', { 
                                              shouldValidate: false  // Prevent validation on clear
                                            });
                                            
                                            // Update the override state
                                            setPostalOverrides(prev => ({
                                              ...prev,
                                              [personIndex]: newOverrideState
                                            }));
                                            
                                            // Reset form errors for this field
                                            form.clearErrors(`groups.${personIndex}.${customField.id}`);
                                            
                                            // Force revalidation after a small delay to ensure state is updated
                                            setTimeout(() => {
                                              form.trigger(`groups.${personIndex}.${customField.id}`);
                                            }, 100);
                                          }}
                                          className="text-primary-500 hover:text-primary-600 hover:underline text-xs mt-1"
                                        >
                                          {postalOverrides[personIndex] ? 
                                            "切换回邮区编号验证 Switch back to postal code validation" : 
                                            "使用其他国家的邮区编号？点击这里 Using a postal code from another country? Click here"}
                                        </button>
                                        {personIndex > 0 && (
                                          <div className="flex items-center gap-2 mt-2">
                                            <Checkbox
                                              checked={postalCheckedState[personIndex] ?? false}
                                              onCheckedChange={(checked) => {
                                                setPostalCheckedState(prev => ({
                                                  ...prev,
                                                  [personIndex]: !!checked
                                                }));
                                                
                                                if (checked) {
                                                  const firstPersonPostal = form.getValues(`groups.0.${customField.id}`);
                                                  form.setValue(`groups.${personIndex}.${customField.id}`, firstPersonPostal);
                                                } else {
                                                  form.setValue(`groups.${personIndex}.${customField.id}`, '');
                                                }
                                              }}
                                              className="h-4 w-4"
                                            />
                                            <label className="text-sm text-grey-600">
                                              与{toChineseOrdinal(1)}参加者相同 Same as Participant 1
                                            </label>
                                          </div>
                                        )}
                                      </div>
                                                                      ) : (
                                    <div className="p-2 sm:p-4 bg-white rounded-md border border-grey-200">
                                      <div className="hidden sm:flex items-center gap-2 mb-3">
                                        <div className="w-2 h-2 bg-orange-500 rounded-full"></div>
                                        <span className="text-sm font-medium text-grey-700">Text Input</span>
                                      </div>
                                      <Input 
                                        {...formField}
                                        className="w-full h-10 sm:h-12 text-base sm:text-lg border-2 focus:border-primary-500 focus:ring-2 focus:ring-primary-100 rounded-lg"
                                        value={String(formField.value)}
                                          placeholder="请输入姓名 Please enter your name"
                                          onChange={(e) => {
                                            const sanitized = sanitizeName(e.target.value);
                                            formField.onChange(sanitized);
                                          }}
                                        />
                                      </div>
                                    )}
                                  </div>
                                </FormControl>
                                <FormMessage className="pl-4 sm:pl-8 text-xs sm:text-sm font-medium bg-red-50 text-red-700 p-1.5 sm:p-2 rounded-md border border-red-200" />
                              </FormItem>
                            )}
                          />
                        ))}
                      </div>
                      
                      {personIndex > 0 && (
                        <div className="px-6 py-4 bg-red-50 border-t border-red-200">
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2">
                            </div>
                            <Button 
                              type="button" 
                              onClick={() => {
                                remove(personIndex);
                                setNumberOfFormsToShow(prev => Math.max(1, prev - 1));
                              }}
                              disabled={isSubmitting}
                              className="bg-red-600 hover:bg-red-700 text-white h-10 px-6 font-medium shadow-sm disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                            >
                              删除{toChineseOrdinal(personIndex + 1)}参加者 Remove Participant {personIndex + 1}
                            </Button>
                          </div>
                        </div>
                      )}
                    </div>
                  ))}

                                  <div className="flex flex-col sm:flex-row gap-2 sm:gap-3 pt-4 sm:pt-6">
                  <div className="bg-gradient-to-r from-blue-50 to-indigo-50 rounded-lg sm:rounded-xl border border-blue-200 p-3 sm:p-6">
                    <p className="text-sm text-grey-700 mb-3 sm:mb-4">
                      可为同行家人或朋友添加多位参加者（视剩余名额而定）。/ Add more participants for
                      family or friends, subject to remaining seats.
                    </p>
                    <Button
                      type="button"
                      onClick={handleAddPerson}
                      disabled={numberOfFormsToShow >= event.maxSeats || isSubmitting}
                      className="w-full bg-white hover:bg-blue-50 text-blue-700 border-2 border-blue-300 hover:border-blue-400 gap-2 sm:gap-3 text-sm md:text-base font-semibold h-10 sm:h-12 md:h-14 shadow-sm disabled:opacity-50 disabled:cursor-not-allowed transition-all duration-200"
                    >
                      <PlusIcon className="w-4 h-4 sm:w-5 sm:h-5 md:w-6 md:h-6" />
                      添加参加者 Add Participant
                    </Button>
                  </div>
                </div>
                </>
              )}

              {!isFullyBooked && (
                <div className="bg-gradient-to-r from-green-50 to-emerald-50 rounded-lg sm:rounded-xl border border-green-200 p-4 sm:p-6 mt-6 sm:mt-8">
                    <p className="text-sm text-grey-700 mb-3 sm:mb-4">
                      请确认所填信息无误后再提交。/ Please confirm your details before submitting.
                    </p>
                    <Button 
                      type="submit" 
                      disabled={isSubmitting} 
                      className="w-full h-12 sm:h-14 text-base sm:text-lg font-semibold bg-gradient-to-r from-green-600 to-emerald-600 hover:from-green-700 hover:to-emerald-700 text-white shadow-lg hover:shadow-xl transition-all duration-200 disabled:opacity-50 disabled:cursor-not-allowed disabled:from-grey-400 disabled:to-grey-400"
                    >
                      {isSubmitting ? (
                        <>
                          <Loader2Icon className="mr-2 sm:mr-3 h-4 w-4 sm:h-5 sm:w-5 animate-spin" />
                          处理中... / Processing...
                        </>
                      ) : (
                        '提交 / Submit'
                      )}
                    </Button>
                  </div>
              )}
            </form>
          </Form>

        <Dialog open={showConfirmation} onOpenChange={setShowConfirmation}>
          <DialogContent className="bg-white sm:max-w-md max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle className="text-xl font-semibold text-grey-900">
                发现重复报名 / Duplicate Registration Found
              </DialogTitle>
              <DialogDescription className="space-y-4 pt-4">
                <p className="text-grey-700">
                  以下电话号码已报名：/ The following phone number/s is/are already registered:
                </p>
                <div className="space-y-4 max-h-[50vh] overflow-y-auto pr-1">
                  {duplicatePhoneNumbers.map((duplicate, index) => (
                    <div key={index} className="bg-grey-50 rounded-lg border border-grey-200 overflow-hidden">
                      <div className="p-4 space-y-3">
                        <p className="text-red-600 font-medium text-base">{duplicate.phoneNumber}</p>
                        <div className="grid grid-cols-[auto,1fr] gap-x-3 gap-y-2 text-sm">
                          <span className="text-grey-600 font-medium whitespace-nowrap">名字 Name:</span>
                          <span className="text-grey-900">{duplicate.name}</span>
                          <span className="text-grey-600 font-medium whitespace-nowrap">队列号 Queue Number:</span>
                          <span className="text-grey-900">{duplicate.queueNumber}</span>
                        </div>
                        {duplicate.qrCode && (
                          <div className="pt-2">
                            <p className="text-grey-600 font-medium text-sm mb-2">二维码 QR Code:</p>
                            <div className="w-40 h-40 sm:w-44 sm:h-44 mx-auto bg-white rounded-lg border border-grey-200 flex items-center justify-center p-2">
                              <QrCodeWithLogo
                                qrCode={duplicate.qrCode}
                                isAttended={false}
                                queueNumber={duplicate.queueNumber}
                              />
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
                <p className="text-grey-700 pt-2">
                  您是否仍要继续？/ Do you still want to proceed?
                </p>
              </DialogDescription>
            </DialogHeader>
            <DialogFooter className="flex flex-col sm:flex-row gap-3 mt-6">
              <Button
                variant="outline"
                onClick={() => {
                  setShowConfirmation(false);
                  setIsSubmitting(false); // Reset submission state when canceling
                  if (duplicatePhoneNumbers.length > 0) {
                    const phoneNumber = encodeURIComponent(duplicatePhoneNumbers[0].phoneNumber);
                    router.push(`/event-lookup?phone=${phoneNumber}`);
                  }
                }}
                className="w-full sm:w-auto border-grey-300 hover:bg-grey-50"
              >
                取消 / Cancel
              </Button>
              <Button
                onClick={() => {
                  setShowConfirmation(false);
                  setIsSubmitting(true);
                  if (formValues) {
                    submitForm(formValues);
                  }
                }}
                className="w-full sm:w-auto bg-blue-600 hover:bg-blue-700 text-white"
                disabled={isSubmitting}
              >
                {isSubmitting ? (
                  <>
                    <Loader2Icon className="mr-2 h-4 w-4 animate-spin" />
                    处理中... / Processing...
                  </>
                ) : '继续 / Continue'}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </>
  )
}

export default RegisterFormClient
