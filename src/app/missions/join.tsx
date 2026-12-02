import { JoinSignInSheet } from '@/features/onboarding/JoinSignInSheet';
import { JoinChoiceSheet } from '@/features/sharing/JoinChoiceSheet';
import { useAccount } from '@/stores/account';

/** Join a mission: signed in, scan or type the code; signed out, joining needs an account first. */
export default function JoinRoute() {
  const signedIn = useAccount((s) => s.user !== null);
  return signedIn ? <JoinChoiceSheet /> : <JoinSignInSheet />;
}
