import type { LabClaim, LabData, Proof } from "../labs.ts";

const BASIS = [["seen", "Seen", "Read as it is in what was shown."], ["worked out", "Worked out", "Calculated or deduced. It can be wrong."], ["assumed", "Assumed", "Nobody observed these. Change them freely."]] as const;
const WORDS: Record<NonNullable<Proof>, string> = { holds: "holds", partly: "holds in part", fails: "does not hold", "not judged": "not judged" };

export function Claim({ claim: { says, because, proof } }: { claim: LabClaim }) {
  return (
    <li>
      <p>{says}</p>
      <span className={proof === "holds" ? "mark good" : proof === "partly" || proof === "fails" ? "mark bad" : "mark"}>{proof ? WORDS[proof] : "no test"}</span>
      {because.length > 0 && <p className="because">{because.join(". ")}</p>}
    </li>
  );
}

const FIRST = 5;
/** Every sentence of a study, with what it rests on and what the last run said about it. */
export function Evidence({ claims, unknowns }: Pick<LabData, "claims" | "unknowns">) {
  return (
    <div className="evidence">
      {BASIS.map(([basis, title, note]) => {
        const those = claims.filter((claim) => claim.basis === basis);
        const [head, rest] = [those.slice(0, FIRST), those.slice(FIRST)];
        return those.length > 0 && (
          <section key={basis}>
            <h3>{title} <span>{those.length}</span></h3>
            <p>{note}</p>
            <ul>{head.map((claim) => <Claim key={claim.says} claim={claim} />)}</ul>
            {rest.length > 0 && <details><summary>{rest.length} more</summary><ul>{rest.map((claim) => <Claim key={claim.says} claim={claim} />)}</ul></details>}
          </section>
        );
      })}
      {unknowns.length > 0 && (
        <section>
          <h3>Not known <span>{unknowns.length}</span></h3>
          <p>What was never shown, and how to find out.</p>
          <ul>{unknowns.map(({ question, find }) => <li key={question}><p>{question}</p><p className="because">{find}</p></li>)}</ul>
        </section>
      )}
    </div>
  );
}

const STATUS = { pass: "ok", partly: "in part", fail: "to do", skipped: "not judged" } as const;
/** Four times 25 points. One segment for each check, as wide as what it is worth. */
export function Score({ score, categories }: Pick<LabData, "score" | "categories">) {
  return (
    <div className="scores">
      <p className="total"><strong>{score}</strong>/100</p>
      <div>
        {categories.map(({ id, label, score: points, checks }) => (
          <section key={id}>
            <h3>{label} <span>{points === null ? "nothing to try" : `${points}/25`}</span></h3>
            <div className="meter" aria-hidden="true">{checks.filter(({ status }) => status !== "skipped").map(({ name, points: got, outOf }) => <i key={name} style={{ flexGrow: outOf || 1, "--part": `${Math.round((got / (outOf || 1)) * 100)}%` } as React.CSSProperties} />)}</div>
            <ul>{checks.map(({ name, status, detail }) => <li key={name}><p>{name}</p><span className={status === "pass" ? "mark good" : status === "skipped" ? "mark" : "mark bad"}>{STATUS[status]}</span><p className="because">{detail}</p></li>)}</ul>
          </section>
        ))}
      </div>
    </div>
  );
}
