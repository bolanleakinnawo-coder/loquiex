// Round 39 (Sheriff, 1 December 2026): Privacy Policy page, /privacy-policy.
// The words are in data/privacyPolicy.txt, Sheriff's text exactly as sent.
// Please don't reword it; to change the policy, replace that file.
import LegalPage from "./LegalPage";
import policyText from "../data/privacyPolicy.txt?raw";

export default function PrivacyPolicy() {
  return <LegalPage text={policyText} pageTitle="Privacy policy" />;
}
