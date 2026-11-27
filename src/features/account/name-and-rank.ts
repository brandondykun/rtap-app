/** What a person may have set: all optional, and missing on a user cached before names and rank existed. */
export type NameAndRank = { first_name?: string | null; last_name?: string | null; rank?: string | null };

/** "SGT John Smith": rank, first name and last name in that order, blanks dropped. '' when none is set. */
export function nameAndRank(p: NameAndRank): string {
  return [p.rank, p.first_name, p.last_name]
    .map((part) => (part ?? '').trim())
    .filter(Boolean)
    .join(' ');
}
