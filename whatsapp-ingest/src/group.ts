type Group = { id: string; subject: string };
type Result = { ok: true; id: string } | { ok: false; reason: string };

/** Finds a group by its exact name, and refuses to guess. */
export function pickGroup(groups: Group[], name: string): Result {
  const wanted = name.normalize('NFC').trim();
  const matches = groups.filter(
    (g) => g.subject.normalize('NFC').trim() === wanted,
  );
  const [first] = matches;
  if (matches.length === 1 && first) return { ok: true, id: first.id };
  const list = (matches.length > 0 ? matches : groups)
    .map((g) => `"${g.subject}" (${g.id})`)
    .join(', ');
  return {
    ok: false,
    reason:
      matches.length > 1
        ? `Several groups are called "${wanted}": ${list}.`
        : `This account is in no group called "${wanted}". It is in: ${list || 'none'}.`,
  };
}
