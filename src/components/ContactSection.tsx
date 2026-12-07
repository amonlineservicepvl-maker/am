import {
  AlertCircle,
  ArrowUpRight,
  CheckCircle2,
  Instagram,
  MapPin,
  Megaphone,
  MessageCircle,
  Navigation,
  Phone,
  Send,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useEffect, useState, type FormEvent, type MouseEvent } from 'react';
import { useShopAuth } from '../context/ShopAuthContext';
import {
  BUSINESS_INFO,
  getWhatsAppUrl,
  REVIEW_SERVICE_OPTIONS,
} from '../data/businessData';
import {
  createServiceEnquiryInFirestore,
  saveLocalMobileEnquiry,
} from '../utils/customerAccounts';
import { LocationMap } from './LocationMap';

interface FormValues {
  name: string;
  phone: string;
  service: string;
  message: string;
}

interface FormErrors {
  name?: string;
  phone?: string;
  service?: string;
  message?: string;
}

function normalizeIndianPhone(input: string): string {
  const digits = input.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) {
    return digits.slice(2);
  }
  if (digits.length === 11 && digits.startsWith('0')) {
    return digits.slice(1);
  }
  return digits;
}

function validateForm(values: FormValues): FormErrors {
  const errors: FormErrors = {};
  const trimmedName = values.name.trim();
  const normalizedPhone = normalizeIndianPhone(values.phone);
  const trimmedMessage = values.message.trim();

  if (trimmedName.length < 2) {
    errors.name = 'Please enter your full name (at least 2 characters).';
  }

  if (!/^[6-9]\d{9}$/.test(normalizedPhone)) {
    errors.phone = 'Please enter a valid 10-digit Indian mobile number.';
  }

  if (!values.service) {
    errors.service = 'Please select the service you need.';
  }

  if (trimmedMessage.length < 10) {
    errors.message =
      'Please share a brief note about your requirement (at least 10 characters).';
  }

  return errors;
}

