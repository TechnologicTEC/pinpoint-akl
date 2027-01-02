import { RequireOnline } from '../../online/RequireOnline';

export function ExplorePage() {
  return (
    <div className="shell pt-8 pb-16 sm:pt-12">
      <h1>Explore</h1>
      <div className="mt-8">
        <RequireOnline>{() => <p>Coming soon.</p>}</RequireOnline>
      </div>
    </div>
  );
}
