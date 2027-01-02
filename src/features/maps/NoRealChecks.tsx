import { Link } from 'react-router';
import { Alert } from '../../ui';

/** With sample views the checks are made up, and would fill a real map with streets that are not there. */
export function NoRealChecks() {
  return (
    <Alert className="max-w-xl">
      <p>
        Maps can’t be edited on sample views. This copy of the site has no Google key, so it can’t
        check real places.
      </p>
      <Link to="/maps" className="inline-flex min-h-11 items-center font-bold">
        See the maps
      </Link>
    </Alert>
  );
}
