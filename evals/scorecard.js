// Run in Chromium against the registered tool. Every rejection must preserve the prior snapshot.
export async function invalidReports() {
  const before = await window.call("summary");
  const mutations = [
    d=>delete d.generated_at,
    d=>d.generated_at="2026-02-30T00:00:00Z",
    d=>d.repos.push(d.repos[0]),
    d=>d.repos=Array.from({length:201},(_,i)=>({...d.repos[0],name:String(i),dimensions:{}})),
    (_,r)=>r.score=101,
    (_,r)=>r.score=-1,
    (_,r)=>r.score=NaN,
    (_,r)=>r.score="80",
    (_,r)=>r.public=0,
    (_,r)=>r.dimensions.types.passed=[{}],
    (_,r)=>r.dimensions.types.path="omit",
    (_,r)=>r.gaps=["x\u202ey"],
    (_,r)=>r.unpinned_actions=["a\nb"],
    (_,r)=>r.name="é".repeat(262145),
    (_,r)=>r.dimensions.types.earned=11,
  ];
  for (const [i,mutate] of mutations.entries()) {
    const data = window.report(false);
    mutate(data,data.repos[0]);
    let rejected = false;
    try { await window.record(data); } catch { rejected = true; }
    if (!rejected || JSON.stringify(before)!==JSON.stringify(await window.call("summary")))
      throw Error("Invalid report accepted or changed scores at case " + i);
  }
  return mutations.length;
}
