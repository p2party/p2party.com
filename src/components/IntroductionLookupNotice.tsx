import type { IntroductionLookup } from "../lib/introductionLookup";

export function IntroductionLookupNotice({
  operator,
}: {
  operator: IntroductionLookup;
}) {
  return (
    <>
      After this browser uses <bdi>{operator.name}</bdi> at{" "}
      <bdi>{operator.origin}</bdi> for introductions, it may use that operator’s
      address lookup
      {operator.url && (
        <>
          {" "}
          at <bdi>{operator.url}</bdi>
        </>
      )}
      . With a proxy or split-tunnel VPN, the lookup can reveal a different
      public IP address.
    </>
  );
}
