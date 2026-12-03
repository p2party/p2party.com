import type { OperatorPair } from "../lib/introductionOperators";

export default function IntroductionOperatorNotice({
  operators,
}: {
  operators: OperatorPair;
}) {
  return (
    <>
      <p>
        Each operator sees your IP and connection time, can match guests to
        their host, and stores encrypted introductions.
      </p>
      <ol>
        {operators.map((operator, i) => (
          <li key={operator.key}>
            <strong>
              <bdi>{operator.name}</bdi>
            </strong>{" "}
            · <bdi>{operator.origin}</bdi>
            {operator.store !== operator.origin && (
              <>
                {" "}
                · store <bdi>{operator.store}</bdi>
              </>
            )}
            {i === 0 && " · inviter’s operator"}
          </li>
        ))}
      </ol>
    </>
  );
}
