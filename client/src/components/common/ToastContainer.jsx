import { AnimatePresence, motion } from 'framer-motion';
import { Check, AlertCircle, Info, X } from 'lucide-react';
import { useToast } from '../../context/ToastContext';

export default function ToastContainer() {
  const { toasts, dismissToast } = useToast();

  return (
    <div className="fixed bottom-5 right-5 z-[100] flex flex-col gap-2.5 max-w-sm w-[calc(100vw-2.5rem)] pointer-events-none">
      <AnimatePresence>
        {toasts.map((t) => (
          <motion.div
            key={t.id}
            initial={{ opacity: 0, y: 18, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.98 }}
            transition={{ duration: 0.22 }}
            className={`pointer-events-auto flex items-start gap-3 px-4 py-3.5 border shadow-elevated text-sm ${
              t.type === 'error'
                ? 'bg-warmwhite border-terracotta/40 text-ink'
                : t.type === 'success'
                ? 'bg-ink border-ink text-warmwhite'
                : 'bg-cream border-sand text-ink'
            }`}
          >
            <span className="mt-0.5 shrink-0">
              {t.type === 'success' && <Check className="w-4 h-4 text-gold" />}
              {t.type === 'error' && <AlertCircle className="w-4 h-4 text-terracotta" />}
              {t.type === 'info' && <Info className="w-4 h-4 text-gold" />}
            </span>
            <p className="flex-1 leading-snug text-[13px]">{t.message}</p>
            <button
              type="button"
              onClick={() => dismissToast(t.id)}
              className="opacity-60 hover:opacity-100 transition-opacity"
              aria-label="Dismiss notification"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
