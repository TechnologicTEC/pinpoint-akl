import { RequireOnline } from '../../online/RequireOnline';

export function NewMapPage() {
  return (
    <div className="shell pt-8 pb-16 sm:pt-12">
      <h1>New map</h1>
      <div className="mt-8">
        <RequireOnline>{() => <p>Coming soon.</p>}</RequireOnline>
      </div>
    </div>
  );
}
