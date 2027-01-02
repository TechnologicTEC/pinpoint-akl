import { RequireOnline } from '../../online/RequireOnline';

export function FriendsPage() {
  return (
    <div className="shell pt-8 pb-16 sm:pt-12">
      <h1>Friends</h1>
      <div className="mt-8">
        <RequireOnline>{() => <p>Coming soon.</p>}</RequireOnline>
      </div>
    </div>
  );
}
