export function ProductCardSkeleton() {
  return (
    <div className="animate-pulse">
      <div className="aspect-[4/5] bg-cream border border-beige/60 mb-4" />
      <div className="h-3 bg-beige/70 w-1/3 mb-2" />
      <div className="h-4 bg-beige/80 w-4/5 mb-2" />
      <div className="h-3.5 bg-beige/60 w-1/4" />
    </div>
  );
}

export function PageLoader({ label = 'Curating DIORA Atelier...' }) {
  return (
    <div className="min-h-[55vh] flex flex-col items-center justify-center py-20">
      <div className="w-8 h-8 border border-gold border-t-transparent rounded-full animate-spin mb-4" />
      <p className="text-[11px] uppercase tracking-editorial text-muted">{label}</p>
    </div>
  );
}
