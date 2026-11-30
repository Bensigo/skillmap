export function representatives(skills, groups, score = new Map()) {
  const byId = new Map(skills.map((s) => [s.id, s]));
  const rep = new Map();
  const members = new Map();
  for (const g of groups) {
    const live = g.filter((id) => byId.has(id));
    if (live.length < 2) continue;
    let best = live[0];
    for (const id of live.slice(1)) {
      const a = score.get(id)?.score ?? 0;
      const b = score.get(best)?.score ?? 0;
      const x = byId.get(id);
      const y = byId.get(best);
      if (a !== b ? a > b : !!x.manualOnly !== !!y.manualOnly ? !x.manualOnly : x.clients.length > y.clients.length) best = id;
    }
    for (const id of live) {
      rep.set(id, best);
      members.set(id, live);
    }
  }
  return {
    repOf: (id) => rep.get(id) ?? id,
    twinsOf: (id) => (members.get(id) ?? []).filter((x) => x !== rep.get(id) && x !== id),
  };
}
