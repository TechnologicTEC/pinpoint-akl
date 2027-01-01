import { Link } from 'react-router';

export function NotFoundPage() {
  return (
    <div className="shell py-16">
      <h1>Page not found</h1>
      <p className="mt-6">
        <Link to="/">Back to home</Link>
      </p>
    </div>
  );
}
