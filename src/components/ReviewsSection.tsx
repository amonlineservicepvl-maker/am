import {
  AlertCircle,
  CheckCircle2,
  MessageCircle,
  Send,
  Star,
  Trash2,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useShopAuth } from '../context/ShopAuthContext';
import {
  getWhatsAppUrl,
  REVIEW_SERVICE_OPTIONS,
} from '../data/businessData';
import {
  createReviewInFirestore,
  deleteReviewInFirestore,
  subscribeToReviews,
  type CustomerReview,
} from '../utils/customerReviews';
import { AnimatedCounter } from './MotionPrimitives';

const RATING_LABELS: Record<number, string> = {
  1: 'Needs Improvement',
  2: 'Fair Experience',
  3: 'Good Service',
  4: 'Very Good Service',
  5: 'Excellent Service',
};

function StarRow({
  rating,
  size = 'sm',
}: {
  rating: number;
  size?: 'sm' | 'md';
}) {
  const dim = size === 'md' ? 'h-5 w-5' : 'h-4 w-4';
  return (
    <div className="inline-flex items-center gap-0.5" aria-label={`${rating} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((star) => (
        <Star
          key={star}
          className={`${dim} ${
            star <= rating
              ? 'fill-amber-400 text-amber-500'
              : 'fill-slate-100 text-slate-300'
          }`}
          aria-hidden="true"
        />
      ))}
    </div>
  );
}

export function ReviewsSection() {
  const { isFirebaseShopOwner } = useShopAuth();
  const [reviews, setReviews] = useState<CustomerReview[]>([]);
  const [starFilter, setStarFilter] = useState<'all' | number>('all');

  const [name, setName] = useState('');
  const [service, setService] = useState(REVIEW_SERVICE_OPTIONS[0]);
  const [rating, setRating] = useState<number>(5);
  const [hoverRating, setHoverRating] = useState<number | null>(null);
  const [comment, setComment] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submittedReview, setSubmittedReview] = useState<CustomerReview | null>(null);

  useEffect(() => {
    const unsubscribe = subscribeToReviews((next) => {
      setReviews(next);
    });
    return () => unsubscribe();
  }, []);

  const stats = useMemo(() => {
    const count = reviews.length;
    if (count === 0) {
      return {
        count: 0,
        average: 0,
        distribution: [5, 4, 3, 2, 1].map((stars) => ({ stars, count: 0, pct: 0 })),
      };
    }
    const sum = reviews.reduce((acc, r) => acc + r.rating, 0);
    const distribution = [5, 4, 3, 2, 1].map((stars) => {
      const c = reviews.filter((r) => r.rating === stars).length;
      return { stars, count: c, pct: Math.round((c / count) * 100) };
    });
    return {
      count,
      average: Number((sum / count).toFixed(1)),
      distribution,
    };
  }, [reviews]);

  const filteredReviews = useMemo(() => {
    if (starFilter === 'all') return reviews;
    return reviews.filter((r) => r.rating === starFilter);
  }, [reviews, starFilter]);

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const cleanName = name.trim();
    const cleanComment = comment.trim();

    if (cleanName.length < 2) {
      setFormError('Please enter your name (at least 2 characters).');
      return;
    }
    if (rating < 1 || rating > 5) {
      setFormError('Please choose a star rating from 1 to 5.');
      return;
    }
    if (cleanComment.length < 8) {
      setFormError('Please share a brief review about your experience (at least 8 characters).');
      return;
    }

    const newReview: CustomerReview = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: cleanName,
      service,
      rating,
      comment: cleanComment,
      createdAt: new Intl.DateTimeFormat('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      }).format(new Date()),
    };

    setSubmitting(true);
    try {
      await createReviewInFirestore(newReview);
      setSubmittedReview(newReview);
      setFormError(null);
      setName('');
      setComment('');
      setRating(5);
    } catch {
      setFormError('Could not post review right now. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const activeStarValue = hoverRating ?? rating;

  return (
    <section
      id="reviews"
      className="relative overflow-hidden border-b border-indigo-200/70 bg-gradient-to-b from-blue-50/30 via-[#F8F7FF] to-pink-50/30 py-16 sm:py-22 print:hidden"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-20 right-10 h-72 w-72 rounded-full bg-gradient-to-br from-orange-400/15 via-pink-400/15 to-violet-400/15 blur-3xl"
      />
      <div className="relative mx-auto w-full max-w-[1920px] px-4 sm:px-6 lg:px-10 xl:px-12 2xl:px-16">
        <motion.div
          initial={{ opacity: 0, y: 14 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.1 }}
          transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
          className="max-w-2xl"
        >
          <p className="text-xs font-bold tracking-wide text-orange-700">
            <span>Customer Testimonials &amp; Ratings</span>
            <span aria-hidden="true" className="mx-2 text-indigo-300">
              ·
            </span>
            <span className="text-violet-700">Verified Counter Feedback</span>
          </p>
          <h2 className="font-display mt-2 text-3xl font-bold tracking-tight text-slate-950 sm:text-4xl [text-wrap:balance]">
            Customer Stories &amp;{' '}
            <span className="bg-gradient-to-r from-orange-500 via-pink-600 to-violet-700 bg-clip-text text-transparent">
              Live Experience Ratings
            </span>
          </h2>
          <p className="mt-2.5 text-base text-slate-600">
            Visited our centre in Punalvasal or used our online and design services? Rate
            your experience with stars and share an honest testimonial below.
          </p>
        </motion.div>

        <div className="mt-10 grid grid-cols-1 gap-8 lg:grid-cols-12">
          {/* Left Column: Live Rating Summary + Interactive Review Submission Form */}
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.08 }}
            transition={{ duration: 0.45, delay: 0.06, ease: [0.16, 1, 0.3, 1] }}
            className="space-y-6 lg:col-span-5"
          >
            {/* Rating Overview Card */}
            <div className="glass-apple overflow-hidden rounded-3xl border border-white/85 ring-1 ring-orange-200/70">
              <div
                className="animate-gradient-flow h-1.5 w-full bg-gradient-to-r from-orange-500 via-pink-500 to-violet-600"
                aria-hidden="true"
              />
              <div className="p-6">
              {stats.count > 0 ? (
                <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
                  <div className="shrink-0 sm:pr-4 sm:border-r sm:border-indigo-100">
                    <p className="font-display text-4xl font-bold tabular-nums text-slate-950">
                      <AnimatedCounter value={stats.average} decimals={1} formatIndian={false} />
                      <span className="text-lg font-medium text-slate-400"> / 5</span>
                    </p>
                    <div className="mt-1.5">
                      <StarRow rating={Math.round(stats.average)} size="md" />
                    </div>
                    <p className="mt-1.5 text-xs font-medium tabular-nums text-slate-500">
                      Based on <AnimatedCounter value={stats.count} /> customer{' '}
                      {stats.count === 1 ? 'review' : 'reviews'}
                    </p>
                  </div>

                  <div className="flex-1 space-y-1.5">
                    {stats.distribution.map((row) => (
                      <div key={row.stars} className="flex items-center gap-2 text-xs">
                        <span className="w-8 font-semibold tabular-nums text-slate-700">
                          {row.stars} ★
                        </span>
                        <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-slate-100">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-amber-400 via-orange-500 to-pink-500 transition-all duration-300"
                            style={{ width: `${row.pct}%` }}
                          />
                        </div>
                        <span className="w-6 text-right tabular-nums text-slate-500">
                          {row.count}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <p className="font-display text-lg font-bold text-slate-950">
                      Customer Rating Desk
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-slate-600">
                      No reviews submitted yet. Submit your star rating to be the first
                      verified customer testimonial shown here.
                    </p>
                  </div>
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-400 to-orange-500 text-white shadow-sm">
                    <Star className="h-5 w-5 fill-white" aria-hidden="true" />
                  </div>
                </div>
              )}
              </div>
            </div>

            {/* Interactive Review Form */}
            <form
              onSubmit={handleSubmit}
              noValidate
              className="glass-apple overflow-hidden rounded-3xl border border-white/85 ring-1 ring-indigo-200/70"
            >
              <div
                className="h-1.5 w-full bg-gradient-to-r from-violet-600 via-blue-600 to-cyan-500"
                aria-hidden="true"
              />
              <div className="p-6">
              <h3 className="font-display text-lg font-bold text-slate-950">
                Write a Customer Review
              </h3>

              {formError && (
                <div
                  role="alert"
                  className="mt-4 flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-800"
                >
                  <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{formError}</span>
                </div>
              )}

              {submittedReview && (
                <div
                  role="status"
                  className="mt-4 rounded-2xl border border-emerald-200 bg-gradient-to-br from-emerald-50 to-cyan-50/70 p-4 text-xs text-emerald-950 shadow-2xs"
                >
                  <div className="flex items-start gap-2.5">
                    <CheckCircle2
                      className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700"
                      aria-hidden="true"
                    />
                    <div className="flex-1">
                      <p className="font-semibold">
                        Thank you, {submittedReview.name}. Your {submittedReview.rating}-star
                        review has been posted.
                      </p>
                      <a
                        href={getWhatsAppUrl(
                          `Customer Feedback for AM Designs & Online Service Centre:\nName: ${submittedReview.name}\nService: ${submittedReview.service}\nRating: ${submittedReview.rating}/5 Stars\nReview: ${submittedReview.comment}`,
                          1
                        )}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-2 inline-flex items-center gap-1.5 font-semibold text-emerald-800 underline hover:text-emerald-900"
                      >
                        <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Also share this review with us on WhatsApp</span>
                      </a>
                    </div>
                  </div>
                </div>
              )}

              {/* Interactive Star Rating Selector */}
              <div className="mt-5">
                <span className="block text-xs font-semibold text-slate-700">
                  Your Rating
                </span>
                <div className="mt-2 flex flex-wrap items-center gap-3">
                  <div
                    role="radiogroup"
                    aria-label="Choose star rating"
                    className="inline-flex items-center gap-1"
                  >
                    {[1, 2, 3, 4, 5].map((starValue) => {
                      const active = starValue <= activeStarValue;
                      return (
                        <button
                          key={starValue}
                          type="button"
                          role="radio"
                          aria-checked={rating === starValue}
                          aria-label={`${starValue} ${starValue === 1 ? 'star' : 'stars'}`}
                          onMouseEnter={() => setHoverRating(starValue)}
                          onMouseLeave={() => setHoverRating(null)}
                          onClick={() => setRating(starValue)}
                          className="rounded-lg p-1 transition-transform duration-150 hover:scale-115 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-700"
                        >
                          <Star
                            className={`h-7 w-7 transition-colors ${
                              active
                                ? 'fill-amber-400 text-amber-500 drop-shadow-xs'
                                : 'fill-slate-100 text-slate-300'
                            }`}
                            aria-hidden="true"
                          />
                        </button>
                      );
                    })}
                  </div>
                  <span className="text-xs font-bold text-slate-700">
                    {activeStarValue}/5 · {RATING_LABELS[activeStarValue]}
                  </span>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="review-customer-name"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Your Name <span className="text-red-600">*</span>
                  </label>
                  <input
                    id="review-customer-name"
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g., Aravind K"
                    className="mt-1.5 block w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-violet-600 focus:outline-none focus:ring-2 focus:ring-violet-100"
                  />
                </div>

                <div>
                  <label
                    htmlFor="review-service-used"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Service Used
                  </label>
                  <select
                    id="review-service-used"
                    value={service}
                    onChange={(e) => setService(e.target.value)}
                    className="mt-1.5 block w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-violet-600 focus:outline-none focus:ring-2 focus:ring-violet-100"
                  >
                    {REVIEW_SERVICE_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="mt-4">
                <label
                  htmlFor="review-comment"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Your Feedback <span className="text-red-600">*</span>
                </label>
                <textarea
                  id="review-comment"
                  rows={3}
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  placeholder="How was our service quality, speed, and guidance?"
                  className="mt-1.5 block w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-violet-600 focus:outline-none focus:ring-2 focus:ring-violet-100"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="mt-5 inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 via-blue-600 to-cyan-600 px-5 py-2.5 text-sm font-semibold text-white shadow-md shadow-indigo-500/20 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-lg disabled:opacity-60 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-700"
              >
                <Send className={`h-4 w-4 shrink-0 ${submitting ? 'animate-pulse' : ''}`} aria-hidden="true" />
                <span>{submitting ? 'Posting Review...' : 'Submit Rating & Review'}</span>
              </button>
              </div>
            </form>
          </motion.div>

          {/* Right Column: Customer Reviews List + Filter */}
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.08 }}
            transition={{ duration: 0.45, delay: 0.12, ease: [0.16, 1, 0.3, 1] }}
            className="flex flex-col lg:col-span-7"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="font-display text-lg font-bold text-slate-950">
                Verified Customer Testimonials
              </h3>

              {reviews.length > 0 && (
                <div
                  role="group"
                  aria-label="Filter reviews by star rating"
                  className="glass-surface flex items-center gap-1 rounded-xl border border-indigo-200/70 p-1 shadow-2xs"
                >
                  {(['all', 5, 4, 3] as const).map((val) => (
                    <button
                      key={String(val)}
                      type="button"
                      onClick={() => setStarFilter(val)}
                      className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition-all whitespace-nowrap ${
                        starFilter === val
                          ? 'bg-gradient-to-r from-violet-600 to-blue-600 text-white shadow-2xs'
                          : 'text-slate-600 hover:bg-white hover:text-slate-900'
                      }`}
                    >
                      {val === 'all' ? 'All' : `${val} ★`}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {filteredReviews.length === 0 ? (
              <div className="glass-apple mt-4 flex flex-1 flex-col items-center justify-center rounded-3xl border border-dashed border-indigo-300/80 p-10 text-center">
                <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-400 to-orange-500 text-white shadow-sm">
                  <Star className="h-7 w-7 fill-white" aria-hidden="true" />
                </div>
                <h4 className="font-display mt-4 text-base font-bold text-slate-950">
                  {reviews.length === 0
                    ? 'Be the First Customer to Leave a Review'
                    : `No ${starFilter}-star reviews yet`}
                </h4>
                <p className="mt-1.5 max-w-sm text-sm text-slate-600">
                  {reviews.length === 0
                    ? 'All customer testimonials shown here come from real visitors. Use the rating form alongside to share your experience.'
                    : 'Try selecting All reviews to see all submitted customer feedback.'}
                </p>
              </div>
            ) : (
              <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
                {filteredReviews.map((review) => (
                  <motion.article
                    key={review.id}
                    whileHover={{ y: -5, scale: 1.01 }}
                    transition={{ duration: 0.2 }}
                    className="glass-apple flex flex-col justify-between overflow-hidden rounded-2xl border border-white/85 ring-1 ring-indigo-200/60 transition-shadow hover:shadow-lg"
                  >
                    <div
                      aria-hidden="true"
                      className="h-1 w-full bg-gradient-to-r from-violet-500 via-pink-500 to-orange-400"
                    />
                    <div className="flex flex-1 flex-col justify-between p-5">
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <StarRow rating={review.rating} />
                          <span className="text-[11px] tabular-nums text-slate-500">
                            {review.createdAt}
                          </span>
                        </div>
                        <p className="mt-3 text-sm leading-relaxed text-slate-700">
                          &ldquo;{review.comment}&rdquo;
                        </p>
                      </div>

                      <div className="mt-4 flex items-center justify-between gap-2 border-t border-indigo-100/80 pt-3">
                        <div className="min-w-0">
                          <p className="font-display text-sm font-bold text-slate-950">
                            {review.name}
                          </p>
                          <p className="truncate text-xs font-medium text-violet-700">
                            {review.service}
                          </p>
                        </div>
                        {isFirebaseShopOwner && (
                          <button
                            type="button"
                            onClick={() => void deleteReviewInFirestore(review.id)}
                            aria-label={`Delete review by ${review.name}`}
                            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-red-50 hover:text-red-700"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </div>
                  </motion.article>
                ))}
              </div>
            )}
          </motion.div>
        </div>
      </div>
    </section>
  );
}
