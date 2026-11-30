import { PLAN_NAMES, type Plan } from '@/features/account/subscription';
import { failureMessage, type ApiFailure } from '@/lib/api/errors';

import { TIER_SEATS } from './catalog';

/** The Plans screen's words. Every failure says what happened and what to do next. */

export const PLANS_SUBTITLE = 'Only the host pays. Teammates join free.';
export const PASSES_HINT = '72 hours of sharing for one mission. It starts when you start the mission.';

export const UNAVAILABLE = "Purchases aren't available in this build of RTAP.";
export const LOAD_FAILED = "Couldn't load the plans from the store. Check your connection, then try again.";
export const NONE_OFFERED = "No plans are on offer right now. Try again later.";
export const CONFIRM_EMAIL_FIRST = 'Confirm your email first (on Account), then come back to buy.';

export const playersLine = (plan: Plan) => `Up to ${TIER_SEATS[plan]} players per mission`;
export const passName = (plan: Plan) => `${PLAN_NAMES[plan]} Op Pass`;

export const unusedPassesLine = (count: number) => (count === 1 ? 'You have 1 unused Op Pass.' : `You have ${count} unused Op Passes.`);

export const BOUGHT_PLAN = (plan: Plan) => `${PLAN_NAMES[plan]} is active. Start a mission to share it.`;
export const BOUGHT_PASS = (plan: Plan) => `${passName(plan)} added. Start a mission to use it.`;
export const PENDING = "The store is waiting for approval. Sharing turns on once it's confirmed.";
export const purchaseFailed = (detail: string) => ({
  message: "The purchase didn't go through.",
  detail: detail ? `${detail} Try again, or check your store account.` : 'Try again, or check your store account.',
});

/** Bought, but the server couldn't be told yet: the store has it, so nothing is lost. */
export const unconfirmed = (failure: ApiFailure) => ({
  message: "Your purchase went through, but RTAP couldn't confirm it yet.",
  detail: `${failureMessage(failure)} It catches up when you reopen Plans or the app.`,
});

export const RESTORED = 'Purchases restored.';
export const NOTHING_TO_RESTORE = "Nothing to restore: this store account hasn't bought an RTAP plan or Op Pass.";

/** The store's renewal terms, shown under the plans (Apple asks for them next to the purchase). */
export const RENEWAL_NOTE_IOS =
  'Subscriptions renew automatically unless cancelled at least 24 hours before the end of the period. Manage or cancel them in your Apple Account settings.';
export const RENEWAL_NOTE_ANDROID = 'Subscriptions renew automatically until cancelled. Manage or cancel them in Google Play.';