export function ContactSection() {
  const {
    user,
    isPhoneOtpCustomer,
    isMobileCustomer,
    mobileCustomer,
    customerProfile,
  } = useShopAuth();
  const [values, setValues] = useState<FormValues>({
    name: '',
    phone: '',
    service: REVIEW_SERVICE_OPTIONS[0],
    message: '',
  });
  const [errors, setErrors] = useState<FormErrors>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submittedSummary, setSubmittedSummary] = useState<FormValues | null>(null);

  useEffect(() => {
    const activeName = customerProfile?.name || mobileCustomer?.name || '';
    const fallbackOtpPhone = user?.phoneNumber
      ? normalizeIndianPhone(user.phoneNumber)
      : '';
    const activePhone =
      customerProfile?.phone || mobileCustomer?.phone || fallbackOtpPhone;
    if (!activeName && !activePhone) return;
    setValues((prev) => ({
      ...prev,
      name: prev.name || activeName,
      phone: prev.phone || activePhone,
    }));
  }, [customerProfile, mobileCustomer, user?.phoneNumber]);

  const handleChange = (field: keyof FormValues, value: string) => {
    setValues((prev) => ({ ...prev, [field]: value }));
    if (errors[field]) {
      setErrors((prev) => ({ ...prev, [field]: undefined }));
    }
    if (submitError) {
      setSubmitError(null);
    }
  };

  const persistContactEnquiry = async (cleaned: FormValues) => {
    const createdAt = new Intl.DateTimeFormat('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date());

    const payload = {
      id: `enq-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      customerName: cleaned.name,
      customerPhone: cleaned.phone,
      village: customerProfile?.village || mobileCustomer?.village || '',
      serviceCategory: cleaned.service,
      serviceName: cleaned.service,
      notes: cleaned.message,
      source: 'Contact Form',
      loginType:
        isMobileCustomer || isPhoneOtpCustomer
          ? 'mobile'
          : user
            ? 'google'
            : 'guest',
      customerUid: user?.uid ?? '',
      createdAt,
    } as const;

    await createServiceEnquiryInFirestore(payload);
    if (isMobileCustomer && mobileCustomer) {
      saveLocalMobileEnquiry(mobileCustomer.phone, {
        ...payload,
        status: 'Pending',
        createdAtMillis: Date.now(),
      });
    }
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const validationErrors = validateForm(values);
    if (Object.keys(validationErrors).length > 0) {
      setErrors(validationErrors);
      setSubmittedSummary(null);
      return;
    }

    const cleanedPhone = normalizeIndianPhone(values.phone);
    const cleanedSubmission: FormValues = {
      name: values.name.trim(),
      phone: cleanedPhone,
      service: values.service,
      message: values.message.trim(),
    };

    setSubmitting(true);
    setSubmitError(null);
    try {
      await persistContactEnquiry(cleanedSubmission);
      setErrors({});
      setSubmittedSummary(cleanedSubmission);
      setValues({
        name: customerProfile?.name || mobileCustomer?.name || '',
        phone: customerProfile?.phone || mobileCustomer?.phone || '',
        service: REVIEW_SERVICE_OPTIONS[0],
        message: '',
      });
    } catch {
      setSubmitError(
        'Could not send enquiry to shop right now. Please try WhatsApp or call us directly.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const buildWhatsAppMessageFromForm = (data: FormValues) =>
    `Hello AM Designs & Online Service Centre,\nName: ${data.name}\nMobile: ${data.phone}\nService: ${data.service}\nDetails: ${data.message}`;

  const handleSendWhatsAppEnquiry = (e: MouseEvent<HTMLAnchorElement>) => {
    const validationErrors = validateForm(values);
    if (Object.keys(validationErrors).length > 0) {
      e.preventDefault();
      setErrors(validationErrors);
      setSubmittedSummary(null);
      return;
    }
    const cleanedSubmission: FormValues = {
      name: values.name.trim(),
      phone: normalizeIndianPhone(values.phone),
      service: values.service,
      message: values.message.trim(),
    };
    void persistContactEnquiry(cleanedSubmission).catch(() => {
      // Non-blocking fallback when launching WhatsApp directly
    });
  };

  const liveWhatsAppHref = getWhatsAppUrl(
    buildWhatsAppMessageFromForm({
      name: values.name.trim() || 'Customer',
      phone: normalizeIndianPhone(values.phone) || 'Not provided',
      service: values.service,
      message: values.message.trim() || 'Enquiry from website',
    })
  );

  return (
    <section
      id="contact"
      className="relative overflow-hidden bg-gradient-to-b from-[#F7F8FF] via-indigo-50/40 to-cyan-50/40 py-18 sm:py-24 print:hidden"
    >
      {/* Subtle glowing background gradients */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 -left-24 h-80 w-80 rounded-full bg-gradient-to-br from-violet-400/20 via-blue-400/15 to-cyan-300/15 blur-3xl animate-orb-slow"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-24 bottom-0 h-80 w-80 rounded-full bg-gradient-to-tr from-pink-400/20 via-orange-300/15 to-amber-300/15 blur-3xl animate-orb-reverse"
      />

      <div className="relative mx-auto w-full max-w-[1920px] px-4 sm:px-6 lg:px-10 xl:px-12 2xl:px-16">
        <motion.div
          initial={{ opacity: 0, y: 14 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.1 }}
          transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
          className="max-w-2xl"
        >
          <p className="text-xs font-bold tracking-wide uppercase">
            <span className="bg-gradient-to-r from-violet-700 via-blue-700 to-cyan-600 bg-clip-text text-transparent">
              Contact &amp; Location
            </span>
            <span aria-hidden="true" className="mx-2 text-slate-300">
              ·
            </span>
            <span className="text-pink-600">Punalvasal, Thanjavur</span>
          </p>
          <h2 className="font-display mt-2 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl [text-wrap:balance]">
            Visit Our Centre, Call Directly, or{' '}
            <span className="bg-gradient-to-r from-violet-700 via-blue-600 to-cyan-600 bg-clip-text text-transparent">
              Send an Enquiry
            </span>
          </h2>
          <p className="mt-3 text-base leading-relaxed text-slate-600">
            Call our service desk ({BUSINESS_INFO.phones[0].display}), message us on
            WhatsApp ({BUSINESS_INFO.phones[1].display}), join our community channel, or
            send your requirement directly below.
          </p>
        </motion.div>

        <div className="mt-12 grid grid-cols-1 gap-8 lg:grid-cols-12">
          {/* Left Column: Direct Contact + Official Channels + Map */}
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.08 }}
            transition={{ duration: 0.45, delay: 0.06, ease: [0.16, 1, 0.3, 1] }}
            className="flex flex-col gap-6 lg:col-span-6"
          >
            <div className="glass-apple overflow-hidden rounded-3xl border border-white/85 ring-1 ring-indigo-200/70">
              <div
                className="h-1.5 w-full bg-gradient-to-r from-violet-600 via-blue-500 via-cyan-500 via-pink-500 to-orange-500 animate-gradient-flow"
                aria-hidden="true"
              />
              <div className="p-6 sm:p-7">
                <h3 className="font-display text-lg font-bold text-slate-900">
                  Direct Contact &amp; Official Channels
                </h3>

                <div className="mt-5 space-y-5">
                  <div className="flex items-start gap-3.5">
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-violet-600 via-blue-600 to-cyan-500 text-white shadow-md shadow-blue-600/25">
                      <MapPin className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                        Centre Address
                      </p>
                      <p className="mt-0.5 text-sm font-bold text-slate-900">
                        {BUSINESS_INFO.name}
                      </p>
                      <p className="text-sm text-slate-600">{BUSINESS_INFO.location}</p>
                      <a
                        href={BUSINESS_INFO.mapsDirectionsUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-2 inline-flex items-center gap-1.5 text-xs font-bold text-blue-700 transition-colors hover:text-violet-700 hover:underline"
                      >
                        <Navigation className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Open Directions in Google Maps</span>
                      </a>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-4 border-t border-slate-200/80 pt-5 sm:grid-cols-2">
                    {BUSINESS_INFO.phones.map((phone, index) => (
                      <div
                        key={phone.raw}
                        className={`flex flex-col justify-between rounded-2xl border p-4 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md ${
                          index === 0
                            ? 'border-blue-200/90 bg-gradient-to-br from-blue-50/90 via-indigo-50/60 to-white'
                            : 'border-emerald-200/90 bg-gradient-to-br from-emerald-50/90 via-cyan-50/60 to-white'
                        }`}
                      >
                        <div>
                          <p className="text-xs font-semibold text-slate-500">
                            {phone.label}
                          </p>
                          <a
                            href={phone.telHref}
                            className="mt-1 block font-display text-lg font-extrabold tabular-nums text-slate-900 transition-colors hover:text-violet-700"
                          >
                            {phone.display}
                          </a>
                        </div>
                        <div className="mt-3 flex items-center gap-2">
                          <a
                            href={phone.telHref}
                            className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-violet-700 via-blue-600 to-cyan-600 px-3 py-1.5 text-xs font-bold text-white shadow-sm shadow-blue-600/20 transition-all duration-200 hover:brightness-110 whitespace-nowrap"
                          >
                            <Phone className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Call</span>
                          </a>
                          <a
                            href={getWhatsAppUrl(undefined, index as 0 | 1)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-emerald-600/70 bg-white/90 px-3 py-1.5 text-xs font-bold text-emerald-800 transition-all duration-200 hover:bg-emerald-600 hover:text-white whitespace-nowrap"
                          >
                            <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>WhatsApp</span>
                          </a>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Official WhatsApp Community Channel & Instagram ID */}
                  <div className="grid grid-cols-1 gap-4 border-t border-slate-200/80 pt-5 sm:grid-cols-2">
                    <a
                      href={BUSINESS_INFO.whatsappChannelUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="group flex items-start gap-3 rounded-2xl border border-emerald-200/90 bg-gradient-to-br from-emerald-50/90 via-teal-50/70 to-cyan-50/60 p-4 transition-all duration-200 hover:-translate-y-0.5 hover:border-emerald-400 hover:shadow-md"
                    >
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-600 to-teal-500 text-white shadow-sm">
                        <Megaphone className="h-4 w-4" aria-hidden="true" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-bold text-emerald-800">
                          WhatsApp Channel
                        </p>
                        <p className="mt-0.5 text-xs text-slate-600">
                          Exam, scheme &amp; studio alerts
                        </p>
                        <span className="mt-1.5 inline-flex items-center gap-1 text-xs font-bold text-emerald-700 group-hover:underline">
                          <span>Join Channel</span>
                          <ArrowUpRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" aria-hidden="true" />
                        </span>
                      </div>
                    </a>

                    <a
                      href={BUSINESS_INFO.instagramUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="group flex items-start gap-3 rounded-2xl border border-pink-200/90 bg-gradient-to-br from-pink-50/90 via-rose-50/70 to-orange-50/70 p-4 transition-all duration-200 hover:-translate-y-0.5 hover:border-pink-400 hover:shadow-md"
                    >
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-tr from-orange-500 via-pink-600 to-violet-600 text-white shadow-sm">
                        <Instagram className="h-4 w-4" aria-hidden="true" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-bold text-pink-800">Instagram</p>
                        <p className="mt-0.5 truncate text-xs font-semibold text-slate-700">
                          {BUSINESS_INFO.instagramHandle}
                        </p>
                        <span className="mt-1.5 inline-flex items-center gap-1 text-xs font-bold text-pink-700 group-hover:underline">
                          <span>Follow Profile</span>
                          <ArrowUpRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" aria-hidden="true" />
                        </span>
                      </div>
                    </a>
                  </div>
                </div>
              </div>
            </div>

            <div className="flex-1">
              <LocationMap />
            </div>
          </motion.div>

          {/* Right Column: Validated Enquiry Form */}
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.08 }}
            transition={{ duration: 0.45, delay: 0.12, ease: [0.16, 1, 0.3, 1] }}
            className="lg:col-span-6"
          >
            <div className="glass-apple h-full overflow-hidden rounded-3xl border border-white/85 ring-1 ring-indigo-200/70">
              <div
                className="h-1.5 w-full bg-gradient-to-r from-orange-500 via-pink-500 via-violet-600 to-blue-600 animate-gradient-flow"
                aria-hidden="true"
              />
              <div className="p-6 sm:p-8">
                <h3 className="font-display text-xl font-bold text-slate-900">
                  Request a Service or Quote
                </h3>
                <p className="mt-1.5 text-sm text-slate-600">
                  Share your requirement below or launch directly to our WhatsApp desk (
                  <span className="font-semibold tabular-nums text-emerald-700">
                    {BUSINESS_INFO.phones[1].display}
                  </span>
                  ).
                </p>

                {submitError && (
                  <div
                    role="alert"
                    className="mt-5 flex items-center gap-2 rounded-2xl border border-red-200 bg-red-50/90 px-4 py-3 text-xs font-medium text-red-800"
                  >
                    <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{submitError}</span>
                  </div>
                )}

                {submittedSummary && (
                  <div
                    role="status"
                    className="mt-5 rounded-2xl border border-emerald-200 bg-gradient-to-br from-emerald-50 to-teal-50/80 p-4 text-emerald-950 shadow-xs"
                  >
                    <div className="flex items-start gap-3">
                      <CheckCircle2
                        className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700"
                        aria-hidden="true"
                      />
                      <div className="flex-1 text-sm">
                        <p className="font-bold">
                          Enquiry sent straight to AM Designs Shop Counter!
                        </p>
                        <p className="mt-1 text-emerald-900">
                          Thank you, <strong>{submittedSummary.name}</strong>. Our shop
                          owner has received your enquiry. You can also message on
                          WhatsApp or call{' '}
                          <a
                            href={BUSINESS_INFO.phones[0].telHref}
                            className="font-bold underline tabular-nums"
                          >
                            {BUSINESS_INFO.phones[0].display}
                          </a>
                          .
                        </p>
                        <div className="mt-3">
                          <a
                            href={getWhatsAppUrl(
                              buildWhatsAppMessageFromForm(submittedSummary)
                            )}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 px-4 py-2 text-xs font-bold text-white shadow-sm transition-all hover:brightness-110 whitespace-nowrap"
                          >
                            <MessageCircle className="h-4 w-4" aria-hidden="true" />
                            <span>Send on WhatsApp</span>
                          </a>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                <form onSubmit={handleSubmit} noValidate className="mt-6 space-y-5">
                  <div>
                    <label
                      htmlFor="enquiry-name"
                      className="block text-xs font-bold text-slate-700"
                    >
                      Full Name <span className="text-rose-600">*</span>
                    </label>
                    <input
                      id="enquiry-name"
                      name="name"
                      type="text"
                      autoComplete="name"
                      value={values.name}
                      onChange={(e) => handleChange('name', e.target.value)}
                      aria-invalid={Boolean(errors.name)}
                      aria-describedby={errors.name ? 'enquiry-name-error' : undefined}
                      placeholder="Enter your full name"
                      className={`mt-1.5 block w-full rounded-xl border bg-white/90 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 transition-all focus:outline-none focus:ring-2 ${
                        errors.name
                          ? 'border-red-500 focus:ring-red-200'
                          : 'border-slate-200 focus:border-violet-600 focus:ring-violet-100'
                      }`}
                    />
                    {errors.name && (
                      <p
                        id="enquiry-name-error"
                        role="alert"
                        className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-red-700"
                      >
                        <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>{errors.name}</span>
                      </p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="enquiry-phone"
                      className="block text-xs font-bold text-slate-700"
                    >
                      Mobile Number (10 digits) <span className="text-rose-600">*</span>
                    </label>
                    <input
                      id="enquiry-phone"
                      name="phone"
                      type="tel"
                      inputMode="tel"
                      autoComplete="tel"
                      value={values.phone}
                      onChange={(e) => handleChange('phone', e.target.value)}
                      aria-invalid={Boolean(errors.phone)}
                      aria-describedby={errors.phone ? 'enquiry-phone-error' : undefined}
                      placeholder="e.g., 9876543210"
                      className={`mt-1.5 block w-full rounded-xl border bg-white/90 px-3.5 py-2.5 text-sm tabular-nums text-slate-900 placeholder:text-slate-400 transition-all focus:outline-none focus:ring-2 ${
                        errors.phone
                          ? 'border-red-500 focus:ring-red-200'
                          : 'border-slate-200 focus:border-violet-600 focus:ring-violet-100'
                      }`}
                    />
                    {errors.phone && (
                      <p
                        id="enquiry-phone-error"
                        role="alert"
                        className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-red-700"
                      >
                        <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>{errors.phone}</span>
                      </p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="enquiry-service"
                      className="block text-xs font-bold text-slate-700"
                    >
                      Service Needed <span className="text-rose-600">*</span>
                    </label>
                    <select
                      id="enquiry-service"
                      name="service"
                      value={values.service}
                      onChange={(e) => handleChange('service', e.target.value)}
                      aria-invalid={Boolean(errors.service)}
                      aria-describedby={errors.service ? 'enquiry-service-error' : undefined}
                      className={`mt-1.5 block w-full rounded-xl border bg-white/90 px-3.5 py-2.5 text-sm text-slate-900 transition-all focus:outline-none focus:ring-2 ${
                        errors.service
                          ? 'border-red-500 focus:ring-red-200'
                          : 'border-slate-200 focus:border-violet-600 focus:ring-violet-100'
                      }`}
                    >
                      {REVIEW_SERVICE_OPTIONS.map((serviceOption) => (
                        <option key={serviceOption} value={serviceOption}>
                          {serviceOption}
                        </option>
                      ))}
                      <option value="General Enquiry">General Enquiry</option>
                    </select>
                    {errors.service && (
                      <p
                        id="enquiry-service-error"
                        role="alert"
                        className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-red-700"
                      >
                        <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>{errors.service}</span>
                      </p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="enquiry-message"
                      className="block text-xs font-bold text-slate-700"
                    >
                      Requirement Details <span className="text-rose-600">*</span>
                    </label>
                    <textarea
                      id="enquiry-message"
                      name="message"
                      rows={4}
                      value={values.message}
                      onChange={(e) => handleChange('message', e.target.value)}
                      aria-invalid={Boolean(errors.message)}
                      aria-describedby={errors.message ? 'enquiry-message-error' : undefined}
                      placeholder="Briefly describe your online application, print quantity, or design need..."
                      className={`mt-1.5 block w-full rounded-xl border bg-white/90 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 transition-all focus:outline-none focus:ring-2 ${
                        errors.message
                          ? 'border-red-500 focus:ring-red-200'
                          : 'border-slate-200 focus:border-violet-600 focus:ring-violet-100'
                      }`}
                    />
                    {errors.message && (
                      <p
                        id="enquiry-message-error"
                        role="alert"
                        className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-red-700"
                      >
                        <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>{errors.message}</span>
                      </p>
                    )}
                  </div>

                  <div className="flex flex-col gap-3 pt-2 sm:flex-row">
                    <button
                      type="submit"
                      disabled={submitting}
                      className="inline-flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-violet-700 via-blue-600 to-cyan-600 px-5 py-2.5 text-sm font-bold text-white shadow-md shadow-blue-600/25 transition-all duration-200 hover:-translate-y-0.5 hover:brightness-110 disabled:opacity-60 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-700"
                    >
                      <Send
                        className={`h-4 w-4 shrink-0 ${submitting ? 'animate-pulse' : ''}`}
                        aria-hidden="true"
                      />
                      <span>{submitting ? 'Sending...' : 'Submit Enquiry'}</span>
                    </button>

                    <a
                      href={liveWhatsAppHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={handleSendWhatsAppEnquiry}
                      className="inline-flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-600 via-teal-600 to-cyan-600 px-5 py-2.5 text-sm font-bold text-white shadow-md shadow-emerald-600/20 transition-all duration-200 hover:-translate-y-0.5 hover:brightness-110 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
                    >
                      <MessageCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>Send via WhatsApp</span>
                    </a>
                  </div>
                </form>
              </div>
            </div>
          </motion.div>
        </div>
      </div>
    </section>
  );
}
