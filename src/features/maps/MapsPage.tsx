import { RequireOnline } from '../../online/RequireOnline';

export function MapsPage() {
  return (
    <div className="shell pt-8 pb-16 sm:pt-12">
      <h1>Maps</h1>
      <div className="mt-8">
        <RequireOnline>{() => <p>Coming soon.</p>}</RequireOnline>
      </div>
    </div>
  );
}
