import { Link } from 'react-router-dom';

export default function BrandLogo({ to = '/', size = 'md', subtitle = false, light = false }) {
  const sizes = {
    sm: 'text-xl tracking-[0.28em]',
    md: 'text-2xl sm:text-[28px] tracking-[0.32em]',
    lg: 'text-3xl sm:text-4xl tracking-[0.35em]',
  };

  return (
    <Link to={to} className="inline-flex flex-col items-start group select-none">
      <span
        className={`font-serif font-medium uppercase leading-none transition-colors ${sizes[size]} ${
          light ? 'text-warmwhite group-hover:text-sand' : 'text-ink group-hover:text-gold'
        }`}
      >
        DIORA
      </span>
      {subtitle && (
        <span
          className={`text-[9px] uppercase tracking-[0.32em] mt-1 font-sans ${
            light ? 'text-sand/80' : 'text-muted'
          }`}
        >
          Handcrafted Atelier
        </span>
      )}
    </Link>
  );
}
