import { PLAN_NAMES, type Plan } from '@/features/account/subscription';
import { failureMessage, type ApiFailure } from '@/lib/api/errors';

import { TIER_SEATS, type Period } from './catalog';

/** The Plans screen's words. Every failure says what happened and what to do next. */

export const PLANS_TITLE = 'Share your map with your team';
export const PLANS_SUBTITLE = 'Only the host pays. Teammates join free. Pick a size that fits your team.';
/** Opened from Start sharing: buying comes straight back and starts sharing the mission. */
export const PLANS_SUBTITLE_TO_START = 'To start sharing, pick a plan or an Op Pass. Only the host pays; teammates join free.';
/** Over the tiers: what a subscription covers, for the period shown. */
export const coversLine = (period: Period) => (period === 'monthly' ? 'Every mission, all month' : 'Every mission, all year');
/** The Op Pass card; the hours are set apart (bold) by the screen. */
export const PASS_HOURS = '72 hours';
export const PASS_HINT = ' of sharing for one mission. The clock starts when you start the mission.';

export const UNAVAILABLE = "Purchases aren't available in this build of RTAP.";
export const LOAD_FAILED = "Couldn't load the plans from the store. Check your connection, then try again.";
export const NONE_OFFERED = "No plans are on offer right now. Try again later.";
export const CONFIRM_EMAIL_FIRST = 'Confirm your email first (on Account), then come back to buy.';

export const passName = (plan: Plan) => `${PLAN_NAMES[plan]} Op Pass`;
/** The tier rows' accessible name, which reads what the row shows. */
export const tierLabel = (plan: Plan, price: string | null, suffix: string) =>
  `${PLAN_NAMES[plan]}, up to ${TIER_SEATS[plan]} players, ${price === null ? 'not on offer' : `${price}${suffix}`}`;
/** The plan pill at the top: the plan in use, or none. */
export const planPill = (plan: Plan | null) => (plan === null ? 'Free plan' : `${PLAN_NAMES[plan]} plan`);
export const CURRENT_PLAN = 'Your current plan';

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

/** The store's terms, under the buy button (Apple asks for them next to the purchase). */
export function termsNote(kind: 'subscription' | 'op_pass', period: Period, os: string): string {
  if (kind === 'op_pass') return "One-time purchase. Doesn't renew.";
  const renews = period === 'monthly' ? 'Renews monthly until you cancel.' : 'Renews yearly until you cancel.';
  return os === 'android'
    ? `${renews} Cancel anytime in Google Play.`
    : `${renews} Cancel at least 24 hours before renewal in your Apple Account settings.`;
}
