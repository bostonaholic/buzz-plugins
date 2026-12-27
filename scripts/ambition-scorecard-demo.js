import "../tests/ambition-scorecard-fixture.js";

document.body.style.cssText = "margin:0;background:#fafaf8;color:#192d32;--text-subtle:#506269;--fill-subtle:#e6efec";
document.querySelector("aside").style.display = "none";
const names = ["cedar-lantern","petal-studio","nightjar-kit","marble-garden","saffron-pages","harbor-loom"];
const checks = {
  agentic:["Project guide","Document verification steps"],
  types:["Strict mode","Check indexed access"],
  lint:["Formatter","Run lint in CI"],
  ci:["Read-only permissions","Pin checkout by SHA"],
  security:["Secret scanning","Add a reporting policy"],
  deps:["Lockfile","Group dependency updates"],
  testing:["Unit tests","Add keyboard tests"],
  formal:["State model","Verify transitions"],
  craft:["Contrast","Check small screens"],
  autonomy:["Health check","Schedule smoke tests"],
};
function report(baseline) {
  return {generated_at:baseline?"2026-01-02T12:00:00Z":"2026-01-09T12:00:00Z",repos:names.map((name,i)=>{
    const score = (baseline?[78,70,88,81,85,94]:[64,74,81,86,91,98])[i];
    const dimensions = {}, gaps = [];
    let lost = 100-score;
    for (const [key,[pass,gap]] of Object.entries(checks)) {
      const loss = Math.min(lost,8);
      lost -= loss;
      dimensions[key] = {earned:10-loss,possible:10,passed:[pass],gaps:loss?[gap]:[]};
      if (loss) gaps.push("["+key+"] "+gap);
    }
    return {name,channel:"#"+name.split("-")[0],kind:["ts-web","swift","rust","ts-sdk","static-web","config-ci"][i],
      public:i%2===0,stateful:true,score,earned:score,possible:100,dimensions,gaps,
      unpinned_actions:i===0?["build.yml:actions/checkout@v4"]:[]};
  })};
}
window.report = report;
window.ready = window.record(report(true),"baseline").then(()=>window.record(report(false)));
