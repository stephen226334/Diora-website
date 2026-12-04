import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import useDocumentTitle from '../../hooks/useDocumentTitle';

export default function NotFoundPage() {
  useDocumentTitle('Page Not Found');
  return (
    <div className="diora-container py-24 text-center max-w-lg">
      <p className="section-eyebrow mb-3">404</p>
      <h1 className="font-serif text-5xl text-ink mb-4">This Page Could Not Be Found</h1>
      <p className="text-sm text-muted mb-8">
        The piece or atelier page you requested may have moved or sold out.
      </p>
      <Link to="/" className="btn-primary">
        Return to DIORA <ArrowRight className="w-4 h-4" />
      </Link>
    </div>
  );
}
