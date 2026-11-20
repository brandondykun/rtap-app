import { DeleteAccountScreen } from '@/features/account/DeleteAccountScreen';

/** `/account/delete`: opened from Account, which stays under it; deleting closes both. */
export default function DeleteAccountRoute() {
  return <DeleteAccountScreen />;
}
