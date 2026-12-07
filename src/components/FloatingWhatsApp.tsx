import { MessageCircle } from 'lucide-react';
import { motion } from 'motion/react';
import { getWhatsAppUrl } from '../data/businessData';

export function FloatingWhatsApp() {
  return (
    <motion.a
      initial={{ opacity: 0, scale: 0.9, y: 12 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      transition={{ duration: 0.35, delay: 0.4, ease: [0.16, 1, 0.3, 1] }}
      whileHover={{ y: -3, scale: 1.04 }}
      whileTap={{ scale: 0.96 }}
      href={getWhatsAppUrl(
        'Hello AM Designs & Online Service Centre, I would like to enquire about your services.',
        1
      )}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Chat with AM Designs & Online Service Centre on WhatsApp"
      className="fixed right-4 bottom-4 z-40 inline-flex h-12 items-center gap-2 rounded-full bg-gradient-to-r from-emerald-500 via-teal-500 to-cyan-600 px-4.5 text-sm font-bold text-white shadow-[0_14px_34px_-6px_rgba(16,185,129,0.58)] ring-2 ring-white/60 backdrop-blur-md transition-shadow duration-200 hover:shadow-[0_18px_40px_-6px_rgba(6,182,212,0.65)] sm:right-6 sm:bottom-6 print:hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
    >
      <MessageCircle className="h-5 w-5 shrink-0" aria-hidden="true" />
      <span className="hidden sm:inline whitespace-nowrap">WhatsApp</span>
    </motion.a>
  );
}
