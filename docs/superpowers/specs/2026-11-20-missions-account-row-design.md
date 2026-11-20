# Missions screen: account row — design

Short design (small change). Approved by the owner 2026-11-20.

## Why

Now that there are accounts, the Missions screen should feel like home: say who is signed in and lead to the Account
screen, and, for people who aren't signed in, prompt them to sign in or create an account right there. The owner will
use the built screen to produce proper designs later, so the look here is provisional.

## What

- **Account row**: a compact row between the Missions header and the recent (pinned) mission card. In portrait it is
  part of the scrolling list header; in landscape it sits at the top of the left column, above the recent mission.
  - Signed in: account icon, the email; second line the callsign (if any) and "Free" (e.g. "VIPER 1 · Free");
    when the email is unconfirmed the second line is "Confirm your email" in amber. Chevron. Tap → `/account`.
  - Signed out: account icon, "Not signed in"; amber "Sign in" with a chevron on the right. Tap (whole row) → Sign in,
    which returns to Missions after signing in (Create account is one tap away there).
  - Accounts unavailable in this build (`getApiUrl()` null): the row is hidden.
- **Recent mission card smaller**: portrait — a shorter map thumbnail; landscape — no longer fills the whole left
  column (the row sits above it; the card takes its natural height or the remaining space, builder's call as long as
  nothing clips). Everything else on the card is unchanged.
- Styling matches the existing mission cards (semantic tokens, `active:opacity-60`, large text and both orientations
  work). The map menu's Account row stays.

## Approaches

| | Approach | Verdict |
|---|---|---|
| A | Small account icon in the header | Rejected: tidy, but can't say who is signed in or prompt sign-in. |
| B | Full card like the Account screen's | Rejected: takes back the room the smaller mission card frees. |
| **C** | **Compact row (picked)** | Does both jobs and leaves room for the owner's coming designs. |

## Constraints

- map/ `main` (V2). No account state may change local missions or settings. Copy for the not-signed-in row:
  "Not signed in" / "Sign in".

## Left to the builder

- The exact Sign in `from` value so that signing in (or confirming) returns to Missions; reuse `afterSignIn`'s
  existing behaviour rather than adding a new path if one already lands back on Missions.
- Exact thumbnail height and spacing.
