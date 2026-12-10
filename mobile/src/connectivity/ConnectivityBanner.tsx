import { useSingleFlight } from '../hooks/useSingleFlight';
import { OfflineBanner } from '../ui/components';
import { useConnectivity } from './ConnectivityContext';

/** Shown while the last attempt to reach the API failed; gone as soon as one succeeds. */
export function ConnectivityBanner() {
  const { status, recover } = useConnectivity();
  const { pending, run } = useSingleFlight();
  if (status !== 'offline') {
    return null;
  }
  return <OfflineBanner onRetry={() => void run(recover)} retrying={pending} />;
}
