// Dedicated Rehomeo quote endpoint. The response acknowledges a saved quote.
export const endpoint =
  "https://script.google.com/macros/s/AKfycbwj_Z8xyMb80sv1VJCthS5O7OIlg69rxc4N87tSWMcP2QsJSSBhqILqAkfMOvdWVUu4Qg/exec";
export function payloadFor(
  d: Record<string, string>,
  context: { pageUrl: string; privacyUrl: string; campaignCode?: string },
) {
  const message = [
    `Country: ${d.country}`,
    `Collection street address: ${d.streetAddress}`,
    `Postcode / town: ${d.postcode} ${d.town}`,
    `Preferred date: ${d.date || "not specified"}; flexible: ${d.flexible === "yes"}`,
    `Floor / access: ${d.floor}`,
    `Lift: ${d.lift}`,
    `Dismantling: ${d.dismantling}`,
    `May be passed to a clearance company: ${d.partnerConsent === "yes" ? "YES" : "NO - ask the customer first"}`,
    "",
    "Items:",
    d.description,
  ].join("\n");
  return {
    type: "form",
    name: d.name,
    email: d.email,
    phone: d.phone || "",
    company: "",
    need:
      d.service === "clearance"
        ? "Clearance (apartment, house, cellar or attic)"
        : "Selected furniture / household items",
    message,
    metadata: {
      language: d.language,
      country: d.country,
      source: "rehomeo.ch",
      sourcePage: d.sourcePage,
      sourcePath: d.sourcePage,
      pageUrl: context.pageUrl,
      inquiryIntent: "quote-request",
      privacyPolicyAccepted: d.privacy === "yes",
      privacyPolicyVersion: "2026-12-28-partner-consent",
      privacyPolicyUrl: context.privacyUrl,
      timestamp: new Date().toISOString(),
      ...(context.campaignCode ? { utm_campaign: context.campaignCode } : {}),
    },
  };
}
export async function sendEnquiry(
  payload: ReturnType<typeof payloadFor>,
  fetcher: typeof fetch = fetch,
) {
  const response = await fetcher(endpoint, {
    method: "POST",
    mode: "cors",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(20000),
  });
  // An opaque response, HTML 200, negative acknowledgement or network failure is never success.
  const ack = await response.json();
  if (!response.ok || response.type === "opaque" || ack?.ok !== true)
    throw new Error("delivery-unconfirmed");
  return true;
}
